"use client";

import { useEffect, useRef, useState } from "react";
import { Download, FileCheck2, FileDown, FileSpreadsheet, Share2 } from "lucide-react";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { pantallaTime, type PantallaReport } from "@/lib/pantallas";
import { useOnline } from "@/lib/use-online";
import styles from "./pantalla-pdf-sheet.module.css";

export type PantallaExportFormat = "pdf" | "sheets";

export function PantallaPdfSheet({
  reports,
  initialFormat = "pdf",
  onClose,
}: {
  reports: PantallaReport[];
  initialFormat?: PantallaExportFormat;
  onClose: () => void;
}) {
  const online = useOnline();
  const [format, setFormat] = useState<PantallaExportFormat>(initialFormat);
  const [selected, setSelected] = useState(() => new Set(reports.map(report => report.id)));
  const [file, setFile] = useState<File | null>(null);
  const [generatedFormat, setGeneratedFormat] = useState<PantallaExportFormat>(initialFormat);
  const [busy, setBusy] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const controller = useRef<AbortController | null>(null);
  const shareInFlight = useRef(false);
  const mounted = useRef(false);
  const readyHeading = useRef<HTMLHeadingElement>(null);
  const selectedReports = reports.filter(report => selected.has(report.id));
  const allSelected = selectedReports.length === reports.length;
  const requiresOnline = format === "pdf";
  const canShare = !!file && typeof navigator !== "undefined"
    && typeof navigator.share === "function"
    && typeof navigator.canShare === "function"
    && navigator.canShare({ files: [file] });

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      controller.current?.abort();
    };
  }, []);

  useEffect(() => { if (file) readyHeading.current?.focus(); }, [file]);

  function close() {
    controller.current?.abort();
    onClose();
  }

  async function generate() {
    if (controller.current || !selectedReports.length || (requiresOnline && !online)) return;
    if (format === "sheets") {
      setBusy(true);
      setError("");
      setMessage("");
      setProgress("Preparando archivo para Google Sheets…");
      try {
        const { createPantallasSheet } = await import("@/lib/pantallas-sheets");
        const result = createPantallasSheet(selectedReports);
        if (mounted.current) {
          setGeneratedFormat("sheets");
          setFile(result);
        }
      } catch (cause) {
        if (mounted.current) {
          setError(cause instanceof Error ? cause.message : "No se pudo crear el archivo para Google Sheets.");
        }
      } finally {
        if (mounted.current) { setBusy(false); setProgress(""); }
      }
      return;
    }

    const task = new AbortController();
    controller.current = task;
    setBusy(true);
    setError("");
    setMessage("");
    setProgress("Preparando PDF…");
    let generatorLoaded = false;
    try {
      const { createPantallasPdf } = await import("@/lib/pantallas-pdf");
      generatorLoaded = true;
      if (task.signal.aborted) return;
      const result = await createPantallasPdf(selectedReports, {
        signal: task.signal,
        onProgress: text => { if (mounted.current && !task.signal.aborted) setProgress(text); },
      });
      if (mounted.current && !task.signal.aborted) {
        setGeneratedFormat("pdf");
        setFile(result);
      }
    } catch (cause) {
      if (mounted.current && !task.signal.aborted) {
        setError(generatorLoaded && cause instanceof Error ? cause.message : "No se pudo crear el PDF. Revisa la conexión y vuelve a intentarlo.");
      }
    } finally {
      if (controller.current === task) controller.current = null;
      if (mounted.current && !task.signal.aborted) { setBusy(false); setProgress(""); }
    }
  }

  async function share() {
    if (!file || shareInFlight.current) return;
    shareInFlight.current = true;
    setSharing(true);
    setError("");
    setMessage("");
    try {
      // The file is already prepared: keep the system picker in the tap's user activation.
      await navigator.share({ files: [file] });
    } catch (cause) {
      if (mounted.current && !(cause instanceof Error && cause.name === "AbortError")) {
        setError("No se pudieron abrir las opciones. Puedes reintentar o descargar el archivo.");
      }
    } finally {
      shareInFlight.current = false;
      if (mounted.current) setSharing(false);
    }
  }

  function download() {
    if (!file || sharing) return;
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    document.body.append(link);
    try {
      link.click();
      setError("");
      setMessage(generatedFormat === "sheets"
        ? "Descarga iniciada. Ábrelo en Google Sheets (o súbelo a Google Drive → Abrir con Hojas de cálculo) para ver las fotos con =IMAGE(...)."
        : "Descarga iniciada. Si se abre una vista previa, usa sus opciones para guardar el PDF.");
    } finally {
      link.remove();
      // Give mobile download managers time to consume the URL, even if this panel closes.
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    }
  }

  const isSheets = (file ? generatedFormat : format) === "sheets";

  return <BottomSheet open onClose={close} title={file ? (isSheets ? "Hoja preparada" : "PDF preparado") : (isSheets ? "Crear Google Sheets" : "Crear PDF")}>
    <div className={styles.content}>
      {file ? <>
        <div className={styles.ready}>
          <FileCheck2 size={28} aria-hidden="true" />
          <h3 ref={readyHeading} tabIndex={-1}>{isSheets ? "Tu hoja está lista" : "Tu PDF está listo"}</h3>
          <p>{selectedReports.length} {selectedReports.length === 1 ? "casita seleccionada" : "casitas seleccionadas"}</p>
          <p className={styles.filename}>{file.name}</p>
        </div>
        <p className={styles.description}>{isSheets
          ? "Ábrelo directamente en Google Sheets (o súbelo a Google Drive → Abrir con Hojas de cálculo) para que las fórmulas =IMAGE(...) carguen las fotos automáticamente."
          : canShare
            ? "Abre las opciones del móvil y elige dónde guardar el PDF. En iPhone, selecciona Guardar en Archivos."
            : "Descarga el PDF para guardarlo en tu dispositivo."}</p>
        <div className={styles.actions}>
          {canShare && <button type="button" className={styles.primary} disabled={sharing} onClick={() => void share()}><Share2 size={19} aria-hidden="true" />{sharing ? "Abriendo opciones…" : isSheets ? "Guardar / compartir hoja" : "Guardar / compartir PDF"}</button>}
          <button type="button" className={canShare ? styles.secondary : styles.primary} disabled={sharing} onClick={download}><Download size={19} aria-hidden="true" />{isSheets ? "Descargar hoja (.xlsx)" : "Descargar PDF"}</button>
          <button type="button" className={styles.secondary} disabled={sharing} onClick={() => { setFile(null); setError(""); setMessage(""); }}>Cambiar selección</button>
        </div>
      </> : <>
        <div className={styles.formatSwitch} role="group" aria-label="Formato de exportación">
          <button type="button" className={styles.formatBtn} aria-pressed={format === "pdf"} disabled={busy} onClick={() => { setFormat("pdf"); setError(""); }}><FileDown size={17} aria-hidden="true" />PDF</button>
          <button type="button" className={styles.formatBtn} aria-pressed={format === "sheets"} disabled={busy} onClick={() => { setFormat("sheets"); setError(""); }}><FileSpreadsheet size={17} aria-hidden="true" />Google Sheets</button>
        </div>
        <p className={styles.description}>{isSheets
          ? "Genera una hoja (.xlsx) con el diseño del PDF y fórmulas reales =IMAGE(...) para que Google Sheets muestre las fotos automáticamente (en CSV, Sheets las deja como texto)."
          : "Selecciona las casitas que quieres incluir en el PDF. Cada casita usa la foto más reciente de cada una de sus pantallas."}</p>
        <div className={styles.toolbar}>
          <strong role="status">{selectedReports.length} de {reports.length} seleccionados</strong>
          <button type="button" className={styles.secondary} disabled={busy || !reports.length} onClick={() => { setSelected(new Set(allSelected ? [] : reports.map(report => report.id))); setError(""); }}>{allSelected ? "Quitar todos" : "Seleccionar todos"}</button>
        </div>
        <fieldset className={styles.selection} disabled={busy}>
          <legend className={styles.legend}>Reportes que se incluirán en el archivo</legend>
          {reports.map(report => <label className={styles.report} key={report.id}>
            <input name="reportes-pdf" className={styles.checkbox} type="checkbox" checked={selected.has(report.id)} onChange={() => {
              setSelected(previous => { const next = new Set(previous); if (next.has(report.id)) next.delete(report.id); else next.add(report.id); return next; });
              setError("");
            }} />
            <span className={styles.reportText}>
              <span className={styles.reportTitle}><strong>Casita {report.numero_casita}</strong><span>#{report.id}</span></span>
              <span>{pantallaTime(report.fecha_hora)} · {report.nombre_usuario}</span>
              <span>{report.fotos.length} {report.fotos.length === 1 ? "foto" : "fotos"} · {report.fotos.map(photo => photo.ubicacion).join(", ")}</span>
            </span>
          </label>)}
        </fieldset>
        <div className={styles.actions}>
          {requiresOnline && !online && <p role="status" className={styles.status}>Sin conexión. Conéctate para descargar las fotos y crear el PDF, o cambia a Google Sheets.</p>}
          <button type="button" className={styles.primary} disabled={busy || (requiresOnline && !online) || !selectedReports.length} onClick={() => void generate()}>
            {isSheets ? <FileSpreadsheet size={19} aria-hidden="true" /> : <FileDown size={19} aria-hidden="true" />}
            {busy ? (isSheets ? "Creando hoja…" : "Creando PDF…") : requiresOnline && !online ? "Sin conexión" : isSheets ? `Crear Google Sheets (${selectedReports.length})` : `Crear PDF (${selectedReports.length})`}
          </button>
          {busy && <button type="button" className={styles.secondary} onClick={close}>Cancelar</button>}
        </div>
      </>}
      <p role="status" aria-live="polite" className={styles.status}>{progress || message}</p>
      {error && <p role="alert" className={styles.error}>{error}</p>}
    </div>
  </BottomSheet>;
}
