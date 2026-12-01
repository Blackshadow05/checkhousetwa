"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CalendarPlus,
  Camera,
  Check,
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
  X,
} from "lucide-react";
import { eliminarEvento, fetchEventosResumen } from "@/app/actions/eventos";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { DateInput } from "@/components/ui/date-input";
import { useAgregarEvento } from "@/hooks/use-agregar-evento";
import type { EventoResumen, InvitadoEscaneado } from "@/lib/eventos-invitados";
import { fechaTexto } from "@/lib/fechas";
import { idbGet, idbPut, IDB_STORES } from "@/lib/idb/database";
import styles from "./agregar-evento-screen.module.css";

const RESUMEN_SNAPSHOT_ID = "eventos-resumen-v1";

function invitadoCount(count: number) {
  return `${count} ${count === 1 ? "invitado" : "invitados"}`;
}

function paginaCount(count: number) {
  return `${count} ${count === 1 ? "página" : "páginas"}`;
}

function dudaCount(count: number) {
  return `${count} ${count === 1 ? "dato con duda" : "datos con duda"}`;
}

export function AgregarEventoFeature({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" className="pantalla-feature" onClick={onOpen}>
      <span className="pantalla-feature-icon">
        <CalendarPlus size={27} aria-hidden />
      </span>
      <span>
        <strong>Agregar evento</strong>
        <small>Crear evento y escanear lista de invitados</small>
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
  const [soloDudas, setSoloDudas] = useState(false);
  const [editandoDudaKey, setEditandoDudaKey] = useState<string | null>(null);
  const [confirmarDescarte, setConfirmarDescarte] = useState(false);

  // Existing events management (view & delete)
  const [eventos, setEventos] = useState<EventoResumen[]>([]);
  const [loadingEventos, setLoadingEventos] = useState(false);
  const [eventosError, setEventosError] = useState("");
  const [eventoAEliminar, setEventoAEliminar] = useState<EventoResumen | null>(null);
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

  const visibles = useMemo(() => {
    const esPrioritario = (item: InvitadoEscaneado) =>
      item.duda_nombre || item.duda_id || item.key === editandoDudaKey;
    if (soloDudas && (dudasCount > 0 || editandoDudaKey !== null)) {
      return flow.invitados.filter(esPrioritario);
    }
    const conDuda: InvitadoEscaneado[] = [];
    const sinDuda: InvitadoEscaneado[] = [];
    for (const item of flow.invitados) {
      if (esPrioritario(item)) conDuda.push(item);
      else sinDuda.push(item);
    }
    return [...conDuda, ...sinDuda];
  }, [flow.invitados, soloDudas, dudasCount, editandoDudaKey]);

  if (soloDudas && dudasCount === 0 && editandoDudaKey === null) {
    setSoloDudas(false);
  }
  if (confirmarDescarte && !reviewing) {
    setConfirmarDescarte(false);
  }
  if (editandoDudaKey !== null && !reviewing) {
    setEditandoDudaKey(null);
  }

  const pasoIndice =
    flow.fase === "evento"
      ? 1
      : flow.fase === "escanear" || picked
        ? 2
        : 3;

  const abrirCamara = (anexar: boolean) => {
    anexarFoto.current = anexar;
    camera.current?.click();
  };

  const abrirGaleria = (anexar: boolean) => {
    anexarFoto.current = anexar;
    library.current?.click();
  };

  const abrirPdf = (anexar: boolean) => {
    anexarFoto.current = anexar;
    pdfInput.current?.click();
  };

  const salir = () => {
    if (flow.fase === "guardado") flow.reiniciar();
    onBack();
  };

  const porcentajeLectura = flow.progreso
    ? Math.round((flow.progreso.actual / Math.max(1, flow.progreso.total)) * 100)
    : 0;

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
        <h1>Agregar evento</h1>
        {flow.fase !== "evento" && flow.fase !== "guardado" && (
          <button
            type="button"
            className={styles.close}
            aria-label="Descartar y empezar de nuevo"
            disabled={saving}
            onClick={() => {
              if (flow.invitados.length > 0) setConfirmarDescarte(true);
              else flow.reiniciar();
            }}
          >
            <X size={20} aria-hidden />
          </button>
        )}
      </div>

      {flow.fase !== "guardado" && (
        <div className={styles.stepBar} aria-hidden="true">
          <span className={styles.stepDot} data-active={pasoIndice >= 1 || undefined} />
          <span className={styles.stepDot} data-active={pasoIndice >= 2 || undefined} />
          <span className={styles.stepDot} data-active={pasoIndice >= 3 || undefined} />
        </div>
      )}

      <input
        name="evento-camara"
        ref={camera}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        aria-label="Tomar foto de la lista de invitados"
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
        aria-label="Elegir una o varias imágenes de la lista de invitados"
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
        aria-label="Elegir uno o varios documentos PDF de la lista de invitados"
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
            Primero crea el evento con su nombre y fecha. Luego podrás escanear
            imágenes o documentos PDF de la lista de invitados.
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
            <div className={styles.existingSkeletons} aria-label="Cargando eventos">
              <div className={styles.existingSkeleton} />
              <div className={styles.existingSkeleton} />
            </div>
          ) : eventos.length === 0 ? (
            <p className={styles.existingEmpty}>
              Todavía no hay eventos guardados.
            </p>
          ) : (
            <ul className={styles.existingList}>
              {eventos.map((ev) => (
                <li key={ev.clave} className={styles.existingItem}>
                  <div className={styles.existingBody}>
                    <strong>{ev.nombre_evento}</strong>
                    <span>
                      {fechaTexto(ev.fecha_evento)} · {ev.asistieron}/{ev.total}{" "}
                      ingresaron
                    </span>
                  </div>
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
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {flow.fase !== "evento" && flow.fase !== "guardado" && (
        <div className={styles.eventPill}>
          <div className={styles.eventPillBody}>
            <strong>{flow.nombreEvento}</strong>
            <span>{fechaTexto(flow.fechaEvento)}</span>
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
      )}

      {flow.fase === "escanear" && (
        <div className={styles.start}>
          <span className={styles.mark} aria-hidden>
            <ScanText size={38} strokeWidth={1.6} />
          </span>
          <div className={styles.startCopy}>
            <h2>Escanea la lista de invitados</h2>
            <p>
              Puedes elegir varias capturas desde galería, tomar fotos o subir
              un documento PDF. Cada archivo se lee por separado para cuidar la
              exactitud de nombres y cédulas.
            </p>
          </div>
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.primary}
              onClick={() => abrirGaleria(false)}
            >
              <Images size={21} aria-hidden />
              Elegir imágenes (1 o varias)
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
              onClick={flow.agregarFilaManual}
            >
              <UserPlus size={19} aria-hidden />
              Agregar invitado manualmente
            </button>
          </div>
        </div>
      )}

      {picked && (flow.fotoUrl || flow.archivoPdfNombre) && (
        <>
          <div className={styles.preview}>
            {flow.fotoUrl ? (
              <div
                className={styles.photo}
                style={{ backgroundImage: `url("${flow.fotoUrl}")` }}
                role="img"
                aria-label="Foto de la lista de invitados"
              />
            ) : (
              <div className={styles.pdfPreview} role="img" aria-label={`Documento PDF ${flow.archivoPdfNombre ?? ""}`}>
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
                    ? "Leyendo PDF…"
                    : "Leyendo invitados…"}
              </span>
            )}
          </div>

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
                  ? ` · ${invitadoCount(flow.progreso.detectadosEnLote)} encontrados`
                  : ""}
              </p>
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
              <span className={styles.statChip}>
                {invitadoCount(validosCount)}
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
            </div>
          </div>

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

          {dudasCount > 0 && (
            <div
              className={styles.filterRow}
              role="group"
              aria-label="Filtrar revisión"
            >
              <button
                type="button"
                className={styles.filterPill}
                aria-pressed={!soloDudas}
                onClick={() => setSoloDudas(false)}
              >
                Todos ({flow.invitados.length})
              </button>
              <button
                type="button"
                className={styles.filterPill}
                data-doubt="true"
                aria-pressed={soloDudas}
                onClick={() => setSoloDudas(true)}
              >
                Por revisar ({dudasCount})
              </button>
            </div>
          )}

          <ul className={styles.guestList}>
            {visibles.map((item) => {
              const idx = flow.invitados.findIndex(
                (row) => row.key === item.key,
              );
              const tieneDuda = item.duda_nombre || item.duda_id;
              return (
                <li
                  key={item.key}
                  className={styles.guestCard}
                  data-doubt={tieneDuda ? "true" : undefined}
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
                        aria-label={`Quitar invitado ${item.nombre_invitado || idx + 1}`}
                        disabled={saving}
                        onClick={() => flow.eliminarInvitado(item.key)}
                      >
                        <Trash2 size={17} aria-hidden />
                      </button>
                    </div>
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
                        aria-label={`Nombre del invitado ${idx + 1}`}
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
                          aria-label={`Cédula del invitado ${idx + 1}`}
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
                          aria-label={`Placa del invitado ${idx + 1}`}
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
              Subir documento PDF
            </button>
          </div>
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.ghost}
              disabled={saving}
              onClick={flow.agregarFilaManual}
            >
              <Plus size={18} aria-hidden />
              Agregar fila manual
            </button>
          </div>

          <div className={styles.bar}>
            {dudasCount > 0 && (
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
              disabled={saving || validosCount === 0 || !flow.online}
              onClick={() => void flow.subir()}
            >
              {saving ? (
                <>
                  <LoaderCircle size={20} className={styles.spin} aria-hidden />
                  Subiendo invitados…
                </>
              ) : !flow.online ? (
                "Sin conexión"
              ) : validosCount > 0 ? (
                <>
                  <Upload size={19} aria-hidden />
                  Subir {invitadoCount(validosCount)}
                </>
              ) : (
                "Agrega al menos un invitado"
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
          <h2>Evento guardado</h2>
          <p>
            {flow.nombreEvento} · {invitadoCount(flow.guardados)}
          </p>
          <div className={styles.actions}>
            {onOpenEventos ? (
              <button
                type="button"
                className={styles.primary}
                onClick={() => {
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
              onClick={flow.reiniciar}
            >
              Agregar otro evento
            </button>
          </div>
        </div>
      )}

      <BottomSheet
        open={confirmarDescarte}
        onClose={() => setConfirmarDescarte(false)}
        title="Descartar lista"
      >
        <div className="admin-confirm">
          <h3>¿Descartar {invitadoCount(flow.invitados.length)} sin subir?</h3>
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
                setConfirmarDescarte(false);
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
                {invitadoCount(eventoAEliminar.total)}
                {eventoAEliminar.asistieron > 0
                  ? ` (${eventoAEliminar.asistieron} ya ingresaron)`
                  : ""}
              </p>
            </div>

            <p className={styles.deleteCopy}>
              Esta acción eliminará el evento y toda su lista de invitados de
              forma permanente. No se puede deshacer.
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
