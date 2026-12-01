"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Camera, Download, Eraser, Images, LoaderCircle, Share2, Sparkles, TriangleAlert, X } from "lucide-react";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { SegmentIndicator } from "@/components/ui/segment-indicator";
import {
  elegirChroma,
  quitarFondoChroma,
  quitarFondoLocal,
  TOLERANCIA_INICIAL,
  TOLERANCIA_MAX,
  TOLERANCIA_MIN,
  type ChromaFondo,
} from "@/lib/quitar-fondo";
import { revisionPhotoDimensions } from "@/lib/revision-photo-format";
import { useOnline } from "@/lib/use-online";
import styles from "./escanear-menu-screen.module.css";
import own from "./editar-imagen-screen.module.css";

const LOCAL_MAX_SIDE = 1600;
const IA_MAX_SIDE = 1024;
const IA_MAX_MS = 120_000;
const NOMBRE = "sin-fondo.png";

type Vista = "local" | "ia";
type Resultado = { url: string; blob: Blob };
type FaseIa = "nada" | "procesando" | "error" | "listo";

async function cargarImagen(file: Blob) {
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(source);
  }
}

async function convertirChromaATransparente(blob: Blob, chroma: ChromaFondo) {
  const image = await cargarImagen(blob);
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("canvas");
  context.drawImage(image, 0, 0);
  const data = context.getImageData(0, 0, canvas.width, canvas.height);
  context.putImageData(quitarFondoChroma(data, chroma), 0, 0);
  return aBlob(canvas, "image/png");
}

function lienzo(image: HTMLImageElement, maxSide: number, relleno?: string) {
  const { width, height } = revisionPhotoDimensions(image.naturalWidth, image.naturalHeight, maxSide);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("canvas");
  if (relleno) { context.fillStyle = relleno; context.fillRect(0, 0, width, height); }
  context.drawImage(image, 0, 0, width, height);
  return { canvas, context };
}

function aBlob(canvas: HTMLCanvasElement, type: string, quality?: number) {
  return new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error("encode"))), type, quality));
}

export function EditarImagenFeature({ onOpen }: { onOpen: () => void }) {
  return <button type="button" className="pantalla-feature" onClick={onOpen}>
    <span className="pantalla-feature-icon"><Eraser size={27} aria-hidden /></span>
    <span><strong>Editar imagen</strong><small>Quitar el fondo conservando sujeto y letras</small></span>
    <ArrowRight size={21} aria-hidden />
  </button>;
}

export function EditarImagenScreen({ onBack }: { onBack: () => void }) {
  const online = useOnline();
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const ticket = useRef(0);
  const renderTicket = useRef(0);
  const imagen = useRef<HTMLImageElement | null>(null);
  const fuente = useRef<ImageData | null>(null);
  const salida = useRef<HTMLCanvasElement | null>(null);
  const controlador = useRef<AbortController | null>(null);
  const urls = useRef(new Set<string>());
  const revokeTimers = useRef(new Set<number>());
  const ultimoLocal = useRef<string | undefined>(undefined);
  const compartiendoRef = useRef(false);
  const mounted = useRef(false);
  const [cargando, setCargando] = useState(false);
  const [listo, setListo] = useState(false);
  const [error, setError] = useState("");
  const [errorLocal, setErrorLocal] = useState("");
  const [tolerancia, setTolerancia] = useState(TOLERANCIA_INICIAL);
  const [local, setLocal] = useState<Resultado | null>(null);
  const [vista, setVista] = useState<Vista>("local");
  const [faseIa, setFaseIa] = useState<FaseIa>("nada");
  const [ia, setIa] = useState<Resultado | null>(null);
  const [errorIa, setErrorIa] = useState("");
  const [puedeCompartir, setPuedeCompartir] = useState(false);
  const [compartiendo, setCompartiendo] = useState(false);
  const [confirmarDescarte, setConfirmarDescarte] = useState(false);

  const crearUrl = useCallback((blob: Blob) => {
    const url = URL.createObjectURL(blob);
    urls.current.add(url);
    return url;
  }, []);
  const soltarUrl = useCallback((url: string | undefined) => {
    if (!url) return;
    URL.revokeObjectURL(url);
    urls.current.delete(url);
  }, []);

  const renderLocal = useCallback(async (valor: number, id: number, version: number) => {
    const data = fuente.current;
    const canvas = salida.current;
    if (!data || !canvas) return;
    try {
      const context = canvas.getContext("2d");
      if (!context) throw new Error("canvas");
      context.putImageData(quitarFondoLocal(data, valor), 0, 0);
      const blob = await aBlob(canvas, "image/png");
      if (ticket.current !== id || renderTicket.current !== version) return;
      const url = crearUrl(blob);
      const anterior = ultimoLocal.current;
      ultimoLocal.current = url;
      setErrorLocal("");
      setLocal({ url, blob });
      setPuedeCompartir(typeof navigator.canShare === "function" && navigator.canShare({ files: [new File([blob], NOMBRE, { type: "image/png" })] }));
      if (anterior) {
        const timer = window.setTimeout(() => {
          soltarUrl(anterior);
          revokeTimers.current.delete(timer);
        }, 1000);
        revokeTimers.current.add(timer);
      }
    } catch {
      if (ticket.current === id && renderTicket.current === version) {
        setErrorLocal("No se pudo procesar esta imagen. Ajusta la sensibilidad o prueba con otra imagen.");
      }
    }
  }, [crearUrl, soltarUrl]);

  useEffect(() => {
    if (!listo) return;
    const id = ticket.current;
    const version = ++renderTicket.current;
    const timer = window.setTimeout(() => { void renderLocal(tolerancia, id, version); }, 90);
    return () => {
      window.clearTimeout(timer);
      renderTicket.current += 1;
    };
  }, [listo, tolerancia, renderLocal]);

  const reiniciar = () => {
    controlador.current?.abort();
    ticket.current += 1;
    renderTicket.current += 1;
    imagen.current = null;
    fuente.current = null;
    salida.current = null;
    for (const timer of revokeTimers.current) window.clearTimeout(timer);
    revokeTimers.current.clear();
    for (const url of urls.current) URL.revokeObjectURL(url);
    urls.current.clear();
    ultimoLocal.current = undefined;
    setListo(false); setCargando(false); setError(""); setErrorLocal("");
    setLocal(null); setIa(null); setFaseIa("nada"); setErrorIa(""); setVista("local");
    setConfirmarDescarte(false);
  };

  const elegir = async (file: File | null | undefined) => {
    if (!file) return;
    reiniciar();
    const id = ticket.current;
    setCargando(true);
    try {
      const image = await cargarImagen(file);
      if (ticket.current !== id) return;
      const { canvas, context } = lienzo(image, LOCAL_MAX_SIDE);
      imagen.current = image;
      fuente.current = context.getImageData(0, 0, canvas.width, canvas.height);
      salida.current = canvas;
      setTolerancia(TOLERANCIA_INICIAL);
      setListo(true);
    } catch {
      if (ticket.current === id) setError("No pudimos abrir esta imagen. Prueba con otra.");
    } finally {
      if (ticket.current === id) setCargando(false);
    }
  };

  const probarIa = async () => {
    const image = imagen.current;
    if (!image) return;
    controlador.current?.abort();
    const id = ticket.current;
    const controller = new AbortController();
    controlador.current = controller;
    let agotado = false;
    const timer = window.setTimeout(() => { agotado = true; controller.abort(); }, IA_MAX_MS);
    const fallo = (texto: string) => {
      if (ticket.current !== id) return;
      setErrorIa(texto);
      setFaseIa("error");
    };
    setVista("ia"); setFaseIa("procesando"); setErrorIa("");
    try {
      if (!navigator.onLine) { fallo("Sin conexión. Conéctate para usar la edición con IA."); return; }
      const chroma = fuente.current ? elegirChroma(fuente.current) : "green";
      const body = await aBlob(lienzo(image, IA_MAX_SIDE, "#ffffff").canvas, "image/jpeg", 0.9);
      const response = await fetch("/api/imagenes/quitar-fondo", {
        method: "POST",
        headers: { "Content-Type": "image/jpeg", "X-Chroma-Fondo": chroma },
        body,
        signal: controller.signal,
      });
      if (ticket.current !== id) return;
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: unknown } | null;
        fallo(typeof data?.error === "string" && data.error ? data.error : "No se pudo editar la imagen. Inténtalo de nuevo.");
        return;
      }
      const rawBlob = await response.blob();
      if (ticket.current !== id) return;
      const recorte = response.headers.get("x-fondo-recorte");
      const chromaRespuesta: ChromaFondo =
        response.headers.get("x-chroma-fondo") === "magenta" ? "magenta" : chroma;
      const blob = recorte === "chroma"
        ? await convertirChromaATransparente(rawBlob, chromaRespuesta)
        : rawBlob;
      if (ticket.current !== id) return;
      const url = crearUrl(blob);
      setIa({ url, blob });
      setFaseIa("listo");
    } catch {
      if (controller.signal.aborted && !agotado) return;
      if (agotado) fallo("La edición con IA tardó demasiado. Inténtalo de nuevo.");
      else if (!navigator.onLine) fallo("Sin conexión. Conéctate para usar la edición con IA.");
      else fallo("No se pudo editar la imagen. Revisa tu conexión e inténtalo de nuevo.");
    } finally {
      window.clearTimeout(timer);
    }
  };

  const actual = vista === "ia" ? ia : local;

  const compartir = async () => {
    if (!actual || compartiendoRef.current) return;
    compartiendoRef.current = true;
    setCompartiendo(true);
    setErrorLocal("");
    try {
      await navigator.share({ files: [new File([actual.blob], NOMBRE, { type: "image/png" })] });
    } catch (cause) {
      if (mounted.current && !(cause instanceof Error && cause.name === "AbortError")) {
        setErrorLocal("No se pudieron abrir las opciones para compartir. Puedes usar Guardar.");
      }
    } finally {
      compartiendoRef.current = false;
      if (mounted.current) setCompartiendo(false);
    }
  };

  const guardarArchivo = () => {
    if (!actual || compartiendo) return;
    const url = URL.createObjectURL(actual.blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = NOMBRE;
    document.body.append(link);
    try {
      link.click();
    } finally {
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    }
  };

  useEffect(() => {
    mounted.current = true;
    const abiertas = urls.current;
    const timers = revokeTimers.current;
    return () => {
      mounted.current = false;
      controlador.current?.abort();
      for (const timer of timers) window.clearTimeout(timer);
      timers.clear();
      for (const url of abiertas) URL.revokeObjectURL(url);
    };
  }, []);

  const abierto = listo || cargando || !!error;
  const procesandoIa = vista === "ia" && faseIa === "procesando";

  return <section className={styles.screen} aria-label="Editar imagen">
    <button type="button" className={styles.back} onClick={onBack}><ArrowLeft size={18} aria-hidden />Otros</button>
    <div className={styles.header}>
      <h1>Editar imagen</h1>
      {abierto && <button type="button" className={styles.close} aria-label="Descartar y empezar de nuevo" onClick={() => { if (listo && (local || ia)) setConfirmarDescarte(true); else reiniciar(); }}><X size={20} aria-hidden /></button>}
    </div>
    <input name="foto-camara" ref={camera} type="file" accept="image/*" capture="environment" hidden aria-label="Tomar foto" onChange={event => { void elegir(event.target.files?.[0]); event.target.value = ""; }} />
    <input name="foto-galeria" ref={library} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" hidden aria-label="Elegir imagen" onChange={event => { void elegir(event.target.files?.[0]); event.target.value = ""; }} />

    {!abierto && <div className={styles.start}>
      <span className={styles.mark} aria-hidden><Eraser size={38} strokeWidth={1.6} /></span>
      <p className={own.hint}>Quita el fondo y conserva el sujeto y las letras. Funciona mejor con fondos lisos.</p>
      <div className={styles.actions}>
        <button type="button" className={styles.primary} onClick={() => library.current?.click()}><Images size={21} aria-hidden />Elegir imagen</button>
        <button type="button" className={styles.secondary} onClick={() => camera.current?.click()}><Camera size={21} aria-hidden />Tomar foto</button>
      </div>
    </div>}

    {error && <>
      <p className={styles.error} role="alert"><TriangleAlert size={18} aria-hidden /><span>{error}</span></p>
      <div className={styles.actions}>
        <button type="button" className={styles.primary} onClick={() => library.current?.click()}><Images size={21} aria-hidden />Elegir otra</button>
        <button type="button" className={styles.secondary} onClick={() => camera.current?.click()}><Camera size={21} aria-hidden />Tomar foto</button>
      </div>
    </>}

    {(cargando || listo) && <>
      {faseIa !== "nada" && <div className="pantalla-tabs" aria-label="Resultado">
        <SegmentIndicator activeIndex={vista === "local" ? 0 : 1} />
        <button type="button" aria-pressed={vista === "local"} onClick={() => setVista("local")}>Sin IA</button>
        <button type="button" aria-pressed={vista === "ia"} onClick={() => setVista("ia")}>Con IA</button>
      </div>}
      <div className={`${styles.preview} ${own.checker}`}>
        {actual && <div className={styles.photo} style={{ backgroundImage: `url("${actual.url}")` }} role="img" aria-label="Imagen sin fondo" />}
        {(cargando || procesandoIa) && <span className={styles.sweep} aria-hidden />}
        {(cargando || procesandoIa) && <span className={styles.reading} role="status"><LoaderCircle size={17} className={styles.spin} aria-hidden />{cargando ? "Abriendo imagen…" : "Quitando el fondo con IA…"}</span>}
      </div>

      {vista === "local" && listo && <label className={own.slider}>
        <span><span>Sensibilidad</span><output>{tolerancia}</output></span>
        <input name="tolerancia" type="range" min={TOLERANCIA_MIN} max={TOLERANCIA_MAX} step={1} value={tolerancia} onChange={event => setTolerancia(Number(event.target.value))} />
        <small>Súbela si queda fondo; bájala si se borra parte del sujeto.</small>
      </label>}

      {errorLocal && <p className={styles.error} role="alert"><TriangleAlert size={18} aria-hidden /><span>{errorLocal}</span></p>}

      {vista === "ia" && faseIa === "error" && <>
        <p className={styles.error} role="alert"><TriangleAlert size={18} aria-hidden /><span>{errorIa}</span></p>
        <div className={styles.actions}><button type="button" className={styles.secondary} disabled={!online} onClick={() => void probarIa()}>{online ? "Reintentar con IA" : "Sin conexión"}</button></div>
      </>}

      {listo && <div className={styles.actions}>
        {actual && puedeCompartir && <button type="button" className={styles.primary} disabled={compartiendo} onClick={() => void compartir()}><Share2 size={21} aria-hidden />{compartiendo ? "Abriendo opciones…" : "Compartir"}</button>}
        {actual && <button type="button" className={puedeCompartir ? styles.secondary : styles.primary} disabled={compartiendo} onClick={guardarArchivo}><Download size={21} aria-hidden />Guardar</button>}
        {faseIa === "nada" && <button type="button" className={styles.secondary} disabled={!online} onClick={() => void probarIa()}><Sparkles size={21} aria-hidden />{online ? "Probar con IA" : "Edición con IA requiere conexión"}</button>}
        <button type="button" className={styles.secondary} onClick={() => library.current?.click()}><Images size={21} aria-hidden />Otra imagen</button>
        <button type="button" className={styles.secondary} onClick={() => camera.current?.click()}><Camera size={21} aria-hidden />Tomar foto</button>
      </div>}
    </>}

    <BottomSheet open={confirmarDescarte} onClose={() => setConfirmarDescarte(false)} title="Descartar imagen">
      <div className="admin-confirm">
        <h3>¿Descartar la imagen editada?</h3>
        <p className="pantalla-status">Perderás el resultado actual si todavía no lo has guardado.</p>
        <div className="auth-actions">
          <button type="button" className="secondary-button" onClick={() => setConfirmarDescarte(false)}>Seguir editando</button>
          <button type="button" className="admin-danger-solid" onClick={reiniciar}>Descartar</button>
        </div>
      </div>
    </BottomSheet>
  </section>;
}
