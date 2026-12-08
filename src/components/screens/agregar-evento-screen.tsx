"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Briefcase,
  CalendarPlus,
  Camera,
  Check,
  Copy,
  FileText,
  Images,
  LoaderCircle,
  Pencil,
  Plus,
  RefreshCw,
  ScanText,
  Trash2,
  TriangleAlert,
  Upload,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { eliminarEvento, fetchEventosResumen } from "@/app/actions/eventos";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { DateInput } from "@/components/ui/date-input";
import { useAgregarEvento } from "@/hooks/use-agregar-evento";
import {
  formatoHoraIngreso,
  INVITADO_NOTA_MAX,
  TIPO_INVITADO_OPCIONES,
  tipoInvitadoEfectivo,
  type EventoResumen,
  type InvitadoEscaneado,
  type MotivoDuplicado,
  type TipoInvitado,
} from "@/lib/eventos-invitados";
import { fechaTexto } from "@/lib/fechas";
import { idbGet, idbPut, IDB_STORES } from "@/lib/idb/database";
import styles from "./agregar-evento-screen.module.css";

const RESUMEN_SNAPSHOT_ID = "eventos-resumen-v1";

type FiltroRevision = "todos" | "invitados" | "proveedores" | "dudas";

function personaCount(count: number) {
  return `${count} ${count === 1 ? "persona" : "personas"}`;
}

function invitadoCount(count: number) {
  return `${count} ${count === 1 ? "invitado" : "invitados"}`;
}

function proveedorCount(count: number) {
  return `${count} ${count === 1 ? "proveedor" : "proveedores"}`;
}

function paginaCount(count: number) {
  return `${count} ${count === 1 ? "página" : "páginas"}`;
}

function dudaCount(count: number) {
  return `${count} ${count === 1 ? "dato con duda" : "datos con duda"}`;
}

function duplicadoCount(count: number) {
  return `${count} ${count === 1 ? "repetido" : "repetidos"}`;
}

function motivoDuplicadoTexto(motivo: MotivoDuplicado) {
  if (motivo === "nombre_y_id") return "Nombre y cédula repetidos";
  if (motivo === "id") return "Cédula repetida";
  return "Nombre repetido";
}

function TipoEscaneoSelector({
  value,
  disabled,
  onChange,
  labelId,
}: {
  value: TipoInvitado;
  disabled?: boolean;
  onChange: (tipo: TipoInvitado) => void;
  labelId?: string;
}) {
  return (
    <div
      className={styles.tipoSelector}
      role="group"
      aria-labelledby={labelId}
      aria-label={labelId ? undefined : "Tipo de lista a escanear"}
    >
      {TIPO_INVITADO_OPCIONES.map((opcion) => {
        const activo = value === opcion;
        const esProveedor = opcion === "Proveedor";
        const Icon = esProveedor ? Briefcase : Users;
        return (
          <button
            key={opcion}
            type="button"
            className={styles.tipoOption}
            data-tipo={esProveedor ? "proveedor" : "invitado"}
            aria-pressed={activo}
            disabled={disabled}
            onClick={() => onChange(opcion)}
          >
            <Icon size={17} aria-hidden />
            <span>{esProveedor ? "Proveedores" : "Invitados"}</span>
          </button>
        );
      })}
    </div>
  );
}

export function AgregarEventoFeature({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" className="pantalla-feature" onClick={onOpen}>
      <span className="pantalla-feature-icon">
        <CalendarPlus size={27} aria-hidden />
      </span>
      <span>
        <strong>Agregar evento</strong>
        <small>Crear evento y escanear listas de invitados y proveedores</small>
      </span>
      <ArrowRight size={21} aria-hidden />
    </button>
  );
}

export function AgregarEventoScreen({
  visible = true,
  onBack,
  onOpenEventos,
}: {
  visible?: boolean;
  onBack: () => void;
  onOpenEventos?: () => void;
}) {
  const flow = useAgregarEvento();
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const pdfInput = useRef<HTMLInputElement>(null);
  const anexarFoto = useRef(false);
  const [filtroLista, setFiltroLista] = useState<FiltroRevision>("todos");
  const [editandoDudaKey, setEditandoDudaKey] = useState<string | null>(null);
  const [confirmarDescarte, setConfirmarDescarte] = useState(false);
  const [duplicadosSheetManualOpen, setDuplicadosSheetManualOpen] =
    useState(false);
  const [duplicadosSheetDismissedSeq, setDuplicadosSheetDismissedSeq] =
    useState(0);
  const [duplicadosResueltosAviso, setDuplicadosResueltosAviso] = useState("");

  // Existing events management (view, add more, delete)
  const [eventos, setEventos] = useState<EventoResumen[]>([]);
  const [loadingEventos, setLoadingEventos] = useState(false);
  const [eventosError, setEventosError] = useState("");
  const [eventoAEliminar, setEventoAEliminar] = useState<EventoResumen | null>(
    null,
  );
  const [eliminandoEvento, setEliminandoEvento] = useState(false);
  const [eliminarError, setEliminarError] = useState("");
  const [eventoAviso, setEventoAviso] = useState("");
  const fetchingEventos = useRef(false);

  const cargarEventos = useCallback(async (silent = false) => {
    if (fetchingEventos.current || !navigator.onLine) return;
    fetchingEventos.current = true;
    if (!silent) setLoadingEventos(true);
    try {
      const result = await fetchEventosResumen();
      if (result.error) {
        if (!silent) setEventosError(result.error);
      } else {
        setEventos(result.eventos);
        setEventosError("");
        void idbPut(IDB_STORES.snapshots, {
          id: RESUMEN_SNAPSHOT_ID,
          eventos: result.eventos,
          updatedAt: new Date().toISOString(),
        }).catch(() => {});
      }
    } catch {
      if (!silent) setEventosError("No se pudieron cargar los eventos creados.");
    } finally {
      if (!silent) setLoadingEventos(false);
      fetchingEventos.current = false;
    }
  }, []);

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

  useEffect(() => {
    if (!visible || !flow.online) return;
    const timer = window.setTimeout(() => void cargarEventos(), 0);
    return () => window.clearTimeout(timer);
  }, [visible, flow.online, cargarEventos]);

  useEffect(() => {
    const onUpdated = () => {
      if (navigator.onLine) void cargarEventos(true);
    };
    window.addEventListener("casitas:eventos-actualizados", onUpdated);
    return () =>
      window.removeEventListener("casitas:eventos-actualizados", onUpdated);
  }, [cargarEventos]);

  const confirmarEliminacionEvento = async () => {
    if (!eventoAEliminar || eliminandoEvento) return;
    if (!navigator.onLine) {
      setEliminarError("Sin conexión. Conéctate para eliminar este evento.");
      return;
    }
    const objetivo = eventoAEliminar;
    setEliminandoEvento(true);
    setEliminarError("");
    try {
      const result = await eliminarEvento({
        nombre_evento: objetivo.nombre_evento,
        fecha_evento: objetivo.fecha_evento,
      });
      if (result.error !== null) {
        setEliminarError(result.error);
        return;
      }
      setEventos((prev) => {
        const next = prev.filter((item) => item.clave !== objetivo.clave);
        void idbPut(IDB_STORES.snapshots, {
          id: RESUMEN_SNAPSHOT_ID,
          eventos: next,
          updatedAt: new Date().toISOString(),
        }).catch(() => {});
        return next;
      });
      void idbPut(IDB_STORES.snapshots, {
        id: `eventos-invitados-v1:${objetivo.clave}`,
        invitados: [],
        updatedAt: new Date().toISOString(),
      }).catch(() => {});
      setEventoAEliminar(null);
      setEventoAviso(`Evento "${objetivo.nombre_evento}" eliminado.`);
      window.dispatchEvent(
        new CustomEvent("casitas:eventos-actualizados", {
          detail: {
            eliminado: true,
            clave: objetivo.clave,
            nombre_evento: objetivo.nombre_evento,
            fecha_evento: objetivo.fecha_evento,
          },
        }),
      );
    } catch {
      setEliminarError("No se pudo eliminar el evento. Revisa tu conexión.");
    } finally {
      setEliminandoEvento(false);
    }
  };

  const reading = flow.fase === "leyendo";
  const saving = flow.fase === "guardando";
  const reviewing = flow.fase === "revisando" || saving;
  const picked = reading || flow.fase === "error";

  const dudasCount = useMemo(
    () =>
      flow.invitados.filter((item) => item.duda_nombre || item.duda_id).length,
    [flow.invitados],
  );

  const validosCount = useMemo(
    () =>
      flow.invitados.filter((item) => item.nombre_invitado.trim().length > 0)
        .length,
    [flow.invitados],
  );

  const invitadosTipoCount = useMemo(
    () =>
      flow.invitados.filter(
        (item) => tipoInvitadoEfectivo(item.tipo) === "Invitado",
      ).length,
    [flow.invitados],
  );

  const proveedoresTipoCount = useMemo(
    () =>
      flow.invitados.filter(
        (item) => tipoInvitadoEfectivo(item.tipo) === "Proveedor",
      ).length,
    [flow.invitados],
  );

  const keysDuplicadas = useMemo(() => {
    const set = new Set<string>();
    for (const grupo of flow.duplicados) {
      for (const candidato of grupo.candidatos) {
        if (candidato.origen === "nuevo" && candidato.key) {
          set.add(candidato.key);
        }
      }
    }
    return set;
  }, [flow.duplicados]);

  const filtroEfectivo: FiltroRevision =
    filtroLista === "dudas" && dudasCount === 0 && editandoDudaKey === null
      ? "todos"
      : filtroLista;

  const editandoDudaActivo = reviewing ? editandoDudaKey : null;

  const visibles = useMemo(() => {
    const esPrioritario = (item: InvitadoEscaneado) =>
      item.duda_nombre ||
      item.duda_id ||
      keysDuplicadas.has(item.key) ||
      item.key === editandoDudaActivo;

    let base = flow.invitados;
    if (filtroEfectivo === "invitados") {
      base = flow.invitados.filter(
        (item) => tipoInvitadoEfectivo(item.tipo) === "Invitado",
      );
    } else if (filtroEfectivo === "proveedores") {
      base = flow.invitados.filter(
        (item) => tipoInvitadoEfectivo(item.tipo) === "Proveedor",
      );
    } else if (
      filtroEfectivo === "dudas" &&
      (dudasCount > 0 || editandoDudaActivo !== null)
    ) {
      return flow.invitados.filter(
        (item) =>
          item.duda_nombre || item.duda_id || item.key === editandoDudaActivo,
      );
    }

    const prioritarios: InvitadoEscaneado[] = [];
    const resto: InvitadoEscaneado[] = [];
    for (const item of base) {
      if (esPrioritario(item)) prioritarios.push(item);
      else resto.push(item);
    }
    return [...prioritarios, ...resto];
  }, [
    flow.invitados,
    filtroEfectivo,
    dudasCount,
    editandoDudaActivo,
    keysDuplicadas,
  ]);

  const duplicadosSheetOpen =
    reviewing &&
    flow.duplicados.length > 0 &&
    (duplicadosSheetManualOpen ||
      (flow.duplicadosAvisoSeq > 0 &&
        flow.duplicadosAvisoSeq > duplicadosSheetDismissedSeq));

  const confirmarDescarteOpen = reviewing && confirmarDescarte;

  const cerrarDuplicadosSheet = () => {
    setDuplicadosSheetManualOpen(false);
    setDuplicadosSheetDismissedSeq(flow.duplicadosAvisoSeq);
  };

  const abrirDuplicadosSheet = () => {
    setDuplicadosResueltosAviso("");
    setDuplicadosSheetManualOpen(true);
  };

  const handleResolverDuplicado = (grupoId: string, uid: string) => {
    const eraUltimoGrupo = flow.duplicados.length === 1;
    flow.resolverDuplicado(grupoId, uid);
    if (eraUltimoGrupo) {
      setDuplicadosSheetManualOpen(false);
      setDuplicadosSheetDismissedSeq(flow.duplicadosAvisoSeq);
      setDuplicadosResueltosAviso(
        "Datos repetidos resueltos. Ya puedes revisar o subir la lista.",
      );
    }
  };

  const pasoIndice =
    flow.fase === "evento"
      ? 1
      : flow.fase === "escanear" || picked
        ? 2
        : 3;

  const abrirCamara = (anexar: boolean) => {
    setDuplicadosResueltosAviso("");
    anexarFoto.current = anexar;
    camera.current?.click();
  };

  const abrirGaleria = (anexar: boolean) => {
    setDuplicadosResueltosAviso("");
    anexarFoto.current = anexar;
    library.current?.click();
  };

  const abrirPdf = (anexar: boolean) => {
    setDuplicadosResueltosAviso("");
    anexarFoto.current = anexar;
    pdfInput.current?.click();
  };

  const resetUiLocal = () => {
    setFiltroLista("todos");
    setEditandoDudaKey(null);
    setConfirmarDescarte(false);
    setDuplicadosSheetManualOpen(false);
    setDuplicadosSheetDismissedSeq(0);
    setDuplicadosResueltosAviso("");
  };

  const salir = () => {
    if (flow.fase === "guardado") {
      resetUiLocal();
      flow.reiniciar();
    }
    onBack();
  };

  const handleSubir = async () => {
    setDuplicadosResueltosAviso("");
    const res = await flow.subir();
    if (res.bloqueadoPorDuplicados) {
      setDuplicadosSheetManualOpen(true);
    }
  };

  const porcentajeLectura = flow.progreso
    ? Math.round((flow.progreso.actual / Math.max(1, flow.progreso.total)) * 100)
    : 0;

  const tipoEscaneoPlural =
    flow.tipoEscaneo === "Proveedor" ? "proveedores" : "invitados";
  const tipoEscaneoSingular =
    flow.tipoEscaneo === "Proveedor" ? "proveedor" : "invitado";

  const lecturaTipoPlural =
    flow.progreso?.tipo === "Proveedor" ? "proveedores" : "invitados";

  const totalProcesadosGuardado = flow.guardados + flow.actualizados;

  return (
    <section className={styles.screen} aria-label="Agregar evento">
      <button
        type="button"
        className={styles.back}
        disabled={saving}
        onClick={salir}
      >
        <ArrowLeft size={18} aria-hidden />
        Otros
      </button>

      <div className={styles.header}>
        <h1>
          {flow.eventoExistente && flow.fase !== "evento"
            ? "Agregar al evento"
            : "Agregar evento"}
        </h1>
        {flow.fase !== "evento" && flow.fase !== "guardado" && (
          <button
            type="button"
            className={styles.close}
            aria-label={
              reading
                ? "Cancelar lectura"
                : "Descartar y empezar de nuevo"
            }
            disabled={saving}
            onClick={() => {
              if (reading) {
                flow.cancelarLectura();
                return;
              }
              if (flow.invitados.length > 0) setConfirmarDescarte(true);
              else {
                resetUiLocal();
                flow.reiniciar();
              }
            }}
          >
            <X size={20} aria-hidden />
          </button>
        )}
      </div>

      {flow.fase !== "guardado" && (
        <div className={styles.stepBar} aria-hidden="true">
          <span
            className={styles.stepDot}
            data-active={pasoIndice >= 1 || undefined}
          />
          <span
            className={styles.stepDot}
            data-active={pasoIndice >= 2 || undefined}
          />
          <span
            className={styles.stepDot}
            data-active={pasoIndice >= 3 || undefined}
          />
        </div>
      )}

      <input
        name="evento-camara"
        ref={camera}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        aria-label={`Tomar foto de la lista de ${tipoEscaneoPlural}`}
        onChange={(event) => {
          flow.elegirFotos(event.target.files, anexarFoto.current);
          event.target.value = "";
        }}
      />
      <input
        name="evento-galeria"
        ref={library}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
        multiple
        hidden
        aria-label={`Elegir una o varias imágenes de la lista de ${tipoEscaneoPlural}`}
        onChange={(event) => {
          flow.elegirFotos(event.target.files, anexarFoto.current);
          event.target.value = "";
        }}
      />
      <input
        name="evento-pdf"
        ref={pdfInput}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        hidden
        aria-label={`Elegir uno o varios documentos PDF de la lista de ${tipoEscaneoPlural}`}
        onChange={(event) => {
          flow.elegirFotos(event.target.files, anexarFoto.current);
          event.target.value = "";
        }}
      />

      {flow.fase === "evento" && (
        <form
          className={styles.formCard}
          onSubmit={(event) => {
            event.preventDefault();
            flow.continuarAEscaneo();
          }}
        >
          <p className={styles.subtitle}>
            Crea un evento nuevo con su nombre y fecha para escanear listas de
            invitados y proveedores, o agrega más registros a un evento ya
            creado abajo.
          </p>

          <label>
            Nombre del evento
            <input
              type="text"
              name="nombre_evento"
              autoComplete="off"
              maxLength={160}
              placeholder="Ej. Cena de bienvenida"
              value={flow.nombreEvento}
              onChange={(event) => flow.setNombreEvento(event.target.value)}
              required
            />
          </label>

          <label>
            Fecha del evento
            <DateInput
              name="fecha_evento"
              aria-label="Fecha del evento"
              value={flow.fechaEvento}
              onValueChange={flow.setFechaEvento}
            />
          </label>

          {flow.error && (
            <p className={styles.error} role="alert">
              <TriangleAlert size={18} aria-hidden />
              <span>{flow.error}</span>
            </p>
          )}

          <div className={styles.actions}>
            <button
              type="submit"
              className={styles.primary}
              disabled={!flow.nombreEvento.trim() || !flow.fechaEvento}
            >
              {flow.invitados.length > 0
                ? "Volver a la lista"
                : "Continuar al escaneo"}
              <ArrowRight size={19} aria-hidden />
            </button>
          </div>
        </form>
      )}

      {flow.fase === "evento" && (
        <section className={styles.existingSection} aria-label="Eventos creados">
          <div className={styles.existingHead}>
            <div className={styles.existingTitle}>
              <h2>Eventos creados</h2>
              <span className={styles.existingCount}>{eventos.length}</span>
            </div>
            <button
              type="button"
              className={styles.refreshBtn}
              aria-label="Actualizar eventos creados"
              disabled={!flow.online || loadingEventos}
              onClick={() => {
                setEventoAviso("");
                void cargarEventos();
              }}
            >
              <RefreshCw
                size={17}
                className={loadingEventos ? styles.spin : undefined}
                aria-hidden
              />
            </button>
          </div>

          {eventoAviso && (
            <p className={styles.successBanner} role="status">
              <Check size={16} aria-hidden />
              <span>{eventoAviso}</span>
            </p>
          )}

          {eventosError && (
            <p className={styles.error} role="alert" style={{ marginTop: 0 }}>
              <TriangleAlert size={17} aria-hidden />
              <span>{eventosError}</span>
            </p>
          )}

          {loadingEventos && eventos.length === 0 ? (
            <div
              className={styles.existingSkeletons}
              aria-label="Cargando eventos"
            >
              <div className={styles.existingSkeleton} />
              <div className={styles.existingSkeleton} />
            </div>
          ) : eventos.length === 0 ? (
            <p className={styles.existingEmpty}>
              Todavía no hay eventos guardados.
            </p>
          ) : (
            <ul className={styles.existingList}>
              {eventos.map((ev) => {
                const prov = ev.proveedoresTotal ?? 0;
                const inv = ev.invitadosTotal ?? Math.max(0, ev.total - prov);
                return (
                  <li key={ev.clave} className={styles.existingItem}>
                    <div className={styles.existingBody}>
                      <strong>{ev.nombre_evento}</strong>
                      <span>
                        {fechaTexto(ev.fecha_evento)} · {ev.asistieron}/
                        {ev.total} ingresaron
                      </span>
                      {prov > 0 && (
                        <span className={styles.existingSubMeta}>
                          {invitadoCount(inv)} · {proveedorCount(prov)}
                        </span>
                      )}
                    </div>
                    <div className={styles.existingActions}>
                      <button
                        type="button"
                        className={styles.addMoreEventBtn}
                        aria-label={`Agregar invitados o proveedores a ${ev.nombre_evento}`}
                        disabled={eliminandoEvento}
                        onClick={() => {
                          setEventoAviso("");
                          resetUiLocal();
                          flow.abrirEventoExistente(ev);
                        }}
                      >
                        <UserPlus size={16} aria-hidden />
                        <span>Agregar</span>
                      </button>
                      <button
                        type="button"
                        className={styles.deleteEventBtn}
                        aria-label={`Eliminar evento ${ev.nombre_evento}`}
                        disabled={eliminandoEvento}
                        onClick={() => {
                          setEventoAviso("");
                          setEliminarError("");
                          setEventoAEliminar(ev);
                        }}
                      >
                        <Trash2 size={18} aria-hidden />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {flow.fase !== "evento" && flow.fase !== "guardado" && (
        <>
          <div className={styles.eventPill}>
            <div className={styles.eventPillBody}>
              <strong>{flow.nombreEvento}</strong>
              <span>{fechaTexto(flow.fechaEvento)}</span>
              {(flow.eventoExistente || flow.existentesEvento.length > 0) && (
                <span className={styles.existingModeMeta}>
                  {flow.cargandoExistentes
                    ? "Evento existente · verificando registros…"
                    : `Evento existente · ${personaCount(flow.existentesEvento.length)} ya registrados`}
                </span>
              )}
            </div>
            <button
              type="button"
              className={styles.editEventBtn}
              disabled={saving || reading}
              onClick={flow.editarDatosEvento}
            >
              <Pencil size={14} aria-hidden />
              Editar
            </button>
          </div>
          {flow.errorExistentes && (
            <p className={styles.warnNotice} role="status">
              <TriangleAlert size={15} aria-hidden />
              <span>{flow.errorExistentes}</span>
            </p>
          )}
        </>
      )}

      {flow.fase === "escanear" && (
        <div className={styles.start}>
          <span className={styles.mark} aria-hidden>
            <ScanText size={38} strokeWidth={1.6} />
          </span>
          <div className={styles.startCopy}>
            <h2>
              {flow.eventoExistente || flow.existentesEvento.length > 0 ? (
                <>
                  Agregar más {tipoEscaneoPlural} a{" "}
                  <span className={styles.headingEventName}>
                    {flow.nombreEvento}
                  </span>
                </>
              ) : (
                `Escanea la lista de ${tipoEscaneoPlural}`
              )}
            </h2>
          </div>

          <div className={styles.tipoBlock}>
            <span id="tipo-escaneo-step2" className={styles.tipoLabel}>
              ¿Qué lista vas a escanear?
            </span>
            <TipoEscaneoSelector
              labelId="tipo-escaneo-step2"
              value={flow.tipoEscaneo}
              onChange={flow.setTipoEscaneo}
            />
          </div>

          <div className={styles.actions}>
            <button
              type="button"
              className={styles.primary}
              onClick={() => abrirGaleria(false)}
            >
              <Images size={21} aria-hidden />
              Elegir imágenes de {tipoEscaneoPlural}
            </button>
            <button
              type="button"
              className={styles.secondary}
              onClick={() => abrirCamara(false)}
            >
              <Camera size={21} aria-hidden />
              Tomar foto con cámara
            </button>
            <button
              type="button"
              className={styles.secondary}
              onClick={() => abrirPdf(false)}
            >
              <FileText size={21} aria-hidden />
              Subir documento PDF
            </button>
            <button
              type="button"
              className={styles.ghost}
              onClick={() => flow.agregarFilaManual()}
            >
              <UserPlus size={19} aria-hidden />
              Agregar {tipoEscaneoSingular} manualmente
            </button>
            <button
              type="button"
              className={styles.cancelBtn}
              onClick={() => {
                resetUiLocal();
                flow.reiniciar();
              }}
            >
              <X size={19} aria-hidden />
              Cancelar
            </button>
          </div>
        </div>
      )}

      {picked && (
        <>
          {(flow.fotoUrl || flow.archivoPdfNombre) && (
            <div className={styles.preview}>
              {flow.fotoUrl ? (
                <div
                  className={styles.photo}
                  style={{ backgroundImage: `url("${flow.fotoUrl}")` }}
                  role="img"
                  aria-label={`Foto de la lista de ${lecturaTipoPlural}`}
                />
              ) : (
                <div
                  className={styles.pdfPreview}
                  role="img"
                  aria-label={`Documento PDF ${flow.archivoPdfNombre ?? ""}`}
                >
                  <span className={styles.pdfBadge} aria-hidden>
                    <FileText size={40} strokeWidth={1.6} />
                  </span>
                  <strong>{flow.archivoPdfNombre}</strong>
                  <span>Documento PDF</span>
                </div>
              )}
              {reading && <span className={styles.sweep} aria-hidden />}
              {reading && (
                <span className={styles.reading} role="status">
                  <LoaderCircle size={17} className={styles.spin} aria-hidden />
                  {flow.progreso && flow.progreso.total > 1
                    ? `Leyendo archivo ${flow.progreso.actual} de ${flow.progreso.total}…`
                    : flow.archivoPdfNombre
                      ? `Leyendo PDF de ${lecturaTipoPlural}…`
                      : `Leyendo ${lecturaTipoPlural}…`}
                </span>
              )}
            </div>
          )}

          {reading && flow.progreso && flow.progreso.total > 1 && (
            <div className={styles.progressBarWrap} aria-live="polite">
              <div className={styles.progressTrack}>
                <div
                  className={styles.progressFill}
                  style={{ width: `${porcentajeLectura}%` }}
                />
              </div>
              <p className={styles.progressCaption}>
                Analizando cada archivo por separado para máxima precisión
                {flow.progreso.detectadosEnLote > 0
                  ? ` · ${personaCount(flow.progreso.detectadosEnLote)} encontrados`
                  : ""}
              </p>
            </div>
          )}

          {reading && (
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.cancelBtn}
                onClick={flow.cancelarLectura}
              >
                <X size={19} aria-hidden />
                Cancelar
              </button>
            </div>
          )}

          {flow.fase === "error" && (
            <>
              <p className={styles.error} role="alert">
                <TriangleAlert size={18} aria-hidden />
                <span>{flow.error}</span>
              </p>
              <div className={styles.actions}>
                <button
                  type="button"
                  className={styles.primary}
                  disabled={!flow.online}
                  onClick={flow.reintentar}
                >
                  Reintentar lectura
                </button>
                <button
                  type="button"
                  className={styles.secondary}
                  onClick={flow.volverDeError}
                >
                  {flow.invitados.length > 0
                    ? "Volver a la lista extraída"
                    : "Elegir otros archivos"}
                </button>
              </div>
            </>
          )}
        </>
      )}

      {reviewing && (
        <>
          <div className={styles.reviewSummary}>
            <div className={styles.reviewStats}>
              <span className={styles.statChip} data-tipo="invitado">
                <Users size={13} aria-hidden />
                {invitadoCount(invitadosTipoCount)}
              </span>
              <span className={styles.statChip} data-tipo="proveedor">
                <Briefcase size={13} aria-hidden />
                {proveedorCount(proveedoresTipoCount)}
              </span>
              {flow.paginasEscaneadas > 0 && (
                <span className={styles.statChip}>
                  {paginaCount(flow.paginasEscaneadas)}
                </span>
              )}
              {dudasCount > 0 && (
                <span className={styles.doubtChip}>
                  <AlertCircle size={14} aria-hidden />
                  {dudaCount(dudasCount)}
                </span>
              )}
              {flow.duplicados.length > 0 && (
                <button
                  type="button"
                  className={styles.dupStatBtn}
                  disabled={saving}
                  onClick={abrirDuplicadosSheet}
                >
                  <Copy size={13} aria-hidden />
                  {duplicadoCount(flow.duplicados.length)}
                </button>
              )}
            </div>
          </div>

          {flow.duplicados.length > 0 && (
            <div className={styles.dupBanner} role="alert">
              <div className={styles.dupBannerCopy}>
                <div className={styles.dupBannerTitle}>
                  <TriangleAlert size={18} aria-hidden />
                  <strong>
                    Encontramos {flow.duplicados.length}{" "}
                    {flow.duplicados.length === 1
                      ? "dato repetido"
                      : "datos repetidos"}
                  </strong>
                </div>
                <p>
                  Elige el dato que deseas dejar en cada caso antes de subir la
                  lista.
                </p>
              </div>
              <button
                type="button"
                className={styles.dupBannerBtn}
                disabled={saving}
                onClick={abrirDuplicadosSheet}
              >
                Elegir qué dato dejar
              </button>
            </div>
          )}

          {duplicadosResueltosAviso && flow.duplicados.length === 0 && (
            <p className={styles.successBanner} role="status" style={{ marginTop: 12 }}>
              <Check size={16} aria-hidden />
              <span>{duplicadosResueltosAviso}</span>
            </p>
          )}

          {flow.aviso && (
            <p className={styles.notice} role="status">
              {flow.aviso}
            </p>
          )}

          {flow.fallidasCount > 0 && flow.error && (
            <div className={styles.partialErrorBox}>
              <p className={styles.error} role="alert">
                <TriangleAlert size={18} aria-hidden />
                <span>{flow.error}</span>
              </p>
              <button
                type="button"
                className={styles.secondary}
                disabled={saving || !flow.online}
                onClick={flow.reintentar}
              >
                <RefreshCw size={17} aria-hidden />
                Reintentar {paginaCount(flow.fallidasCount)} con error
              </button>
            </div>
          )}

          {flow.invitados.length > 0 && (
            <div
              className={styles.filterRow}
              role="group"
              aria-label="Filtrar revisión"
            >
              <button
                type="button"
                className={styles.filterPill}
                aria-pressed={filtroEfectivo === "todos"}
                onClick={() => setFiltroLista("todos")}
              >
                Todos ({flow.invitados.length})
              </button>
              <button
                type="button"
                className={styles.filterPill}
                aria-pressed={filtroEfectivo === "invitados"}
                onClick={() => setFiltroLista("invitados")}
              >
                Invitados ({invitadosTipoCount})
              </button>
              <button
                type="button"
                className={styles.filterPill}
                aria-pressed={filtroEfectivo === "proveedores"}
                onClick={() => setFiltroLista("proveedores")}
              >
                Proveedores ({proveedoresTipoCount})
              </button>
              {dudasCount > 0 && (
                <button
                  type="button"
                  className={styles.filterPill}
                  data-doubt="true"
                  aria-pressed={filtroEfectivo === "dudas"}
                  onClick={() => setFiltroLista("dudas")}
                >
                  Por revisar ({dudasCount})
                </button>
              )}
            </div>
          )}

          {visibles.length === 0 ? (
            <div className={styles.emptyFilterCard}>
              {flow.invitados.length === 0 ? (
                <p>
                  No quedan registros pendientes por subir. Escanea otra lista o
                  agrega una persona manualmente abajo.
                </p>
              ) : (
                <>
                  <p>
                    No hay{" "}
                    {filtroEfectivo === "proveedores"
                      ? "proveedores"
                      : "invitados"}{" "}
                    en esta lista todavía.
                  </p>
                  <button
                    type="button"
                    className={styles.emptyFilterBtn}
                    onClick={() => setFiltroLista("todos")}
                  >
                    Ver todos ({flow.invitados.length})
                  </button>
                </>
              )}
            </div>
          ) : (
            <ul className={styles.guestList}>
              {visibles.map((item) => {
                const idx = flow.invitados.findIndex(
                  (row) => row.key === item.key,
                );
                const tieneDuda = item.duda_nombre || item.duda_id;
                const esDuplicado = keysDuplicadas.has(item.key);
                const tipoActual = tipoInvitadoEfectivo(item.tipo);
                const esProveedor = tipoActual === "Proveedor";
                return (
                  <li
                    key={item.key}
                    className={styles.guestCard}
                    data-doubt={tieneDuda ? "true" : undefined}
                    data-duplicate={
                      !tieneDuda && esDuplicado ? "true" : undefined
                    }
                    onFocus={() => {
                      if (tieneDuda) setEditandoDudaKey(item.key);
                    }}
                    onBlur={(event) => {
                      if (
                        editandoDudaKey === item.key &&
                        !event.currentTarget.contains(event.relatedTarget)
                      ) {
                        setEditandoDudaKey(null);
                      }
                    }}
                  >
                    <div className={styles.guestHead}>
                      <div className={styles.guestMetaBadges}>
                        <span
                          className={styles.guestIndex}
                          data-doubt={tieneDuda ? "true" : undefined}
                        >
                          #{idx + 1}
                          {tieneDuda && (
                            <>
                              <AlertCircle size={13} aria-hidden />
                              Revisar dato
                            </>
                          )}
                        </span>
                        {esDuplicado && (
                          <button
                            type="button"
                            className={styles.dupCardChip}
                            disabled={saving}
                            onClick={abrirDuplicadosSheet}
                          >
                            <Copy size={12} aria-hidden />
                            Repetido · Elegir
                          </button>
                        )}
                        {item.reemplazar_id && !esDuplicado && (
                          <span className={styles.replaceBadge}>
                            Actualiza existente
                          </span>
                        )}
                      </div>
                      <div className={styles.guestHeadActions}>
                        {tieneDuda && (
                          <button
                            type="button"
                            className={styles.okBtn}
                            disabled={saving}
                            onClick={() => {
                              if (editandoDudaKey === item.key) {
                                setEditandoDudaKey(null);
                              }
                              flow.confirmarDuda(item.key);
                            }}
                          >
                            <Check size={14} aria-hidden />
                            Está bien
                          </button>
                        )}
                        <button
                          type="button"
                          className={styles.removeBtn}
                          aria-label={`Quitar ${esProveedor ? "proveedor" : "invitado"} ${item.nombre_invitado || idx + 1}`}
                          disabled={saving}
                          onClick={() => flow.eliminarInvitado(item.key)}
                        >
                          <Trash2 size={17} aria-hidden />
                        </button>
                      </div>
                    </div>

                    <div
                      className={styles.cardTipoToggle}
                      role="group"
                      aria-label={`Tipo de persona ${idx + 1}`}
                    >
                      {TIPO_INVITADO_OPCIONES.map((opcion) => {
                        const activo = tipoActual === opcion;
                        const opcionEsProv = opcion === "Proveedor";
                        return (
                          <button
                            key={opcion}
                            type="button"
                            className={styles.cardTipoBtn}
                            data-tipo={opcionEsProv ? "proveedor" : "invitado"}
                            aria-pressed={activo}
                            disabled={saving}
                            onClick={() =>
                              flow.actualizarInvitado(item.key, "tipo", opcion)
                            }
                          >
                            {opcion}
                          </button>
                        );
                      })}
                    </div>

                    <div className={styles.fieldGrid}>
                      <div className={styles.fieldWrap}>
                        <span
                          className={styles.fieldLabel}
                          data-doubt={item.duda_nombre ? "true" : undefined}
                        >
                          Nombre completo
                        </span>
                        <input
                          type="text"
                          className={styles.fieldInput}
                          data-doubt={item.duda_nombre ? "true" : undefined}
                          aria-label={`Nombre de la persona ${idx + 1}`}
                          placeholder="Nombre y apellidos"
                          value={item.nombre_invitado}
                          disabled={saving}
                          onChange={(event) =>
                            flow.actualizarInvitado(
                              item.key,
                              "nombre_invitado",
                              event.target.value,
                            )
                          }
                        />
                      </div>

                      <div className={styles.subGrid}>
                        <div className={styles.fieldWrap}>
                          <span
                            className={styles.fieldLabel}
                            data-doubt={item.duda_id ? "true" : undefined}
                          >
                            Cédula (opcional)
                          </span>
                          <input
                            type="text"
                            className={styles.fieldInput}
                            data-doubt={item.duda_id ? "true" : undefined}
                            aria-label={`Cédula de la persona ${idx + 1}`}
                            placeholder="Sin cédula"
                            value={item.id_invitado ?? ""}
                            disabled={saving}
                            onChange={(event) =>
                              flow.actualizarInvitado(
                                item.key,
                                "id_invitado",
                                event.target.value,
                              )
                            }
                          />
                        </div>

                        <div className={styles.fieldWrap}>
                          <span className={styles.fieldLabel}>
                            Placa (opcional)
                          </span>
                          <input
                            type="text"
                            className={styles.fieldInput}
                            aria-label={`Placa de la persona ${idx + 1}`}
                            placeholder="Sin placa"
                            value={item.placa ?? ""}
                            disabled={saving}
                            onChange={(event) =>
                              flow.actualizarInvitado(
                                item.key,
                                "placa",
                                event.target.value,
                              )
                            }
                          />
                        </div>
                      </div>

                      <div className={styles.fieldWrap}>
                        <span className={styles.fieldLabel}>
                          Nota (opcional)
                        </span>
                        <input
                          type="text"
                          className={styles.fieldInput}
                          aria-label={`Nota de la persona ${idx + 1}`}
                          maxLength={INVITADO_NOTA_MAX}
                          placeholder={
                            esProveedor
                              ? "Empresa, servicio u observación"
                              : "Observación o nota"
                          }
                          value={item.nota ?? ""}
                          disabled={saving}
                          onChange={(event) =>
                            flow.actualizarInvitado(
                              item.key,
                              "nota",
                              event.target.value,
                            )
                          }
                        />
                      </div>
                    </div>

                    {tieneDuda && item.motivo_duda && (
                      <p className={styles.doubtReason}>
                        <AlertCircle size={13} aria-hidden />
                        {item.motivo_duda}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          <section
            className={styles.scanMoreCard}
            aria-labelledby="scan-more-heading"
          >
            <div className={styles.scanMoreHead}>
              <h2 id="scan-more-heading">
                Agregar más {tipoEscaneoPlural} a{" "}
                <span className={styles.headingEventName}>
                  {flow.nombreEvento}
                </span>
              </h2>
              <p>
                Elige si vas a sumar invitados o proveedores para este mismo
                evento.
              </p>
            </div>

            <TipoEscaneoSelector
              value={flow.tipoEscaneo}
              disabled={saving}
              onChange={flow.setTipoEscaneo}
            />

            <div className={styles.extraActions}>
              <button
                type="button"
                className={styles.extraBtn}
                disabled={saving}
                onClick={() => abrirGaleria(true)}
              >
                <Images size={17} aria-hidden />
                Más imágenes
              </button>
              <button
                type="button"
                className={styles.extraBtn}
                disabled={saving}
                onClick={() => abrirCamara(true)}
              >
                <Camera size={17} aria-hidden />
                Otra foto
              </button>
              <button
                type="button"
                className={`${styles.extraBtn} ${styles.extraBtnFull}`}
                disabled={saving}
                onClick={() => abrirPdf(true)}
              >
                <FileText size={17} aria-hidden />
                Subir PDF de {tipoEscaneoPlural}
              </button>
            </div>

            <button
              type="button"
              className={styles.ghost}
              disabled={saving}
              onClick={() => {
                if (
                  filtroEfectivo === "dudas" ||
                  (filtroEfectivo === "invitados" &&
                    flow.tipoEscaneo === "Proveedor") ||
                  (filtroEfectivo === "proveedores" &&
                    flow.tipoEscaneo === "Invitado")
                ) {
                  setFiltroLista("todos");
                }
                flow.agregarFilaManual();
              }}
            >
              <Plus size={18} aria-hidden />
              Agregar {tipoEscaneoSingular} manual
            </button>
          </section>

          <div className={styles.bar}>
            {flow.duplicados.length > 0 && (
              <p className={styles.barDupHint}>
                Resuelve {flow.duplicados.length}{" "}
                {flow.duplicados.length === 1
                  ? "dato repetido"
                  : "datos repetidos"}{" "}
                antes de subir la lista.
              </p>
            )}
            {dudasCount > 0 && flow.duplicados.length === 0 && (
              <p className={styles.barHint}>
                Hay {dudasCount}{" "}
                {dudasCount === 1
                  ? "dato marcado en rojo"
                  : "datos marcados en rojo"}{" "}
                para verificar antes de subir.
              </p>
            )}
            {flow.error && flow.fallidasCount === 0 && (
              <p className={styles.error} role="alert">
                <TriangleAlert size={18} aria-hidden />
                <span>{flow.error}</span>
              </p>
            )}
            <button
              type="button"
              className={styles.primary}
              disabled={
                saving ||
                flow.cargandoExistentes ||
                validosCount === 0 ||
                !flow.online
              }
              onClick={() => void handleSubir()}
            >
              {saving ? (
                <>
                  <LoaderCircle size={20} className={styles.spin} aria-hidden />
                  Subiendo lista…
                </>
              ) : flow.cargandoExistentes ? (
                <>
                  <LoaderCircle size={20} className={styles.spin} aria-hidden />
                  Verificando evento…
                </>
              ) : !flow.online ? (
                "Sin conexión"
              ) : flow.duplicados.length > 0 ? (
                <>
                  <Copy size={19} aria-hidden />
                  Resolver {duplicadoCount(flow.duplicados.length)} para subir
                </>
              ) : validosCount > 0 ? (
                <>
                  <Upload size={19} aria-hidden />
                  Subir {personaCount(validosCount)}
                </>
              ) : (
                "Agrega al menos una persona"
              )}
            </button>
          </div>
        </>
      )}

      {flow.fase === "guardado" && (
        <div className={styles.done} role="status">
          <span className={styles.doneMark} aria-hidden>
            <Check size={42} strokeWidth={2.4} />
          </span>
          <h2>
            {flow.eventoExistente ? "Lista actualizada" : "Evento guardado"}
          </h2>
          <p>
            {flow.nombreEvento}
            {flow.guardados > 0 && flow.actualizados > 0
              ? ` · ${flow.guardados} nuevos · ${flow.actualizados} actualizados`
              : flow.actualizados > 0
                ? ` · ${flow.actualizados} ${flow.actualizados === 1 ? "registro actualizado" : "registros actualizados"}`
                : ` · ${personaCount(totalProcesadosGuardado)}`}
          </p>
          <div className={styles.actions}>
            {onOpenEventos ? (
              <button
                type="button"
                className={styles.primary}
                onClick={() => {
                  resetUiLocal();
                  flow.reiniciar();
                  onOpenEventos();
                }}
              >
                Abrir en Eventos
              </button>
            ) : (
              <button type="button" className={styles.primary} onClick={salir}>
                Listo
              </button>
            )}
            <button
              type="button"
              className={styles.secondary}
              onClick={() => {
                resetUiLocal();
                flow.agregarMasAlEventoActual();
              }}
            >
              <ScanText size={19} aria-hidden />
              Agregar más a este evento
            </button>
            <button
              type="button"
              className={styles.ghost}
              onClick={() => {
                resetUiLocal();
                flow.reiniciar();
              }}
            >
              Agregar otro evento
            </button>
          </div>
        </div>
      )}

      <BottomSheet
        open={duplicadosSheetOpen}
        onClose={cerrarDuplicadosSheet}
        title="Datos repetidos"
        swipeToClose
      >
        <div className={styles.dupSheet}>
          <p className={styles.dupSheetIntro}>
            Encontramos{" "}
            <strong>
              {flow.duplicados.length}{" "}
              {flow.duplicados.length === 1
                ? "dato repetido"
                : "datos repetidos"}
            </strong>
            . Toca el dato que deseas dejar en cada caso.
          </p>

          <div className={styles.dupGroupList}>
            {flow.duplicados.map((grupo, groupIdx) => (
              <section key={grupo.id} className={styles.dupGroup}>
                <div className={styles.dupGroupHead}>
                  <span className={styles.dupReasonBadge}>
                    {motivoDuplicadoTexto(grupo.motivo)}
                  </span>
                  {flow.duplicados.length > 1 && (
                    <span className={styles.dupGroupStep}>
                      {groupIdx + 1} de {flow.duplicados.length}
                    </span>
                  )}
                </div>

                <div className={styles.dupCandidateList}>
                  {grupo.candidatos.map((candidato) => {
                    const esExistente = candidato.origen === "existente";
                    const esProveedor = candidato.tipo === "Proveedor";
                    const horaTxt = formatoHoraIngreso(candidato.hora_ingreso);
                    return (
                      <button
                        key={candidato.uid}
                        type="button"
                        className={styles.dupCandidateBtn}
                        data-origin={esExistente ? "existente" : "nuevo"}
                        onClick={() =>
                          handleResolverDuplicado(grupo.id, candidato.uid)
                        }
                      >
                        <div className={styles.dupCandidateBadges}>
                          <span
                            className={styles.dupOriginBadge}
                            data-origin={esExistente ? "existente" : "nuevo"}
                          >
                            {esExistente
                              ? "Ya guardado en el evento"
                              : "Nuevo escaneo"}
                          </span>
                          <span
                            className={styles.dupTipoBadge}
                            data-tipo={esProveedor ? "proveedor" : "invitado"}
                          >
                            {candidato.tipo}
                          </span>
                        </div>

                        <strong className={styles.dupCandidateName}>
                          {candidato.nombre_invitado}
                        </strong>

                        <div className={styles.dupCandidateMeta}>
                          <span>
                            Cédula: {candidato.id_invitado || "Sin cédula"}
                          </span>
                          {candidato.placa && (
                            <span>Placa: {candidato.placa}</span>
                          )}
                          {candidato.nota && (
                            <span className={styles.dupCandidateNote}>
                              Nota: {candidato.nota}
                            </span>
                          )}
                          {esExistente && candidato.yaIngreso && (
                            <span className={styles.dupCheckinMeta}>
                              <Check size={12} aria-hidden />
                              Ya ingresó
                              {horaTxt ? ` · ${horaTxt}` : ""}
                              {candidato.ingreso_por
                                ? ` · ${candidato.ingreso_por}`
                                : ""}
                            </span>
                          )}
                        </div>

                        <div className={styles.dupCandidateFoot}>
                          <span className={styles.dupKeepCta}>
                            <Check size={15} aria-hidden />
                            Dejar este dato
                          </span>
                          {esExistente ? (
                            <span className={styles.dupKeepHint}>
                              Mantiene el registro guardado
                            </span>
                          ) : grupo.tieneExistente ? (
                            <span className={styles.dupKeepHint}>
                              Actualiza el registro guardado
                            </span>
                          ) : null}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </div>
      </BottomSheet>

      <BottomSheet
        open={confirmarDescarteOpen}
        onClose={() => setConfirmarDescarte(false)}
        title="Descartar lista"
      >
        <div className="admin-confirm">
          <h3>¿Descartar {personaCount(flow.invitados.length)} sin subir?</h3>
          <p className="pantalla-status">
            Los datos extraídos todavía no se han subido a la base de datos.
          </p>
          <div className="auth-actions">
            <button
              type="button"
              className="secondary-button"
              onClick={() => setConfirmarDescarte(false)}
            >
              Seguir revisando
            </button>
            <button
              type="button"
              className="admin-danger-solid"
              onClick={() => {
                resetUiLocal();
                flow.reiniciar();
              }}
            >
              Descartar
            </button>
          </div>
        </div>
      </BottomSheet>

      <BottomSheet
        open={eventoAEliminar !== null}
        onClose={() => {
          if (!eliminandoEvento) setEventoAEliminar(null);
        }}
        title="Eliminar evento"
        swipeToClose
      >
        {eventoAEliminar && (
          <div className={styles.deleteSheet}>
            <div className={styles.deleteWarning} role="alert">
              <div className={styles.deleteWarningHead}>
                <TriangleAlert size={18} aria-hidden />
                <span>{eventoAEliminar.nombre_evento}</span>
              </div>
              <p>
                {fechaTexto(eventoAEliminar.fecha_evento)} ·{" "}
                {personaCount(eventoAEliminar.total)}
                {eventoAEliminar.asistieron > 0
                  ? ` (${eventoAEliminar.asistieron} ya ingresaron)`
                  : ""}
              </p>
            </div>

            <p className={styles.deleteCopy}>
              Esta acción eliminará el evento y toda su lista de invitados y
              proveedores de forma permanente. No se puede deshacer.
            </p>

            {eliminarError && (
              <p className={styles.error} role="alert" style={{ marginTop: 0 }}>
                <TriangleAlert size={16} aria-hidden />
                <span>{eliminarError}</span>
              </p>
            )}

            <div className={styles.deleteActions}>
              <button
                type="button"
                className={styles.secondary}
                disabled={eliminandoEvento}
                onClick={() => setEventoAEliminar(null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className={styles.dangerBtn}
                disabled={eliminandoEvento || !flow.online}
                onClick={() => void confirmarEliminacionEvento()}
              >
                {eliminandoEvento ? (
                  <>
                    <LoaderCircle size={18} className={styles.spin} aria-hidden />
                    Eliminando…
                  </>
                ) : !flow.online ? (
                  "Sin conexión"
                ) : (
                  <>
                    <Trash2 size={18} aria-hidden />
                    Sí, eliminar evento
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </BottomSheet>
    </section>
  );
}
