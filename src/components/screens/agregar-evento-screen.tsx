"use client";

import { useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CalendarPlus,
  Camera,
  Check,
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
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { DateInput } from "@/components/ui/date-input";
import { useAgregarEvento } from "@/hooks/use-agregar-evento";
import { fechaTexto } from "@/lib/fechas";
import styles from "./agregar-evento-screen.module.css";

function invitadoCount(count: number) {
  return `${count} ${count === 1 ? "invitado" : "invitados"}`;
}

function paginaCount(count: number) {
  return `${count} ${count === 1 ? "página" : "páginas"}`;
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
  onBack,
  onOpenEventos,
}: {
  onBack: () => void;
  onOpenEventos?: () => void;
}) {
  const flow = useAgregarEvento();
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const anexarFoto = useRef(false);
  const [soloDudas, setSoloDudas] = useState(false);
  const [confirmarDescarte, setConfirmarDescarte] = useState(false);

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
    if (!soloDudas || dudasCount === 0) return flow.invitados;
    return flow.invitados.filter((item) => item.duda_nombre || item.duda_id);
  }, [flow.invitados, soloDudas, dudasCount]);

  if (soloDudas && dudasCount === 0) {
    setSoloDudas(false);
  }
  if (confirmarDescarte && !reviewing) {
    setConfirmarDescarte(false);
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
            una o varias páginas de la lista de invitados.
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
              Puedes elegir varias capturas a la vez desde galería o tomar fotos
              una por una. Cada página se lee por separado para cuidar la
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
              className={styles.ghost}
              onClick={flow.agregarFilaManual}
            >
              <UserPlus size={19} aria-hidden />
              Agregar invitado manualmente
            </button>
          </div>
        </div>
      )}

      {picked && flow.fotoUrl && (
        <>
          <div className={styles.preview}>
            <div
              className={styles.photo}
              style={{ backgroundImage: `url("${flow.fotoUrl}")` }}
              role="img"
              aria-label="Foto de la lista de invitados"
            />
            {reading && <span className={styles.sweep} aria-hidden />}
            {reading && (
              <span className={styles.reading} role="status">
                <LoaderCircle size={17} className={styles.spin} aria-hidden />
                {flow.progreso && flow.progreso.total > 1
                  ? `Leyendo página ${flow.progreso.actual} de ${flow.progreso.total}…`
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
                Analizando cada imagen por separado para máxima precisión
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
                    : "Elegir otras imágenes"}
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
                  {dudasCount} con duda IA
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
                          onClick={() => flow.confirmarDuda(item.key)}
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
    </section>
  );
}
