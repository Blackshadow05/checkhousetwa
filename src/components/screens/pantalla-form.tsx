"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowLeftRight, Camera, ChevronLeft, ClipboardCheck, Hash, ImagePlus, LoaderCircle, Maximize2, Pencil, Trash2 } from "lucide-react";
import PhotoSwipe from "photoswipe";
import type { SlideData } from "photoswipe";
import "photoswipe/style.css";
import { checkCurrentUsuario, currentUsuario } from "@/app/actions/usuarios";
import { LoginForm } from "@/components/auth/login-form";
import { createPantalla } from "@/app/actions/pantallas";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { fechaAbreviada } from "@/lib/fechas";
import { CASITAS, CODIGO_PANTALLA_MAX, ESTADOS_PANTALLA, ESTADO_PANTALLA_LABELS, UBICACIONES, actualizarNotasPantallas, codigosEnUbicacion, codigosEquivalentes, consolidarCasita, estadoPorPuntos, habitaciones, limpiarCodigoPantalla, normalizarCodigoPantalla, rastrearPantallasPorCodigo, ubicacionLabel, validarPantalla, type PantallaEstado, type PantallaInput, type PantallaReport } from "@/lib/pantallas";
import { withTimeout } from "@/lib/async-guards";
import styles from "./pantalla-form.module.css";
import { prepareRevisionPhoto } from "@/lib/revision-photos";
import { progresoSubida, uploadPantalla } from "@/lib/pantallas-upload";
import { useOnline } from "@/lib/use-online";
import type { UsuarioShell } from "@/types/database";

type Photo = { id: string; blob: Blob; preview: string; ubicacion: string; estado: PantallaEstado | ""; puntos: number | null; codigo: string; url?: string };
type ClassificationFlow = {
  photo: Photo;
  step: "estado" | "habitacion";
  estado: PantallaEstado | "";
  ubicacion: string;
  puntos: string;
  codigo: string;
  replaceId?: string;
  isDraft: boolean;
};
const PHOTO_ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif";
const FALLBACK_PHOTO_SIZE = { width: 1600, height: 1200 };

function loadPhotoSize(src: string) {
  return new Promise<{ src: string; width: number; height: number }>((resolve) => {
    const image = new Image();
    image.onload = () => resolve({
      src,
      width: image.naturalWidth || FALLBACK_PHOTO_SIZE.width,
      height: image.naturalHeight || FALLBACK_PHOTO_SIZE.height,
    });
    image.onerror = () => resolve({ src, ...FALLBACK_PHOTO_SIZE });
    image.src = src;
  });
}

function safeArea(side: "top" | "right" | "bottom" | "left") {
  const probe = document.createElement("div");
  probe.style.cssText = `position:absolute;visibility:hidden;padding-${side}:env(safe-area-inset-${side},0px)`;
  document.body.append(probe);
  const styles = getComputedStyle(probe);
  const value = Number.parseFloat({
    top: styles.paddingTop,
    right: styles.paddingRight,
    bottom: styles.paddingBottom,
    left: styles.paddingLeft,
  }[side]) || 0;
  probe.remove();
  return value;
}

function closePhotoViewer(viewer: PhotoSwipe | null) {
  if (!viewer || viewer.isDestroying) return;
  if (viewer.opener.isOpen) viewer.close();
  else viewer.on("openingAnimationEnd", () => viewer.close());
}

type DraftRequest = { token: number; tipo: "reporte" | "movimiento"; casita: string };

export function PantallaForm({
  active = true,
  session,
  existingReports = [],
  draftRequest = null,
  onSaved,
  onClose,
}: {
  active?: boolean;
  session?: Pick<UsuarioShell, "id" | "nombre"> | null;
  existingReports?: PantallaReport[];
  draftRequest?: DraftRequest | null;
  onSaved: (message: string) => void;
  onClose: () => void;
}) {
  const online = useOnline();
  const [user, setUser] = useState<{ id: number; nombre: string } | null>(() => session ? { id: session.id, nombre: session.nombre } : null);
  const [checking, setChecking] = useState(() => !session && online);
  const [tipo, setTipo] = useState<"reporte" | "movimiento">(() => draftRequest?.tipo ?? "reporte");
  const [casita, setCasita] = useState(() => draftRequest?.casita ?? ""); const [notas, setNotas] = useState("");
  const [appliedToken, setAppliedToken] = useState(() => draftRequest?.token ?? 0);
  const [movementNotes, setMovementNotes] = useState("");
  const [movementCode, setMovementCode] = useState("");
  const [origen, setOrigen] = useState(""); const [destino, setDestino] = useState("");
  const [origenRoom, setOrigenRoom] = useState(""); const [destinoRoom, setDestinoRoom] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]); const photosRef = useRef(photos);
  useEffect(() => { photosRef.current = photos; }, [photos]);
  const [busy, setBusy] = useState(false); const saving = useRef(false);
  const [error, setError] = useState(""); const [progress, setProgress] = useState("");
  const [uploadPercent, setUploadPercent] = useState<number | null>(null);
  const [classification, setClassification] = useState<ClassificationFlow | null>(null);
  const [photoToDelete, setPhotoToDelete] = useState<Photo | null>(null);
  const draftPreview = useRef<string | null>(null);
  const analysisController = useRef<AbortController | null>(null);
  const preparing = useRef(false);
  const mountedRef = useRef(false);
  const activeRef = useRef(active);
  useEffect(() => { activeRef.current = active; }, [active]);
  const viewerTriggerRef = useRef<HTMLButtonElement>(null);
  const viewerRef = useRef<PhotoSwipe | null>(null);
  const openingViewerRef = useRef(false);
  const addPhotoInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const replacePhotoInputRef = useRef<HTMLInputElement>(null);
  const replacingPhotoId = useRef<string | null>(null);
  const targetRoomRef = useRef<string>("");
  const originAutoFilledRef = useRef(false);
  const codeAutoFilledRef = useRef(false);
  if (draftRequest && draftRequest.token !== appliedToken) {
    setAppliedToken(draftRequest.token);
    const isClean = photos.length === 0 && !notas && !movementNotes && !movementCode && !origen && !destino && !busy && !classification;
    if (isClean) {
      setTipo(draftRequest.tipo);
      setCasita(draftRequest.casita);
      setError("");
    }
  }
  if (!active && photoToDelete) setPhotoToDelete(null);
  if (!online && checking) setChecking(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      closePhotoViewer(viewerRef.current);
    };
  }, []);
  useEffect(() => {
    if (!active) {
      closePhotoViewer(viewerRef.current);
      analysisController.current?.abort();
    }
  }, [active]);
  useEffect(() => {
    if (session || user || !online) return;
    let live = true;
    const timer = window.setTimeout(() => {
      setChecking(true);
      void currentUsuario()
        .then(value => { if (live && value) { setUser(value); setError(""); } })
        .catch(() => { if (live) setError("No se pudo comprobar la sesión."); })
        .finally(() => { if (live) setChecking(false); });
    }, 0);
    return () => { live = false; window.clearTimeout(timer); };
  }, [session, user, online]);
  useEffect(() => () => { for (const photo of photosRef.current) URL.revokeObjectURL(photo.preview); }, []);
  useEffect(() => () => {
    analysisController.current?.abort();
    if (draftPreview.current) URL.revokeObjectURL(draftPreview.current);
  }, []);
  useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => { if (photosRef.current.length || notas || movementNotes || movementCode || preparing.current || draftPreview.current || saving.current) event.preventDefault(); };
    window.addEventListener("beforeunload", handler); return () => window.removeEventListener("beforeunload", handler);
  }, [notas, movementNotes, movementCode]);
  const rooms = habitaciones(casita);
  const currentCasita = useMemo(
    () => casita ? consolidarCasita(existingReports, Number(casita)) : null,
    [existingReports, casita],
  );
  const existingByRoom = useMemo(
    () => new Map(currentCasita?.fotos.map(photo => [photo.ubicacion, photo]) ?? []),
    [currentCasita],
  );
  const noticeByRoom = useMemo(
    () => new Map(currentCasita?.avisos.map(notice => [notice.ubicacion, notice]) ?? []),
    [currentCasita],
  );
  const trackedScreens = useMemo(() => rastrearPantallasPorCodigo(existingReports), [existingReports]);
  const originCodes = useMemo(
    () => origen ? codigosEnUbicacion(existingReports, origen, origenRoom || undefined) : [],
    [existingReports, origen, origenRoom],
  );
  const input: PantallaInput = {
    tipo,
    numero_casita: casita ? Number(casita) : null,
    notas: (tipo === "reporte" ? notas : movementNotes).trim() || null,
    fotos: tipo === "reporte" ? photos.map(p => ({ url: p.url || "", ubicacion: p.ubicacion, estado: p.estado, puntos: p.puntos, codigo: p.estado === "no hay pantalla" ? null : normalizarCodigoPantalla(p.codigo) })) : [],
    origen_ubicacion: origen || null,
    origen_habitacion: origenRoom || null,
    destino_ubicacion: destino || null,
    destino_habitacion: destinoRoom || null,
    codigo_pantalla: tipo === "movimiento" ? normalizarCodigoPantalla(movementCode) : null,
  };
  function updatePhotos(next: Photo[]) {
    const previous = photosRef.current;
    setNotas(current => actualizarNotasPantallas(current, previous, next));
    photosRef.current = next;
    setPhotos(next);
  }
  async function readPhoto(file?: File, previous?: Photo, targetRoom?: string) {
    if (!file || preparing.current || busy || classification || (!previous && photos.length >= habitaciones(casita).length)) return;
    preparing.current = true;
    const controller = new AbortController();
    analysisController.current = controller;
    setBusy(true); setError(""); setProgress("Preparando foto…");
    try {
      const prepared = await prepareRevisionPhoto(file);
      controller.signal.throwIfAborted();
      const assignedRoom = previous?.ubicacion || targetRoom || "";
      const suggestedCode = previous?.codigo || (assignedRoom ? existingByRoom.get(assignedRoom)?.codigo || noticeByRoom.get(assignedRoom)?.codigo || "" : "");
      const photo: Photo = { ...prepared, preview: URL.createObjectURL(prepared.blob), ubicacion: assignedRoom, estado: "", puntos: null, codigo: suggestedCode };
      draftPreview.current = photo.preview;
      // Classification is manual: the user counts the white dots on the preview.
      controller.signal.throwIfAborted();
      setClassification({
        photo,
        step: assignedRoom ? "estado" : "habitacion",
        estado: photo.estado,
        ubicacion: assignedRoom,
        puntos: photo.puntos === null ? "" : String(photo.puntos),
        codigo: suggestedCode,
        replaceId: previous?.id,
        isDraft: true,
      });
    } catch (e) {
      if (draftPreview.current) { URL.revokeObjectURL(draftPreview.current); draftPreview.current = null; }
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "No se pudo preparar la foto.");
    } finally {
      preparing.current = false;
      if (analysisController.current === controller) analysisController.current = null;
      if (mountedRef.current) { setBusy(false); setProgress(""); }
    }
  }
  function triggerRoomPhoto(room: string, source: "camera" | "gallery" | "replace", replaceId?: string) {
    targetRoomRef.current = room;
    if (source === "replace") {
      replacingPhotoId.current = replaceId ?? null;
      replacePhotoInputRef.current?.click();
      return;
    }
    replacingPhotoId.current = null;
    if (source === "camera") addPhotoInputRef.current?.click();
    else galleryInputRef.current?.click();
  }
  function pickPhoto(file?: File) {
    const room = targetRoomRef.current;
    targetRoomRef.current = "";
    void readPhoto(file, undefined, room);
  }
  function replacePhoto(file?: File) {
    const previous = photosRef.current.find(photo => photo.id === replacingPhotoId.current);
    replacingPhotoId.current = null;
    targetRoomRef.current = "";
    if (previous) void readPhoto(file, previous);
  }
  function removePhoto(photo: Photo) {
    URL.revokeObjectURL(photo.preview);
    updatePhotos(photosRef.current.filter(item => item.id !== photo.id));
  }
  function closeClassification() {
    if (draftPreview.current) { URL.revokeObjectURL(draftPreview.current); draftPreview.current = null; }
    setClassification(null);
  }
  function editClassification(photo: Photo) {
    setClassification({
      photo,
      step: "estado",
      estado: photo.estado,
      ubicacion: photo.ubicacion,
      puntos: photo.puntos === null ? "" : String(photo.puntos),
      codigo: photo.codigo,
      isDraft: false,
    });
  }
  function chooseHabitacion(ubicacion: string) {
    const suggested = existingByRoom.get(ubicacion)?.codigo || noticeByRoom.get(ubicacion)?.codigo || "";
    setClassification(current => current ? { ...current, ubicacion, codigo: current.codigo || suggested, step: "estado" } : current);
  }
  function confirmClassification() {
    if (!classification?.estado || !classification.ubicacion) return;
    const { photo, estado, ubicacion, puntos, codigo, replaceId, isDraft } = classification;
    const count = estado === "en buen estado" || estado === "no hay pantalla" || puntos === "" ? null : Number(puntos);
    if (count !== null && (!Number.isSafeInteger(count) || count < 0 || count > 999)) return;
    const cleanCode = estado === "no hay pantalla" ? "" : limpiarCodigoPantalla(codigo);
    const previousId = isDraft ? replaceId : photo.id;
    if (photosRef.current.some(item => item.id !== previousId && item.ubicacion === ubicacion)) return;
    if (cleanCode && photosRef.current.some(item => item.id !== previousId && item.codigo && codigosEquivalentes(item.codigo, cleanCode))) return;
    const updated = { ...photo, estado, ubicacion, puntos: count, codigo: cleanCode };
    const previous = photosRef.current.find(item => item.id === previousId);
    updatePhotos(previous ? photosRef.current.map(item => item.id === previousId ? updated : item) : [...photosRef.current, updated]);
    if (isDraft && previous) URL.revokeObjectURL(previous.preview);
    draftPreview.current = null;
    setClassification(null);
  }
  async function openPhoto(index: number) {
    const currentPhotos = photosRef.current;
    if (!currentPhotos[index] || viewerRef.current || openingViewerRef.current) return;
    openingViewerRef.current = true;
    try {
      const dataSource: SlideData[] = await Promise.all(currentPhotos.map(async (photo, photoIndex) => {
        const sized = await loadPhotoSize(photo.preview);
        return {
          src: sized.src,
          width: sized.width,
          height: sized.height,
          alt: `Foto ${photoIndex + 1} de ${photo.ubicacion}`,
        };
      }));
      if (!activeRef.current || !mountedRef.current) return;
      const viewer = new PhotoSwipe({
        dataSource,
        index,
        padding: {
          top: 60 + safeArea("top"),
          right: safeArea("right"),
          bottom: 40 + safeArea("bottom"),
          left: safeArea("left"),
        },
        mainClass: "evidence-pswp",
        bgOpacity: 1,
        showHideAnimationType: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "none" : "fade",
        wheelToZoom: true,
        closeTitle: "Cerrar imagen",
        zoomTitle: "Ampliar o reducir imagen",
        arrowPrevTitle: "Foto anterior",
        arrowNextTitle: "Foto siguiente",
        indexIndicatorSep: " de ",
        errorMsg: "No se pudo cargar la foto.",
      });
      viewerRef.current = viewer;
      viewer.on("loadComplete", ({ content }) => {
        const image = content.element;
        if (!(image instanceof HTMLImageElement) || !image.naturalWidth) return;
        if (content.data.width === image.naturalWidth && content.data.height === image.naturalHeight) return;
        content.data.width = image.naturalWidth;
        content.data.height = image.naturalHeight;
        viewer.refreshSlideContent(content.index);
      });
      viewer.on("destroy", () => {
        viewerRef.current = null;
        viewerTriggerRef.current?.focus({ preventScroll: true });
      });
      viewer.init();
      viewer.element?.setAttribute("aria-modal", "true");
      viewer.element?.setAttribute("aria-label", `Fotos del reporte de pantallas de casita ${casita}`);
    } finally {
      openingViewerRef.current = false;
    }
  }
  async function submit() {
    if (saving.current || busy || classification) return;
    const invalid = validarPantalla(input); if (invalid) { setError(invalid); return; }
    if (!online) { setError("Conéctate a internet para guardar. Puedes seguir completando el formulario."); return; }
    saving.current = true; setBusy(true); setError("");
    try {
      setProgress("Comprobando sesión…");
      const session = await withTimeout(checkCurrentUsuario(), 20_000, "No se pudo comprobar tu sesión: la conexión está lenta. Intenta guardar de nuevo.");
      if (session.status === "transient_error") {
        throw new Error("No se pudo comprobar tu sesión por un fallo temporal de red. Intenta guardar de nuevo.");
      }
      if (session.status === "inactive") {
        setUser(null);
        throw new Error("Tu sesión venció. Inicia sesión para continuar; conservamos el formulario.");
      }
      const uploaded = [];
      if (tipo === "reporte") for (const [index, photo] of photos.entries()) {
        setProgress(`Subiendo foto ${index + 1} de ${photos.length}…`);
        setUploadPercent(progresoSubida(index, photos.length, photo.url ? 1 : 0));
        const url = photo.url || await uploadPantalla(photo.blob, casita, index + 1, fraction => setUploadPercent(progresoSubida(index, photos.length, fraction)));
        setPhotos(old => old.map(p => p.id === photo.id ? { ...p, url } : p));
        uploaded.push({
          url,
          ubicacion: photo.ubicacion,
          estado: photo.estado,
          puntos: photo.puntos,
          codigo: photo.estado === "no hay pantalla" ? null : normalizarCodigoPantalla(photo.codigo),
        });
      }
      setUploadPercent(null);
      setProgress("Guardando registro…");
      const result = await withTimeout(createPantalla({ ...input, fotos: uploaded }), 45_000, "El guardado tardó demasiado y no pudimos confirmarlo. Revisa el historial antes de volver a guardar.");
      if (!result.saved) throw new Error(result.error || "No se pudo guardar.");
      onSaved(result.warning || (tipo === "movimiento" ? "Movimiento guardado." : "Reporte guardado."));
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo confirmar el guardado. Consulta el historial antes de reintentar."); }
    finally { saving.current = false; setBusy(false); setProgress(""); setUploadPercent(null); }
  }
  function handleMovementCodeChange(raw: string) {
    const cleaned = limpiarCodigoPantalla(raw);
    codeAutoFilledRef.current = false;
    setMovementCode(cleaned);
    if (!cleaned) {
      if (originAutoFilledRef.current) {
        setOrigen("");
        setOrigenRoom("");
        originAutoFilledRef.current = false;
      }
      return;
    }
    const found = trackedScreens.find(item => codigosEquivalentes(item.codigo, cleaned));
    if (found && (!origen || originAutoFilledRef.current)) {
      setOrigen(found.ubicacion);
      setOrigenRoom(found.habitacion);
      originAutoFilledRef.current = true;
    }
  }
  function handleOriginChange(nextLocation: string, nextRoom: string) {
    originAutoFilledRef.current = false;
    setOrigen(nextLocation);
    setOrigenRoom(nextRoom);
    if (!nextLocation) {
      if (codeAutoFilledRef.current) {
        setMovementCode("");
        codeAutoFilledRef.current = false;
      }
      return;
    }
    const detected = codigosEnUbicacion(existingReports, nextLocation, nextRoom || undefined);
    if (!movementCode || codeAutoFilledRef.current) {
      if (CASITAS.includes(nextLocation)) {
        const nextCode = nextRoom && detected.length === 1 ? detected[0] : "";
        setMovementCode(nextCode);
        codeAutoFilledRef.current = Boolean(nextCode);
      } else if (detected.length === 1) {
        setMovementCode(detected[0]);
        codeAutoFilledRef.current = true;
      } else if (codeAutoFilledRef.current) {
        setMovementCode("");
        codeAutoFilledRef.current = false;
      }
    }
  }
  const matchedMovementAsset = useMemo(
    () => movementCode ? trackedScreens.find(item => codigosEquivalentes(item.codigo, movementCode)) ?? null : null,
    [movementCode, trackedScreens],
  );
  function locationFields(side: "origen" | "destino") {
    const value = side === "origen" ? origen : destino; const room = side === "origen" ? origenRoom : destinoRoom;
    return <div className="pantalla-card"><h3>{side === "origen" ? "Origen" : "Destino"}</h3>
      <label>Ubicación<select name={`ubicacion-${side}`} aria-label={`Ubicación de ${side}`} required value={value} onChange={e => { if (side === "origen") handleOriginChange(e.target.value, ""); else { setDestino(e.target.value); setDestinoRoom(""); } }}><option value="">Selecciona una ubicación</option>{UBICACIONES.map(v => <option key={v} value={v}>{ubicacionLabel(v)}</option>)}</select></label>
      {CASITAS.includes(value) && <label>Habitación<select name={`habitacion-${side}`} aria-label={`Habitación de ${side}`} required value={room} onChange={e => side === "origen" ? handleOriginChange(value, e.target.value) : setDestinoRoom(e.target.value)}><option value="">Selecciona una habitación</option>{habitaciones(value).map(r => <option key={r}>{r}</option>)}</select></label>}
    </div>;
  }
  const keptRooms = rooms.filter(room => !photos.some(photo => photo.ubicacion === room) && existingByRoom.has(room));
  const classificationPhoto = classification?.photo;
  const validCount = !classification || classification.puntos === "" || (/^\d{1,3}$/.test(classification.puntos));
  const showPointsInput = Boolean(classification && classification.estado !== "en buen estado" && classification.estado !== "no hay pantalla");
  const showCodeInput = Boolean(classification && classification.estado !== "no hay pantalla");
  const classificationCode = classification ? limpiarCodigoPantalla(classification.codigo) : "";
  const previousDraftId = classification ? (classification.isDraft ? classification.replaceId : classification.photo.id) : undefined;
  const duplicateInDraft = Boolean(
    classification && showCodeInput && classificationCode
    && photos.some(item => item.id !== previousDraftId && item.codigo && codigosEquivalentes(item.codigo, classificationCode))
  );
  const duplicateElsewhere = useMemo(() => {
    if (!classification || !showCodeInput || !classificationCode) return null;
    return trackedScreens.find(item =>
      codigosEquivalentes(item.codigo, classificationCode)
      && !(item.ubicacion === casita && item.habitacion === classification.ubicacion)
    ) ?? null;
  }, [classification, showCodeInput, classificationCode, trackedScreens, casita]);
  const movementCodeOtherPlace = useMemo(() => {
    if (!movementCode || !origen) return null;
    return trackedScreens.find(item =>
      codigosEquivalentes(item.codigo, movementCode)
      && !(item.ubicacion === origen && (CASITAS.includes(origen) ? item.habitacion === origenRoom : true))
    ) ?? null;
  }, [movementCode, origen, origenRoom, trackedScreens]);

  return <div className="pantalla-form">
    <button type="button" className="pantalla-back" disabled={busy} onClick={onClose}><ArrowLeft size={18} aria-hidden />Reporte de pantallas</button>
    <h2>Nuevo registro</h2>
    {!online && <p role="status">Sin conexión. El guardado estará disponible cuando vuelvas a conectarte.</p>}
    {checking ? <p role="status">Comprobando sesión…</p> : !user ? <LoginForm online={online} variant="card" onSuccess={(usuario) => { setUser(usuario); setError(""); }} /> : <form onSubmit={e => { e.preventDefault(); void submit(); }}>
      <p className="pantalla-status">Registrado por <strong>{user.nombre}</strong></p>
      <fieldset disabled={busy}>
        <div className="pantalla-type" role="group" aria-labelledby="pantalla-form-type-label">
          <span id="pantalla-form-type-label">Tipo de registro</span>
          <div className="pantalla-type-options">
            {([["reporte", "Reporte", ClipboardCheck], ["movimiento", "Movimiento", ArrowLeftRight]] as const).map(([value, label, Icon]) => (
              <button key={value} type="button" aria-pressed={tipo === value} onClick={() => setTipo(value)}><Icon size={18} aria-hidden />{label}</button>
            ))}
          </div>
        </div>
        {tipo === "reporte" ? <>
          <label>Casita<select name="casita" aria-label="Casita" required value={casita} disabled={photos.length > 0} onChange={e => setCasita(e.target.value)}><option value="">Selecciona una casita</option>{CASITAS.map(v => <option key={v} value={v}>Casita {v}</option>)}</select></label>
          <input name="foto-camara" ref={addPhotoInputRef} aria-label="Tomar foto de pantalla" type="file" accept={PHOTO_ACCEPT} capture="environment" hidden onChange={e => { pickPhoto(e.target.files?.[0]); e.target.value = ""; }} />
          <input name="foto-galeria" ref={galleryInputRef} aria-label="Seleccionar foto de pantalla" type="file" accept={PHOTO_ACCEPT} hidden onChange={e => { pickPhoto(e.target.files?.[0]); e.target.value = ""; }} />
          <input name="foto-reemplazo" ref={replacePhotoInputRef} aria-label="Cambiar foto de pantalla" type="file" accept={PHOTO_ACCEPT} hidden onChange={e => { replacePhoto(e.target.files?.[0]); e.target.value = ""; }} />
          {casita && <>
            <p className="pantalla-status">Fotografía la pantalla completa, oscura y de frente. Solo actualiza las habitaciones que necesites; las demás conservan su última foto.</p>
            <div className={styles.roomList}>
              {rooms.map(room => {
                const photoIndex = photos.findIndex(item => item.ubicacion === room);
                const newPhoto = photoIndex >= 0 ? photos[photoIndex] : undefined;
                const existingPhoto = existingByRoom.get(room);
                const notice = noticeByRoom.get(room);
                if (newPhoto) {
                  return <article className={styles.roomCard} data-state="nueva" key={room}>
                    <div className={styles.roomRow}>
                      <button className="pantalla-photo-thumb-button" type="button" aria-label={`Abrir foto nueva de ${room}`} onClick={(event) => { viewerTriggerRef.current = event.currentTarget; void openPhoto(photoIndex); }}>
                        {/* Local object URLs are intentional for the compressed photo preview. */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img className="pantalla-photo-thumb" src={newPhoto.preview} alt={`Foto nueva de ${room}`} />
                        <span aria-hidden="true"><Maximize2 size={13} /></span>
                      </button>
                      <div className="pantalla-photo-copy">
                        <div className={styles.roomHead}>
                          <strong>{room}</strong>
                          <span className={styles.roomBadge} data-state="nueva">Nueva</span>
                          {newPhoto.codigo && <span className={styles.roomBadge} data-state="codigo"><Hash size={11} aria-hidden />{newPhoto.codigo}</span>}
                        </div>
                        <span>{newPhoto.estado ? ESTADO_PANTALLA_LABELS[newPhoto.estado] : "Sin clasificar"}{newPhoto.puntos !== null && newPhoto.estado !== "no hay pantalla" && newPhoto.estado !== "en buen estado" ? ` · ${newPhoto.puntos} ${newPhoto.puntos === 1 ? "punto" : "puntos"}` : ""}</span>
                      </div>
                      <div className="pantalla-photo-item-actions" aria-label={`Acciones de ${room}`}>
                        <button type="button" title="Corregir estado" aria-label={`Corregir estado de ${room}`} onClick={() => editClassification(newPhoto)}><Pencil size={17} aria-hidden /></button>
                        <button type="button" title="Cambiar foto" aria-label={`Cambiar foto de ${room}`} onClick={() => triggerRoomPhoto(room, "replace", newPhoto.id)}><Camera size={18} aria-hidden /></button>
                        <button className="pantalla-remove-photo" type="button" title="Quitar foto" aria-label={`Quitar foto de ${room}`} onClick={() => setPhotoToDelete(newPhoto)}><Trash2 size={18} aria-hidden /></button>
                      </div>
                    </div>
                  </article>;
                }
                return <article className={styles.roomCard} key={room}>
                  <div className={styles.roomInfo}>
                    {existingPhoto && (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img className={styles.existingThumb} src={existingPhoto.url} alt={`Foto actual de ${room}`} loading="lazy" />
                    )}
                    <div className={styles.roomCopy}>
                      <div className={styles.roomHead}>
                        <strong>{room}</strong>
                        {existingPhoto
                          ? <span className={styles.roomBadge} data-state="actual">Se mantiene</span>
                          : notice
                            ? <span className={styles.roomBadge} data-state="aviso">{notice.tipo === "movida_fuera" ? "Movida" : "Pendiente"}</span>
                            : <span className={styles.roomBadge}>Sin foto</span>}
                        {(existingPhoto?.codigo || notice?.codigo) && (
                          <span className={styles.roomBadge} data-state="codigo"><Hash size={11} aria-hidden />{existingPhoto?.codigo || notice?.codigo}</span>
                        )}
                      </div>
                      {existingPhoto
                        ? <span className={styles.roomMeta}>
                            {ESTADO_PANTALLA_LABELS[existingPhoto.estado as PantallaEstado] || existingPhoto.estado}
                            {existingPhoto.puntos != null && existingPhoto.estado !== "no hay pantalla" && existingPhoto.estado !== "en buen estado" ? ` · ${existingPhoto.puntos} ${existingPhoto.puntos === 1 ? "punto" : "puntos"}` : ""}
                            {` · ${fechaAbreviada(existingPhoto.fecha_hora)}`}
                          </span>
                        : <span className={styles.roomMeta}>{notice ? notice.detalle : "Aún no tiene foto registrada"}</span>}
                    </div>
                  </div>
                  <div className={styles.roomActions}>
                    <button type="button" className={styles.roomActionBtn} onClick={() => triggerRoomPhoto(room, "camera")}>
                      <Camera size={17} aria-hidden />{existingPhoto ? "Actualizar foto" : "Tomar foto"}
                    </button>
                    <button type="button" className={styles.roomActionBtn} onClick={() => triggerRoomPhoto(room, "gallery")}>
                      <ImagePlus size={17} aria-hidden />Galería
                    </button>
                  </div>
                </article>;
              })}
            </div>
            {photos.length > 0 && keptRooms.length > 0 && (
              <p className={styles.keepSummary}>
                Se {photos.length === 1 ? "actualizará" : "actualizarán"} {photos.map(p => p.ubicacion).join(", ")}. {keptRooms.join(" y ")} {keptRooms.length === 1 ? "conservará" : "conservarán"} su foto actual.
              </p>
            )}
          </>}
        </> : <>
          <div className="pantalla-card">
            <h3>Pantalla (activo)</h3>
            <label className={styles.codeLabel}>
              Código de la pantalla <span>(opcional · solo números)</span>
              <input
                name="codigo-movimiento"
                aria-label="Código numérico de la pantalla a mover"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="off"
                maxLength={CODIGO_PANTALLA_MAX}
                placeholder="Ej. 045 (llena el origen automáticamente)"
                value={movementCode}
                onChange={e => handleMovementCodeChange(e.target.value)}
              />
            </label>
            {matchedMovementAsset && !movementCodeOtherPlace && (
              <p className="pantalla-status">
                Pantalla #{matchedMovementAsset.codigo} ubicada en {ubicacionLabel(matchedMovementAsset.ubicacion)}{matchedMovementAsset.habitacion ? ` · ${matchedMovementAsset.habitacion}` : ""}.
              </p>
            )}
            {origen && !CASITAS.includes(origen) && originCodes.length > 0 && (
              <div className={styles.quickCodes}>
                <span className="pantalla-status">Pantallas en {ubicacionLabel(origen)}:</span>
                <div className={styles.quickCodeList}>
                  {originCodes.map(code => (
                    <button
                      key={code}
                      type="button"
                      className={styles.quickCodeBtn}
                      aria-pressed={movementCode === code}
                      onClick={() => { codeAutoFilledRef.current = false; setMovementCode(code); }}
                    >
                      <Hash size={13} aria-hidden />{code}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {movementCodeOtherPlace && (
              <p className={styles.codeWarning} role="status">
                Aviso: la pantalla #{movementCode} figura actualmente en {ubicacionLabel(movementCodeOtherPlace.ubicacion)}{movementCodeOtherPlace.habitacion ? ` · ${movementCodeOtherPlace.habitacion}` : ""}.
              </p>
            )}
          </div>
          {locationFields("origen")}
          {locationFields("destino")}
        </>}
        <label>Notas <span>(opcional)</span><textarea name="notas" aria-label="Notas" placeholder={tipo === "movimiento" ? "Ej. Se cambió por pantalla con puntos o se movió para mantenimiento" : "Detalles adicionales (opcional)"} value={tipo === "reporte" ? notas : movementNotes} maxLength={4000} rows={3} onChange={e => tipo === "reporte" ? setNotas(e.target.value) : setMovementNotes(e.target.value)} /></label>
        {tipo === "reporte" && <p className="pantalla-status">El resumen automático incluye solo las pantallas con daño de este registro. Puedes editar estas notas.</p>}
        <button className="pantalla-primary" disabled={!online} type="submit">Guardar {tipo === "movimiento" ? "movimiento" : "reporte"}</button>
      </fieldset>
    </form>}
    {progress && <div className={styles.progressToast} role="status" aria-live="polite">
      <LoaderCircle size={22} className="revision-spinner" aria-hidden />
      <span className={styles.progressCopy}>
        <strong>{progress}</strong>
        {uploadPercent !== null ? <>
          <span className={styles.progressBar} aria-hidden><span style={{ width: `${uploadPercent}%` }} /></span>
          <small>{uploadPercent}% · No cierres la app</small>
        </> : <small>Espera un momento…</small>}
      </span>
    </div>}{error && <p className="pantalla-error" role="alert">{error}</p>}
    <BottomSheet
      open={Boolean(classification && classificationPhoto)}
      onClose={closeClassification}
      title={classification?.step === "habitacion" ? "Selecciona la habitación" : "Estado de la pantalla"}
    >
      {classification && classificationPhoto && <div className="pantalla-classification">
        <div className="pantalla-classification-context">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={classificationPhoto.preview} alt="" />
          <div><span>Casita {casita}</span><strong>{classification.ubicacion || "Elige una habitación"}</strong></div>
        </div>
        {classification.step === "estado" ? <>
          <div className={styles.preview}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={classificationPhoto.preview} alt={`Pantalla de ${classification.ubicacion}`} />
          </div>
          <p className="sheet-description">Selecciona el estado de la pantalla o escribe la cantidad de puntos blancos.</p>
          <div className={`pantalla-modal-options ${styles.statusOptions}`} role="group" aria-label="Estado de la pantalla">
            {ESTADOS_PANTALLA.map(estado => <button className={classification.estado === estado ? "is-selected" : ""} aria-pressed={classification.estado === estado} type="button" key={estado} onClick={() => setClassification(current => current ? {
              ...current,
              estado,
              puntos: estado === "en buen estado" || estado === "no hay pantalla" ? "" : current.puntos,
              codigo: estado === "no hay pantalla" ? "" : current.codigo,
            } : current)}>{ESTADO_PANTALLA_LABELS[estado]}</button>)}
          </div>
          {showCodeInput && <>
            <label>Código de pantalla <span>(opcional · solo números)</span><input name="codigo-pantalla" aria-label="Código de pantalla" type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off" maxLength={CODIGO_PANTALLA_MAX} value={classification.codigo} placeholder="Ej. 045" onChange={e => {
              const cleaned = limpiarCodigoPantalla(e.target.value);
              setClassification(current => current ? { ...current, codigo: cleaned } : current);
            }} /></label>
            {duplicateInDraft && <p className="pantalla-error" role="alert">Ese código ya está asignado a otra habitación de este reporte.</p>}
            {!duplicateInDraft && duplicateElsewhere && <p className={styles.codeWarning} role="status">Aviso: el código #{classificationCode} figura actualmente en {ubicacionLabel(duplicateElsewhere.ubicacion)}{duplicateElsewhere.habitacion ? ` · ${duplicateElsewhere.habitacion}` : ""}.</p>}
          </>}
          {showPointsInput && <>
            <label>Puntos blancos <span>(opcional)</span><input name="puntos-blancos" aria-label="Puntos blancos" type="number" inputMode="numeric" min={0} max={999} step={1} value={classification.puntos} placeholder="Ej. 4" onChange={e => {
              const value = e.target.value;
              setClassification(current => current ? {
                ...current,
                puntos: value,
                estado: /^\d{1,3}$/.test(value) ? estadoPorPuntos(Number(value)) : current.estado,
              } : current);
            }} /></label>
            {!validCount && <p role="alert">Escribe un número entero entre 0 y 999.</p>}
            <p className="pantalla-status">0: buen estado · 1–8: moderado · 9 o más: grave.</p>
          </>}
          {rooms.length > 1 && <button className="pantalla-modal-back" type="button" onClick={() => setClassification(current => current ? { ...current, step: "habitacion" } : current)}><ChevronLeft size={18} aria-hidden /> Cambiar habitación</button>}
          <button className="pantalla-primary" type="button" disabled={!classification.estado || !validCount || duplicateInDraft} onClick={confirmClassification}>Usar resultado</button>
        </> : <>
          <p className="sheet-description">¿A cuál habitación de la casita {casita} corresponde?</p>
          <div className="pantalla-modal-options">
            {rooms.map(room => {
              const used = photos.some(photo => photo.id !== (classification.replaceId || classification.photo.id) && photo.ubicacion === room);
              return <button className={classification.ubicacion === room ? "is-selected" : ""} aria-pressed={classification.ubicacion === room} disabled={used} type="button" key={room} onClick={() => chooseHabitacion(room)}>{room}{used ? <small>Ya registrada</small> : null}</button>;
            })}
          </div>
        </>}
      </div>}
    </BottomSheet>
    <BottomSheet
      open={Boolean(photoToDelete)}
      onClose={() => setPhotoToDelete(null)}
      title="Quitar foto"
    >
      {photoToDelete && <div className="admin-confirm">
        <h3>¿Quitar la foto de {photoToDelete.ubicacion}?</h3>
        <p className="pantalla-status">Se eliminará del reporte actual y se actualizarán las notas automáticas.</p>
        <div className="auth-actions">
          <button type="button" className="secondary-button" onClick={() => setPhotoToDelete(null)}>Cancelar</button>
          <button type="button" className="admin-danger-solid" onClick={() => { removePhoto(photoToDelete); setPhotoToDelete(null); }}>Quitar foto</button>
        </div>
      </div>}
    </BottomSheet>
  </div>;
}
