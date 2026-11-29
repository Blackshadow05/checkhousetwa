"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  Clock,
  Copy,
  Link2,
  Link2Off,
  LoaderCircle,
  Radio,
  RefreshCw,
  Share2,
  TriangleAlert,
  WifiOff,
} from "lucide-react";
import {
  crearORecuperarEnlaceEvento,
  fetchEnlaceCompartidoEvento,
  revocarEnlaceEvento,
} from "@/app/actions/eventos-enlaces";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import type { EventoEnlaceCompartido } from "@/lib/eventos-enlaces";
import {
  fechaIngresoActualCR,
  formatoHoraIngreso,
  horaIngresoActualCR,
} from "@/lib/eventos-invitados";
import { fechaTexto } from "@/lib/fechas";
import { useOnline } from "@/lib/use-online";
import styles from "./eventos-share-sheet.module.css";

const COPIED_RESET_MS = 2_500;

function formatearExpiracionCR(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const hoyCR = fechaIngresoActualCR();
  const fechaCR = fechaIngresoActualCR(date);
  const horaCR = formatoHoraIngreso(horaIngresoActualCR(date));
  const fechaLegible =
    fechaCR === hoyCR ? "hoy" : fechaTexto(fechaCR, hoyCR);
  return horaCR ? `${fechaLegible}, ${horaCR}` : fechaLegible;
}

function copiarConTextarea(
  texto: string,
  contenedor: HTMLElement | null,
): boolean {
  if (typeof document === "undefined") return false;
  const host = contenedor ?? document.body;
  const textarea = document.createElement("textarea");
  textarea.value = texto;
  textarea.inputMode = "none";
  textarea.setAttribute("aria-hidden", "true");
  textarea.style.position = "fixed";
  textarea.style.top = "0";
  textarea.style.left = "0";
  textarea.style.width = "2em";
  textarea.style.height = "2em";
  textarea.style.padding = "0";
  textarea.style.border = "0";
  textarea.style.outline = "none";
  textarea.style.background = "transparent";
  textarea.style.opacity = "0";
  textarea.style.fontSize = "16px";
  host.append(textarea);

  const prevFocused =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;

  let ok = false;
  try {
    textarea.focus({ preventScroll: true });
    textarea.select();
    textarea.setSelectionRange(0, texto.length);
    ok = document.execCommand("copy");
    if (!ok && typeof window.getSelection === "function") {
      const range = document.createRange();
      range.selectNodeContents(textarea);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      textarea.setSelectionRange(0, texto.length);
      ok = document.execCommand("copy");
      selection?.removeAllRanges();
    }
  } catch {
    ok = false;
  } finally {
    textarea.remove();
    prevFocused?.focus?.({ preventScroll: true });
  }
  return ok;
}

async function copiarTextoAlPortapapeles(
  texto: string,
  contenedor: HTMLElement | null,
): Promise<boolean> {
  const canUseAsyncClipboard =
    typeof window !== "undefined" &&
    window.isSecureContext &&
    typeof navigator !== "undefined" &&
    typeof navigator.clipboard?.writeText === "function";

  if (!canUseAsyncClipboard) {
    return copiarConTextarea(texto, contenedor);
  }

  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    return copiarConTextarea(texto, contenedor);
  }
}

type BusyAction = "crear" | "regenerar" | "revocar" | "compartir" | null;

export function EventosShareSheet({
  open,
  onClose,
  nombreEvento,
  fechaEvento,
}: {
  open: boolean;
  onClose: () => void;
  nombreEvento: string;
  fechaEvento: string;
}) {
  const online = useOnline();
  const eventKey = `${fechaEvento}::${nombreEvento}`;
  const sessionKey = open ? eventKey : "";

  const [prevSessionKey, setPrevSessionKey] = useState(sessionKey);
  const [enlace, setEnlace] = useState<EventoEnlaceCompartido | null>(null);
  const [loadedKey, setLoadedKey] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const [busyAction, setBusyAction] = useState<BusyAction>(null);
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const [confirmarDesactivar, setConfirmarDesactivar] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const mountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const copiedTimerRef = useRef<number | undefined>(undefined);
  const shareInFlightRef = useRef(false);

  if (sessionKey !== prevSessionKey) {
    setPrevSessionKey(sessionKey);
    setEnlace(null);
    setLoadedKey("");
    setLoadFailed(false);
    setBusyAction(null);
    setCopied(false);
    setFeedback("");
    setError("");
    setConfirmarDesactivar(false);
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      window.clearTimeout(copiedTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open) {
      window.clearTimeout(copiedTimerRef.current);
    }
  }, [open]);

  useEffect(() => {
    if (!open || !online || !nombreEvento || !fechaEvento) return;
    if (loadedKey === eventKey || loadFailed) return;

    let cancelled = false;
    const seq = ++requestSeqRef.current;

    void fetchEnlaceCompartidoEvento(nombreEvento, fechaEvento)
      .then((result) => {
        if (cancelled || !mountedRef.current || seq !== requestSeqRef.current) {
          return;
        }
        if (result.error) {
          setError(result.error);
          setLoadFailed(true);
        } else {
          const activo =
            result.enlace && result.enlace.activo ? result.enlace : null;
          setEnlace(activo);
          setError("");
          setLoadedKey(eventKey);
        }
      })
      .catch(() => {
        if (cancelled || !mountedRef.current || seq !== requestSeqRef.current) {
          return;
        }
        setError("No se pudo consultar el enlace en vivo. Intenta de nuevo.");
        setLoadFailed(true);
      });

    return () => {
      cancelled = true;
    };
  }, [
    open,
    online,
    nombreEvento,
    fechaEvento,
    eventKey,
    loadedKey,
    loadFailed,
    retryTick,
  ]);

  const urlPublica =
    enlace?.token && typeof window !== "undefined"
      ? `${window.location.origin}/ver/${enlace.token}`
      : "";

  const expiracionTexto = enlace?.expira_en
    ? formatearExpiracionCR(enlace.expira_en)
    : "";

  const marcarCopiadoTemporal = useCallback(() => {
    window.clearTimeout(copiedTimerRef.current);
    setCopied(true);
    copiedTimerRef.current = window.setTimeout(() => {
      if (mountedRef.current) {
        setCopied(false);
      }
    }, COPIED_RESET_MS);
  }, []);

  const handleReintentarCarga = () => {
    if (!online) return;
    setError("");
    setLoadFailed(false);
    setRetryTick((prev) => prev + 1);
  };

  const handleCrearORegenerar = async (regenerar: boolean) => {
    if (busyAction !== null) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setError(
        regenerar
          ? "Sin conexión. Necesitas internet para generar un nuevo enlace."
          : "Sin conexión. Necesitas internet para crear el enlace en vivo.",
      );
      return;
    }

    const seq = ++requestSeqRef.current;
    setBusyAction(regenerar ? "regenerar" : "crear");
    setError("");
    setFeedback("");
    setConfirmarDesactivar(false);

    try {
      const result = await crearORecuperarEnlaceEvento({
        nombre_evento: nombreEvento,
        fecha_evento: fechaEvento,
        regenerar,
      });
      if (!mountedRef.current || seq !== requestSeqRef.current) return;
      if ("enlace" in result) {
        window.clearTimeout(copiedTimerRef.current);
        setCopied(false);
        setEnlace(result.enlace);
        setLoadFailed(false);
        setLoadedKey(eventKey);
        setFeedback(
          regenerar
            ? "Se generó un nuevo enlace. El enlace anterior dejó de funcionar."
            : "Enlace en vivo listo para compartir.",
        );
      } else {
        setError(
          result.error || "No se pudo crear el enlace en vivo. Intenta de nuevo.",
        );
      }
    } catch {
      if (!mountedRef.current || seq !== requestSeqRef.current) return;
      setError("No se pudo conectar con el servidor. Intenta de nuevo.");
    } finally {
      if (mountedRef.current && seq === requestSeqRef.current) {
        setBusyAction(null);
      }
    }
  };

  const handleCompartirEnlace = async () => {
    if (!urlPublica || busyAction !== null || shareInFlightRef.current) return;
    setError("");
    setFeedback("");
    setConfirmarDesactivar(false);

    if (
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function"
    ) {
      shareInFlightRef.current = true;
      setBusyAction("compartir");
      try {
        await navigator.share({
          title: nombreEvento
            ? `${nombreEvento} · Vista en vivo`
            : "Vista en vivo del evento",
          text: `Sigue en vivo los ingresos de ${nombreEvento || "este evento"}:`,
          url: urlPublica,
        });
        return;
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") {
          return;
        }
        // Fallback to copying if native share fails
      } finally {
        shareInFlightRef.current = false;
        if (mountedRef.current) {
          setBusyAction(null);
        }
      }
    }

    const ok = await copiarTextoAlPortapapeles(urlPublica, containerRef.current);
    if (!mountedRef.current) return;
    if (!ok) {
      setError("No se pudo copiar el enlace al portapapeles.");
      return;
    }
    marcarCopiadoTemporal();
    setFeedback("Enlace copiado");
  };

  const handleCopiarEnlace = async () => {
    if (!urlPublica || busyAction !== null) return;
    setError("");
    setFeedback("");

    const ok = await copiarTextoAlPortapapeles(urlPublica, containerRef.current);
    if (!mountedRef.current) return;
    if (!ok) {
      setError("No se pudo copiar el enlace al portapapeles.");
      return;
    }
    marcarCopiadoTemporal();
  };

  const handleRevocarEnlace = async () => {
    if (busyAction !== null) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setError("Sin conexión. Necesitas internet para desactivar el enlace.");
      return;
    }

    const seq = ++requestSeqRef.current;
    setBusyAction("revocar");
    setError("");
    setFeedback("");

    try {
      const result = await revocarEnlaceEvento({
        nombre_evento: nombreEvento,
        fecha_evento: fechaEvento,
      });
      if (!mountedRef.current || seq !== requestSeqRef.current) return;
      if ("ok" in result && result.ok) {
        window.clearTimeout(copiedTimerRef.current);
        setCopied(false);
        setEnlace(null);
        setConfirmarDesactivar(false);
        setLoadedKey(eventKey);
        setFeedback("Enlace desactivado.");
      } else {
        setError(
          ("error" in result && result.error) ||
            "No se pudo desactivar el enlace. Intenta de nuevo.",
        );
      }
    } catch {
      if (!mountedRef.current || seq !== requestSeqRef.current) return;
      setError("No se pudo conectar con el servidor. Intenta de nuevo.");
    } finally {
      if (mountedRef.current && seq === requestSeqRef.current) {
        setBusyAction(null);
      }
    }
  };

  const hasLoadedCurrent = loadedKey === eventKey;
  const isInitialLoading =
    open &&
    online &&
    Boolean(nombreEvento && fechaEvento) &&
    !hasLoadedCurrent &&
    !loadFailed;
  const busy = busyAction !== null;

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Compartir vista en vivo"
      swipeToClose
    >
      <div ref={containerRef} className={styles.stack}>
        <div className={styles.summary}>
          <div className={styles.summaryMeta}>
            <strong>{nombreEvento}</strong>
            <span>{fechaTexto(fechaEvento)}</span>
          </div>
        </div>

        <p className={styles.privacyNote}>
          Solo lectura, actualización automática. Muestra nombre, placa, hora y
          puesto de ingreso (oculta la cédula).
        </p>

        {!online && (
          <p className={styles.offlineNotice} role="status">
            <WifiOff size={16} aria-hidden />
            <span>
              {enlace
                ? "Sin conexión. Puedes copiar o compartir este enlace, pero necesitas internet para cambiarlo o desactivarlo."
                : "Sin conexión. Conéctate a internet para consultar o crear el enlace en vivo."}
            </span>
          </p>
        )}

        {isInitialLoading ? (
          <div
            className={styles.card}
            role="status"
            aria-label="Cargando estado del enlace"
          >
            <div className={styles.skeletonStack}>
              <div className={styles.skeletonLine} />
              <div className={styles.skeletonLineShort} />
              <div className={styles.skeletonBtn} />
            </div>
          </div>
        ) : loadFailed && !enlace ? (
          <div className={styles.card}>
            <button
              type="button"
              className={styles.primaryBtn}
              disabled={!online}
              onClick={handleReintentarCarga}
            >
              <RefreshCw size={18} aria-hidden />
              Reintentar
            </button>
          </div>
        ) : !hasLoadedCurrent && !online ? null : !enlace ? (
          <div className={styles.card}>
            <div className={styles.inactiveHead}>
              <span className={styles.cardIcon} aria-hidden>
                <Radio size={20} />
              </span>
              <div className={styles.inactiveCopy}>
                <h3>Sin enlace activo</h3>
                <p>Crea un enlace para que otros vean los ingresos al instante.</p>
              </div>
            </div>

            <button
              type="button"
              className={styles.primaryBtn}
              disabled={!online || busy}
              onClick={() => void handleCrearORegenerar(false)}
            >
              {busyAction === "crear" ? (
                <LoaderCircle size={18} className={styles.spin} aria-hidden />
              ) : (
                <Link2 size={18} aria-hidden />
              )}
              {busyAction === "crear"
                ? "Creando enlace…"
                : "Crear enlace en vivo"}
            </button>
          </div>
        ) : (
          <>
            <div className={styles.card}>
              <div className={styles.statusRow}>
                <span className={styles.activeBadge}>
                  <span className={styles.liveDot} aria-hidden />
                  Enlace activo
                </span>
                {expiracionTexto && (
                  <span className={styles.expiryText}>
                    <Clock size={13} aria-hidden />
                    Expira: {expiracionTexto}
                  </span>
                )}
              </div>

              <div className={styles.urlBox} title={urlPublica}>
                <Link2 size={15} aria-hidden />
                <span className={styles.urlText}>{urlPublica}</span>
              </div>

              <div className={styles.cardActions}>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  disabled={!urlPublica || busy}
                  onClick={() => void handleCompartirEnlace()}
                >
                  {busyAction === "compartir" ? (
                    <LoaderCircle
                      size={18}
                      className={styles.spin}
                      aria-hidden
                    />
                  ) : (
                    <Share2 size={18} aria-hidden />
                  )}
                  {busyAction === "compartir"
                    ? "Abriendo opciones…"
                    : "Compartir enlace"}
                </button>

                <button
                  type="button"
                  className={styles.secondaryBtn}
                  data-copied={copied ? "true" : undefined}
                  disabled={!urlPublica || busy}
                  onClick={() => void handleCopiarEnlace()}
                >
                  {copied ? (
                    <Check size={16} aria-hidden />
                  ) : (
                    <Copy size={16} aria-hidden />
                  )}
                  {copied ? "¡Copiado!" : "Copiar enlace"}
                </button>
              </div>
            </div>

            {!confirmarDesactivar ? (
              <div className={styles.footerControls}>
                <button
                  type="button"
                  className={styles.controlBtn}
                  disabled={!online || busy}
                  onClick={() => void handleCrearORegenerar(true)}
                >
                  {busyAction === "regenerar" ? (
                    <LoaderCircle
                      size={15}
                      className={styles.spin}
                      aria-hidden
                    />
                  ) : (
                    <RefreshCw size={15} aria-hidden />
                  )}
                  {busyAction === "regenerar"
                    ? "Generando…"
                    : "Generar nuevo enlace"}
                </button>

                <button
                  type="button"
                  className={styles.controlDangerBtn}
                  disabled={!online || busy}
                  onClick={() => {
                    setError("");
                    setFeedback("");
                    setConfirmarDesactivar(true);
                  }}
                >
                  <Link2Off size={15} aria-hidden />
                  Desactivar enlace
                </button>
              </div>
            ) : (
              <div className={styles.inlineConfirm} role="alert">
                <p>
                  ¿Desactivar este enlace? Quienes lo tengan dejarán de ver la
                  lista en vivo.
                </p>
                <div className={styles.inlineConfirmActions}>
                  <button
                    type="button"
                    className={styles.dangerBtn}
                    disabled={!online || busy}
                    onClick={() => void handleRevocarEnlace()}
                  >
                    {busyAction === "revocar" && (
                      <LoaderCircle
                        size={16}
                        className={styles.spin}
                        aria-hidden
                      />
                    )}
                    {busyAction === "revocar"
                      ? "Desactivando…"
                      : "Sí, desactivar"}
                  </button>
                  <button
                    type="button"
                    className={styles.cancelBtn}
                    disabled={busy}
                    onClick={() => setConfirmarDesactivar(false)}
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {feedback && (
          <p className={styles.feedback} role="status" aria-live="polite">
            {feedback}
          </p>
        )}

        {error && (
          <p className={styles.error} role="alert">
            <TriangleAlert size={15} aria-hidden />
            <span>{error}</span>
          </p>
        )}
      </div>
    </BottomSheet>
  );
}
