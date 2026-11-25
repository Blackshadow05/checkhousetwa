"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  CalendarCheck2,
  CalendarPlus,
  Car,
  Check,
  Clock,
  Download,
  IdCard,
  LoaderCircle,
  MapPin,
  RefreshCw,
  Search,
  SlidersHorizontal,
  TriangleAlert,
  UserPlus,
  X,
} from "lucide-react";
import {
  agregarInvitadoAlEvento,
  editarInvitadoEvento,
  fetchCanalEventos,
  fetchEventosResumen,
  fetchInvitadosEvento,
  toggleIngresoInvitado,
} from "@/app/actions/eventos";
import { EventosExportSheet } from "@/components/screens/eventos-export-sheet";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import {
  claveEvento,
  coincideBusquedaInvitado,
  fechaIngresoActualCR,
  formatoHoraIngreso,
  horaIngresoActualCR,
  INGRESO_POR_OPCIONES,
  invitadoAsistio,
  normalizarIngresoPor,
  ordenarInvitados,
  type EventoResumen,
  type IngresoPorOpcion,
} from "@/lib/eventos-invitados";
import { fechaTexto } from "@/lib/fechas";
import { idbGet, idbPut, IDB_STORES } from "@/lib/idb/database";
import { getBrowserSupabase } from "@/lib/supabase/browser";
import { useOnline } from "@/lib/use-online";
import type { EventoInvitadoRow } from "@/types/database";
import type { RealtimeChannel } from "@supabase/supabase-js";
import styles from "./eventos-screen.module.css";

const CONFIG_EVENT = "casitas:eventos-config-change";
const RESUMEN_SNAPSHOT_ID = "eventos-resumen-v1";
const REALTIME_DEBOUNCE_MS = 220;
const REALTIME_RETRY_MS = 20_000;

type SavedConfig = {
  nombreEvento: string;
  fechaEvento: string;
  ingresoPor: IngresoPorOpcion | "";
};

type FiltroEstado = "todos" | "pendientes" | "ingresaron";

const EMPTY_CONFIG: SavedConfig = {
  nombreEvento: "",
  fechaEvento: "",
  ingresoPor: "",
};

const configCache = new Map<string, { raw: string | null; value: SavedConfig }>();

function storageKeyForUser(userId: number) {
  return `casitas:eventos-config-v2:u:${userId}`;
}

function readSavedConfig(userId: number): SavedConfig {
  if (typeof window === "undefined") return EMPTY_CONFIG;
  const key = storageKeyForUser(userId);
  try {
    const raw = window.localStorage.getItem(key);
    const cached = configCache.get(key);
    if (cached && cached.raw === raw) return cached.value;
    if (!raw) {
      configCache.set(key, { raw: null, value: EMPTY_CONFIG });
      return EMPTY_CONFIG;
    }
    const parsed = JSON.parse(raw) as Partial<SavedConfig>;
    const value: SavedConfig = {
      nombreEvento: typeof parsed.nombreEvento === "string" ? parsed.nombreEvento : "",
      fechaEvento: typeof parsed.fechaEvento === "string" ? parsed.fechaEvento : "",
      ingresoPor: normalizarIngresoPor(parsed.ingresoPor) ?? "",
    };
    configCache.set(key, { raw, value });
    return value;
  } catch {
    return EMPTY_CONFIG;
  }
}

function writeSavedConfig(userId: number, config: SavedConfig) {
  const key = storageKeyForUser(userId);
  try {
    const raw = JSON.stringify(config);
    window.localStorage.setItem(key, raw);
    configCache.set(key, { raw, value: config });
    window.dispatchEvent(new Event(CONFIG_EVENT));
  } catch {
    // Ignore storage quota errors in private browsing.
  }
}

function subscribeConfig(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(CONFIG_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(CONFIG_EVENT, callback);
  };
}

function invitadosSnapshotId(clave: string) {
  return `eventos-invitados-v1:${clave}`;
}

function SelectorEventoForm({
  eventos,
  loadingEventos,
  selectedEventoClave,
  onSelectEvento,
  selectedIngreso,
  onSelectIngreso,
  confirmLabel,
  onConfirm,
  onOpenAgregarEvento,
}: {
  eventos: EventoResumen[];
  loadingEventos: boolean;
  selectedEventoClave: string;
  onSelectEvento: (clave: string) => void;
  selectedIngreso: IngresoPorOpcion | "";
  onSelectIngreso: (valor: IngresoPorOpcion) => void;
  confirmLabel: string;
  onConfirm: () => void;
  onOpenAgregarEvento?: () => void;
}) {
  return (
    <div className={styles.setupStack}>
      <div className={styles.setupCard}>
        <div className={styles.setupHeader}>
          <h2>Elige el evento</h2>
          <span className={styles.setupStep}>1</span>
        </div>
        {loadingEventos && !eventos.length ? (
          <div className={styles.skeletonList}>
            <div className={styles.skeletonItem} />
            <div className={styles.skeletonItem} />
          </div>
        ) : eventos.length === 0 ? (
          <div
            className={styles.emptyCard}
            style={{ marginTop: 0, border: "none", padding: "12px 4px" }}
          >
            <p>Todavía no hay eventos cargados.</p>
            {onOpenAgregarEvento && (
              <button
                type="button"
                className={styles.primaryBtn}
                onClick={onOpenAgregarEvento}
              >
                <CalendarPlus size={18} aria-hidden />
                Agregar primer evento
              </button>
            )}
          </div>
        ) : (
          <div
            className={styles.eventChoices}
            role="radiogroup"
            aria-label="Eventos disponibles"
          >
            {eventos.map((ev) => {
              const selected = selectedEventoClave === ev.clave;
              return (
                <button
                  key={ev.clave}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={styles.eventOption}
                  data-selected={selected ? "true" : undefined}
                  onClick={() => onSelectEvento(ev.clave)}
                >
                  <span className={styles.eventOptionBody}>
                    <strong>{ev.nombre_evento}</strong>
                    <span>
                      {fechaTexto(ev.fecha_evento)} · {ev.asistieron}/{ev.total} ingresaron
                    </span>
                  </span>
                  <span className={styles.optionCheck} aria-hidden>
                    {selected && <Check size={14} strokeWidth={3} />}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className={styles.setupCard}>
        <div className={styles.setupHeader}>
          <h2>¿Por dónde ingresan?</h2>
          <span className={styles.setupStep}>2</span>
        </div>
        <div
          className={styles.gateGrid}
          role="radiogroup"
          aria-label="Puesto de ingreso"
        >
          {INGRESO_POR_OPCIONES.map((opcion) => {
            const selected = selectedIngreso === opcion;
            return (
              <button
                key={opcion}
                type="button"
                role="radio"
                aria-checked={selected}
                className={styles.gateChip}
                data-selected={selected ? "true" : undefined}
                onClick={() => onSelectIngreso(opcion)}
              >
                <MapPin size={15} aria-hidden />
                {opcion}
              </button>
            );
          })}
        </div>
      </div>

      <button
        type="button"
        className={styles.primaryBtn}
        disabled={!selectedEventoClave || !selectedIngreso}
        onClick={onConfirm}
      >
        <Check size={19} aria-hidden />
        {confirmLabel}
      </button>
    </div>
  );
}

export function EventosScreen({
  userId,
  active,
  onOpenAgregarEvento,
}: {
  userId: number;
  active: boolean;
  onOpenAgregarEvento?: () => void;
}) {
  const online = useOnline();
  const getUserConfig = useCallback(() => readSavedConfig(userId), [userId]);
  const config = useSyncExternalStore(
    subscribeConfig,
    getUserConfig,
    () => EMPTY_CONFIG,
  );
  const [eventos, setEventos] = useState<EventoResumen[]>([]);
  const [loadingEventos, setLoadingEventos] = useState(false);
  const [invitados, setInvitados] = useState<EventoInvitadoRow[]>([]);
  const [loadingInvitados, setLoadingInvitados] = useState(false);
  const [cached, setCached] = useState(true);
  const [error, setError] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [filtro, setFiltro] = useState<FiltroEstado>("todos");
  const [pendingIds, setPendingIds] = useState<Set<string>>(() => new Set());
  const [realtimeLive, setRealtimeLive] = useState(false);

  // Setup / Change sheet drafts
  const [selectorAbierto, setSelectorAbierto] = useState(false);
  const [draftEventoClave, setDraftEventoClave] = useState("");
  const [draftIngreso, setDraftIngreso] = useState<IngresoPorOpcion | "">("");

  // Guest detail / edit sheet
  const [editando, setEditando] = useState<EventoInvitadoRow | null>(null);
  const [editNombre, setEditNombre] = useState("");
  const [editIdInvitado, setEditIdInvitado] = useState("");
  const [editPlaca, setEditPlaca] = useState("");
  const [editIngresoPor, setEditIngresoPor] = useState<IngresoPorOpcion | "">("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState("");

  // Walk-in guest sheet
  const [nuevoAbierto, setNuevoAbierto] = useState(false);
  const [nuevoNombre, setNuevoNombre] = useState("");
  const [nuevoId, setNuevoId] = useState("");
  const [nuevoPlaca, setNuevoPlaca] = useState("");
  const [nuevoMarcar, setNuevoMarcar] = useState(true);
  const [savingNuevo, setSavingNuevo] = useState(false);
  const [nuevoError, setNuevoError] = useState("");

  // Confirmation before unchecking an already checked-in guest
  const [confirmarDesmarcar, setConfirmarDesmarcar] =
    useState<EventoInvitadoRow | null>(null);

  // Export CSV / Google Sheets sheet
  const [exportarAbierto, setExportarAbierto] = useState(false);

  const fetchingEventos = useRef(false);
  const fetchingInvitados = useRef(false);
  const queuedInvitadosRefresh = useRef(false);
  const pendingIdsRef = useRef<Set<string>>(new Set());
  const configRef = useRef(config);
  const selectorAbiertoRef = useRef(selectorAbierto);

  useEffect(() => {
    pendingIdsRef.current = pendingIds;
  }, [pendingIds]);

  useEffect(() => {
    configRef.current = config;
  }, [config]);

  useEffect(() => {
    selectorAbiertoRef.current = selectorAbierto;
  }, [selectorAbierto]);

  const eventoSeleccionadoClave =
    config.nombreEvento && config.fechaEvento
      ? claveEvento(config.nombreEvento, config.fechaEvento)
      : "";
  const configurado = Boolean(eventoSeleccionadoClave && config.ingresoPor);

  const cargarEventos = useCallback(async (silent = false) => {
    if (fetchingEventos.current || !navigator.onLine) return;
    fetchingEventos.current = true;
    if (!silent) setLoadingEventos(true);
    try {
      const result = await fetchEventosResumen();
      if (result.error) {
        if (!silent) setError(result.error);
      } else {
        setEventos(result.eventos);
        if (!silent) setError("");
        void idbPut(IDB_STORES.snapshots, {
          id: RESUMEN_SNAPSHOT_ID,
          eventos: result.eventos,
          updatedAt: new Date().toISOString(),
        }).catch(() => {});
      }
    } catch {
      if (!silent) setError("No se pudieron cargar los eventos.");
    } finally {
      if (!silent) setLoadingEventos(false);
      fetchingEventos.current = false;
    }
  }, []);

  const cargarInvitados = useCallback(
    async (nombreEvento: string, fechaEvento: string, silent = false) => {
      if (!nombreEvento || !fechaEvento || !navigator.onLine) return;
      if (fetchingInvitados.current) {
        queuedInvitadosRefresh.current = true;
        return;
      }
      fetchingInvitados.current = true;
      if (!silent) setLoadingInvitados(true);
      let targetNombre = nombreEvento;
      let targetFecha = fechaEvento;
      let modoSilencioso = silent;
      try {
        while (targetNombre && targetFecha && navigator.onLine) {
          queuedInvitadosRefresh.current = false;
          const clave = claveEvento(targetNombre, targetFecha);
          const result = await fetchInvitadosEvento(targetNombre, targetFecha);
          if (result.error) {
            if (!modoSilencioso) setError(result.error);
          } else {
            const currentKey =
              configRef.current.nombreEvento && configRef.current.fechaEvento
                ? claveEvento(
                    configRef.current.nombreEvento,
                    configRef.current.fechaEvento,
                  )
                : "";
            if (currentKey === clave) {
              setInvitados((prev) => {
                const pendientes = pendingIdsRef.current;
                if (!pendientes.size) return result.invitados;
                const prevById = new Map(prev.map((row) => [row.id, row]));
                return result.invitados.map((row) =>
                  pendientes.has(row.id) ? (prevById.get(row.id) ?? row) : row,
                );
              });
              setCached(false);
              if (!modoSilencioso) setError("");
            }
            void idbPut(IDB_STORES.snapshots, {
              id: invitadosSnapshotId(clave),
              invitados: result.invitados,
              updatedAt: new Date().toISOString(),
            }).catch(() => {});
          }
          if (!queuedInvitadosRefresh.current) break;
          targetNombre = configRef.current.nombreEvento;
          targetFecha = configRef.current.fechaEvento;
          modoSilencioso = true;
        }
      } catch {
        if (!modoSilencioso) {
          setError(
            "No se pudo actualizar la lista. Conservamos los últimos datos guardados.",
          );
        }
      } finally {
        if (!silent) setLoadingInvitados(false);
        fetchingInvitados.current = false;
      }
    },
    [],
  );

  // Hydrate cached events summary from IndexedDB
  useEffect(() => {
    let live = true;
    void idbGet<{ eventos?: EventoResumen[] }>(
      IDB_STORES.snapshots,
      RESUMEN_SNAPSHOT_ID,
    )
      .then((snap) => {
        if (live && Array.isArray(snap?.eventos) && snap.eventos.length) {
          setEventos((prev) => (prev.length ? prev : snap.eventos!));
        }
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  // Hydrate cached guests for selected event from IndexedDB
  useEffect(() => {
    if (!eventoSeleccionadoClave) return;
    let live = true;
    void idbGet<{ invitados?: EventoInvitadoRow[] }>(
      IDB_STORES.snapshots,
      invitadosSnapshotId(eventoSeleccionadoClave),
    )
      .then((snap) => {
        if (live && Array.isArray(snap?.invitados)) {
          setInvitados(snap.invitados);
          setCached(true);
        }
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [eventoSeleccionadoClave]);

  // Fetch on tab activation or reconnect
  useEffect(() => {
    if (!active || !online) return;
    const timer = window.setTimeout(() => {
      void cargarEventos();
      if (config.nombreEvento && config.fechaEvento) {
        void cargarInvitados(config.nombreEvento, config.fechaEvento);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [
    active,
    online,
    config.nombreEvento,
    config.fechaEvento,
    cargarEventos,
    cargarInvitados,
  ]);

  // Listen to newly uploaded or deleted events from "Agregar evento"
  useEffect(() => {
    const onUpdated = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          clave?: string;
          nombre_evento?: string;
          fecha_evento?: string;
          eliminado?: boolean;
        }>
      ).detail;
      if (detail?.eliminado && detail.nombre_evento && detail.fecha_evento) {
        const current = readSavedConfig(userId);
        if (
          current.nombreEvento === detail.nombre_evento &&
          current.fechaEvento === detail.fecha_evento
        ) {
          writeSavedConfig(userId, {
            ...current,
            nombreEvento: "",
            fechaEvento: "",
          });
          setInvitados([]);
          setBusqueda("");
          setFiltro("todos");
        }
        if (navigator.onLine) void cargarEventos();
        return;
      }
      if (detail?.nombre_evento && detail?.fecha_evento) {
        const current = readSavedConfig(userId);
        writeSavedConfig(userId, {
          ...current,
          nombreEvento: detail.nombre_evento,
          fechaEvento: detail.fecha_evento,
        });
        setBusqueda("");
        setFiltro("todos");
      }
      if (navigator.onLine) {
        void cargarEventos();
        if (detail?.nombre_evento && detail?.fecha_evento) {
          void cargarInvitados(detail.nombre_evento, detail.fecha_evento);
        }
      }
    };
    window.addEventListener("casitas:eventos-actualizados", onUpdated);
    return () =>
      window.removeEventListener("casitas:eventos-actualizados", onUpdated);
  }, [userId, cargarEventos, cargarInvitados]);

  // Realtime private broadcast subscription for live check-in sync across users
  useEffect(() => {
    if (!active || !online) return;
    let cancelled = false;
    let channel: RealtimeChannel | null = null;
    let supabase: Awaited<ReturnType<typeof getBrowserSupabase>> | null = null;
    let changeTimer: number | undefined;
    let retryTimer: number | undefined;
    let missedEvents = false;

    const refreshFromRealtime = () => {
      const current = configRef.current;
      if (current.nombreEvento && current.fechaEvento) {
        void cargarInvitados(current.nombreEvento, current.fechaEvento, true);
      }
      if (
        !current.nombreEvento ||
        !current.fechaEvento ||
        !current.ingresoPor ||
        selectorAbiertoRef.current
      ) {
        void cargarEventos(true);
      }
    };

    const onChange = () => {
      window.clearTimeout(changeTimer);
      changeTimer = window.setTimeout(refreshFromRealtime, REALTIME_DEBOUNCE_MS);
    };

    const onVisible = () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        refreshFromRealtime();
      }
    };

    const connect = async () => {
      try {
        const [client, topic] = await Promise.all([
          getBrowserSupabase(),
          fetchCanalEventos(),
        ]);
        if (cancelled) return;
        if (!topic) {
          setRealtimeLive(false);
          retryTimer = window.setTimeout(() => void connect(), REALTIME_RETRY_MS);
          return;
        }
        supabase = client;
        channel = client
          .channel(topic, { config: { private: true } })
          .on("broadcast", { event: "cambio" }, onChange)
          .subscribe((status) => {
            if (cancelled) return;
            if (status === "SUBSCRIBED") {
              setRealtimeLive(true);
              if (missedEvents) {
                missedEvents = false;
                onChange();
              }
              return;
            }
            setRealtimeLive(false);
            missedEvents = true;
          });
      } catch {
        if (!cancelled) {
          setRealtimeLive(false);
          retryTimer = window.setTimeout(() => void connect(), REALTIME_RETRY_MS);
        }
      }
    };

    void connect();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      setRealtimeLive(false);
      window.clearTimeout(changeTimer);
      window.clearTimeout(retryTimer);
      document.removeEventListener("visibilitychange", onVisible);
      if (channel && supabase) void supabase.removeChannel(channel);
    };
  }, [active, online, cargarEventos, cargarInvitados]);

  const effectiveDraftEventoClave =
    draftEventoClave || eventoSeleccionadoClave || eventos[0]?.clave || "";
  const effectiveDraftIngreso: IngresoPorOpcion | "" =
    draftIngreso || config.ingresoPor;

  const abrirSelector = () => {
    setDraftEventoClave(eventoSeleccionadoClave || eventos[0]?.clave || "");
    setDraftIngreso(config.ingresoPor);
    setSelectorAbierto(true);
    if (online) void cargarEventos();
  };

  const aplicarSeleccion = () => {
    const eventoClave = effectiveDraftEventoClave;
    const ingresoLimpio = effectiveDraftIngreso;
    const elegido = eventos.find((item) => item.clave === eventoClave);
    const nombreEvento = elegido?.nombre_evento ?? config.nombreEvento;
    const fechaEvento = elegido?.fecha_evento ?? config.fechaEvento;
    if (!nombreEvento || !fechaEvento || !ingresoLimpio) return;

    const cambioEvento =
      nombreEvento !== config.nombreEvento || fechaEvento !== config.fechaEvento;

    writeSavedConfig(userId, {
      nombreEvento,
      fechaEvento,
      ingresoPor: ingresoLimpio,
    });
    if (cambioEvento) {
      setBusqueda("");
      setFiltro("todos");
      setInvitados([]);
    }
    setSelectorAbierto(false);
    if (online) void cargarInvitados(nombreEvento, fechaEvento);
  };

  const handleToggleIngreso = async (
    invitado: EventoInvitadoRow,
    confirmado = false,
  ) => {
    if (pendingIds.has(invitado.id) || !config.ingresoPor) return;
    if (!navigator.onLine) {
      setError("Sin conexión. Conéctate para registrar el ingreso.");
      return;
    }
    const yaAsistio = invitadoAsistio(invitado);
    if (yaAsistio && !confirmado) {
      setConfirmarDesmarcar(invitado);
      return;
    }
    const nuevoEstado = !yaAsistio;
    const previo = invitado;

    const optimista: EventoInvitadoRow = nuevoEstado
      ? {
          ...invitado,
          fecha_ingreso: fechaIngresoActualCR(),
          hora_ingreso: horaIngresoActualCR(),
          ingreso_por: config.ingresoPor,
        }
      : {
          ...invitado,
          fecha_ingreso: null,
          hora_ingreso: null,
          ingreso_por: null,
        };

    setError("");
    setPendingIds((prev) => new Set(prev).add(invitado.id));
    setInvitados((prev) =>
      prev.map((row) => (row.id === invitado.id ? optimista : row)),
    );

    try {
      const result = await toggleIngresoInvitado({
        id: invitado.id,
        asistio: nuevoEstado,
        ingreso_por: config.ingresoPor,
      });
      if (result.error !== null) {
        setInvitados((prev) =>
          prev.map((row) => (row.id === invitado.id ? previo : row)),
        );
        setError(result.error);
        return;
      }
      setInvitados((prev) => {
        const updated = prev.map((row) =>
          row.id === invitado.id ? result.invitado : row,
        );
        if (eventoSeleccionadoClave) {
          void idbPut(IDB_STORES.snapshots, {
            id: invitadosSnapshotId(eventoSeleccionadoClave),
            invitados: updated,
            updatedAt: new Date().toISOString(),
          }).catch(() => {});
        }
        return updated;
      });
    } catch {
      setInvitados((prev) =>
        prev.map((row) => (row.id === invitado.id ? previo : row)),
      );
      setError("No se pudo confirmar el cambio. Revisa tu conexión.");
    } finally {
      setPendingIds((prev) => {
        const next = new Set(prev);
        next.delete(invitado.id);
        return next;
      });
    }
  };

  const abrirEdicion = (invitado: EventoInvitadoRow) => {
    setEditando(invitado);
    setEditNombre(invitado.nombre_invitado);
    setEditIdInvitado(invitado.id_invitado ?? "");
    setEditPlaca(invitado.placa ?? "");
    setEditIngresoPor(
      normalizarIngresoPor(invitado.ingreso_por) ?? config.ingresoPor,
    );
    setEditError("");
  };

  const guardarEdicion = async (marcarIngreso?: boolean) => {
    if (!editando || savingEdit) return;
    if (!navigator.onLine) {
      setEditError("Sin conexión. Conéctate para guardar los cambios.");
      return;
    }
    setSavingEdit(true);
    setEditError("");
    try {
      const puestoActivo = editIngresoPor || config.ingresoPor;
      let actualizado: EventoInvitadoRow = editando;
      const editResult = await editarInvitadoEvento({
        id: editando.id,
        nombre_invitado: editNombre,
        id_invitado: editIdInvitado,
        placa: editPlaca,
        ingreso_por:
          invitadoAsistio(editando) && puestoActivo ? puestoActivo : undefined,
      });
      if (editResult.error !== null) {
        setEditError(editResult.error);
        return;
      }
      actualizado = editResult.invitado;

      if (marcarIngreso !== undefined) {
        const toggleResult = await toggleIngresoInvitado({
          id: editando.id,
          asistio: marcarIngreso,
          ingreso_por: puestoActivo,
          placa: editPlaca,
        });
        if (toggleResult.error !== null) {
          setEditError(toggleResult.error);
          return;
        }
        actualizado = toggleResult.invitado;
      }

      setInvitados((prev) => {
        const updated = ordenarInvitados(
          prev.map((row) => (row.id === actualizado.id ? actualizado : row)),
        );
        if (eventoSeleccionadoClave) {
          void idbPut(IDB_STORES.snapshots, {
            id: invitadosSnapshotId(eventoSeleccionadoClave),
            invitados: updated,
            updatedAt: new Date().toISOString(),
          }).catch(() => {});
        }
        return updated;
      });
      setEditando(null);
    } catch {
      setEditError("No se pudieron guardar los cambios.");
    } finally {
      setSavingEdit(false);
    }
  };

  const guardarNuevoInvitado = async () => {
    if (savingNuevo || !config.nombreEvento || !config.fechaEvento) return;
    if (!navigator.onLine) {
      setNuevoError("Sin conexión. Conéctate para agregar el invitado.");
      return;
    }
    setSavingNuevo(true);
    setNuevoError("");
    try {
      const result = await agregarInvitadoAlEvento({
        nombre_evento: config.nombreEvento,
        fecha_evento: config.fechaEvento,
        nombre_invitado: nuevoNombre,
        id_invitado: nuevoId,
        placa: nuevoPlaca,
        marcar_ingreso: nuevoMarcar,
        ingreso_por: config.ingresoPor,
      });
      if (result.error !== null) {
        setNuevoError(result.error);
        return;
      }
      setInvitados((prev) => {
        const updated = ordenarInvitados([...prev, result.invitado]);
        if (eventoSeleccionadoClave) {
          void idbPut(IDB_STORES.snapshots, {
            id: invitadosSnapshotId(eventoSeleccionadoClave),
            invitados: updated,
            updatedAt: new Date().toISOString(),
          }).catch(() => {});
        }
        return updated;
      });
      setNuevoAbierto(false);
      setNuevoNombre("");
      setNuevoId("");
      setNuevoPlaca("");
      setNuevoMarcar(true);
    } catch {
      setNuevoError("No se pudo agregar el invitado.");
    } finally {
      setSavingNuevo(false);
    }
  };

  const invitadosActivos = useMemo(
    () => (eventoSeleccionadoClave ? invitados : []),
    [eventoSeleccionadoClave, invitados],
  );

  const totalInvitados = invitadosActivos.length;
  const asistieronCount = useMemo(
    () => invitadosActivos.filter((item) => invitadoAsistio(item)).length,
    [invitadosActivos],
  );
  const pendientesCount = totalInvitados - asistieronCount;
  const progreso = totalInvitados
    ? Math.round((asistieronCount / totalInvitados) * 100)
    : 0;

  const filtrados = useMemo(() => {
    return invitadosActivos.filter((item) => {
      if (filtro === "pendientes" && invitadoAsistio(item)) return false;
      if (filtro === "ingresaron" && !invitadoAsistio(item)) return false;
      return coincideBusquedaInvitado(item, busqueda);
    });
  }, [invitadosActivos, filtro, busqueda]);

  const numeroOriginalPorId = useMemo(() => {
    const map = new Map<string, number>();
    invitadosActivos.forEach((item, index) => map.set(item.id, index + 1));
    return map;
  }, [invitadosActivos]);

  return (
    <section className={styles.screen} aria-label="Eventos">
      <div className={styles.topBar}>
        <div className={styles.heading}>
          <p className={styles.eyebrow}>CONTROL DE INGRESO</p>
          <h1>{configurado ? config.nombreEvento : "Eventos"}</h1>
        </div>
        <div className={styles.topActions}>
          {configurado && (
            <>
              <button
                type="button"
                className={styles.iconBtn}
                aria-label="Exportar lista de invitados"
                disabled={totalInvitados === 0}
                onClick={() => setExportarAbierto(true)}
              >
                <Download size={19} aria-hidden />
              </button>
              <button
                type="button"
                className={styles.iconBtn}
                aria-label="Agregar invitado al evento"
                onClick={() => {
                  setNuevoNombre("");
                  setNuevoId("");
                  setNuevoPlaca("");
                  setNuevoMarcar(true);
                  setNuevoError("");
                  setNuevoAbierto(true);
                }}
              >
                <UserPlus size={19} aria-hidden />
              </button>
            </>
          )}
          <button
            type="button"
            className={styles.iconBtn}
            aria-label="Actualizar eventos e invitados"
            disabled={!online || loadingEventos || loadingInvitados}
            onClick={() => {
              void cargarEventos();
              if (config.nombreEvento && config.fechaEvento) {
                void cargarInvitados(config.nombreEvento, config.fechaEvento);
              }
            }}
          >
            <RefreshCw
              size={19}
              className={
                loadingEventos || loadingInvitados ? styles.spin : undefined
              }
              aria-hidden
            />
          </button>
        </div>
      </div>

      {error && (
        <p className={styles.errorBanner} role="alert">
          <TriangleAlert size={17} aria-hidden />
          <span>{error}</span>
        </p>
      )}

      {!configurado ? (
        <SelectorEventoForm
          eventos={eventos}
          loadingEventos={loadingEventos}
          selectedEventoClave={effectiveDraftEventoClave}
          onSelectEvento={setDraftEventoClave}
          selectedIngreso={effectiveDraftIngreso}
          onSelectIngreso={setDraftIngreso}
          confirmLabel="Guardar y ver invitados"
          onConfirm={aplicarSeleccion}
          onOpenAgregarEvento={onOpenAgregarEvento}
        />
      ) : (
        <>
          <div className={styles.contextBanner}>
            <div className={styles.contextMeta}>
              <span>{fechaTexto(config.fechaEvento)}</span>
              <span className={styles.gateBadge}>
                <MapPin size={13} aria-hidden />
                {config.ingresoPor}
              </span>
            </div>
            <button
              type="button"
              className={styles.changeBtn}
              onClick={abrirSelector}
            >
              <SlidersHorizontal size={14} aria-hidden />
              Cambiar
            </button>
          </div>

          <div className={styles.statsCard}>
            <div className={styles.statsRow}>
              <span className={styles.statsPrimary}>
                Asistieron: <strong>{asistieronCount}</strong> de {totalInvitados}
              </span>
              <span className={styles.statsSecondary}>
                {busqueda.trim() || filtro !== "todos"
                  ? `Coincidencias: ${filtrados.length} de ${totalInvitados}`
                  : `${progreso}%`}
              </span>
            </div>
            <div
              className={styles.progressTrack}
              role="progressbar"
              aria-valuenow={progreso}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Progreso de asistencia"
            >
              <div
                className={styles.progressFill}
                style={{ width: `${progreso}%` }}
              />
            </div>
          </div>

          <div className={styles.searchSticky}>
            <div className={styles.searchBox}>
              <Search size={18} aria-hidden />
              <input
                type="search"
                inputMode="search"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                placeholder="Buscar nombre, apellido, cédula o placa…"
                aria-label="Buscar invitado sin importar tildes"
                value={busqueda}
                onChange={(event) => setBusqueda(event.target.value)}
              />
              {busqueda && (
                <button
                  type="button"
                  className={styles.clearSearch}
                  aria-label="Limpiar búsqueda"
                  onClick={() => setBusqueda("")}
                >
                  <X size={18} aria-hidden />
                </button>
              )}
            </div>

            <div
              className={styles.filterRow}
              role="group"
              aria-label="Filtrar invitados"
            >
              <button
                type="button"
                className={styles.filterChip}
                aria-pressed={filtro === "todos"}
                onClick={() => setFiltro("todos")}
              >
                Todos ({totalInvitados})
              </button>
              <button
                type="button"
                className={styles.filterChip}
                aria-pressed={filtro === "pendientes"}
                onClick={() => setFiltro("pendientes")}
              >
                Pendientes ({pendientesCount})
              </button>
              <button
                type="button"
                className={styles.filterChip}
                aria-pressed={filtro === "ingresaron"}
                onClick={() => setFiltro("ingresaron")}
              >
                Ingresaron ({asistieronCount})
              </button>
            </div>
          </div>

          <p className={styles.statusLine} role="status">
            {online && realtimeLive && <span className={styles.liveDot} aria-hidden />}
            {loadingInvitados && !invitadosActivos.length
              ? "Cargando invitados…"
              : !online
                ? "Sin conexión · Mostrando últimos datos guardados"
                : cached
                  ? "Últimos datos guardados"
                  : realtimeLive
                    ? "En vivo · Actualización automática"
                    : "Lista actualizada"}
          </p>

          {loadingInvitados && !invitadosActivos.length ? (
            <div
              className={styles.skeletonList}
              aria-label="Cargando lista de invitados"
            >
              <div className={styles.skeletonItem} />
              <div className={styles.skeletonItem} />
              <div className={styles.skeletonItem} />
              <div className={styles.skeletonItem} />
            </div>
          ) : filtrados.length === 0 ? (
            <div className={styles.emptyCard}>
              <span className={styles.emptyIcon} aria-hidden>
                <CalendarCheck2 size={28} />
              </span>
              <h2>
                {totalInvitados === 0
                  ? "Este evento no tiene invitados"
                  : "Sin coincidencias"}
              </h2>
              <p>
                {totalInvitados === 0
                  ? "Cambia de evento o agrega invitados desde Otros → Agregar evento."
                  : "Prueba con otro nombre o apellido, o cambia el filtro activo."}
              </p>
              {busqueda && (
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => {
                    setBusqueda("");
                    setFiltro("todos");
                  }}
                >
                  Limpiar búsqueda
                </button>
              )}
            </div>
          ) : (
            <ul className={styles.guestList}>
              {filtrados.map((invitado) => {
                const asistio = invitadoAsistio(invitado);
                const busy = pendingIds.has(invitado.id);
                const num = numeroOriginalPorId.get(invitado.id) ?? 0;
                const horaLabel = formatoHoraIngreso(invitado.hora_ingreso);

                return (
                  <li
                    key={invitado.id}
                    className={styles.guestCard}
                    data-checked={asistio ? "true" : undefined}
                  >
                    <button
                      type="button"
                      className={styles.guestMain}
                      onClick={() => abrirEdicion(invitado)}
                    >
                      <span className={styles.guestNameRow}>
                        <span className={styles.guestNum}>{num}</span>
                        <span className={styles.guestName}>
                          {invitado.nombre_invitado}
                        </span>
                      </span>
                      {(asistio || invitado.id_invitado || invitado.placa) && (
                        <span className={styles.guestMeta}>
                          {asistio && horaLabel && (
                            <span className={styles.timePill}>
                              <Clock size={12} aria-hidden />
                              {horaLabel}
                            </span>
                          )}
                          {asistio && invitado.ingreso_por && (
                            <span className={styles.metaTag}>
                              <MapPin size={11} aria-hidden />
                              {invitado.ingreso_por}
                            </span>
                          )}
                          {invitado.placa && (
                            <span className={styles.metaTag}>
                              <Car size={11} aria-hidden />
                              {invitado.placa}
                            </span>
                          )}
                          {invitado.id_invitado && (
                            <span className={styles.metaTag}>
                              <IdCard size={11} aria-hidden />
                              {invitado.id_invitado}
                            </span>
                          )}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={asistio}
                      aria-label={
                        asistio
                          ? `Quitar ingreso de ${invitado.nombre_invitado}`
                          : `Registrar ingreso de ${invitado.nombre_invitado}`
                      }
                      className={styles.checkToggle}
                      data-checked={asistio ? "true" : undefined}
                      disabled={busy}
                      onClick={() => void handleToggleIngreso(invitado)}
                    >
                      {busy ? (
                        <LoaderCircle
                          size={20}
                          className={styles.spin}
                          aria-hidden
                        />
                      ) : (
                        <Check size={24} strokeWidth={3} aria-hidden />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {/* Sheet to switch Event / Entry Gate */}
      <BottomSheet
        open={selectorAbierto}
        onClose={() => setSelectorAbierto(false)}
        title="Evento y puesto"
        swipeToClose
      >
        <SelectorEventoForm
          eventos={eventos}
          loadingEventos={loadingEventos}
          selectedEventoClave={effectiveDraftEventoClave}
          onSelectEvento={setDraftEventoClave}
          selectedIngreso={effectiveDraftIngreso}
          onSelectIngreso={setDraftIngreso}
          confirmLabel="Aplicar selección"
          onConfirm={aplicarSeleccion}
          onOpenAgregarEvento={
            onOpenAgregarEvento
              ? () => {
                  setSelectorAbierto(false);
                  onOpenAgregarEvento();
                }
              : undefined
          }
        />
      </BottomSheet>

      {/* Sheet to view / edit guest details (placa, cédula, puesto, check-in) */}
      <BottomSheet
        open={editando !== null}
        onClose={() => {
          if (!savingEdit) setEditando(null);
        }}
        title="Detalle del invitado"
        swipeToClose
      >
        {editando && (
          <div className={styles.sheetStack}>
            <div
              className={styles.sheetInfoBox}
              data-checked={invitadoAsistio(editando) ? "true" : undefined}
            >
              <strong>
                {invitadoAsistio(editando)
                  ? "Ingreso registrado"
                  : "Pendiente de ingreso"}
              </strong>
              <span>
                {invitadoAsistio(editando)
                  ? `${editando.fecha_ingreso ? fechaTexto(editando.fecha_ingreso) : ""} · ${formatoHoraIngreso(editando.hora_ingreso)}`
                  : `Tu puesto activo: ${config.ingresoPor}`}
              </span>
            </div>

            <label className={styles.sheetField}>
              <span>Placa de vehículo</span>
              <input
                type="text"
                className={styles.textInput}
                placeholder="Ej. ABC-123"
                maxLength={32}
                value={editPlaca}
                disabled={savingEdit}
                onChange={(event) =>
                  setEditPlaca(event.target.value.toUpperCase())
                }
              />
            </label>

            <label className={styles.sheetField}>
              <span>Nombre completo</span>
              <input
                type="text"
                className={styles.textInput}
                maxLength={200}
                value={editNombre}
                disabled={savingEdit}
                onChange={(event) => setEditNombre(event.target.value)}
              />
            </label>

            <label className={styles.sheetField}>
              <span>Cédula (opcional)</span>
              <input
                type="text"
                className={styles.textInput}
                placeholder="Sin cédula"
                maxLength={80}
                value={editIdInvitado}
                disabled={savingEdit}
                onChange={(event) => setEditIdInvitado(event.target.value)}
              />
            </label>

            {invitadoAsistio(editando) && (
              <div className={styles.sheetField}>
                <span>Ingresó por</span>
                <div
                  className={styles.gateGrid}
                  role="radiogroup"
                  aria-label="Puesto por donde ingresó"
                >
                  {INGRESO_POR_OPCIONES.map((opcion) => {
                    const selected = editIngresoPor === opcion;
                    return (
                      <button
                        key={opcion}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        className={styles.gateChip}
                        data-selected={selected ? "true" : undefined}
                        disabled={savingEdit}
                        onClick={() => setEditIngresoPor(opcion)}
                      >
                        <MapPin size={14} aria-hidden />
                        {opcion}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {editError && (
              <p
                className={styles.errorBanner}
                role="alert"
                style={{ marginTop: 0 }}
              >
                <TriangleAlert size={16} aria-hidden />
                <span>{editError}</span>
              </p>
            )}

            <div className={styles.sheetActions}>
              {!invitadoAsistio(editando) ? (
                <button
                  type="button"
                  className={styles.primaryBtn}
                  disabled={savingEdit || !editNombre.trim()}
                  onClick={() => void guardarEdicion(true)}
                >
                  {savingEdit ? (
                    <LoaderCircle
                      size={18}
                      className={styles.spin}
                      aria-hidden
                    />
                  ) : (
                    <Check size={19} aria-hidden />
                  )}
                  Guardar y marcar ingreso
                </button>
              ) : (
                <button
                  type="button"
                  className={styles.primaryBtn}
                  disabled={savingEdit || !editNombre.trim()}
                  onClick={() => void guardarEdicion()}
                >
                  {savingEdit ? (
                    <LoaderCircle
                      size={18}
                      className={styles.spin}
                      aria-hidden
                    />
                  ) : (
                    <Check size={19} aria-hidden />
                  )}
                  Guardar cambios
                </button>
              )}

              {!invitadoAsistio(editando) ? (
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={savingEdit || !editNombre.trim()}
                  onClick={() => void guardarEdicion()}
                >
                  Solo guardar datos
                </button>
              ) : (
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={savingEdit}
                  onClick={() => {
                    const objetivo = editando;
                    setEditando(null);
                    setConfirmarDesmarcar(objetivo);
                  }}
                >
                  Quitar check de ingreso
                </button>
              )}
            </div>
          </div>
        )}
      </BottomSheet>

      {/* Sheet to add a walk-in guest */}
      <BottomSheet
        open={nuevoAbierto}
        onClose={() => {
          if (!savingNuevo) setNuevoAbierto(false);
        }}
        title="Agregar invitado"
        swipeToClose
      >
        <form
          className={styles.sheetStack}
          onSubmit={(event) => {
            event.preventDefault();
            void guardarNuevoInvitado();
          }}
        >
          <label className={styles.sheetField}>
            <span>Nombre completo</span>
            <input
              type="text"
              className={styles.textInput}
              placeholder="Nombre y apellidos"
              maxLength={200}
              value={nuevoNombre}
              disabled={savingNuevo}
              onChange={(event) => setNuevoNombre(event.target.value)}
              required
            />
          </label>

          <label className={styles.sheetField}>
            <span>Cédula (opcional)</span>
            <input
              type="text"
              className={styles.textInput}
              placeholder="Sin cédula"
              maxLength={80}
              value={nuevoId}
              disabled={savingNuevo}
              onChange={(event) => setNuevoId(event.target.value)}
            />
          </label>

          <label className={styles.sheetField}>
            <span>Placa (opcional)</span>
            <input
              type="text"
              className={styles.textInput}
              placeholder="Ej. ABC-123"
              maxLength={32}
              value={nuevoPlaca}
              disabled={savingNuevo}
              onChange={(event) =>
                setNuevoPlaca(event.target.value.toUpperCase())
              }
            />
          </label>

          <label className={styles.sheetCheckbox}>
            <input
              type="checkbox"
              checked={nuevoMarcar}
              disabled={savingNuevo}
              onChange={(event) => setNuevoMarcar(event.target.checked)}
            />
            <span>Marcar ingreso ahora ({config.ingresoPor})</span>
          </label>

          {nuevoError && (
            <p
              className={styles.errorBanner}
              role="alert"
              style={{ marginTop: 0 }}
            >
              <TriangleAlert size={16} aria-hidden />
              <span>{nuevoError}</span>
            </p>
          )}

          <button
            type="submit"
            className={styles.primaryBtn}
            disabled={savingNuevo || !nuevoNombre.trim()}
          >
            {savingNuevo ? (
              <LoaderCircle size={18} className={styles.spin} aria-hidden />
            ) : (
              <UserPlus size={18} aria-hidden />
            )}
            Agregar invitado
          </button>
        </form>
      </BottomSheet>

      {/* Confirmation sheet before unchecking an already checked-in guest */}
      <BottomSheet
        open={confirmarDesmarcar !== null}
        onClose={() => setConfirmarDesmarcar(null)}
        title="Ingreso ya registrado"
        swipeToClose
      >
        {confirmarDesmarcar && (
          <div className={styles.sheetStack}>
            <div className={styles.warningCard} role="alert">
              <div className={styles.warningHead}>
                <TriangleAlert size={18} aria-hidden />
                <span>{confirmarDesmarcar.nombre_invitado}</span>
              </div>
              <p className={styles.warningDetail}>
                Esta entrada ya había sido registrada
                {confirmarDesmarcar.hora_ingreso
                  ? ` a las ${formatoHoraIngreso(confirmarDesmarcar.hora_ingreso)}`
                  : ""}
                {confirmarDesmarcar.ingreso_por
                  ? ` en ${confirmarDesmarcar.ingreso_por}`
                  : ""}
                {confirmarDesmarcar.fecha_ingreso
                  ? ` (${fechaTexto(confirmarDesmarcar.fecha_ingreso)})`
                  : ""}
                .
              </p>
            </div>

            <p className={styles.warningCopy}>
              ¿Deseas quitar este ingreso? Si confirmas, se borrará la hora y el
              puesto registrados para este invitado.
            </p>

            <div className={styles.sheetActions}>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => setConfirmarDesmarcar(null)}
              >
                No, mantener ingreso
              </button>
              <button
                type="button"
                className={styles.dangerBtn}
                onClick={() => {
                  const objetivo = confirmarDesmarcar;
                  setConfirmarDesmarcar(null);
                  void handleToggleIngreso(objetivo, true);
                }}
              >
                Sí, quitar ingreso
              </button>
            </div>
          </div>
        )}
      </BottomSheet>

      <EventosExportSheet
        open={exportarAbierto}
        onClose={() => setExportarAbierto(false)}
        nombreEvento={config.nombreEvento}
        fechaEvento={config.fechaEvento}
        invitados={invitadosActivos}
        alcanceInicial={filtro}
      />
    </section>
  );
}
