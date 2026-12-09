"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Camera, Check, CheckCheck, ClipboardCheck, CloudCheck, House, ImagePlus, ListChecks, Lock, Minus, Plus, ScanSearch, WifiOff } from "lucide-react";
import { revisionDraftHasProgress, useRevisionDraft } from "@/hooks/use-revision-draft";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { useRevisiones } from "@/components/screens/revisiones-provider";
import { CAJA_FUERTE_FILTERS } from "@/lib/revisiones-archive";
import { statusAppearance } from "@/lib/revisiones-display";
import { BOOLEAN_FIELDS, CAJA_FUERTE_NO_EVIDENCE, QUANTITY_LIMITS, revisionPhotoLimit, validatePendienteForm, validateRevisionForm, withCurrentRevisionTime, type InventoryKey, type RevisionDraft, type RevisionFormErrors, type RevisionFormValues, type RevisionMode, type RevisionPhoto } from "@/lib/revision-form";
import { prepareRevisionPhoto, prepareRevisionPhotoWith, revisionShareFiles } from "@/lib/revision-photos";
import { discardUpload, ensureBackgroundUploads } from "@/lib/revision-evidence-upload";
import type { RevisionRecognitionInput } from "@/lib/revision-recognition-log";
import { RevisionPhotoPreview, type PhotoStatus } from "@/components/screens/revision-photo-preview";
import { RecognitionResults, RecognitionScanCard, recognitionStyles, type FotoPrevia } from "@/components/screens/revision-recognition";
import { useInventarioCasitas } from "@/hooks/use-inventario-casitas";
import { entradaDesdeImagen } from "@/lib/articulos-detector";
import { INVENTARIO_KEYS, compararInventario, type InventarioKey } from "@/lib/inventario-casitas";
import { useEscaneoArticulos } from "@/hooks/use-escaneo-articulos";
import { useReveladoEscaneo } from "@/hooks/use-revelado-escaneo";
import { articulosEnFoto, conEscaneo } from "@/lib/revision-scan";
import { createUuid } from "@/lib/uuid";

function FieldError({ name, errors }: { name: keyof RevisionFormErrors; errors: RevisionFormErrors }) {
  return errors[name] ? <p className="revision-field-error" id={`error-${name}`}>{errors[name]}</p> : null;
}

function ChoiceField({ name, label, options, value, onChange, errors, numeric = false, plain = false, inline = false, disabledOptions, badge, hint }: {
  name: keyof RevisionFormValues; label: string; options: readonly string[]; value: string;
  onChange: (name: keyof RevisionFormValues, value: string) => void; errors: RevisionFormErrors;
  numeric?: boolean; plain?: boolean; inline?: boolean; disabledOptions?: ReadonlySet<string>; badge?: ReactNode; hint?: ReactNode;
}) {
  const selected = numeric && /^\d+$/.test(value) ? String(Number(value)) : value;
  const choicesClassName = [
    "revision-choices",
    numeric ? "revision-number-choices" : "",
    name === "caja_fuerte" ? "revision-caja-fuerte-choices" : "",
    name === "puertas_ventanas" ? "revision-puertas-choices" : "",
  ].filter(Boolean).join(" ");
  const choices = (
    <div className={choicesClassName}>
      {options.map((option) => (
        <label key={option} className={selected === option ? "is-selected" : ""}>
          <input type="radio" name={name} value={option} checked={selected === option} disabled={disabledOptions?.has(option)}
            onChange={() => onChange(name, option)} aria-describedby={errors[name] ? `error-${name}` : undefined} />
          <span>{numeric ? option : plain ? option : option === "Si" ? "Sí" : statusAppearance(option).label}</span>
          {!numeric && selected === option && <Check size={14} aria-hidden="true" />}
        </label>
      ))}
    </div>
  );
  return (
    <fieldset className="revision-choice-field" data-inline={inline || undefined} data-invalid={Boolean(errors[name])} aria-describedby={errors[name] ? `error-${name}` : undefined}>
      {inline ? <>
        <legend className="sr-only">{label}</legend>
        <div className="revision-choice-row">
          <span className="revision-choice-label" aria-hidden="true">{label}</span>
          {choices}
        </div>
      </> : <>
        <legend className={badge ? recognitionStyles.legendRow : undefined}>{badge ? <span className={recognitionStyles.legend}><span>{label}</span>{badge}</span> : label}</legend>
        {hint ? <p className={recognitionStyles.choiceHint}>{hint}</p> : null}
        {choices}
      </>}
      <FieldError name={name} errors={errors} />
    </fieldset>
  );
}

const SIN_FOTOS: RevisionPhoto[] = [];

function FormCard({ icon, title, children, locked = false, lockHint }: {
  icon?: ReactNode; title?: string; children: ReactNode; locked?: boolean; lockHint?: string;
}) {
  const hintId = useId();
  return (
    <section className="revision-form-card" data-locked={locked || undefined}>
      {title ? <h2><span>{icon}</span>{title}</h2> : null}
      {locked && lockHint ? <p className="revision-card-hint" id={hintId}>{lockHint}</p> : null}
      <fieldset className="revision-step-fields" disabled={locked} aria-describedby={locked && lockHint ? hintId : undefined}>{children}</fieldset>
    </section>
  );
}

const PUERTAS_VENTANAS = ["Todo en orden", "Ventana abierta", "Puerta Terraza abierta", "Puerta abierta"] as const;

const FORM_INVENTORY_GROUPS = [
  [
    { key: "chromecast", label: "Chromecast" },
    { key: "controles_tv", label: "Controles TV" },
    { key: "speaker", label: "Speaker" },
    { key: "usb_speaker", label: "USB speaker" },
  ],
  [
    { key: "binoculares", label: "Binoculares" },
    { key: "trapo_binoculares", label: "Trapo de binoculares" },
    { key: "secadora", label: "Secadora" },
    { key: "accesorios_secadora", label: "Accesorios secadora" },
    { key: "steamer", label: "Steamer" },
    { key: "bolsa_vapor", label: "Bolsa steamer" },
    { key: "plancha_cabello", label: "Plancha de cabello" },
  ],
  [
    { key: "bulto", label: "Bulto" },
    { key: "sombrero", label: "Sombrero" },
    { key: "bolso_yute", label: "Bolso de yute" },
    { key: "cola_caballo", label: "Cola de caballo" },
    { key: "camas_ordenadas", label: "Camas ordenadas" },
  ],
] as const satisfies ReadonlyArray<ReadonlyArray<{ key: InventoryKey; label: string }>>;

const FORM_FIELD_BY_KEY = new Map<InventoryKey, { key: InventoryKey; label: string }>(
  FORM_INVENTORY_GROUPS.flat().map((field) => [field.key, field]),
);
const CAMAS_FIELD = { key: "camas_ordenadas", label: "Camas ordenadas" } as const;
const INVENTARIO_KEY_SET = new Set<string>(INVENTARIO_KEYS);
const RECOGNITION_ERROR_ORDER: (keyof RevisionFormErrors)[] = [
  "evidencias", "caja_fuerte", "puertas_ventanas", "room_move", "casita", "quien_revisa", "created_at",
  ...INVENTARIO_KEYS, "camas_ordenadas", "notas",
];

function withoutInventoryErrors(errors: RevisionFormErrors): RevisionFormErrors {
  return Object.fromEntries(Object.entries(errors).filter(([key]) => !INVENTARIO_KEY_SET.has(key))) as RevisionFormErrors;
}

export type RevisionExitGuard = (leave: () => void) => boolean;

export function RevisionFormScreen({ open, mode = "manual", reviewer, onClose, onQueued, onExitGuard }: {
  open: boolean; mode?: RevisionMode; reviewer?: string; onClose: () => void;
  onQueued: (draft: RevisionDraft, reconocimiento: RevisionRecognitionInput | null, files: File[]) => void;
  onExitGuard?: (guard: RevisionExitGuard | null) => void;
}) {
  const { draft, storage, restored, update, detach, keepForLater } = useRevisionDraft(open, mode);
  const [salida, setSalida] = useState<{ leave: () => void } | null>(null);
  const [confirmarRecorte, setConfirmarRecorte] = useState<{ campo: "caja_fuerte" | "casita"; valor: string; quitadas: number; limite: number } | null>(null);
  const [guardandoSalida, setGuardandoSalida] = useState(false);
  const [errorSalida, setErrorSalida] = useState("");
  const draftRef = useRef(draft);
  const previasCountRef = useRef(0);
  useEffect(() => { draftRef.current = draft; }, [draft]);
  useEffect(() => {
    if (!onExitGuard) return;
    onExitGuard((leave) => {
      if (!revisionDraftHasProgress(draftRef.current) && previasCountRef.current === 0) return false;
      setErrorSalida("");
      setSalida({ leave });
      return true;
    });
    return () => onExitGuard(null);
  }, [onExitGuard]);
  if (!open && salida) setSalida(null);
  if (!open && confirmarRecorte) setConfirmarRecorte(null);
  const { online, revisiones } = useRevisiones();
  const [errors, setErrors] = useState<RevisionFormErrors>({});
  const [message, setMessage] = useState("");
  const [preparing, setPreparing] = useState(false);
  const inFlight = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const libraryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const recognition = draft?.mode === "reconocimiento";
  const inventario = useInventarioCasitas(open && recognition);
  const escaneo = useEscaneoArticulos(open && recognition, draft, update);
  const fotosEscaneo = recognition && draft ? draft.photos : SIN_FOTOS;
  const revelado = useReveladoEscaneo(useMemo(() => fotosEscaneo.map((photo) => photo.id), [fotosEscaneo]), draft?.escaneos, escaneo.fallidas);
  const [resultadosVistos, setResultadosVistos] = useState(false);
  const [previas, setPrevias] = useState<Array<FotoPrevia & { draftId: string }>>([]);
  const activeDraftId = draft?.id;
  const previasActivas = useMemo(
    () => (activeDraftId ? previas.filter((item) => item.draftId === activeDraftId) : []),
    [previas, activeDraftId],
  );
  useEffect(() => { previasCountRef.current = previasActivas.length; }, [previasActivas.length]);
  const [scanError, setScanError] = useState("");
  const [avisoFotos, setAvisoFotos] = useState("");
  const [avisoEspera, setAvisoEspera] = useState(false);
  const [editarRevisor, setEditarRevisor] = useState(false);
  const [shownDraftId, setShownDraftId] = useState(draft?.id);
  if (shownDraftId !== draft?.id) {
    setShownDraftId(draft?.id);
    setErrors({});
    setMessage("");
    setScanError("");
    setAvisoFotos("");
    setAvisoEspera(false);
    setEditarRevisor(false);
    setConfirmarRecorte(null);
    setResultadosVistos(false);
  }

  useEffect(() => {
    if (open) scrollRef.current?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!message || !open) return;
    const error = scrollRef.current?.querySelector<HTMLElement>(".revision-submit-error");
    error?.focus();
    error?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }, [message, open]);

  const prefilledDraft = useRef<string | null>(null);
  const currentReviewer = draft?.values.quien_revisa;
  const draftId = draft?.id;
  useEffect(() => {
    const name = reviewer?.trim();
    if (!open || !name || !draftId || currentReviewer === undefined || prefilledDraft.current === draftId) return;
    prefilledDraft.current = draftId;
    if (currentReviewer.trim()) return;
    update((previous) => ({ ...previous, values: { ...previous.values, quien_revisa: name } }));
  }, [open, reviewer, currentReviewer, draftId, update]);

  useEffect(() => {
    if (draft?.photos.length) ensureBackgroundUploads(draft.photos);
  }, [draft?.photos]);

  useEffect(() => {
    if (open) scrollRef.current?.scrollTo(0, 0);
  }, [draft?.id, open]);

  if (!draft) return open ? <div className="revision-form-screen"><p className="revision-form-loading" role="status">Preparando tu revisión…</p></div> : null;
  const { values, photos } = draft;
  const hayFotosEvidencia = photos.length > 0;
  // Reconocimiento: fotos, después caja fuerte, después casita y ahí la comparación.
  const cajaBloqueada = recognition && !hayFotosEvidencia;
  const datosBloqueados = recognition && (!hayFotosEvidencia || !values.caja_fuerte);
  const notasBloqueadas = recognition && !hayFotosEvidencia;
  const conProgreso = revisionDraftHasProgress(draft);
  const completarDespues = draft.completarDespues === true && !draft.completa;
  const completando = draft.completa ?? null;
  const busy = !recognition && preparing;
  const scan = recognition ? draft.scan ?? null : null;
  const sinEscanear = recognition ? photos.filter((photo) => !draft.escaneos?.[photo.id]) : [];
  const falloEscaneo = sinEscanear.map((photo) => escaneo.fallidas[photo.id]).find(Boolean) ?? "";
  const scanNotice = falloEscaneo || scanError || (avisoEspera && (previasActivas.length > 0 || sinEscanear.length > 0)
    ? previasActivas.length > 0
      ? "Espera a que terminen de prepararse las fotos."
      : "Espera a que terminen de escanearse las fotos."
    : "");
  const casitaInventario = values.casita ? inventario.rows?.find((row) => row.casita === Number(values.casita)) ?? null : null;
  const noCoinciden = scan && casitaInventario
    ? new Set<InventoryKey>(compararInventario(values, scan.detectados, casitaInventario).revisar
      .filter((item) => item.coincideAhora === false && (item.detectado ?? 0) > 0).map((item) => item.key))
    : null;
  const scanMarks = noCoinciden?.size && scan?.cajas
    ? new Map(scan.photoIds.flatMap((id, index) => {
      const marks = (scan.cajas?.[index] ?? []).filter((caja) => noCoinciden.has(caja.key))
        .map((caja) => ({ ...caja, label: FORM_FIELD_BY_KEY.get(caja.key)?.label ?? caja.key }));
      return marks.length ? [[id, marks] as const] : [];
    }))
    : undefined;
  const reviewers = [...new Set(revisiones.map((row) => row.quien_revisa))].sort((a, b) => a.localeCompare(b, "es"));
  const revisor = values.quien_revisa.trim() || (editarRevisor ? "" : reviewer?.trim() ?? "");
  const mostrarRevisor = editarRevisor || Boolean(errors.quien_revisa) || !revisor;
  const photoStatus = (photoId: string): PhotoStatus => {
    const item = draft.escaneos?.[photoId];
    const phase = revelado.fase(photoId);
    if (phase === "crece" || phase === "escanea") return { tone: "scanning", text: "Escaneando…", phase, cajas: item?.cajas };
    if (phase || revelado.revelado(photoId)) {
      if (item) {
        const total = articulosEnFoto(item);
        return { tone: "done", text: total === 0 ? "Sin artículos" : total === 1 ? "1 artículo" : `${total} artículos`, phase: phase ?? undefined };
      }
      if (escaneo.fallidas[photoId]) return { tone: "error", text: "No se escaneó", phase: phase ?? undefined };
    }
    return revelado.animando ? { tone: "queued", text: "En cola" } : { tone: "busy", text: "Contando…" };
  };
  if (scan && !revelado.activo && !resultadosVistos) setResultadosVistos(true);
  if (!scan && resultadosVistos) setResultadosVistos(false);
  // Los resultados aparecen al elegir la casita, con fotos y caja fuerte ya definidas.
  const mostrarResultados = recognition && hayFotosEvidencia && values.caja_fuerte && values.casita && scan && (resultadosVistos || !revelado.activo) ? scan : null;
  const listoHint = !hayFotosEvidencia || mostrarResultados
    ? undefined
    : !values.caja_fuerte
      ? "Ahora elige el estado de la caja fuerte."
      : !values.casita
        ? "Ahora elige el número de casita para comparar."
        : undefined;
  const cambiarRevisor = () => {
    flushSync(() => setEditarRevisor(true));
    const input = scrollRef.current?.querySelector<HTMLInputElement>("#revision-quien_revisa");
    input?.focus({ preventScroll: true });
    input?.select();
    input?.scrollIntoView({ block: "center", behavior: "instant" });
  };

  const applyFieldChange = (name: keyof RevisionFormValues, value: string) => {
    const nextCaja = name === "caja_fuerte" ? value : values.caja_fuerte;
    const nextCasita = name === "casita" ? value : values.casita;
    const nuevoLimite = revisionPhotoLimit(draft.mode, nextCaja, photos.length, nextCasita);
    const quitadas = name === "caja_fuerte" || name === "casita" ? Math.max(0, photos.length - nuevoLimite) : 0;
    update((previous) => {
      const next = name !== "caja_fuerte" && name !== "casita"
        ? { ...previous, values: { ...previous.values, [name]: value } }
        : (() => {
          const caja = name === "caja_fuerte" ? value : previous.values.caja_fuerte;
          const casita = name === "casita" ? value : previous.values.casita;
          const limit = revisionPhotoLimit(previous.mode, caja, previous.photos.length, casita);
          const trimmed = previous.photos.length > limit;
          if (trimmed) {
            for (const photo of previous.photos.slice(limit)) void discardUpload(photo.id);
          }
          const nextValues = name === "caja_fuerte"
            ? { ...previous.values, caja_fuerte: value, room_move: value === "Room Move" ? previous.values.room_move : "" }
            : { ...previous.values, casita: value };
          const updatedDraft = {
            ...previous,
            photos: trimmed ? previous.photos.slice(0, limit) : previous.photos,
            values: nextValues,
          };
          return trimmed || name === "caja_fuerte" ? conEscaneo(updatedDraft) : updatedDraft;
        })();
      draftRef.current = next;
      return next;
    });
    setErrors((previous) => ({
      ...previous,
      [name]: undefined,
      evidencias: name === "caja_fuerte" || name === "casita" ? undefined : previous.evidencias,
      room_move: name === "caja_fuerte" ? undefined : previous.room_move,
    }));
    setMessage("");
    if (name === "caja_fuerte") {
      setScanError("");
      setAvisoFotos(quitadas > 0
        ? nuevoLimite === 0
          ? "Esta opción no usa fotos; se quitaron las que habías agregado."
          : nuevoLimite === 1
            ? "Esta opción usa solo 1 foto; se quitaron las demás."
            : `Esta opción usa hasta ${nuevoLimite} fotos; se ${quitadas === 1 ? "quitó 1 foto" : `quitaron ${quitadas}`}.`
        : "");
    } else if (name === "casita") {
      setAvisoFotos(quitadas > 0
        ? `La casita ${Number(value)} usa hasta ${nuevoLimite} fotos; se ${quitadas === 1 ? "quitó 1 foto" : `quitaron ${quitadas}`}.`
        : "");
    }
  };
  const change = (name: keyof RevisionFormValues, value: string) => {
    if (recognition && !hayFotosEvidencia) return;
    if (recognition && name === "casita" && !values.caja_fuerte) return;
    if (name === "caja_fuerte" || name === "casita") {
      const nextCaja = name === "caja_fuerte" ? value : values.caja_fuerte;
      const nextCasita = name === "casita" ? value : values.casita;
      const nuevoLimite = revisionPhotoLimit(draft.mode, nextCaja, photos.length, nextCasita);
      const quitadas = Math.max(0, photos.length - nuevoLimite);
      if (quitadas > 0) {
        setConfirmarRecorte({ campo: name, valor: value, quitadas, limite: nuevoLimite });
        return;
      }
    }
    applyFieldChange(name, value);
  };
  const focusError = (nextErrors: RevisionFormErrors) => {
    const first = (recognition ? RECOGNITION_ERROR_ORDER.find((key) => nextErrors[key]) : undefined) ?? Object.keys(nextErrors)[0];
    requestAnimationFrame(() => {
      const target = first === "evidencias"
        ? scrollRef.current?.querySelector<HTMLElement>("[data-revision-evidencias]")
        : scrollRef.current?.querySelector<HTMLElement>(`[name="${first}"]`);
      target?.focus();
      target?.scrollIntoView({ block: "center", behavior: "instant" });
    });
  };
  const photoLimit = revisionPhotoLimit(draft.mode, values.caja_fuerte, photos.length, values.casita);
  const canAddNextEvidence = photos.length < photoLimit;
  const continuarEnModoManual = () => {
    setScanError("");
    setAvisoEspera(false);
    setAvisoFotos("");
    setErrors((previous) => ({ ...previous, evidencias: undefined }));
    update((previous) => {
      const next: RevisionDraft = {
        ...previous,
        mode: "manual",
        scan: null,
        escaneos: undefined,
      };
      draftRef.current = next;
      return next;
    });
  };
  const appendPhotos = async (selected: File[]) => {
    setPreparing(true);
    const prepared: RevisionPhoto[] = [];
    let failure = "";
    try {
      for (const file of selected) {
        try { prepared.push(await prepareRevisionPhoto(file)); }
        catch (error) { failure ||= error instanceof Error ? error.message : "No pudimos preparar la foto."; }
      }
      if (prepared.length) {
        const next = [...photos, ...prepared].slice(0, photoLimit);
        update((previous) => ({ ...previous, photos: [...previous.photos, ...prepared].slice(0, revisionPhotoLimit(previous.mode, previous.values.caja_fuerte, previous.photos.length + prepared.length, previous.values.casita)) }));
        ensureBackgroundUploads(next);
        setErrors((previous) => ({ ...previous, evidencias: undefined }));
      }
    } finally { setPreparing(false); }
    return failure;
  };
  const addPhotos = async (files: FileList | null) => {
    if (!files?.length || inFlight.current || preparing || !canAddNextEvidence) return;
    setMessage("");
    const room = photoLimit - photos.length;
    const selected = Array.from(files);
    const failure = await appendPhotos(selected.slice(0, room));
    if (failure) setMessage(failure);
    else if (selected.length > room) setMessage(`Solo se agregaron ${room === 1 ? "1 foto" : `${room} fotos`}; el máximo es ${photoLimit}.`);
  };
  const addScanPhotos = async (files: FileList | null) => {
    const room = photoLimit - photos.length - previasActivas.length;
    if (!files?.length || inFlight.current || room <= 0) return;
    setScanError("");
    setAvisoFotos("");
    setAvisoEspera(false);
    setErrors((previous) => ({ ...withoutInventoryErrors(previous), evidencias: undefined }));
    const draftId = draft.id;
    const items = Array.from(files).slice(0, room).map((file) => ({ id: createUuid(), file, url: URL.createObjectURL(file) }));
    setPrevias((previous) => [...previous, ...items.map(({ id, url }) => ({ id, url, draftId }))]);
    let failure = "";
    for (const item of items) {
      try {
        const { photo, extra } = await prepareRevisionPhotoWith(item.file, (image) => entradaDesdeImagen(image, image.naturalWidth, image.naturalHeight));
        if (draftRef.current?.id !== draftId) continue;
        escaneo.registrar(photo.id, extra);
        update((previous) => {
          if (previous.id !== draftId) return previous;
          const resetStaleCaja = previous.mode === "reconocimiento" && previous.photos.length === 0 && previous.values.caja_fuerte !== "";
          const nextValues = resetStaleCaja ? { ...previous.values, caja_fuerte: "", room_move: "" } : previous.values;
          return conEscaneo({
            ...previous,
            values: nextValues,
            photos: [...previous.photos, photo].slice(0, revisionPhotoLimit(previous.mode, nextValues.caja_fuerte, previous.photos.length + 1, nextValues.casita)),
          });
        });
      } catch (error) {
        failure ||= error instanceof Error ? error.message : "No pudimos preparar la foto.";
      } finally {
        setPrevias((previous) => previous.filter((previa) => previa.id !== item.id));
        URL.revokeObjectURL(item.url);
      }
    }
    if (failure && draftRef.current?.id === draftId) setScanError(failure);
  };
  const focusScanCard = () => {
    requestAnimationFrame(() => {
      const card = scrollRef.current?.querySelector<HTMLElement>("[data-revision-evidencias]");
      card?.focus({ preventScroll: true });
      card?.scrollIntoView({ block: "center", behavior: "instant" });
    });
  };
  const toggleCompletarDespues = (checked: boolean) => {
    update((previous) => ({ ...previous, completarDespues: checked }));
    setErrors({});
    setMessage("");
  };
  const submit = () => {
    if (inFlight.current) return;
    const stamped = withCurrentRevisionTime(values);
    if (completarDespues) {
      const pendingErrors = validatePendienteForm(stamped);
      setErrors(pendingErrors);
      if (Object.keys(pendingErrors).length) {
        focusError(pendingErrors);
        return;
      }
      for (const photo of photos) void discardUpload(photo.id);
      const queued: RevisionDraft = { ...draft, values: stamped, photos: [], scan: null, escaneos: undefined, completarDespues: true, completa: null };
      detach();
      setMessage("");
      onQueued(queued, null, []);
      return;
    }
    const nextErrors = validateRevisionForm(stamped, undefined, photos.length);
    if (recognition && !hayFotosEvidencia) {
      if (previasActivas.length > 0) {
        setErrors({});
        setAvisoEspera(true);
        focusScanCard();
        return;
      }
      const soloFotos: RevisionFormErrors = { evidencias: "Añade al menos una foto de evidencia." };
      setErrors(soloFotos);
      setAvisoEspera(false);
      focusError(soloFotos);
      return;
    }
    // Antes de elegir caja fuerte las fotos son válidas: el límite todavía no existe.
    if (recognition && !stamped.caja_fuerte) {
      delete nextErrors.evidencias;
      delete nextErrors.casita;
      delete nextErrors.quien_revisa;
      delete nextErrors.created_at;
    }
    if (recognition && !stamped.casita) {
      if (photos.length <= revisionPhotoLimit(draft.mode, stamped.caja_fuerte, photos.length, "")) {
        delete nextErrors.evidencias;
      }
      for (const key of INVENTARIO_KEYS) delete nextErrors[key];
      delete nextErrors.camas_ordenadas;
    }
    if (recognition && (previasActivas.length > 0 || !draft.scan || sinEscanear.length)) {
      const visible = Object.fromEntries(Object.entries(withoutInventoryErrors(nextErrors)).filter(([key]) => key !== "camas_ordenadas")) as RevisionFormErrors;
      setErrors(visible);
      if ((photos.length || previasActivas.length) && !falloEscaneo) setAvisoEspera(true);
      if (Object.keys(visible).length) focusError(visible);
      else focusScanCard();
      return;
    }
    if (recognition && hayFotosEvidencia && stamped.caja_fuerte && stamped.casita && !mostrarResultados) {
      flushSync(() => {
        setResultadosVistos(true);
        setErrors(nextErrors);
      });
      if (Object.keys(nextErrors).length) {
        focusError(nextErrors);
        return;
      }
    } else {
      setErrors(nextErrors);
      if (Object.keys(nextErrors).length) {
        focusError(nextErrors); return;
      }
    }
    inFlight.current = true;
    const queued: RevisionDraft = { ...draft, values: stamped };
    const reconocimiento: RevisionRecognitionInput | null = recognition && draft.scan
      ? { detectados: draft.scan.detectados, at: draft.scan.at, model: draft.scan.model }
      : null;
    const shareFiles = revisionShareFiles(photos, stamped.casita);
    detach();
    setErrors({});
    setMessage("");
    inFlight.current = false;
    onQueued(queued, reconocimiento, shareFiles);
  };

  const removePhoto = (photoId: string) => {
    setAvisoFotos("");
    void discardUpload(photoId);
    update((previous) => {
      const remaining = previous.photos.filter((item) => item.id !== photoId);
      const resetCaja = previous.mode === "reconocimiento" && remaining.length === 0 && previous.values.caja_fuerte !== "";
      return conEscaneo({
        ...previous,
        photos: remaining,
        values: resetCaja ? { ...previous.values, caja_fuerte: "", room_move: "" } : previous.values,
      });
    });
  };

  const quantity = (field: { key: InventoryKey; label: string }, extras?: { badge?: ReactNode; hint?: ReactNode }) => (
    <div className="revision-quantity-field" key={field.key}>
      {BOOLEAN_FIELDS.has(field.key) ? <ChoiceField name={field.key} label={field.label} options={["Si", "No"]} value={values[field.key]} onChange={change} errors={errors} inline={!extras} badge={extras?.badge} hint={extras?.hint} /> : QUANTITY_LIMITS[field.key] !== undefined ?
        <ChoiceField name={field.key} label={field.label} numeric options={Array.from({ length: QUANTITY_LIMITS[field.key]! + 1 }, (_, index) => String(index))} value={values[field.key]} onChange={change} errors={errors} inline={!extras} badge={extras?.badge} hint={extras?.hint} /> : <>
        <div className="revision-quantity-row">
          <label htmlFor={`revision-${field.key}`}>{field.label}</label>
          <div className="revision-stepper">
            <button type="button" aria-label={`Restar ${field.label}`} disabled={values[field.key] === "0"} onClick={() => change(field.key, String(Math.max(0, Number(values[field.key] || 1) - 1)))}><Minus size={16} /></button>
            <input id={`revision-${field.key}`} name={field.key} type="text" inputMode="numeric" pattern="[0-9]{1,2}" maxLength={2} autoComplete="off" placeholder="—" value={values[field.key]} onChange={(event) => { if (/^\d{0,2}$/.test(event.target.value)) change(field.key, event.target.value); }} aria-invalid={Boolean(errors[field.key])} aria-describedby={errors[field.key] ? `error-${field.key}` : undefined} />
            <button type="button" aria-label={`Sumar ${field.label}`} disabled={Number(values[field.key]) >= 99} onClick={() => change(field.key, String(Math.min(99, Number(values[field.key]) + 1)))}><Plus size={16} /></button>
          </div>
        </div>
        <FieldError name={field.key} errors={errors} />
      </>}
    </div>
  );

  const datosRevisionCard = (
    <FormCard icon={<House size={18} />} title="Datos de la revisión" locked={datosBloqueados} lockHint={hayFotosEvidencia ? "Elige el estado de la caja fuerte para continuar." : "Primero añade las fotos de evidencia."}>
      {recognition && !completarDespues && !datosBloqueados && <p className="revision-card-hint">Elige la casita para comparar el escaneo con su inventario.</p>}
      <div className="revision-text-field"><label htmlFor="revision-casita">Número de casita</label><select id="revision-casita" name="casita" disabled={Boolean(completando) || datosBloqueados} value={values.casita ? String(Number(values.casita)) : ""} onChange={(e) => change("casita", e.target.value)} aria-invalid={Boolean(errors.casita)} aria-describedby={errors.casita ? "error-casita" : undefined}><option value="" disabled>Selecciona una casita</option>{Array.from({ length: 50 }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}</option>)}</select><FieldError name="casita" errors={errors} /></div>
      {mostrarRevisor && <div className="revision-text-field"><label htmlFor="revision-quien_revisa">¿Quién revisa?</label><input id="revision-quien_revisa" name="quien_revisa" list="revision-reviewers" autoComplete="name" maxLength={100} value={values.quien_revisa} onChange={(e) => change("quien_revisa", e.target.value)} aria-invalid={Boolean(errors.quien_revisa)} aria-describedby={errors.quien_revisa ? "error-quien_revisa" : undefined} /><datalist id="revision-reviewers">{reviewers.map((name) => <option key={name} value={name} />)}</datalist><FieldError name="quien_revisa" errors={errors} /></div>}
      {values.casita && !completando && <label className="revision-later-toggle" data-checked={completarDespues || undefined}>
        <input name="completar-despues" type="checkbox" checked={completarDespues} onChange={(event) => toggleCompletarDespues(event.target.checked)} />
        <span className="revision-later-copy">
          <strong>Completar después</strong>
          <small>Guarda solo la casita y tu nombre. Otra persona completa el formulario.</small>
        </span>
        <span className="revision-later-switch" aria-hidden="true" />
      </label>}
    </FormCard>
  );

  const cajaFuerteCard = (conTitulo = false) => (
    <FormCard icon={conTitulo ? <Lock size={18} /> : undefined} title={conTitulo ? "Caja fuerte" : undefined} locked={conTitulo && cajaBloqueada} lockHint="Primero añade las fotos de evidencia.">
      <ChoiceField name="caja_fuerte" label="Caja fuerte" options={CAJA_FUERTE_FILTERS} value={values.caja_fuerte} onChange={change} errors={errors}
        disabledOptions={recognition ? CAJA_FUERTE_NO_EVIDENCE : undefined}
        hint={cajaBloqueada ? undefined : recognition ? "Si y No no llevan fotos (usa Ingreso manual). Check out y Guardar Upsell usan solo 1." : undefined} />
      {avisoFotos && <p className="inline-notice revision-field-notice" role="status"><span>{avisoFotos}</span></p>}
      <ChoiceField name="puertas_ventanas" label="Puertas y ventanas" options={PUERTAS_VENTANAS} value={values.puertas_ventanas} onChange={change} errors={errors} plain />
      {values.caja_fuerte === "Room Move" && <div className="revision-text-field"><label htmlFor="revision-room_move">Movimiento entre casitas<small>Ej. De casita 12 a casita 24</small></label><input id="revision-room_move" name="room_move" placeholder="Ej. De casita 12 a casita 24" maxLength={120} value={values.room_move} onChange={(e) => change("room_move", e.target.value)} aria-invalid={Boolean(errors.room_move)} aria-describedby={errors.room_move ? "error-room_move" : undefined} /><FieldError name="room_move" errors={errors} /></div>}
    </FormCard>
  );

  const notasCard = (
    <FormCard icon={<ClipboardCheck size={18} />} title="Notas de revisión" locked={notasBloqueadas} lockHint="Primero añade las fotos de evidencia.">
      <div className="revision-text-field"><label htmlFor="revision-notas">Observaciones<small>Opcional. ¿Hay algún daño, faltante o detalle por atender?</small></label><textarea id="revision-notas" name="notas" rows={4} maxLength={2000} placeholder="¿Hay algún daño, faltante o detalle por atender?" value={values.notas} onChange={(e) => change("notas", e.target.value)} aria-invalid={Boolean(errors.notas)} aria-describedby={errors.notas ? "error-notas" : undefined} /><FieldError name="notas" errors={errors} /></div>
    </FormCard>
  );

  return (
    <section className="revision-form-screen" hidden={!open} aria-label={recognition ? "Nueva revisión por reconocimiento" : "Nueva revisión"} inert={!open ? true : undefined}>
      <form className="revision-form" noValidate onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <div className="revision-form-scroll" ref={scrollRef} tabIndex={-1}>
          <div className="revision-form-welcome">
            <div className="revision-form-welcome-copy">
              {recognition && <p className="revision-form-kicker">POR RECONOCIMIENTO</p>}
              {completando && <p className="revision-form-completing">Completando la revisión que marcó {completando.marcadaPor}</p>}
              <p className="revision-form-welcome-title">{values.casita ? `Casita ${Number(values.casita)}` : recognition ? "Nueva revisión" : "Selecciona una casita"}</p>
              {revisor && <p className="revision-form-reviewer">
                <span>Revisa: {revisor}</span>
                {!mostrarRevisor && !datosBloqueados && <><span aria-hidden="true">·</span><button type="button" disabled={busy} onClick={cambiarRevisor} aria-label={`Cambiar quién revisa, ahora ${revisor}`}>Cambiar</button></>}
              </p>}
            </div>
            <span className="revision-form-welcome-icon" aria-hidden="true"><House size={32} strokeWidth={1.25} /><Check size={14} /></span>
          </div>
          <div className={`revision-draft-status ${storage === "error" || !online ? "is-warning" : ""}`} role="status">
            {!online ? <WifiOff size={14} /> : storage === "saved" && conProgreso ? <CheckCheck size={15} /> : null}
            <span>{storage === "error" ? "No pudimos guardar el progreso en este dispositivo. Mantén la app abierta." : !online ? "Sin conexión. Puedes guardar; la revisión se enviará al volver la conexión." : !conProgreso ? "Tu progreso se guardará mientras completas el formulario." : storage === "saving" ? "Guardando tu progreso…" : storage === "saved" ? "Progreso guardado" : "Tu progreso se guarda mientras estás en el formulario."}</span>
          </div>
          <fieldset className="revision-form-fields" disabled={busy}>
            {!recognition && datosRevisionCard}
            {!completarDespues && recognition && <>
              <FormCard icon={<ScanSearch size={18} />} title="Fotos de evidencia">
                <RecognitionScanCard photos={photos} previas={previasActivas} limit={photoLimit} casitaSelected={Boolean(values.casita)} scan={scan} status={photoStatus} marks={scanMarks} progreso={revelado.progreso}
                  error={scanNotice} disabled={busy} active={open} onPick={(files) => void addScanPhotos(files)} onRemove={removePhoto}
                  onRetry={falloEscaneo ? escaneo.reintentar : undefined} listoHint={listoHint}>
                  {(falloEscaneo || scanError) && (
                    <button
                      type="button"
                      className="secondary-button"
                      style={{ width: "100%", marginBottom: 14 }}
                      disabled={busy}
                      onClick={continuarEnModoManual}
                    >
                      Continuar en modo manual
                    </button>
                  )}
                  <FieldError name="evidencias" errors={errors} />
                </RecognitionScanCard>
              </FormCard>
              {cajaFuerteCard(true)}
            </>}
            {recognition && datosRevisionCard}
            {!completarDespues && <>
              {recognition ? <>
                {mostrarResultados && <div className="revision-recognition-results">
                  <FormCard icon={<ListChecks size={18} />} title="Artículos encontrados">
                    <RecognitionResults values={values} scan={mostrarResultados} inventario={casitaInventario} inventarioStatus={inventario.status}
                      onRetryInventario={() => void inventario.refresh()}
                      renderField={(key: InventarioKey, extras) => quantity(FORM_FIELD_BY_KEY.get(key) ?? { key, label: key }, extras)}
                      renderCamas={(extras) => quantity(CAMAS_FIELD, extras)} />
                  </FormCard>
                </div>}
              </> : <>
                {cajaFuerteCard()}
                {FORM_INVENTORY_GROUPS.map((fields) => <FormCard key={fields[0].key}>{fields.map((field) => quantity(field))}</FormCard>)}
                {(photoLimit > 0 || photos.length > 0) && <FormCard icon={<Camera size={18} />} title="Añade imágenes de evidencias">
                  <div data-revision-evidencias="" tabIndex={-1}>
                    {photos.length === 0 && <div className="revision-evidence-empty"><ImagePlus size={26} strokeWidth={1.5} aria-hidden="true" /></div>}
                    {photos.length > 0 && <div className="revision-photo-grid">{photos.map((photo, index) => <RevisionPhotoPreview key={photo.id} photo={photo} index={index} disabled={busy} active={open} onRemove={() => removePhoto(photo.id)} />)}</div>}
                    <input name="evidencias-galeria" ref={libraryRef} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" multiple={photoLimit - photos.length > 1} hidden onChange={(e) => { void addPhotos(e.target.files); e.target.value = ""; }} />
                    <input name="evidencias-camara" ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void addPhotos(e.target.files); e.target.value = ""; }} />
                    {canAddNextEvidence && <div className="revision-photo-actions"><button className="secondary-button" type="button" onClick={() => cameraRef.current?.click()}><Camera size={17} />Tomar foto</button><button className="secondary-button" type="button" onClick={() => libraryRef.current?.click()}><ImagePlus size={17} />Elegir fotos</button></div>}
                    {!values.caja_fuerte && photos.length > 0 && <p className="revision-card-hint">Elige el estado de la caja fuerte para confirmar las evidencias.</p>}
                    {preparing && <p role="status">Preparando fotos…</p>}
                    <FieldError name="evidencias" errors={errors} />
                  </div>
                </FormCard>}
              </>}
              {notasCard}
            </>}
          </fieldset>
          {message && <div className="inline-notice notice-error revision-submit-error" role="alert" tabIndex={-1}>{message}</div>}
          {Object.values(errors).some(Boolean) && <p className="sr-only" role="alert">Revisa los campos marcados antes de continuar.</p>}
          <footer className="revision-form-footer">
            <button type="button" className="secondary-button" disabled={busy} onClick={() => {
              if (revisionDraftHasProgress(draft) || previasActivas.length > 0) {
                setErrorSalida("");
                setSalida({ leave: onClose });
              } else onClose();
            }}>Salir</button>
            <button type="submit" className="primary-button" disabled={busy}><CloudCheck size={16} />{completarDespues ? "Guardar para completar después" : "Guardar revisión"}</button>
          </footer>
        </div>
      </form>
      <BottomSheet
        open={Boolean(confirmarRecorte)}
        onClose={() => setConfirmarRecorte(null)}
        title={
          confirmarRecorte
            ? confirmarRecorte.campo === "caja_fuerte"
              ? `¿Cambiar a ${statusAppearance(confirmarRecorte.valor).label}?`
              : `¿Cambiar a Casita ${Number(confirmarRecorte.valor)}?`
            : "Cambiar opción"
        }
      >
        {confirmarRecorte && (
          <>
            <p className="sheet-description">
              {confirmarRecorte.campo === "casita"
                ? `Esta casita usa hasta ${confirmarRecorte.limite} fotos de evidencia. Si cambias, se ${confirmarRecorte.quitadas === 1 ? "quitará 1 foto adicional" : `quitarán ${confirmarRecorte.quitadas} fotos adicionales`}${recognition ? " y su escaneo" : ""}.`
                : confirmarRecorte.limite === 0
                  ? `Esta opción no usa fotos de evidencia. Si cambias, se ${confirmarRecorte.quitadas === 1 ? "quitará la foto agregada" : `quitarán las ${confirmarRecorte.quitadas} fotos agregadas`}.`
                  : `Esta opción usa ${confirmarRecorte.limite === 1 ? "solo 1 foto" : `hasta ${confirmarRecorte.limite} fotos`} de evidencia. Si cambias, se ${confirmarRecorte.quitadas === 1 ? "quitará 1 foto adicional" : `quitarán ${confirmarRecorte.quitadas} fotos adicionales`}${recognition ? " y su escaneo" : ""}.`}
            </p>
            <div className="revision-exit-actions">
              <button type="button" className="primary-button" onClick={() => setConfirmarRecorte(null)}>
                Mantener fotos
              </button>
              <button
                type="button"
                className="text-action revision-exit-discard"
                onClick={() => {
                  const { campo, valor } = confirmarRecorte;
                  setConfirmarRecorte(null);
                  applyFieldChange(campo, valor);
                }}
              >
                {confirmarRecorte.quitadas === 1 ? "Cambiar y quitar 1 foto" : `Cambiar y quitar ${confirmarRecorte.quitadas} fotos`}
              </button>
            </div>
          </>
        )}
      </BottomSheet>
      <BottomSheet open={Boolean(salida)} onClose={() => { if (!guardandoSalida) setSalida(null); }} title="¿Salir de la revisión?">
        <p className="sheet-description">
          {restored || completando
            ? photos.length > 0 || previasActivas.length > 0
              ? "Puedes guardar tu avance y retomarlo después desde Revisiones. Si sales sin guardar, se descartarán permanentemente esta revisión y sus fotos."
              : "Puedes guardar tu avance y retomarlo después desde Revisiones. Si sales sin guardar, esta revisión se descartará permanentemente."
            : photos.length > 0 || previasActivas.length > 0
              ? "Puedes guardar tu avance y terminarlo después desde Revisiones. Si sales sin guardar, se descartarán permanentemente esta revisión y sus fotos."
              : "Puedes guardar tu avance y terminarlo después desde Revisiones. Si sales sin guardar, se descartará permanentemente todo tu avance."}
        </p>
        {errorSalida && <p className="inline-notice notice-error" role="alert">{errorSalida}</p>}
        <div className="revision-exit-actions">
          <button type="button" className="primary-button" disabled={guardandoSalida} onClick={() => setSalida(null)}>Seguir llenando</button>
          <button type="button" className="secondary-button" disabled={guardandoSalida} onClick={async () => {
            if (!salida) return;
            setGuardandoSalida(true);
            setErrorSalida("");
            try {
              await keepForLater();
              setSalida(null);
              salida.leave();
            } catch {
              setErrorSalida("No se pudo guardar en este dispositivo. Sigue llenando o sal sin guardar.");
            } finally { setGuardandoSalida(false); }
          }}>{guardandoSalida ? "Guardando…" : "Guardar y salir"}</button>
          <button type="button" className="text-action revision-exit-discard" disabled={guardandoSalida} onClick={() => {
            const leave = salida?.leave;
            setSalida(null);
            leave?.();
          }}>
            {photos.length > 0 || previasActivas.length > 0 ? "Descartar revisión y fotos" : "Descartar revisión y salir"}
          </button>
        </div>
      </BottomSheet>
    </section>
  );
}
