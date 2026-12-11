"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarCheck2,
  Check,
  Link2Off,
  MapPin,
  RefreshCw,
  Search,
  TriangleAlert,
  Users,
  WifiOff,
  X,
} from "lucide-react";
import type { InvitadoPublico, VistaEventoPublico } from "@/lib/eventos-enlaces";
import {
  buscarInvitadosPriorizados,
  expandirConGrupo,
  fechaIngresoActualCR,
  formatoHoraIngreso,
  horaIngresoActualCR,
  invitadoAsistio,
  ordenarInvitados,
  tipoInvitadoEfectivo,
  type TipoInvitado,
} from "@/lib/eventos-invitados";
import { fechaTexto } from "@/lib/fechas";
import { preserveKeyboardFocus } from "@/lib/keyboard-focus";
import { useOnline } from "@/lib/use-online";
import styles from "./evento-publico-view.module.css";

const POLL_INTERVAL_MS = 6_000;
const CURSOR_OVERLAP_MS = 2_000;
const RELATIVE_TICK_MS = 15_000;
const RECENT_THRESHOLD_MS = 45_000;

type FiltroEstado = "todos" | "pendientes" | "ingresaron";
type FiltroTipo = "todos" | TipoInvitado;

type ApiVerResponse = {
  nombre_evento: string;
  fecha_evento: string;
  expira_en: string;
  invitados: InvitadoPublico[];
  total: number;
  completo: boolean;
};

/**
 * Same ranking as the in-app search (name matches first, then notes, plate…),
 * so the live view lists the same guests in the same order.
 */
function buscarInvitadosPublicos(
  invitados: readonly InvitadoPublico[],
  consulta: string,
): InvitadoPublico[] {
  const buscables = invitados.map((item) => ({
    item,
    nombre_invitado: item.nombre_invitado,
    id_invitado: null,
    placa: item.placa,
    tipo: tipoInvitadoEfectivo(item.tipo),
    nota: item.nota ?? null,
  }));
  return buscarInvitadosPriorizados(buscables, consulta).map(({ item }) => item);
}

function maxUpdatedAtDeLista(
  filas: readonly InvitadoPublico[],
  inicial?: string,
): string | undefined {
  let maxIso = inicial;
  let maxMs = inicial ? Date.parse(inicial) : Number.NEGATIVE_INFINITY;
  if (Number.isNaN(maxMs)) {
    maxIso = undefined;
    maxMs = Number.NEGATIVE_INFINITY;
  }
  for (const row of filas) {
    if (!row.updated_at) continue;
    const ms = Date.parse(row.updated_at);
    if (
      !Number.isNaN(ms) &&
      (ms > maxMs || (ms === maxMs && maxIso !== undefined && row.updated_at > maxIso))
    ) {
      maxMs = ms;
      maxIso = row.updated_at;
    }
  }
  return maxIso;
}

function invitadoPublicoIgual(a: InvitadoPublico, b: InvitadoPublico): boolean {
  return (
    a.updated_at === b.updated_at &&
    a.nombre_invitado === b.nombre_invitado &&
    a.placa === b.placa &&
    tipoInvitadoEfectivo(a.tipo) === tipoInvitadoEfectivo(b.tipo) &&
    (a.nota ?? null) === (b.nota ?? null) &&
    a.hora_ingreso === b.hora_ingreso &&
    a.fecha_ingreso === b.fecha_ingreso &&
    a.ingreso_por === b.ingreso_por &&
    (a.grupo ?? null) === (b.grupo ?? null)
  );
}

function esMasAntiguo(candidatoIso: string, actualIso: string): boolean {
  const candMs = Date.parse(candidatoIso);
  const actMs = Date.parse(actualIso);
  if (!Number.isNaN(candMs) && !Number.isNaN(actMs)) {
    if (candMs !== actMs) return candMs < actMs;
    return candidatoIso < actualIso;
  }
  return false;
}

function fusionarInvitadosPublicos(
  prev: InvitadoPublico[],
  cambios: readonly InvitadoPublico[],
): InvitadoPublico[] {
  if (!cambios.length) return prev;
  const indexById = new Map<string, number>();
  for (let i = 0; i < prev.length; i += 1) {
    indexById.set(prev[i].id, i);
  }
  let next: InvitadoPublico[] | null = null;
  let necesitaReordenar = false;

  for (const row of cambios) {
    const idx = indexById.get(row.id);
    if (idx === undefined) {
      if (!next) next = [...prev];
      indexById.set(row.id, next.length);
      next.push(row);
      necesitaReordenar = true;
    } else {
      const actual = (next ?? prev)[idx];
      if (invitadoPublicoIgual(actual, row)) continue;
      if (esMasAntiguo(row.updated_at, actual.updated_at)) continue;
      if (!next) next = [...prev];
      if (actual.nombre_invitado !== row.nombre_invitado) {
        necesitaReordenar = true;
      }
      next[idx] = row;
    }
  }

  if (!next) return prev;
  return necesitaReordenar ? ordenarInvitados(next) : next;
}

function formatHoraActualizacion(ms: number): string {
  return formatoHoraIngreso(horaIngresoActualCR(new Date(ms)));
}

export function EnlaceNoDisponible() {
  return (
    <div className={styles.pageShell}>
      <main className={styles.viewport}>
        <div className={styles.unavailableWrap}>
          <section
            className={styles.unavailableCard}
            aria-labelledby="enlace-no-disponible-titulo"
          >
            <span className={styles.unavailableIcon} aria-hidden>
              <Link2Off size={28} />
            </span>
            <h1 id="enlace-no-disponible-titulo">Enlace no disponible</h1>
            <p>
              Este enlace fue desactivado o ya expiró. Si necesitas consultar la
              lista de invitados, solicita un enlace nuevo al equipo encargado.
            </p>
            <span className={styles.unavailableBrand}>Casitas · Vista en vivo</span>
          </section>
        </div>
      </main>
    </div>
  );
}

export function EventoPublicoView({
  initialData,
  token,
}: {
  initialData: VistaEventoPublico;
  token: string;
}) {
  const online = useOnline();
  const [nombreEvento, setNombreEvento] = useState(initialData.nombre_evento);
  const [fechaEvento, setFechaEvento] = useState(initialData.fecha_evento);
  const [invitados, setInvitados] = useState<InvitadoPublico[]>(() =>
    ordenarInvitados(initialData.invitados),
  );
  const [busqueda, setBusqueda] = useState("");
  const [filtro, setFiltro] = useState<FiltroEstado>("todos");
  const [filtroTipo, setFiltroTipo] = useState<FiltroTipo>("todos");
  const [revocado, setRevocado] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [syncError, setSyncError] = useState(false);
  const [ultimaSyncMs, setUltimaSyncMs] = useState<number | null>(null);
  const [ahoraMs, setAhoraMs] = useState<number | null>(null);
  const [hoyCR] = useState(() => fechaIngresoActualCR());

  const searchInputRef = useRef<HTMLInputElement>(null);
  const invitadosRef = useRef<InvitadoPublico[]>(invitados);
  const lastUpdatedAtRef = useRef<string | undefined>(
    maxUpdatedAtDeLista(initialData.invitados),
  );
  const revocadoRef = useRef(false);
  const mountedRef = useRef(true);
  const activeControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      activeControllerRef.current?.abort();
      activeControllerRef.current = null;
    };
  }, []);

  const aplicarListaCompleta = useCallback((data: ApiVerResponse) => {
    const ordenada = ordenarInvitados(data.invitados);
    invitadosRef.current = ordenada;
    setInvitados(ordenada);
    setNombreEvento(data.nombre_evento);
    setFechaEvento(data.fecha_evento);
    lastUpdatedAtRef.current = maxUpdatedAtDeLista(ordenada);
  }, []);

  const sincronizar = useCallback(
    async (options?: { completo?: boolean; manual?: boolean }) => {
      if (revocadoRef.current || !mountedRef.current) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) return;

      const manual = options?.manual === true;
      const forzarCompleto = options?.completo === true;

      if (activeControllerRef.current) {
        if (!manual) return;
        activeControllerRef.current.abort();
        activeControllerRef.current = null;
      }

      const controller = new AbortController();
      activeControllerRef.current = controller;
      if (manual) setRefreshing(true);

      const baseUrl = `/api/ver/${encodeURIComponent(token)}`;
      let url = baseUrl;
      const cursorIso = lastUpdatedAtRef.current;

      if (!forzarCompleto && cursorIso) {
        const cursorMs = Date.parse(cursorIso);
        if (!Number.isNaN(cursorMs)) {
          const desdeIso = new Date(cursorMs - CURSOR_OVERLAP_MS).toISOString();
          url = `${baseUrl}?desde=${encodeURIComponent(desdeIso)}`;
        }
      }

      try {
        const res = await fetch(url, {
          cache: "no-store",
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });
        if (controller.signal.aborted || !mountedRef.current) return;

        if (res.status === 404) {
          revocadoRef.current = true;
          setRevocado(true);
          return;
        }
        if (!res.ok) {
          setSyncError(true);
          return;
        }

        const data = (await res.json()) as ApiVerResponse;
        if (controller.signal.aborted || !mountedRef.current) return;

        if (data.completo || forzarCompleto) {
          aplicarListaCompleta(data);
        } else {
          const fusionada = fusionarInvitadosPublicos(
            invitadosRef.current,
            data.invitados,
          );
          if (data.total !== fusionada.length) {
            // Un invitado fue eliminado o faltan filas: reconciliar con carga completa.
            const fullRes = await fetch(baseUrl, {
              cache: "no-store",
              headers: { Accept: "application/json" },
              signal: controller.signal,
            });
            if (controller.signal.aborted || !mountedRef.current) return;
            if (fullRes.status === 404) {
              revocadoRef.current = true;
              setRevocado(true);
              return;
            }
            if (!fullRes.ok) {
              setSyncError(true);
              return;
            }
            const fullData = (await fullRes.json()) as ApiVerResponse;
            if (controller.signal.aborted || !mountedRef.current) return;
            aplicarListaCompleta(fullData);
          } else {
            if (fusionada !== invitadosRef.current) {
              invitadosRef.current = fusionada;
              setInvitados(fusionada);
            }
            setNombreEvento(data.nombre_evento);
            setFechaEvento(data.fecha_evento);
            lastUpdatedAtRef.current = maxUpdatedAtDeLista(
              data.invitados,
              lastUpdatedAtRef.current,
            );
          }
        }

        const now = Date.now();
        setSyncError(false);
        setUltimaSyncMs(now);
        setAhoraMs(now);
      } catch {
        if (controller.signal.aborted || !mountedRef.current) return;
        setSyncError(true);
      } finally {
        if (activeControllerRef.current === controller) {
          activeControllerRef.current = null;
          if (manual && mountedRef.current) setRefreshing(false);
        }
      }
    },
    [token, aplicarListaCompleta],
  );

  // 6-second live polling paused when tab is hidden; immediate refresh on return or reconnect
  useEffect(() => {
    if (revocado) {
      activeControllerRef.current?.abort();
      activeControllerRef.current = null;
      return;
    }

    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        void sincronizar();
      }
    }, POLL_INTERVAL_MS);

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        void sincronizar();
      }
    };

    const onOnline = () => {
      void sincronizar();
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("online", onOnline);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("online", onOnline);
      activeControllerRef.current?.abort();
      activeControllerRef.current = null;
    };
  }, [revocado, sincronizar]);

  // Keep relative footer timestamp fresh while visible
  useEffect(() => {
    if (revocado) return;
    const tick = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        setAhoraMs(Date.now());
      }
    }, RELATIVE_TICK_MS);
    return () => window.clearInterval(tick);
  }, [revocado]);

  const totalInvitados = invitados.length;
  const asistieronCount = useMemo(
    () => invitados.filter((item) => invitadoAsistio(item)).length,
    [invitados],
  );
  const progreso = totalInvitados
    ? Math.round((asistieronCount / totalInvitados) * 100)
    : 0;

  const { invitadosTipoCount, proveedoresTipoCount } = useMemo(() => {
    let inv = 0;
    let prov = 0;
    for (const item of invitados) {
      if (tipoInvitadoEfectivo(item.tipo) === "Proveedor") prov += 1;
      else inv += 1;
    }
    return { invitadosTipoCount: inv, proveedoresTipoCount: prov };
  }, [invitados]);

  const listaPorTipo = useMemo(() => {
    if (filtroTipo === "todos") return invitados;
    return invitados.filter(
      (item) => tipoInvitadoEfectivo(item.tipo) === filtroTipo,
    );
  }, [invitados, filtroTipo]);

  const totalPorTipo = listaPorTipo.length;
  const asistieronPorTipo = useMemo(
    () => listaPorTipo.filter((item) => invitadoAsistio(item)).length,
    [listaPorTipo],
  );
  const pendientesPorTipo = totalPorTipo - asistieronPorTipo;

  const busquedaLimpia = busqueda.trim();
  const hayBusqueda = busquedaLimpia.length > 0;

  const { listaPrincipal, listaIngresaronBusqueda, filtradosTotal } =
    useMemo(() => {
      if (hayBusqueda) {
        const pendientesMatch: InvitadoPublico[] = [];
        const ingresaronMatch: InvitadoPublico[] = [];
        const coincidencias = expandirConGrupo(
          buscarInvitadosPublicos(invitados, busquedaLimpia),
          invitados,
        );
        for (const item of coincidencias) {
          if (invitadoAsistio(item)) {
            ingresaronMatch.push(item);
          } else {
            pendientesMatch.push(item);
          }
        }
        return {
          listaPrincipal: pendientesMatch,
          listaIngresaronBusqueda: ingresaronMatch,
          filtradosTotal: pendientesMatch.length + ingresaronMatch.length,
        };
      }

      const filtrados = listaPorTipo.filter((item) => {
        if (filtro === "pendientes") return !invitadoAsistio(item);
        if (filtro === "ingresaron") return invitadoAsistio(item);
        return true;
      });
      return {
        listaPrincipal: filtrados,
        listaIngresaronBusqueda: [] as InvitadoPublico[],
        filtradosTotal: filtrados.length,
      };
    }, [invitados, listaPorTipo, filtro, hayBusqueda, busquedaLimpia]);

  if (revocado) {
    return <EnlaceNoDisponible />;
  }

  const esEventoHoy = fechaEvento === hoyCR;
  const activeSegmentIndex =
    filtro === "todos" ? "0" : filtro === "pendientes" ? "1" : "2";

  const footerStatusText = !online
    ? "Sin conexión · Se actualizará al volver"
    : syncError
      ? "Reintentando conexión automáticamente"
      : ultimaSyncMs !== null && ahoraMs !== null
        ? ahoraMs - ultimaSyncMs < RECENT_THRESHOLD_MS
          ? "Actualizado hace un momento"
          : `Actualizado a las ${formatHoraActualizacion(ultimaSyncMs)}`
        : "Actualizado hace un momento";

  const renderGuestRow = (invitado: InvitadoPublico) => {
    const asistio = invitadoAsistio(invitado);
    const horaLabel = formatoHoraIngreso(invitado.hora_ingreso);
    const tipo = tipoInvitadoEfectivo(invitado.tipo);
    const grupoTexto = hayBusqueda ? invitado.grupo?.trim() ?? "" : "";

    return (
      <li
        key={invitado.id}
        className={styles.guestRow}
        data-checked={asistio ? "true" : undefined}
      >
        <div className={styles.guestInfo}>
          <div className={styles.guestNameBlock}>
            <span className={styles.guestName}>{invitado.nombre_invitado}</span>
            <span
              className={styles.guestTipo}
              data-tipo={tipo === "Proveedor" ? "proveedor" : "invitado"}
            >
              {tipo}
            </span>
          </div>
          {(invitado.placa || grupoTexto) && (
            <div className={styles.guestPlateRow}>
              {invitado.placa && (
                <span className={styles.plateChip}>{invitado.placa}</span>
              )}
              {grupoTexto && (
                <span className={styles.groupChip}>
                  <Users size={12} aria-hidden />
                  Grupo de {grupoTexto}
                </span>
              )}
            </div>
          )}
          {invitado.nota && (
            <p className={styles.guestNote}>{invitado.nota}</p>
          )}
        </div>

        <div className={styles.guestStatus}>
          {asistio ? (
            <>
              <span className={styles.checkedBadge}>
                <Check size={14} strokeWidth={2.75} aria-hidden />
                {horaLabel || "Ingresó"}
              </span>
              {invitado.ingreso_por && (
                <span className={styles.gateLabel}>
                  <MapPin size={12} aria-hidden />
                  {invitado.ingreso_por}
                </span>
              )}
            </>
          ) : (
            <span className={styles.pendingBadge}>Pendiente</span>
          )}
        </div>
      </li>
    );
  };

  return (
    <div className={styles.pageShell}>
      <main className={styles.viewport}>
        <div className={styles.container}>
          <header className={styles.header}>
            <div className={styles.topBar}>
              <span
                className={styles.livePill}
                data-offline={!online ? "true" : undefined}
              >
                <span className={styles.liveDot} aria-hidden />
                <span>
                  {online
                    ? "Vista en vivo · Solo lectura"
                    : "Sin conexión · Solo lectura"}
                </span>
              </span>

              <button
                type="button"
                className={styles.refreshBtn}
                aria-label="Actualizar lista"
                disabled={!online || refreshing}
                onClick={() => void sincronizar({ completo: true, manual: true })}
              >
                <RefreshCw
                  size={19}
                  className={refreshing ? styles.spin : undefined}
                  aria-hidden
                />
              </button>
            </div>

            <div className={styles.titleBlock}>
              <h1 className={styles.eventTitle}>{nombreEvento}</h1>
              <div className={styles.eventDateRow}>
                {esEventoHoy && <span className={styles.todayBadge}>Hoy</span>}
                <span>{fechaTexto(fechaEvento, hoyCR)}</span>
              </div>
            </div>

            <div className={styles.progressBlock}>
              <div className={styles.progressMeta}>
                <span>
                  <strong className={styles.progressCount}>
                    {asistieronCount}
                  </strong>{" "}
                  / {totalInvitados} ingresaron
                </span>
                <span className={styles.progressRight}>
                  {hayBusqueda
                    ? `${filtradosTotal} ${
                        filtradosTotal === 1 ? "coincidencia" : "coincidencias"
                      }`
                    : `${progreso}%`}
                </span>
              </div>
              <progress
                className={styles.progressBar}
                value={asistieronCount}
                max={Math.max(1, totalInvitados)}
                aria-label="Progreso de asistencia"
              />
            </div>
          </header>

          {!online ? (
            <p className={`${styles.noticeBar} ${styles.noticeWarn}`} role="status">
              <WifiOff size={15} aria-hidden />
              <span>Sin conexión · Mostrando los últimos datos recibidos</span>
            </p>
          ) : syncError ? (
            <p
              className={`${styles.noticeBar} ${styles.noticeError}`}
              role="status"
            >
              <TriangleAlert size={15} aria-hidden />
              <span>No se pudo actualizar · Reintentando automáticamente</span>
            </p>
          ) : null}

          <div className={styles.searchSticky}>
            <div
              className={styles.searchBox}
              onMouseDown={preserveKeyboardFocus}
            >
              <Search size={18} aria-hidden />
              <input
                ref={searchInputRef}
                type="search"
                inputMode="search"
                enterKeyHint="search"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                placeholder="Buscar nombre, placa, tipo o nota"
                aria-label="Buscar invitado o proveedor por nombre, placa, tipo o nota"
                value={busqueda}
                onChange={(event) => setBusqueda(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    event.currentTarget.blur();
                  }
                }}
              />
              {busqueda && (
                <button
                  type="button"
                  className={styles.clearSearch}
                  aria-label="Limpiar búsqueda"
                  onClick={() => {
                    setBusqueda("");
                    searchInputRef.current?.focus();
                  }}
                >
                  <X size={16} aria-hidden />
                </button>
              )}
            </div>
          </div>

          {hayBusqueda && filtroTipo !== "todos" && (
            <p className={styles.searchScopeHint} role="status">
              Buscando en invitados y proveedores
            </p>
          )}

          {!hayBusqueda && (
            <div className={styles.filtersStack}>
              <div
                className={styles.tipoFilterRow}
                role="group"
                aria-label="Filtrar por tipo"
              >
                <button
                  type="button"
                  className={styles.tipoFilterBtn}
                  aria-pressed={filtroTipo === "todos"}
                  onClick={() => setFiltroTipo("todos")}
                >
                  <span>Todos</span>
                  <span className={styles.tipoFilterCount}>{totalInvitados}</span>
                </button>
                <button
                  type="button"
                  className={styles.tipoFilterBtn}
                  aria-pressed={filtroTipo === "Invitado"}
                  onClick={() => setFiltroTipo("Invitado")}
                >
                  <span>Invitados</span>
                  <span className={styles.tipoFilterCount}>{invitadosTipoCount}</span>
                </button>
                <button
                  type="button"
                  className={styles.tipoFilterBtn}
                  data-tipo="Proveedor"
                  aria-pressed={filtroTipo === "Proveedor"}
                  onClick={() => setFiltroTipo("Proveedor")}
                >
                  <span>Proveedores</span>
                  <span className={styles.tipoFilterCount}>{proveedoresTipoCount}</span>
                </button>
              </div>

              <div
                className={styles.segmented}
                role="group"
                aria-label="Filtrar por asistencia"
                data-active-index={activeSegmentIndex}
              >
                <span className={styles.segmentIndicator} aria-hidden />
                <button
                  type="button"
                  className={styles.segmentBtn}
                  aria-pressed={filtro === "todos"}
                  onClick={() => setFiltro("todos")}
                >
                  <span>Todos</span>
                  <span className={styles.segmentCount}>{totalPorTipo}</span>
                </button>
                <button
                  type="button"
                  className={styles.segmentBtn}
                  aria-pressed={filtro === "pendientes"}
                  onClick={() => setFiltro("pendientes")}
                >
                  <span>Pendientes</span>
                  <span className={styles.segmentCount}>{pendientesPorTipo}</span>
                </button>
                <button
                  type="button"
                  className={styles.segmentBtn}
                  aria-pressed={filtro === "ingresaron"}
                  onClick={() => setFiltro("ingresaron")}
                >
                  <span>Ingresaron</span>
                  <span className={styles.segmentCount}>{asistieronPorTipo}</span>
                </button>
              </div>
            </div>
          )}

          {totalInvitados === 0 ? (
            <div className={styles.emptyCard}>
              <span className={styles.emptyIcon} aria-hidden>
                <CalendarCheck2 size={26} />
              </span>
              <h2>Aún no hay invitados</h2>
              <p>
                Cuando el equipo agregue invitados a este evento, aparecerán
                aquí automáticamente.
              </p>
            </div>
          ) : filtradosTotal === 0 ? (
            <div className={styles.emptyCard}>
              <span className={styles.emptyIcon} aria-hidden>
                <Search size={24} />
              </span>
              <h2>
                {hayBusqueda
                  ? "Sin coincidencias"
                  : totalPorTipo === 0
                    ? filtroTipo === "Proveedor"
                      ? "Sin proveedores registrados"
                      : "Sin invitados registrados"
                    : filtro === "pendientes"
                      ? "Todos ingresaron"
                      : "Aún no hay ingresos"}
              </h2>
              <p>
                {hayBusqueda
                  ? `No encontramos «${busquedaLimpia}» en la lista de este evento.`
                  : totalPorTipo === 0
                    ? filtroTipo === "Proveedor"
                      ? "Aún no hay proveedores en este evento."
                      : "Aún no hay invitados en este evento."
                    : filtro === "pendientes"
                      ? "Ya se registró el ingreso de toda esta lista."
                      : "Los ingresos registrados en los puestos aparecerán aquí en vivo."}
              </p>
              <div className={styles.emptyActions}>
                {hayBusqueda ? (
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => {
                      setBusqueda("");
                      searchInputRef.current?.focus();
                    }}
                  >
                    Limpiar búsqueda
                  </button>
                ) : (
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => {
                      setFiltro("todos");
                      setFiltroTipo("todos");
                    }}
                  >
                    Ver todos ({totalInvitados})
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className={styles.listGroup}>
              {hayBusqueda &&
                listaPrincipal.length > 0 &&
                listaIngresaronBusqueda.length > 0 && (
                  <p className={styles.listSectionHeading}>
                    Pendientes ({listaPrincipal.length})
                  </p>
                )}

              {listaPrincipal.length > 0 && (
                <ul className={styles.list}>
                  {listaPrincipal.map(renderGuestRow)}
                </ul>
              )}

              {hayBusqueda && listaIngresaronBusqueda.length > 0 && (
                <>
                  <p className={styles.listSectionHeading}>
                    Ya ingresaron ({listaIngresaronBusqueda.length})
                  </p>
                  <ul className={styles.list}>
                    {listaIngresaronBusqueda.map(renderGuestRow)}
                  </ul>
                </>
              )}
            </div>
          )}

          <footer className={styles.footer} role="status" aria-live="polite">
            <span>{footerStatusText}</span>
            <span className={styles.footerSep} aria-hidden>
              ·
            </span>
            <span>Solo lectura</span>
          </footer>
        </div>
      </main>
    </div>
  );
}
