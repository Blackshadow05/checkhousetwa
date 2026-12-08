"use client";

import { useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  Download,
  LoaderCircle,
  Share2,
  Table2,
} from "lucide-react";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import {
  filtrarInvitadosExportacion,
  generarTsvGoogleSheets,
  nombreArchivoXlsxEvento,
  type AlcanceExportacion,
} from "@/lib/eventos-export";
import { crearArchivoXlsxEvento } from "@/lib/eventos-xlsx";
import { invitadoAsistio, tipoInvitadoEfectivo } from "@/lib/eventos-invitados";
import { fechaTexto } from "@/lib/fechas";
import type { EventoInvitadoRow } from "@/types/database";
import styles from "./eventos-export-sheet.module.css";

function puedeCompartirArchivo(file: File | null): boolean {
  if (!file) return false;
  try {
    return (
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function" &&
      typeof navigator.canShare === "function" &&
      navigator.canShare({ files: [file] })
    );
  } catch {
    return false;
  }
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

export function EventosExportSheet({
  open,
  onClose,
  nombreEvento,
  fechaEvento,
  invitados,
  alcanceInicial = "todos",
}: {
  open: boolean;
  onClose: () => void;
  nombreEvento: string;
  fechaEvento: string;
  invitados: readonly EventoInvitadoRow[];
  alcanceInicial?: AlcanceExportacion;
}) {
  const [alcance, setAlcance] = useState<AlcanceExportacion>(alcanceInicial);
  const [wasOpen, setWasOpen] = useState(open);
  const [sharing, setSharing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const shareInFlight = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);

  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setAlcance(alcanceInicial);
      setCopied(false);
      setFeedback("");
      setError("");
    }
  }

  const totalCount = invitados.length;
  const { ingresaronCount, proveedoresCount } = useMemo(() => {
    let ingresaron = 0;
    let proveedores = 0;
    for (const item of invitados) {
      if (invitadoAsistio(item)) ingresaron += 1;
      if (tipoInvitadoEfectivo(item.tipo) === "Proveedor") proveedores += 1;
    }
    return { ingresaronCount: ingresaron, proveedoresCount: proveedores };
  }, [invitados]);
  const pendientesCount = totalCount - ingresaronCount;

  const listaExportar = useMemo(
    () => filtrarInvitadosExportacion(invitados, alcance),
    [invitados, alcance],
  );

  const archivoXlsx = useMemo(() => {
    if (!open || listaExportar.length === 0) return null;
    const nombre = nombreArchivoXlsxEvento(nombreEvento, fechaEvento, alcance);
    return crearArchivoXlsxEvento(
      listaExportar,
      nombre,
      nombreEvento || "Invitados",
    );
  }, [open, listaExportar, nombreEvento, fechaEvento, alcance]);

  const canShareXlsx = puedeCompartirArchivo(archivoXlsx);
  const sinFilas = listaExportar.length === 0;

  const cambiarAlcance = (nuevo: AlcanceExportacion) => {
    setAlcance(nuevo);
    setCopied(false);
    setFeedback("");
    setError("");
  };

  const handleCompartirXlsx = async () => {
    if (!archivoXlsx || shareInFlight.current) return;
    shareInFlight.current = true;
    setSharing(true);
    setError("");
    setFeedback("");
    try {
      await navigator.share({
        files: [archivoXlsx],
        title: nombreEvento,
      });
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === "AbortError")) {
        setError(
          "No se pudieron abrir las opciones. Puedes descargar el archivo para Google Sheets.",
        );
      }
    } finally {
      shareInFlight.current = false;
      setSharing(false);
    }
  };

  const handleDescargarXlsx = () => {
    if (!archivoXlsx || sharing) return;
    setError("");
    const url = URL.createObjectURL(archivoXlsx);
    const link = document.createElement("a");
    link.href = url;
    link.download = archivoXlsx.name;
    document.body.append(link);
    try {
      link.click();
      setFeedback(
        "Archivo guardado. Tócalo para abrirlo directo en Google Sheets.",
      );
    } finally {
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    }
  };

  const handleCopiarTabla = async () => {
    if (sinFilas || sharing) return;
    setError("");
    setFeedback("");
    const tsv = generarTsvGoogleSheets(listaExportar);
    const ok = await copiarTextoAlPortapapeles(tsv, containerRef.current);
    if (!ok) {
      setError(
        "No se pudo copiar al portapapeles. Usa la opción de guardar archivo para abrirlo directo en Google Sheets.",
      );
      return;
    }
    setCopied(true);
    setFeedback(
      `Tabla copiada (${listaExportar.length} ${listaExportar.length === 1 ? "persona" : "personas"}). Pégala en la celda A1 de tu hoja.`,
    );
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Guardar en Google Sheets"
      swipeToClose
    >
      <div ref={containerRef} className={styles.stack}>
        <div className={styles.summary}>
          <div className={styles.summaryMeta}>
            <strong>{nombreEvento}</strong>
            <span>
              {fechaTexto(fechaEvento)} · {ingresaronCount} ingresaron ·{" "}
              {pendientesCount} pendientes
              {proveedoresCount > 0 ? ` · ${proveedoresCount} prov.` : ""}
            </span>
          </div>
          <span className={styles.countBadge}>
            {listaExportar.length}{" "}
            {listaExportar.length === 1 ? "persona" : "personas"}
          </span>
        </div>

        <div className={styles.scopeSection}>
          <p className={styles.sectionLabel}>Incluir en la hoja</p>
          <div
            className={styles.scopeGroup}
            role="group"
            aria-label="Registros a exportar"
          >
            <button
              type="button"
              className={styles.scopeBtn}
              aria-pressed={alcance === "todos"}
              onClick={() => cambiarAlcance("todos")}
            >
              <strong>{totalCount}</strong>
              <span>Todos</span>
            </button>
            <button
              type="button"
              className={styles.scopeBtn}
              aria-pressed={alcance === "ingresaron"}
              onClick={() => cambiarAlcance("ingresaron")}
            >
              <strong>{ingresaronCount}</strong>
              <span>Ingresaron</span>
            </button>
            <button
              type="button"
              className={styles.scopeBtn}
              aria-pressed={alcance === "pendientes"}
              onClick={() => cambiarAlcance("pendientes")}
            >
              <strong>{pendientesCount}</strong>
              <span>Pendientes</span>
            </button>
          </div>
        </div>

        {sinFilas && (
          <p className={styles.emptyNotice} role="status">
            No hay personas en este filtro para exportar.
          </p>
        )}

        <div className={styles.optionCard}>
          <div className={styles.optionHead}>
            <span
              className={`${styles.optionIcon} ${styles.optionIconSheets}`}
              aria-hidden
            >
              <Table2 size={20} />
            </span>
            <div className={styles.optionCopy}>
              <h3>Google Sheets</h3>
              <p>Incluye tipo y notas, listo para Google Sheets.</p>
            </div>
          </div>

          <div className={styles.cardActions}>
            {canShareXlsx ? (
              <>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  disabled={sinFilas || sharing}
                  onClick={() => void handleCompartirXlsx()}
                >
                  {sharing ? (
                    <LoaderCircle size={18} className={styles.spin} aria-hidden />
                  ) : (
                    <Share2 size={18} aria-hidden />
                  )}
                  {sharing
                    ? "Abriendo opciones…"
                    : "Abrir o guardar en Google Sheets"}
                </button>
                <div className={styles.actionPair}>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    disabled={sinFilas || sharing}
                    onClick={handleDescargarXlsx}
                  >
                    <Download size={16} aria-hidden />
                    Descargar hoja
                  </button>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    data-copied={copied ? "true" : undefined}
                    disabled={sinFilas || sharing}
                    onClick={() => void handleCopiarTabla()}
                  >
                    {copied ? (
                      <Check size={16} aria-hidden />
                    ) : (
                      <Copy size={16} aria-hidden />
                    )}
                    {copied ? "Copiada" : "Copiar tabla"}
                  </button>
                </div>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  disabled={sinFilas || sharing}
                  onClick={handleDescargarXlsx}
                >
                  <Download size={18} aria-hidden />
                  Guardar para Google Sheets
                </button>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  data-copied={copied ? "true" : undefined}
                  disabled={sinFilas || sharing}
                  onClick={() => void handleCopiarTabla()}
                >
                  {copied ? (
                    <Check size={16} aria-hidden />
                  ) : (
                    <Copy size={16} aria-hidden />
                  )}
                  {copied ? "Tabla copiada al portapapeles" : "Copiar tabla para pegar"}
                </button>
              </>
            )}
          </div>
        </div>

        {feedback && (
          <p className={styles.feedback} role="status" aria-live="polite">
            {feedback}
          </p>
        )}

        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
      </div>
    </BottomSheet>
  );
}
