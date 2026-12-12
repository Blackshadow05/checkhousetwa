"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ArrowRight,
  BriefcaseBusiness,
  CalendarCheck2,
  CalendarDays,
  CalendarPlus,
  CarFront,
  Check,
  ChevronDown,
  Clock3,
  Download,
  IdCard,
  LoaderCircle,
  MapPin,
  MoreHorizontal,
  RefreshCw,
  Search,
  Share2,
  SlidersHorizontal,
  StickyNote,
  TriangleAlert,
  UserPlus,
  UserRound,
  Users,
  WifiOff,
  X,
} from "lucide-react";
import {
  agregarInvitadoAlEvento,
  editarInvitadoEvento,
  fetchCanalEventos,
  fetchEventosResumen,
  fetchInvitadosEvento,
  fetchInvitadosEventoDesde,
  toggleIngresoInvitado,
} from "@/app/actions/eventos";
import { EventosExportSheet } from "@/components/screens/eventos-export-sheet";
import { EventosShareSheet } from "@/components/screens/eventos-share-sheet";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import {
  buscarInvitadosPriorizados,
  claveEvento,
  detectarDuplicadosInvitados,
  expandirConGrupo,
  idsSugeridosPorGrupo,
  separarResultadosBusqueda,
  fechaIngresoActualCR,
  formatoHoraIngreso,
  horaIngresoActualCR,
  horaIngresoParaInput,
  INGRESO_POR_OPCIONES,
  INVITADO_NOTA_MAX,
  invitadoAsistio,
  limpiarNotaInvitado,
  normalizarIngresoPor,
  ordenarIngresadosPorLlegada,
  ordenarInvitados,
  TIPO_INVITADO_OPCIONES,
  tipoInvitadoEfectivo,
  type EventoResumen,
  type GrupoDuplicado,
  type IngresoPorOpcion,
  type MotivoDuplicado,
  type TipoInvitado,
} from "@/lib/eventos-invitados";
import { fechaCorta, fechaTexto } from "@/lib/fechas";
import { idbGet, idbPut, IDB_STORES } from "@/lib/idb/database";
import { preserveKeyboardFocus } from "@/lib/keyboard-focus";
import { getBrowserSupabase } from "@/lib/supabase/browser";
import { useOnline } from "@/lib/use-online";
import type { EventoInvitadoRow } from "@/types/database";
import type { RealtimeChannel } from "@supabase/supabase-js";
import styles from "./eventos-screen.module.css";

const CONFIG_EVENT = "casitas:eventos-config-change";
const RESUMEN_SNAPSHOT_ID = "eventos-resumen-v1";
const REALTIME_DEBOUNCE_MS = 750;
const REALTIME_RETRY_MS = 20_000;
const IDB_SNAPSHOT_DEBOUNCE_MS = 350;
const TOAST_DURATION_MS = 5_000;
const MOSTRAR_FILTRO_TIPO = false;

type SavedConfig = {
  nombreEvento: string;
  fechaEvento: string;
  ingresoPor: IngresoPorOpcion | "";
};

type FiltroEstado = "todos" | "pendientes" | "ingresaron";
type FiltroTipo = "todos" | TipoInvitado;

type DuplicadoWalkInState = {
  grupo: GrupoDuplicado;
  marcarIngreso: boolean;
  existentes: EventoInvitadoRow[];
};

type ToastState = {
  id: number;
  tone: "success" | "error" | "pending";
  message: string;
  undoInvitado?: EventoInvitadoRow;
};

const EMPTY_CONFIG: SavedConfig = {
  nombreEvento: "",
  fechaEvento: "",
  ingresoPor: "",
};

const configCache = new Map<string, { raw: string | null; value: SavedConfig }>();

/** Keyboard heights below this are toolbars or browser chrome, not a keyboard. */
const TECLADO_MIN_PX = 110;
/** Tallest window height seen, to tell when the keyboard closes on Android. */
let alturaCompletaVentana = 0;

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

function mensajeYaRegistrado(actual: EventoInvitadoRow): string {
  const hora = formatoHoraIngreso(actual.hora_ingreso);
  return `${actual.nombre_invitado} ya había ingresado${
    hora ? ` a las ${hora}` : ""
  }${actual.ingreso_por ? ` en ${actual.ingreso_por}` : ""}`;
}

function maxUpdatedAtDeFilas(
  filas: readonly EventoInvitadoRow[],
  inicial?: string,
): string | undefined {
  let maxIso = inicial;
  let maxMs = inicial ? Date.parse(inicial) : Number.NEGATIVE_INFINITY;
  if (Number.isNaN(maxMs)) {
    maxIso = undefined;
    maxMs = Number.NEGATIVE_INFINITY;
  }
  for (const row of filas) {
    if (!row.updated_at) continue;
    const ms = Date.parse(row.updated_at);
    if (
      !Number.isNaN(ms) &&
      (ms > maxMs || (ms === maxMs && maxIso !== undefined && row.updated_at > maxIso))
    ) {
      maxMs = ms;
      maxIso = row.updated_at;
    }
  }
  return maxIso;
}

function normalizarFilaSnapshot(row: EventoInvitadoRow): EventoInvitadoRow {
  const tipo = tipoInvitadoEfectivo(row.tipo);
  const nota = typeof row.nota === "string" ? row.nota : null;
  if (row.tipo === tipo && row.nota === nota) return row;
  return { ...row, tipo, nota };
}

function textoMotivoDuplicado(motivo: MotivoDuplicado): string {
  if (motivo === "nombre_y_id") return "Mismo nombre y cédula";
  if (motivo === "id") return "Misma cédula";
  return "Mismo nombre";
}

function invitadoIgual(a: EventoInvitadoRow, b: EventoInvitadoRow): boolean {
  return (
    a.updated_at === b.updated_at &&
    a.nombre_invitado === b.nombre_invitado &&
    a.id_invitado === b.id_invitado &&
    a.placa === b.placa &&
    tipoInvitadoEfectivo(a.tipo) === tipoInvitadoEfectivo(b.tipo) &&
    (a.nota ?? null) === (b.nota ?? null) &&
    a.hora_ingreso === b.hora_ingreso &&
    a.fecha_ingreso === b.fecha_ingreso &&
    a.ingreso_por === b.ingreso_por &&
    (a.grupo ?? null) === (b.grupo ?? null)
  );
}

function esMasAntiguo(candidatoIso: string, actualIso: string): boolean {
  const candMs = Date.parse(candidatoIso);
  const actMs = Date.parse(actualIso);
  if (!Number.isNaN(candMs) && !Number.isNaN(actMs)) {
    if (candMs !== actMs) return candMs < actMs;
    return candidatoIso < actualIso;
  }
  return false;
}

function fusionarInvitadosIncrementales(
  prev: EventoInvitadoRow[],
  cambios: readonly EventoInvitadoRow[],
  pendientes: ReadonlySet<string>,
): EventoInvitadoRow[] {
  if (!cambios.length) return prev;
  const indexById = new Map<string, number>();
  for (let i = 0; i < prev.length; i += 1) {
    indexById.set(prev[i].id, i);
  }
  let next: EventoInvitadoRow[] | null = null;
  let necesitaReordenar = false;

  for (const row of cambios) {
    if (pendientes.has(row.id)) continue;
    const idx = indexById.get(row.id);
    if (idx === undefined) {
      if (!next) next = [...prev];
      indexById.set(row.id, next.length);
      next.push(row);
      necesitaReordenar = true;
    } else {
      const actual = (next ?? prev)[idx];
      if (invitadoIgual(actual, row)) continue;
      if (esMasAntiguo(row.updated_at, actual.updated_at)) continue;
      if (!next) next = [...prev];
      if (actual.nombre_invitado !== row.nombre_invitado) {
        necesitaReordenar = true;
      }
      next[idx] = row;
    }
  }

  if (!next) return prev;
  return necesitaReordenar ? ordenarInvitados(next) : next;
}

function formatSyncTime(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return formatoHoraIngreso(horaIngresoActualCR(date));
}

function clasificarBusquedaWalkIn(consulta: string): {
  nombre: string;
  id: string;
  placa: string;
} {
  const texto = consulta.trim();
  if (!texto) return { nombre: "", id: "", placa: "" };
  if (/^[\d\s-]+$/.test(texto) && /\d/.test(texto)) {
    return { nombre: "", id: texto, placa: "" };
  }
  if (
    texto.length <= 10 &&
    /^[A-Za-z0-9-]+$/.test(texto) &&
    /\d/.test(texto) &&
    /[A-Za-z]/.test(texto)
  ) {
    return { nombre: "", id: "", placa: texto.toUpperCase() };
  }
  return { nombre: texto, id: "", placa: "" };
}

function TipoPersona({
  value,
  onChange,
  disabled,
}: {
  value: TipoInvitado;
  onChange: (tipo: TipoInvitado) => void;
  disabled: boolean;
}) {
  const name = useId();
  return (
    <div className={styles.sheetField}>
      <span>Tipo</span>
      <div className={styles.tipoGrid} role="radiogroup" aria-label="Tipo de persona">
        {TIPO_INVITADO_OPCIONES.map((tipo) => (
          <label key={tipo} className={styles.tipoChoice}>
            <input
              name={name}
              type="radio"
              checked={value === tipo}
              disabled={disabled}
              onChange={() => onChange(tipo)}
            />
            {tipo === "Invitado" ? (
              <UserRound size={17} aria-hidden />
            ) : (
              <BriefcaseBusiness size={17} aria-hidden />
            )}
            {tipo}
          </label>
        ))}
      </div>
    </div>
  );
}

function Puestos({
  value,
  onChange,
  disabled,
}: {
  value: IngresoPorOpcion | "";
  onChange: (puesto: IngresoPorOpcion) => void;
  disabled?: boolean;
}) {
  const name = useId();
  return (
    <div className={styles.gateGrid} role="radiogroup" aria-label="Puesto de ingreso">
      {INGRESO_POR_OPCIONES.map((puesto) => (
        <label key={puesto} className={styles.gateChip}>
          <input
            type="radio"
            name={name}
            checked={value === puesto}
            disabled={disabled}
            onChange={() => onChange(puesto)}
          />
          <MapPin size={17} aria-hidden />
          {puesto}
        </label>
      ))}
    </div>
  );
}

function SelectorEventoForm({
  eventos,
  loadingEventos,
  online,
  loadError,
  hoyCR,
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
  online: boolean;
  loadError: string;
  hoyCR: string;
  selectedEventoClave: string;
  onSelectEvento: (clave: string) => void;
  selectedIngreso: IngresoPorOpcion | "";
  onSelectIngreso: (valor: IngresoPorOpcion) => void;
  confirmLabel: string;
  onConfirm: () => void;
  onOpenAgregarEvento?: () => void;
}) {
  const name = useId();
  return (
    <div className={styles.setupStack}>
      <div className={styles.setupField}>
        {eventos.length > 0 && <h2>Elige el evento</h2>}
        {online && loadingEventos && !eventos.length ? (
          <div className={styles.skeletonCard} role="status" aria-label="Cargando eventos">
            <div className={styles.skeletonRow}>
              <div className={styles.skeletonBody}>
                <div className={styles.skeletonLine} />
                <div className={styles.skeletonLineShort} />
              </div>
            </div>
            <div className={styles.skeletonRow}>
              <div className={styles.skeletonBody}>
                <div className={styles.skeletonLine} />
                <div className={styles.skeletonLineShort} />
              </div>
            </div>
          </div>
        ) : eventos.length === 0 ? (
          <div className={styles.emptyCard}>
            <span className={styles.emptyIcon} aria-hidden>
              {online ? <CalendarDays size={26} /> : <WifiOff size={26} />}
            </span>
            <h2>
              {!online ? "Sin eventos guardados" : loadError ? "Eventos no disponibles" : "Aún no hay eventos"}
            </h2>
            <p>
              {!online
                ? "Conéctate para consultar los eventos en este dispositivo."
                : loadError || "Crea un evento y carga su lista para empezar a registrar ingresos."}
            </p>
            {online && !loadError && onOpenAgregarEvento && (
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
              const esHoy = ev.fecha_evento === hoyCR;
              const [dia, mes, anio] = fechaCorta(ev.fecha_evento, hoyCR).split(" ");
              return (
                <label key={ev.clave} className={styles.eventOption}>
                  <input
                    type="radio"
                    name={name}
                    checked={selected}
                    onChange={() => onSelectEvento(ev.clave)}
                  />
                  <span className={styles.eventDate} aria-hidden>
                    <span>{mes}</span>
                    <strong>{dia}</strong>
                    {anio && <span>{anio}</span>}
                  </span>
                  <span className={styles.eventOptionBody}>
                    <span className="sr-only">{fechaTexto(ev.fecha_evento, hoyCR)}</span>
                    <span className={styles.eventOptionTitleRow}>
                      <strong>{ev.nombre_evento}</strong>
                      {esHoy && <span className={styles.todayBadge}>Hoy</span>}
                    </span>
                    <span className={styles.eventOptionMeta}>
                      Ingresaron {ev.asistieron} de {ev.total}
                      {!!ev.proveedoresTotal && (
                        <span>Incluye {ev.proveedoresTotal} {ev.proveedoresTotal === 1 ? "proveedor" : "proveedores"}</span>
                      )}
                    </span>
                  </span>
                  <span className={styles.optionCheck} aria-hidden>
                    {selected && <Check size={14} strokeWidth={3} />}
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </div>

      {eventos.length > 0 && (
        <>
          <div className={styles.setupField}>
            <h2>Puesto de ingreso</h2>
            <Puestos value={selectedIngreso} onChange={onSelectIngreso} />
          </div>
          <button
            type="button"
            className={styles.primaryBtn}
            disabled={!eventos.some((ev) => ev.clave === selectedEventoClave) || !selectedIngreso}
            onClick={onConfirm}
          >
            {confirmLabel}
            <ArrowRight size={18} aria-hidden />
          </button>
        </>
      )}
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
  const hoyCR = fechaIngresoActualCR();
  const getUserConfig = useCallback(() => readSavedConfig(userId), [userId]);
  const config = useSyncExternalStore(
    subscribeConfig,
    getUserConfig,
    () => EMPTY_CONFIG,
  );
  const [eventos, setEventos] = useState<EventoResumen[]>([]);
  const [loadingEventos, setLoadingEventos] = useState(true);
  const [invitados, setInvitados] = useState<EventoInvitadoRow[]>([]);
  const [invitadosClave, setInvitadosClave] = useState("");
  const [loadingInvitados, setLoadingInvitados] = useState(false);
  const [cached, setCached] = useState(false);
  const [ultimaSyncIso, setUltimaSyncIso] = useState<string | null>(null);
  const [loadError, setLoadError] = useState("");
  const [eventosError, setEventosError] = useState("");
  const [busqueda, setBusqueda] = useState("");
  // Guests checked in while the current search text was showing. They stay in
  // place (not cleared, not moved) until the search text changes.
  const [marcadosEnBusqueda, setMarcadosEnBusqueda] = useState<{
    consulta: string;
    ids: ReadonlySet<string>;
  }>({ consulta: "", ids: new Set() });
  const recordarMarcadoEnBusqueda = (id: string) => {
    const consulta = busqueda.trim();
    if (!consulta) return;
    setMarcadosEnBusqueda((prev) => ({
      consulta,
      ids: new Set(prev.consulta === consulta ? [...prev.ids, id] : [id]),
    }));
  };
  const [filtro, setFiltro] = useState<FiltroEstado>("todos");
  const [filtroTipo, setFiltroTipo] = useState<FiltroTipo>("todos");
  const [pendingIds, setPendingIds] = useState<Set<string>>(() => new Set());
  const [realtimeLive, setRealtimeLive] = useState(false);

  // Floating toast (undo check-in + action errors)
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | undefined>(undefined);
  const toastSeqRef = useRef(0);

  // Options sheet ("⋯")
  const [opcionesAbierto, setOpcionesAbierto] = useState(false);

  // Setup / Change sheet drafts
  const [selectorAbierto, setSelectorAbierto] = useState(false);
  const [draftEventoClave, setDraftEventoClave] = useState("");
  const [draftIngreso, setDraftIngreso] = useState<IngresoPorOpcion | "">("");

  // Guest detail / edit sheet
  const [editando, setEditando] = useState<EventoInvitadoRow | null>(null);
  const [editNombre, setEditNombre] = useState("");
  const [editIdInvitado, setEditIdInvitado] = useState("");
  const [editPlaca, setEditPlaca] = useState("");
  const [editTipo, setEditTipo] = useState<TipoInvitado>("Invitado");
  const [editNota, setEditNota] = useState("");
  const [editIngresoPor, setEditIngresoPor] = useState<IngresoPorOpcion | "">("");
  const [editHora, setEditHora] = useState("");
  const [mostrarEditarIdentidad, setMostrarEditarIdentidad] = useState(false);
  const [confirmarAnularInline, setConfirmarAnularInline] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState("");

  // Walk-in guest sheet
  const [nuevoAbierto, setNuevoAbierto] = useState(false);
  const [nuevoNombre, setNuevoNombre] = useState("");
  const [nuevoId, setNuevoId] = useState("");
  const [nuevoPlaca, setNuevoPlaca] = useState("");
  const [nuevoTipo, setNuevoTipo] = useState<TipoInvitado>("Invitado");
  const [nuevoNota, setNuevoNota] = useState("");
  const [duplicadoWalkIn, setDuplicadoWalkIn] =
    useState<DuplicadoWalkInState | null>(null);
  const [resolviendoDuplicadoId, setResolviendoDuplicadoId] = useState<
    string | null
  >(null);
  const [savingNuevoMode, setSavingNuevoMode] = useState<"ingresar" | "solo" | null>(
    null,
  );
  const [nuevoError, setNuevoError] = useState("");

  // Confirmation before unchecking directly from the list
  const [confirmarDesmarcar, setConfirmarDesmarcar] =
    useState<EventoInvitadoRow | null>(null);

  // Export CSV / Google Sheets sheet
  const [exportarAbierto, setExportarAbierto] = useState(false);

  // Share live view sheet
  const [compartirAbierto, setCompartirAbierto] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const screenRef = useRef<HTMLElement>(null);
  // On touch screens the focused field opens full-screen search:
  // the header and filters hide, the field docks above the keyboard and the
  // results fill the space above it (best match closest to the thumb).
  const [searchMode, setSearchMode] = useState(false);
  const fetchingEventos = useRef(false);
  const fetchingInvitados = useRef(false);
  const queuedInvitadosRefresh = useRef(false);
  const queuedNonSilentRefreshRef = useRef(false);
  const syncingIncrementalRef = useRef(false);
  const queuedIncrementalSyncRef = useRef(false);
  const pendingFullRefreshRef = useRef(false);
  const realtimeConnectedRef = useRef(false);
  const lastUpdatedAtByClaveRef = useRef<Map<string, string>>(new Map());
  const serverSyncedKeysRef = useRef<Set<string>>(new Set());
  const serverSyncVersionByClaveRef = useRef<Map<string, number>>(new Map());
  const invitadosClaveRef = useRef("");
  const invitadosRef = useRef<EventoInvitadoRow[]>(invitados);
  const pendingIdsRef = useRef<Set<string>>(new Set());
  const configRef = useRef(config);
  const activeRef = useRef(active);
  const selectorAbiertoRef = useRef(selectorAbierto);

  useEffect(() => {
    invitadosRef.current = invitados;
  }, [invitados]);

  useEffect(() => {
    configRef.current = config;
  }, [config]);

  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  useEffect(() => {
    selectorAbiertoRef.current = selectorAbierto;
  }, [selectorAbierto]);

  const marcarPendiente = useCallback((id: string) => {
    const next = new Set(pendingIdsRef.current);
    next.add(id);
    pendingIdsRef.current = next;
    setPendingIds(next);
  }, []);

  const liberarPendiente = useCallback((id: string) => {
    if (!pendingIdsRef.current.has(id)) return;
    const next = new Set(pendingIdsRef.current);
    next.delete(id);
    pendingIdsRef.current = next;
    setPendingIds(next);
  }, []);

  const registrarCursorServidor = useCallback(
    (
      clave: string,
      filas: readonly EventoInvitadoRow[],
      reemplazar = false,
    ) => {
      if (!clave) return;
      if (reemplazar) {
        const maxIso = maxUpdatedAtDeFilas(filas);
        if (maxIso) {
          lastUpdatedAtByClaveRef.current.set(clave, maxIso);
        } else {
          lastUpdatedAtByClaveRef.current.delete(clave);
        }
        return;
      }
      const prev = lastUpdatedAtByClaveRef.current.get(clave);
      const next = maxUpdatedAtDeFilas(filas, prev);
      if (next) {
        lastUpdatedAtByClaveRef.current.set(clave, next);
      }
    },
    [],
  );

  useEffect(() => {
    return () => {
      window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const dismissToast = useCallback(() => {
    window.clearTimeout(toastTimerRef.current);
    setToast(null);
  }, []);

  const showToast = useCallback(
    (next: Omit<ToastState, "id">) => {
      window.clearTimeout(toastTimerRef.current);
      const id = ++toastSeqRef.current;
      setToast({ ...next, id });
      toastTimerRef.current = window.setTimeout(() => {
        setToast((current) => (current?.id === id ? null : current));
      }, TOAST_DURATION_MS);
      return id;
    },
    [],
  );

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
      if (!silent) setEventosError("No se pudieron cargar los eventos.");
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
        if (!silent) {
          queuedNonSilentRefreshRef.current = true;
          setLoadingInvitados(true);
        }
        return;
      }
      fetchingInvitados.current = true;
      let showLoading = !silent;
      if (showLoading) setLoadingInvitados(true);
      let targetNombre = nombreEvento;
      let targetFecha = fechaEvento;
      let modoSilencioso = silent;
      try {
        while (targetNombre && targetFecha && navigator.onLine) {
          queuedInvitadosRefresh.current = false;
          const clave = claveEvento(targetNombre, targetFecha);
          const currentKeyBefore =
            configRef.current.nombreEvento && configRef.current.fechaEvento
              ? claveEvento(
                  configRef.current.nombreEvento,
                  configRef.current.fechaEvento,
                )
              : "";
          if (currentKeyBefore === clave) {
            pendingFullRefreshRef.current = false;
          }
          try {
            const result = await fetchInvitadosEvento(targetNombre, targetFecha);
            const currentKey =
              configRef.current.nombreEvento && configRef.current.fechaEvento
                ? claveEvento(
                    configRef.current.nombreEvento,
                    configRef.current.fechaEvento,
                  )
                : "";
            if (result.error) {
              if (
                currentKey === clave &&
                (!modoSilencioso || !serverSyncedKeysRef.current.has(clave))
              ) {
                setLoadError(result.error);
              }
            } else {
              const nowIso = new Date().toISOString();
              registrarCursorServidor(clave, result.invitados, true);
              serverSyncVersionByClaveRef.current.set(
                clave,
                (serverSyncVersionByClaveRef.current.get(clave) ?? 0) + 1,
              );
              if (currentKey === clave) {
                serverSyncedKeysRef.current.add(clave);
                invitadosClaveRef.current = clave;
                setInvitadosClave(clave);
                setInvitados((prev) => {
                  const pendientes = pendingIdsRef.current;
                  if (!pendientes.size) return result.invitados;
                  const prevById = new Map(prev.map((row) => [row.id, row]));
                  return result.invitados.map((row) =>
                    pendientes.has(row.id) ? (prevById.get(row.id) ?? row) : row,
                  );
                });
                setCached(false);
                setUltimaSyncIso(nowIso);
                setLoadError("");
              } else {
                void idbPut(IDB_STORES.snapshots, {
                  id: invitadosSnapshotId(clave),
                  invitados: result.invitados,
                  updatedAt: nowIso,
                }).catch(() => {});
              }
            }
          } catch {
            const currentKey =
              configRef.current.nombreEvento && configRef.current.fechaEvento
                ? claveEvento(
                    configRef.current.nombreEvento,
                    configRef.current.fechaEvento,
                  )
                : "";
            if (
              currentKey === clave &&
              (!modoSilencioso || !serverSyncedKeysRef.current.has(clave))
            ) {
              setLoadError(
                "No se pudo actualizar la lista. Conservamos los últimos datos guardados.",
              );
            }
          }
          if (!queuedInvitadosRefresh.current) break;
          targetNombre = configRef.current.nombreEvento;
          targetFecha = configRef.current.fechaEvento;
          modoSilencioso = !queuedNonSilentRefreshRef.current;
          queuedNonSilentRefreshRef.current = false;
          if (!modoSilencioso) {
            showLoading = true;
            setLoadingInvitados(true);
          }
        }
      } finally {
        if (showLoading || queuedNonSilentRefreshRef.current) {
          setLoadingInvitados(false);
        }
        queuedNonSilentRefreshRef.current = false;
        fetchingInvitados.current = false;
      }
    },
    [registrarCursorServidor],
  );

  const sincronizarInvitadosIncremental = useCallback(
    async (nombreEvento: string, fechaEvento: string) => {
      if (!nombreEvento || !fechaEvento || !navigator.onLine) return;
      if (fetchingInvitados.current) {
        queuedInvitadosRefresh.current = true;
        return;
      }
      if (syncingIncrementalRef.current) {
        queuedIncrementalSyncRef.current = true;
        return;
      }
      syncingIncrementalRef.current = true;
      let targetNombre = nombreEvento;
      let targetFecha = fechaEvento;
      try {
        while (targetNombre && targetFecha && navigator.onLine) {
          queuedIncrementalSyncRef.current = false;
          const clave = claveEvento(targetNombre, targetFecha);
          const cursor = lastUpdatedAtByClaveRef.current.get(clave);
          const cursorMs = cursor ? Date.parse(cursor) : Number.NaN;
          if (
            pendingFullRefreshRef.current ||
            !cursor ||
            Number.isNaN(cursorMs) ||
            !serverSyncedKeysRef.current.has(clave)
          ) {
            pendingFullRefreshRef.current = false;
            syncingIncrementalRef.current = false;
            void cargarInvitados(targetNombre, targetFecha, true);
            return;
          }
          const syncVersionAtStart =
            serverSyncVersionByClaveRef.current.get(clave) ?? 0;
          const cursorConMargen = new Date(cursorMs - 2_000).toISOString();
          const result = await fetchInvitadosEventoDesde(
            targetNombre,
            targetFecha,
            cursorConMargen,
          );
          if (result.error === null && result.invitados.length > 0) {
            const currentKey =
              configRef.current.nombreEvento && configRef.current.fechaEvento
                ? claveEvento(
                    configRef.current.nombreEvento,
                    configRef.current.fechaEvento,
                  )
                : "";
            if (
              currentKey === clave &&
              invitadosClaveRef.current === clave &&
              serverSyncedKeysRef.current.has(clave) &&
              (serverSyncVersionByClaveRef.current.get(clave) ?? 0) ===
                syncVersionAtStart
            ) {
              const pendientes = pendingIdsRef.current;
              const aplicables = result.invitados.filter(
                (row) => !pendientes.has(row.id),
              );
              if (aplicables.length > 0) {
                if (aplicables.length === result.invitados.length) {
                  registrarCursorServidor(clave, aplicables);
                }
                const merged = fusionarInvitadosIncrementales(
                  invitadosRef.current,
                  aplicables,
                  pendientes,
                );
                if (merged !== invitadosRef.current) {
                  setInvitados((prev) =>
                    fusionarInvitadosIncrementales(
                      prev,
                      aplicables,
                      pendingIdsRef.current,
                    ),
                  );
                  setCached(false);
                  setUltimaSyncIso(new Date().toISOString());
                }
              }
            }
          }
          if (!queuedIncrementalSyncRef.current) break;
          targetNombre = configRef.current.nombreEvento;
          targetFecha = configRef.current.fechaEvento;
        }
      } catch {
        // Silent incremental sync: keep current state intact on transient errors.
      } finally {
        syncingIncrementalRef.current = false;
      }
    },
    [cargarInvitados, registrarCursorServidor],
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

  // Hydrate cached guests for selected event from IndexedDB (never overwrite fresh server data)
  useEffect(() => {
    if (!eventoSeleccionadoClave) return;
    const clave = eventoSeleccionadoClave;
    if (invitadosClaveRef.current && invitadosClaveRef.current !== clave) {
      serverSyncedKeysRef.current.delete(invitadosClaveRef.current);
    }
    if (
      invitadosClaveRef.current === clave &&
      serverSyncedKeysRef.current.has(clave)
    ) {
      return;
    }
    const syncVersionAtStart =
      serverSyncVersionByClaveRef.current.get(clave) ?? 0;
    let live = true;
    void idbGet<{ invitados?: EventoInvitadoRow[]; updatedAt?: string }>(
      IDB_STORES.snapshots,
      invitadosSnapshotId(clave),
    )
      .then((snap) => {
        if (!live) return;
        if (
          invitadosClaveRef.current === clave &&
          serverSyncedKeysRef.current.has(clave)
        ) {
          return;
        }
        if (
          (serverSyncVersionByClaveRef.current.get(clave) ?? 0) !==
          syncVersionAtStart
        ) {
          return;
        }
        if (Array.isArray(snap?.invitados)) {
          invitadosClaveRef.current = clave;
          setInvitadosClave(clave);
          setInvitados(snap.invitados.map(normalizarFilaSnapshot));
          setCached(true);
          if (typeof snap.updatedAt === "string") {
            setUltimaSyncIso((prev) => prev ?? snap.updatedAt ?? null);
          }
        }
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [eventoSeleccionadoClave]);

  // Persist fresh guests snapshot to IndexedDB outside pure state updaters
  useEffect(() => {
    if (
      !eventoSeleccionadoClave ||
      cached ||
      invitadosClave !== eventoSeleccionadoClave ||
      !serverSyncedKeysRef.current.has(eventoSeleccionadoClave) ||
      pendingIds.size > 0
    ) {
      return;
    }
    const clave = eventoSeleccionadoClave;
    const snapshotInvitados = invitados;
    const updatedAt = ultimaSyncIso ?? new Date().toISOString();
    const timer = window.setTimeout(() => {
      void idbPut(IDB_STORES.snapshots, {
        id: invitadosSnapshotId(clave),
        invitados: snapshotInvitados,
        updatedAt,
      }).catch(() => {});
    }, IDB_SNAPSHOT_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [
    eventoSeleccionadoClave,
    cached,
    invitadosClave,
    invitados,
    ultimaSyncIso,
    pendingIds.size,
  ]);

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
        const claveEliminada = claveEvento(
          detail.nombre_evento,
          detail.fecha_evento,
        );
        lastUpdatedAtByClaveRef.current.delete(claveEliminada);
        serverSyncedKeysRef.current.delete(claveEliminada);
        const current = readSavedConfig(userId);
        const eraEventoActivo =
          current.nombreEvento === detail.nombre_evento &&
          current.fechaEvento === detail.fecha_evento;
        if (eraEventoActivo) {
          invitadosClaveRef.current = "";
          setInvitadosClave("");
          setInvitados([]);
          setCached(false);
          setUltimaSyncIso(null);
          setLoadError("");
          setBusqueda("");
          setFiltro("todos");
          setFiltroTipo("todos");
          writeSavedConfig(userId, {
            ...current,
            nombreEvento: "",
            fechaEvento: "",
          });
        }
        if (navigator.onLine && (!eraEventoActivo || !activeRef.current)) {
          void cargarEventos();
        }
        return;
      }
      if (detail?.nombre_evento && detail?.fecha_evento) {
        const current = readSavedConfig(userId);
        const cambioEvento =
          current.nombreEvento !== detail.nombre_evento ||
          current.fechaEvento !== detail.fecha_evento;
        if (cambioEvento) {
          if (current.nombreEvento && current.fechaEvento) {
            serverSyncedKeysRef.current.delete(
              claveEvento(current.nombreEvento, current.fechaEvento),
            );
          }
          invitadosClaveRef.current = "";
          setInvitadosClave("");
          setInvitados([]);
          setCached(false);
          setUltimaSyncIso(null);
          setLoadError("");
          setBusqueda("");
          setFiltro("todos");
          setFiltroTipo("todos");
          writeSavedConfig(userId, {
            ...current,
            nombreEvento: detail.nombre_evento,
            fechaEvento: detail.fecha_evento,
          });
          return;
        }
        setBusqueda("");
        setFiltro("todos");
        setFiltroTipo("todos");
        if (navigator.onLine) {
          void cargarEventos();
          void cargarInvitados(detail.nombre_evento, detail.fecha_evento);
        }
        return;
      }
      if (navigator.onLine) {
        void cargarEventos();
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
    let connecting = false;
    let connectSeq = 0;
    let changeTimer: number | undefined;
    let retryTimer: number | undefined;
    let missedEvents = false;

    const cleanupChannel = () => {
      const deadChannel = channel;
      const client = supabase;
      channel = null;
      realtimeConnectedRef.current = false;
      setRealtimeLive(false);
      if (deadChannel && client) {
        void client.removeChannel(deadChannel).catch(() => {});
      }
    };

    const refreshFromRealtime = () => {
      const current = configRef.current;
      if (current.nombreEvento && current.fechaEvento) {
        const clave = claveEvento(current.nombreEvento, current.fechaEvento);
        const cursor = lastUpdatedAtByClaveRef.current.get(clave);
        if (
          pendingFullRefreshRef.current ||
          !cursor ||
          !serverSyncedKeysRef.current.has(clave)
        ) {
          pendingFullRefreshRef.current = false;
          void cargarInvitados(current.nombreEvento, current.fechaEvento, true);
        } else {
          void sincronizarInvitadosIncremental(
            current.nombreEvento,
            current.fechaEvento,
          );
        }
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

    const scheduleSync = () => {
      window.clearTimeout(changeTimer);
      changeTimer = window.setTimeout(refreshFromRealtime, REALTIME_DEBOUNCE_MS);
    };

    const onBroadcast = (payload?: { payload?: { op?: unknown } }) => {
      if (payload?.payload?.op === "DELETE") {
        pendingFullRefreshRef.current = true;
      }
      scheduleSync();
    };

    const scheduleReconnect = () => {
      if (cancelled || !navigator.onLine) return;
      window.clearTimeout(retryTimer);
      retryTimer = window.setTimeout(() => {
        retryTimer = undefined;
        void connect();
      }, REALTIME_RETRY_MS);
    };

    const connect = async () => {
      if (cancelled || connecting || !navigator.onLine) return;
      window.clearTimeout(retryTimer);
      retryTimer = undefined;
      connecting = true;
      const mySeq = ++connectSeq;
      cleanupChannel();
      try {
        const [client, topic] = await Promise.all([
          getBrowserSupabase(),
          fetchCanalEventos(),
        ]);
        if (cancelled || mySeq !== connectSeq) return;
        if (!topic) {
          scheduleReconnect();
          return;
        }
        supabase = client;
        const thisChannel = client
          .channel(topic, { config: { private: true } })
          .on("broadcast", { event: "cambio" }, onBroadcast);
        channel = thisChannel;
        thisChannel.subscribe((status) => {
          if (cancelled || mySeq !== connectSeq || channel !== thisChannel) return;
          if (status === "SUBSCRIBED") {
            realtimeConnectedRef.current = true;
            setRealtimeLive(true);
            if (missedEvents) {
              missedEvents = false;
              pendingFullRefreshRef.current = true;
              scheduleSync();
            }
            return;
          }
          if (
            status === "CHANNEL_ERROR" ||
            status === "TIMED_OUT" ||
            status === "CLOSED"
          ) {
            missedEvents = true;
            cleanupChannel();
            scheduleReconnect();
          }
        });
      } catch {
        if (!cancelled && mySeq === connectSeq) {
          cleanupChannel();
          scheduleReconnect();
        }
      } finally {
        if (mySeq === connectSeq) {
          connecting = false;
        }
      }
    };

    const onVisible = () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        if (!realtimeConnectedRef.current) {
          window.clearTimeout(retryTimer);
          retryTimer = undefined;
          void connect();
        }
        refreshFromRealtime();
      }
    };

    void connect();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      connectSeq += 1;
      window.clearTimeout(changeTimer);
      window.clearTimeout(retryTimer);
      document.removeEventListener("visibilitychange", onVisible);
      cleanupChannel();
    };
  }, [
    active,
    online,
    cargarEventos,
    cargarInvitados,
    sincronizarInvitadosIncremental,
  ]);

  const effectiveDraftEventoClave =
    draftEventoClave ||
    eventoSeleccionadoClave ||
    (eventos.length === 1 ? eventos[0].clave : "");
  const effectiveDraftIngreso: IngresoPorOpcion | "" =
    draftIngreso || config.ingresoPor;

  const abrirSelector = () => {
    setDraftEventoClave(
      eventoSeleccionadoClave || (eventos.length === 1 ? eventos[0].clave : ""),
    );
    setDraftIngreso(config.ingresoPor);
    setSelectorAbierto(true);
    if (online) void cargarEventos();
  };

  const limpiarFormularioNuevo = () => {
    setNuevoAbierto(false);
    setNuevoNombre("");
    setNuevoId("");
    setNuevoPlaca("");
    setNuevoNota("");
    setDuplicadoWalkIn(null);
    setResolviendoDuplicadoId(null);
    setNuevoError("");
  };

  const abrirNuevoInvitado = (consultaInicial = "") => {
    const prefill = clasificarBusquedaWalkIn(consultaInicial);
    setNuevoNombre(prefill.nombre);
    setNuevoId(prefill.id);
    setNuevoPlaca(prefill.placa);
    setNuevoTipo(
      MOSTRAR_FILTRO_TIPO && filtroTipo === "Proveedor" ? "Proveedor" : "Invitado",
    );
    setNuevoNota("");
    setDuplicadoWalkIn(null);
    setResolviendoDuplicadoId(null);
    setNuevoError("");
    setNuevoAbierto(true);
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

    if (cambioEvento) {
      if (eventoSeleccionadoClave) {
        serverSyncedKeysRef.current.delete(eventoSeleccionadoClave);
      }
      invitadosClaveRef.current = "";
      setInvitadosClave("");
      setBusqueda("");
      setFiltro("todos");
      setFiltroTipo("todos");
      setInvitados([]);
      setCached(false);
      setUltimaSyncIso(null);
      setLoadError("");
    }
    writeSavedConfig(userId, {
      nombreEvento,
      fechaEvento,
      ingresoPor: ingresoLimpio,
    });
    setSelectorAbierto(false);
    if (!cambioEvento && online) {
      void cargarInvitados(nombreEvento, fechaEvento);
    }
  };

  const handleToggleIngreso = async (
    invitado: EventoInvitadoRow,
    confirmado = false,
  ) => {
    if (pendingIdsRef.current.has(invitado.id) || !config.ingresoPor) return;
    if (!navigator.onLine) {
      showToast({
        tone: "error",
        message: "Sin conexión. Conéctate para registrar el ingreso.",
      });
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

    // Keep the search and the row in place so the person does not vanish.
    if (nuevoEstado) recordarMarcadoEnBusqueda(invitado.id);

    const pendingToastId = showToast({
      tone: "pending",
      message: nuevoEstado ? "Registrando ingreso…" : "Anulando ingreso…",
    });

    marcarPendiente(invitado.id);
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
        showToast({ tone: "error", message: result.error });
        return;
      }
      const actual = result.invitado;
      const claveFila = claveEvento(actual.nombre_evento, actual.fecha_evento);
      if (invitadosClaveRef.current === claveFila) {
        setUltimaSyncIso(new Date().toISOString());
      }
      setInvitados((prev) =>
        prev.map((row) => (row.id === invitado.id ? actual : row)),
      );
      if (result.yaRegistrado === true) {
        showToast({
          tone: "error",
          message: mensajeYaRegistrado(actual),
        });
      } else if (pendingToastId === toastSeqRef.current) {
        showToast({
          tone: "success",
          message: nuevoEstado
            ? `Ingresó ${actual.nombre_invitado}`
            : `Se quitó el ingreso de ${actual.nombre_invitado}`,
          undoInvitado: nuevoEstado ? actual : undefined,
        });
      }
    } catch {
      setInvitados((prev) =>
        prev.map((row) => (row.id === invitado.id ? previo : row)),
      );
      showToast({
        tone: "error",
        message: "No se pudo confirmar el cambio. Revisa tu conexión.",
      });
    } finally {
      liberarPendiente(invitado.id);
    }
  };

  useEffect(() => {
    const screen = screenRef.current;
    if (!active || !configurado || !searchMode || !screen) return;
    const viewport = window.visualViewport;
    const root = document.documentElement;
    // The app header and bottom navigation are useless while searching, and on
    // iOS the page scroll that opens the keyboard can paint them over the results.
    root.dataset.eventosSearch = "";
    let frame = 0;
    let keyboardSeen = false;
    const dock = searchInputRef.current?.closest<HTMLElement>(`.${styles.searchSticky}`);
    const update = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        alturaCompletaVentana = Math.max(alturaCompletaVentana, window.innerHeight);
        // Fixed elements are laid out against the layout viewport; the visual
        // viewport (what is on screen above the keyboard) sits at offsetTop.
        const top = viewport ? Math.max(0, Math.round(viewport.offsetTop)) : 0;
        const visible = Math.round(viewport ? viewport.height : window.innerHeight);
        screen.style.setProperty("--ev-search-top", `${top}px`);
        screen.style.setProperty("--ev-search-vh", `${visible}px`);
        if (dock) screen.style.setProperty("--ev-dock-h", `${dock.offsetHeight}px`);
        const shrink = alturaCompletaVentana - visible;
        if (shrink >= TECLADO_MIN_PX) keyboardSeen = true;
        // Android can hide the keyboard (back gesture) without blurring the field.
        else if (keyboardSeen) searchInputRef.current?.blur();
      });
    };
    const resetAltura = () => { alturaCompletaVentana = 0; update(); };
    const observer = new ResizeObserver(update);
    if (dock) observer.observe(dock);
    update();
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update);
    window.addEventListener("orientationchange", resetAltura);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update);
      window.removeEventListener("orientationchange", resetAltura);
      delete root.dataset.eventosSearch;
      screen.style.removeProperty("--ev-search-top");
      screen.style.removeProperty("--ev-search-vh");
      screen.style.removeProperty("--ev-dock-h");
    };
  }, [active, configurado, searchMode]);

  const abrirEdicion = (invitado: EventoInvitadoRow) => {
    setEditando(invitado);
    setEditNombre(invitado.nombre_invitado);
    setEditIdInvitado(invitado.id_invitado ?? "");
    setEditPlaca(invitado.placa ?? "");
    setEditTipo(tipoInvitadoEfectivo(invitado.tipo));
    setEditNota(invitado.nota ?? "");
    setEditIngresoPor(
      normalizarIngresoPor(invitado.ingreso_por) ?? config.ingresoPor,
    );
    setEditHora(horaIngresoParaInput(invitado.hora_ingreso));
    setMostrarEditarIdentidad(false);
    setConfirmarAnularInline(false);
    setEditError("");
  };

  const hayCambiosEdicion = useMemo(() => {
    if (!editando) return false;
    const nombreIgual = editNombre.trim() === editando.nombre_invitado.trim();
    const idIgual = editIdInvitado.trim() === (editando.id_invitado ?? "").trim();
    const placaIgual =
      editPlaca.trim().toUpperCase() ===
      (editando.placa ?? "").trim().toUpperCase();
    const tipoIgual = editTipo === tipoInvitadoEfectivo(editando.tipo);
    const notaIgual =
      (limpiarNotaInvitado(editNota) ?? "") ===
      (limpiarNotaInvitado(editando.nota) ?? "");
    const puestoOriginal =
      normalizarIngresoPor(editando.ingreso_por) ?? config.ingresoPor;
    const puestoIgual =
      !invitadoAsistio(editando) || editIngresoPor === puestoOriginal;
    const horaIgual =
      !invitadoAsistio(editando) ||
      editHora === horaIngresoParaInput(editando.hora_ingreso);
    return !(
      nombreIgual &&
      idIgual &&
      placaIgual &&
      tipoIgual &&
      notaIgual &&
      puestoIgual &&
      horaIgual
    );
  }, [
    editando,
    editNombre,
    editIdInvitado,
    editPlaca,
    editTipo,
    editNota,
    editIngresoPor,
    editHora,
    config.ingresoPor,
  ]);

  const guardarEdicion = async (marcarIngreso?: boolean) => {
    if (!editando || savingEdit || pendingIdsRef.current.has(editando.id)) return;
    if (!navigator.onLine) {
      setEditError("Sin conexión. Conéctate para guardar los cambios.");
      return;
    }
    const targetId = editando.id;
    setSavingEdit(true);
    setEditError("");
    marcarPendiente(targetId);
    try {
      const puestoActivo = editIngresoPor || config.ingresoPor;
      const editResult = await editarInvitadoEvento(
        marcarIngreso === false
          ? {
              id: targetId,
              marcar_ingreso: false,
            }
          : {
              id: targetId,
              nombre_invitado: editNombre,
              id_invitado: editIdInvitado,
              placa: editPlaca.trim().toUpperCase(),
              tipo: editTipo,
              nota: editNota,
              ...(marcarIngreso === true
                ? { marcar_ingreso: true, ingreso_por: puestoActivo }
                : invitadoAsistio(editando)
                  ? {
                      ...(puestoActivo ? { ingreso_por: puestoActivo } : {}),
                      ...(editHora !== horaIngresoParaInput(editando.hora_ingreso)
                        ? { hora_ingreso: editHora }
                        : {}),
                    }
                  : {}),
            },
      );
      if (editResult.error !== null) {
        setEditError(editResult.error);
        return;
      }
      const actualizado = editResult.invitado;
      const claveFila = claveEvento(
        actualizado.nombre_evento,
        actualizado.fecha_evento,
      );
      if (invitadosClaveRef.current === claveFila) {
        setUltimaSyncIso(new Date().toISOString());
      }

      setInvitados((prev) => {
        let nombreCambio = false;
        const next = prev.map((row) => {
          if (row.id !== actualizado.id) return row;
          if (row.nombre_invitado !== actualizado.nombre_invitado) {
            nombreCambio = true;
          }
          return actualizado;
        });
        return nombreCambio ? ordenarInvitados(next) : next;
      });
      setEditando(null);
      setConfirmarAnularInline(false);

      if (editResult.yaRegistrado === true) {
        showToast({
          tone: "error",
          message: mensajeYaRegistrado(actualizado),
        });
      } else if (marcarIngreso === true) {
        recordarMarcadoEnBusqueda(actualizado.id);
        showToast({
          tone: "success",
          message: `Ingresó ${actualizado.nombre_invitado}`,
          undoInvitado: actualizado,
        });
      } else if (marcarIngreso === false) {
        showToast({
          tone: "success",
          message: `Se anuló el ingreso de ${actualizado.nombre_invitado}`,
        });
      } else {
        showToast({
          tone: "success",
          message: `Cambios guardados`,
        });
      }
    } catch {
      setEditError("No se pudieron guardar los cambios.");
    } finally {
      liberarPendiente(targetId);
      setSavingEdit(false);
    }
  };

  const invitadosActivos = useMemo(
    () =>
      eventoSeleccionadoClave && invitadosClave === eventoSeleccionadoClave
        ? invitados
        : [],
    [eventoSeleccionadoClave, invitadosClave, invitados],
  );

  const guardarNuevoInvitado = async (marcarIngreso: boolean) => {
    if (
      savingNuevoMode !== null ||
      resolviendoDuplicadoId !== null ||
      !config.nombreEvento ||
      !config.fechaEvento
    ) {
      return;
    }
    if (!nuevoNombre.trim()) {
      setNuevoError("Escribe el nombre completo.");
      return;
    }
    if (!navigator.onLine) {
      setNuevoError("Sin conexión. Conéctate para agregar este registro.");
      return;
    }

    const gruposDuplicados = detectarDuplicadosInvitados(
      [
        {
          key: "walkin-nuevo",
          nombre_invitado: nuevoNombre.trim(),
          id_invitado: nuevoId.trim() || null,
          placa: nuevoPlaca.trim().toUpperCase() || null,
          tipo: nuevoTipo,
          nota: limpiarNotaInvitado(nuevoNota),
        },
      ],
      invitadosActivos,
    );

    if (gruposDuplicados.length > 0) {
      const grupo = gruposDuplicados[0];
      const byId = new Map(invitadosActivos.map((row) => [row.id, row]));
      const existentes = grupo.candidatos
        .filter((cand) => cand.origen === "existente" && cand.existingId)
        .map((cand) => byId.get(cand.existingId!))
        .filter((row): row is EventoInvitadoRow => Boolean(row));

      if (existentes.length > 0) {
        setNuevoError("");
        setDuplicadoWalkIn({
          grupo,
          marcarIngreso,
          existentes,
        });
        return;
      }
    }

    setSavingNuevoMode(marcarIngreso ? "ingresar" : "solo");
    setNuevoError("");
    try {
      const result = await agregarInvitadoAlEvento({
        nombre_evento: config.nombreEvento,
        fecha_evento: config.fechaEvento,
        nombre_invitado: nuevoNombre,
        id_invitado: nuevoId,
        placa: nuevoPlaca.trim().toUpperCase(),
        tipo: nuevoTipo,
        nota: nuevoNota,
        marcar_ingreso: marcarIngreso,
        ingreso_por: config.ingresoPor,
      });
      if (result.error !== null) {
        setNuevoError(result.error);
        return;
      }
      const nuevo = result.invitado;
      const claveFila = claveEvento(nuevo.nombre_evento, nuevo.fecha_evento);
      if (
        invitadosClaveRef.current === claveFila ||
        (!invitadosClaveRef.current && eventoSeleccionadoClave === claveFila)
      ) {
        invitadosClaveRef.current = claveFila;
        setInvitadosClave(claveFila);
        setUltimaSyncIso(new Date().toISOString());
      }
      setInvitados((prev) =>
        prev.some((row) => row.id === nuevo.id)
          ? prev
          : ordenarInvitados([...prev, nuevo]),
      );
      setBusqueda("");
      limpiarFormularioNuevo();
      if (marcarIngreso) {
        showToast({
          tone: "success",
          message: `Ingresó ${nuevo.nombre_invitado}`,
          undoInvitado: nuevo,
        });
      } else {
        showToast({
          tone: "success",
          message: `Se agregó a ${nuevo.nombre_invitado}`,
        });
      }
    } catch {
      setNuevoError("No se pudo agregar el registro.");
    } finally {
      setSavingNuevoMode(null);
    }
  };

  const handleElegirExistenteDuplicado = async (existente: EventoInvitadoRow) => {
    if (!duplicadoWalkIn || resolviendoDuplicadoId !== null) return;
    const yaAsistio = invitadoAsistio(existente);
    if (!duplicadoWalkIn.marcarIngreso || yaAsistio) {
      if (duplicadoWalkIn.marcarIngreso) {
        setBusqueda("");
      }
      limpiarFormularioNuevo();
      if (duplicadoWalkIn.marcarIngreso && yaAsistio) {
        const hora = formatoHoraIngreso(existente.hora_ingreso);
        showToast({
          tone: "success",
          message: `Se mantuvo a ${existente.nombre_invitado} · ya ingresó${hora ? ` (${hora})` : ""}`,
        });
      } else {
        showToast({
          tone: "success",
          message: `Se mantuvo el registro existente de ${existente.nombre_invitado}`,
        });
      }
      return;
    }

    if (pendingIdsRef.current.has(existente.id) || !config.ingresoPor) return;
    if (!navigator.onLine) {
      setNuevoError("Sin conexión. Conéctate para registrar el ingreso.");
      return;
    }

    setResolviendoDuplicadoId(existente.id);
    setNuevoError("");
    marcarPendiente(existente.id);
    try {
      const result = await toggleIngresoInvitado({
        id: existente.id,
        asistio: true,
        ingreso_por: config.ingresoPor,
      });
      if (result.error !== null) {
        setNuevoError(result.error);
        return;
      }
      const actual = result.invitado;
      const claveFila = claveEvento(actual.nombre_evento, actual.fecha_evento);
      if (invitadosClaveRef.current === claveFila) {
        setUltimaSyncIso(new Date().toISOString());
      }
      setInvitados((prev) =>
        prev.map((row) => (row.id === actual.id ? actual : row)),
      );
      setBusqueda("");
      limpiarFormularioNuevo();
      if (result.yaRegistrado === true) {
        showToast({
          tone: "error",
          message: mensajeYaRegistrado(actual),
        });
      } else {
        showToast({
          tone: "success",
          message: `Ingresó ${actual.nombre_invitado}`,
          undoInvitado: actual,
        });
      }
    } catch {
      setNuevoError("No se pudo registrar el ingreso. Revisa tu conexión.");
    } finally {
      liberarPendiente(existente.id);
      setResolviendoDuplicadoId(null);
    }
  };

  const handleElegirNuevoDuplicado = async (objetivo: EventoInvitadoRow) => {
    if (
      !duplicadoWalkIn ||
      resolviendoDuplicadoId !== null ||
      pendingIdsRef.current.has(objetivo.id)
    ) {
      return;
    }
    if (!navigator.onLine) {
      setNuevoError("Sin conexión. Conéctate para actualizar el registro.");
      return;
    }

    const yaAsistio = invitadoAsistio(objetivo);
    const debeMarcarIngreso = duplicadoWalkIn.marcarIngreso && !yaAsistio;
    if (debeMarcarIngreso && !config.ingresoPor) return;

    setResolviendoDuplicadoId("nuevo");
    setNuevoError("");
    marcarPendiente(objetivo.id);
    try {
      const editResult = await editarInvitadoEvento({
        id: objetivo.id,
        nombre_invitado: nuevoNombre,
        id_invitado: nuevoId,
        placa: nuevoPlaca.trim().toUpperCase(),
        tipo: nuevoTipo,
        nota: nuevoNota,
        ...(debeMarcarIngreso
          ? { marcar_ingreso: true, ingreso_por: config.ingresoPor }
          : {}),
      });
      if (editResult.error !== null) {
        setNuevoError(editResult.error);
        return;
      }
      const actualizado = editResult.invitado;
      const claveFila = claveEvento(
        actualizado.nombre_evento,
        actualizado.fecha_evento,
      );
      if (invitadosClaveRef.current === claveFila) {
        setUltimaSyncIso(new Date().toISOString());
      }
      setInvitados((prev) => {
        let nombreCambio = false;
        const next = prev.map((row) => {
          if (row.id !== actualizado.id) return row;
          if (row.nombre_invitado !== actualizado.nombre_invitado) {
            nombreCambio = true;
          }
          return actualizado;
        });
        return nombreCambio ? ordenarInvitados(next) : next;
      });
      setBusqueda("");
      limpiarFormularioNuevo();
      if (editResult.yaRegistrado === true) {
        showToast({
          tone: "error",
          message: mensajeYaRegistrado(actualizado),
        });
      } else if (debeMarcarIngreso) {
        showToast({
          tone: "success",
          message: `Se actualizó y dio ingreso a ${actualizado.nombre_invitado}`,
          undoInvitado: actualizado,
        });
      } else {
        showToast({
          tone: "success",
          message: `Se actualizó a ${actualizado.nombre_invitado}`,
        });
      }
    } catch {
      setNuevoError("No se pudo actualizar el registro existente.");
    } finally {
      liberarPendiente(objetivo.id);
      setResolviendoDuplicadoId(null);
    }
  };

  const totalInvitados = invitadosActivos.length;
  const {
    soloInvitadosCount,
    soloInvitadosAsistieronCount,
    soloProveedoresCount,
  } = useMemo(() => {
    let inv = 0;
    let invAsistieron = 0;
    let prov = 0;
    for (const item of invitadosActivos) {
      if (tipoInvitadoEfectivo(item.tipo) === "Proveedor") {
        prov += 1;
      } else {
        inv += 1;
        if (invitadoAsistio(item)) invAsistieron += 1;
      }
    }
    return {
      soloInvitadosCount: inv,
      soloInvitadosAsistieronCount: invAsistieron,
      soloProveedoresCount: prov,
    };
  }, [invitadosActivos]);
  const soloInvitadosPendientesCount =
    soloInvitadosCount - soloInvitadosAsistieronCount;
  const progreso = soloInvitadosCount
    ? Math.round((soloInvitadosAsistieronCount / soloInvitadosCount) * 100)
    : 0;

  const filtroTipoActivo: FiltroTipo = MOSTRAR_FILTRO_TIPO ? filtroTipo : "todos";
  const {
    invitadosFiltradosPorTipo,
    tipoTotalCount,
    tipoAsistieronCount,
    tipoPendientesCount,
  } = useMemo(() => {
    const lista =
      filtroTipoActivo === "todos"
        ? invitadosActivos
        : invitadosActivos.filter(
            (item) => tipoInvitadoEfectivo(item.tipo) === filtroTipoActivo,
          );
    let asist = 0;
    for (const item of lista) {
      if (invitadoAsistio(item)) asist += 1;
    }
    return {
      invitadosFiltradosPorTipo: lista,
      tipoTotalCount: lista.length,
      tipoAsistieronCount: asist,
      tipoPendientesCount: lista.length - asist,
    };
  }, [invitadosActivos, filtroTipoActivo]);
  const estadoTodosCount = MOSTRAR_FILTRO_TIPO
    ? tipoTotalCount
    : soloInvitadosCount;
  const estadoPendientesCount = MOSTRAR_FILTRO_TIPO
    ? tipoPendientesCount
    : soloInvitadosPendientesCount;
  const estadoIngresaronCount = MOSTRAR_FILTRO_TIPO
    ? tipoAsistieronCount
    : soloInvitadosAsistieronCount;

  const busquedaLimpia = busqueda.trim();
  const hayBusqueda = busquedaLimpia.length > 0;

  // Global search across ALL event records (Invitado + Proveedor) when searching;
  // combined Tipo + Status filters otherwise
  const { listaPrincipal, listaIngresaronBusqueda, filtradosTotal, sugeridosIds } =
    useMemo(() => {
      if (hayBusqueda) {
        const directos = buscarInvitadosPriorizados(invitadosActivos, busquedaLimpia);
        const coincidencias = expandirConGrupo(directos, invitadosActivos);
        const { pendientes: pendientesMatch, ingresaron: ingresaronMatch } =
          separarResultadosBusqueda(
            coincidencias,
            marcadosEnBusqueda.consulta === busquedaLimpia
              ? marcadosEnBusqueda.ids
              : new Set<string>(),
          );
        return {
          listaPrincipal: pendientesMatch,
          listaIngresaronBusqueda: ingresaronMatch,
          filtradosTotal: pendientesMatch.length + ingresaronMatch.length,
          sugeridosIds: idsSugeridosPorGrupo(directos, coincidencias),
        };
      }

      const filtrados = invitadosFiltradosPorTipo.filter((item) => {
        if (filtro === "pendientes") return !invitadoAsistio(item);
        if (filtro === "ingresaron") return invitadoAsistio(item);
        return true;
      });
      const ordenados =
        filtro === "ingresaron"
          ? ordenarIngresadosPorLlegada(filtrados)
          : filtrados;
      return {
        listaPrincipal: ordenados,
        listaIngresaronBusqueda: [] as EventoInvitadoRow[],
        filtradosTotal: ordenados.length,
        sugeridosIds: new Set<string>(),
      };
    }, [
      invitadosActivos,
      invitadosFiltradosPorTipo,
      filtro,
      hayBusqueda,
      busquedaLimpia,
      marcadosEnBusqueda,
    ]);

  const esEventoHoy = config.fechaEvento === hoyCR;
  const syncTimeLabel = formatSyncTime(ultimaSyncIso);
  const savingNuevo = savingNuevoMode !== null || resolviendoDuplicadoId !== null;
  const listaDisponible = configurado && invitadosClave === eventoSeleccionadoClave;
  const esperandoPrimerCargaEvento =
    Boolean(eventoSeleccionadoClave) &&
    online &&
    invitadosClave !== eventoSeleccionadoClave &&
    !loadError;

  const renderGuestRow = (invitado: EventoInvitadoRow) => {
    const asistio = invitadoAsistio(invitado);
    const busy = pendingIds.has(invitado.id);
    const tipo = tipoInvitadoEfectivo(invitado.tipo);
    const notaTexto = invitado.nota?.trim() ?? "";
    const horaLabel = formatoHoraIngreso(invitado.hora_ingreso);
    const puestoInvitado = normalizarIngresoPor(invitado.ingreso_por);
    const puestoDiferente = Boolean(
      asistio && invitado.ingreso_por && puestoInvitado !== config.ingresoPor,
    );
    const grupoTexto = hayBusqueda ? invitado.grupo?.trim() ?? "" : "";
    const esSugerencia = sugeridosIds.has(invitado.id);
    const iniciales = invitado.nombre_invitado.trim().split(/\s+/, 2)
      .map((parte) => parte.charAt(0)).join("").toUpperCase();

    return (
      <li
        key={invitado.id}
        className={styles.guestRow}
        data-checked={asistio ? "true" : undefined}
        data-suggested={esSugerencia ? "true" : undefined}
        data-preserve-keyboard={searchMode ? "" : undefined}
      >
        <button
          type="button"
          className={styles.guestMain}
          aria-haspopup="dialog"
          onClick={() => abrirEdicion(invitado)}
        >
          <span
            className={styles.avatar}
            data-tone={(iniciales.charCodeAt(1) || iniciales.charCodeAt(0)) % 4}
            aria-hidden
          >
            {tipo === "Proveedor" ? <BriefcaseBusiness size={18} /> : iniciales}
          </span>
          <span className={styles.guestBody}>
            <span className={styles.guestName}>{invitado.nombre_invitado}</span>
            <span className={styles.guestMeta}>
              {esSugerencia && (
                <span className={styles.suggestionBadge}>
                  <Users size={13} aria-hidden />
                  Sugerencia
                </span>
              )}
              {tipo === "Proveedor" && (
                <span className={styles.guestTipo} data-tipo={tipo}>{tipo}</span>
              )}
              {busy ? (
                <span>Guardando…</span>
              ) : asistio ? (
                <span className={styles.checkedTime}>
                  <Clock3 size={13} aria-hidden />
                  {horaLabel || "Ingresó"}
                </span>
              ) : (
                <span className={styles.pendingLabel}>Pendiente</span>
              )}
              {puestoDiferente && !busy && (
                <span className={styles.otherGate}>
                  <MapPin size={13} aria-hidden />
                  {invitado.ingreso_por}
                </span>
              )}
              {invitado.id_invitado && (
                <span className={styles.metaId}>
                  <IdCard size={14} aria-hidden />
                  <span className="sr-only">Cédula </span>{invitado.id_invitado}
                </span>
              )}
              {invitado.placa && (
                <span className={styles.plateChip}>
                  <CarFront size={14} aria-hidden />
                  <span className="sr-only">Placa </span>{invitado.placa}
                </span>
              )}
              {grupoTexto && (
                <span className={styles.groupChip}>
                  <Users size={12} aria-hidden />
                  Grupo de {grupoTexto}
                </span>
              )}
            </span>
            {notaTexto && (
              <span className={styles.guestNote}>
                <StickyNote size={13} aria-hidden />
                <span>{notaTexto}</span>
              </span>
            )}
          </span>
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
          aria-busy={busy}
          disabled={busy || !online}
          onClick={() => void handleToggleIngreso(invitado)}
        >
          <span className={styles.checkIcon} aria-hidden>
            {busy ? (
              <LoaderCircle size={18} className={styles.spin} />
            ) : asistio ? (
              <Check size={19} strokeWidth={3} />
            ) : null}
          </span>
        </button>
      </li>
    );
  };

  // Un resumen actualizado no garantiza que se haya podido descargar la lista.
  const errorActual = configurado ? loadError : eventosError;
  const errorVisible = online && Boolean(errorActual);
  const mensajeEstado = !online
    ? `Sin conexión · Solo lectura${syncTimeLabel ? ` · Datos de las ${syncTimeLabel}` : ""}`
    : errorActual || (cached && listaDisponible
        ? `Datos guardados${syncTimeLabel ? ` · ${syncTimeLabel}` : ""}`
        : "");
  const avisoEstado = mensajeEstado && (
    <p
      className={`${styles.noticeBar} ${errorVisible ? styles.noticeError : styles.noticeWarn}`}
      role={errorVisible ? "alert" : "status"}
    >
      {errorVisible ? (
        <TriangleAlert size={15} aria-hidden />
      ) : !online ? (
        <WifiOff size={15} aria-hidden />
      ) : (
        <Clock3 size={15} aria-hidden />
      )}
      <span>{mensajeEstado}</span>
    </p>
  );

  const cambiarFiltro = (estado: FiltroEstado) => {
    setFiltro(estado);
    screenRef.current?.closest(".app-screen")?.scrollTo({ top: 0 });
  };

  return (
    <section
      ref={screenRef}
      className={styles.screen}
      aria-label="Eventos"
      data-search-mode={searchMode && configurado ? "true" : undefined}
      onMouseDown={searchMode ? preserveKeyboardFocus : undefined}
    >
      {!configurado ? (
        <>
          <div className={styles.header}>
            <div className={styles.headerRow}>
              <h1 className={styles.setupTitle}>Eventos</h1>
              <button
                type="button"
                className={styles.iconBtn}
                aria-label="Actualizar eventos"
                disabled={!online || loadingEventos}
                onClick={() => void cargarEventos()}
              >
                <RefreshCw
                  size={19}
                  className={online && loadingEventos ? styles.spin : undefined}
                  aria-hidden
                />
              </button>
            </div>
          </div>

          {eventos.length > 0 && avisoEstado}
          <SelectorEventoForm
            eventos={eventos}
            loadingEventos={loadingEventos}
            online={online}
            loadError={eventosError}
            hoyCR={hoyCR}
            selectedEventoClave={effectiveDraftEventoClave}
            onSelectEvento={setDraftEventoClave}
            selectedIngreso={effectiveDraftIngreso}
            onSelectIngreso={setDraftIngreso}
            confirmLabel="Ver lista"
            onConfirm={aplicarSeleccion}
            onOpenAgregarEvento={onOpenAgregarEvento}
          />
        </>
      ) : (
        <>
          <header className={styles.header}>
            <h1 className={styles.ticket}>
              <button
                type="button"
                className={styles.contextTrigger}
                onClick={abrirSelector}
                aria-haspopup="dialog"
                aria-label={`Cambiar evento o puesto. Activo: ${config.nombreEvento}, ${fechaTexto(config.fechaEvento, hoyCR)}, ${config.ingresoPor}`}
              >
                <span className={styles.contextCopy}>
                  <span className={styles.eventTitle}>
                    <span>{config.nombreEvento}</span>
                    <ChevronDown size={18} aria-hidden />
                  </span>
                  <span className={styles.contextSub}>
                    <span>
                      <CalendarDays size={14} aria-hidden />
                      {esEventoHoy ? "Hoy" : fechaCorta(config.fechaEvento, hoyCR)}
                    </span>
                    <span>
                      <MapPin size={14} aria-hidden />
                      {config.ingresoPor}
                    </span>
                  </span>
                  <span className={styles.attendance}>
                    {online && realtimeLive && listaDisponible && !cached && !loadError && (
                      <span className={styles.liveDot} title="En vivo" aria-hidden />
                    )}
                    {esperandoPrimerCargaEvento ? (
                      "Cargando lista…"
                    ) : !listaDisponible ? (
                      "Lista no disponible"
                    ) : (
                      <>
                        {soloProveedoresCount ? "Invitados" : "Ingresaron"}{" "}
                        <strong>{soloInvitadosAsistieronCount} de {soloInvitadosCount}</strong>
                      </>
                    )}
                  </span>
                </span>
                <span className={styles.ticketStub} aria-hidden>
                  <span className={styles.progressRing}>
                    <svg viewBox="0 0 72 72" fill="none" strokeWidth="5">
                      <circle cx="36" cy="36" r="32" stroke="currentColor" opacity=".18" />
                      <circle
                        className={styles.ringValue}
                        cx="36" cy="36" r="32" pathLength="100"
                        stroke="currentColor"
                        strokeLinecap="round"
                        strokeDasharray="100"
                        strokeDashoffset={100 - progreso}
                        transform="rotate(-90 36 36)"
                      />
                    </svg>
                    <span>{soloInvitadosCount ? `${progreso}%` : "—"}</span>
                  </span>
                </span>
              </button>
            </h1>
            {listaDisponible && (
              <progress
                className="sr-only"
                value={soloInvitadosAsistieronCount}
                max={Math.max(1, soloInvitadosCount)}
                aria-valuetext={`${soloInvitadosAsistieronCount} de ${soloInvitadosCount} invitados, ${progreso}%`}
                aria-label="Progreso de asistencia"
              />
            )}
          </header>
          {!searchMode && listaDisponible && avisoEstado}
          <div className={styles.searchSticky}>
            {searchMode && avisoEstado}
            <div
              className={styles.searchBox}
              onMouseDown={preserveKeyboardFocus}
            >
              <Search size={18} aria-hidden />
              <input
                ref={searchInputRef}
                type="search"
                inputMode="search"
                enterKeyHint="search"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                placeholder={searchMode ? "Nombre, cédula o placa" : "Buscar en la lista"}
                aria-label="Buscar invitado o proveedor por nombre, cédula, placa, tipo o nota"
                value={busqueda}
                onFocus={() => setSearchMode(window.matchMedia("(pointer: coarse)").matches)}
                onBlur={() => setSearchMode(false)}
                onChange={(event) => setBusqueda(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === "Escape") {
                    event.preventDefault();
                    event.currentTarget.blur();
                  }
                }}
              />
              {busqueda && (
                <button
                  type="button"
                  className={styles.clearSearch}
                  aria-label="Limpiar búsqueda"
                  // Clearing must not close the keyboard or leave search mode.
                  data-preserve-keyboard
                  onClick={() => {
                    setBusqueda("");
                    searchInputRef.current?.focus();
                  }}
                >
                  <X size={16} aria-hidden />
                </button>
              )}
            </div>
            {searchMode ? (
              <button
                type="button"
                className={styles.searchDone}
                onClick={() => searchInputRef.current?.blur()}
              >
                Listo
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className={`${styles.iconBtn} ${styles.addBtn}`}
                  aria-label="Agregar persona al evento"
                  aria-haspopup="dialog"
                  disabled={!online}
                  onClick={() => abrirNuevoInvitado()}
                >
                  <UserPlus size={21} aria-hidden />
                </button>
                <button
                  type="button"
                  className={styles.iconBtn}
                  aria-label="Más opciones"
                  aria-haspopup="dialog"
                  onClick={() => setOpcionesAbierto(true)}
                >
                  <MoreHorizontal size={21} aria-hidden />
                </button>
              </>
            )}
          </div>

          {hayBusqueda && (
            <p className={searchMode ? "sr-only" : styles.searchScopeHint} role="status">
              {filtradosTotal} {filtradosTotal === 1 ? "resultado" : "resultados"}
              {sugeridosIds.size > 0 && " · Incluye sugerencias del grupo"}
            </p>
          )}

          {!hayBusqueda && listaDisponible && totalInvitados > 0 && (
            <div className={styles.filtersWrap}>
              <div
                className={styles.segmented}
                role="group"
                aria-label="Filtrar por estado de ingreso"
              >
                <button
                  type="button"
                  className={styles.segmentBtn}
                  aria-pressed={filtro === "todos"}
                  onClick={() => cambiarFiltro("todos")}
                >
                  <span>Todos</span>
                  <span className={styles.segmentCount}>{estadoTodosCount}</span>
                </button>
                <button
                  type="button"
                  className={styles.segmentBtn}
                  aria-pressed={filtro === "pendientes"}
                  onClick={() => cambiarFiltro("pendientes")}
                >
                  <span>Pendientes</span>
                  <span className={styles.segmentCount}>{estadoPendientesCount}</span>
                </button>
                <button
                  type="button"
                  className={styles.segmentBtn}
                  aria-pressed={filtro === "ingresaron"}
                  onClick={() => cambiarFiltro("ingresaron")}
                >
                  <span>Ingresaron</span>
                  <span className={styles.segmentCount}>{estadoIngresaronCount}</span>
                </button>
              </div>

              {!MOSTRAR_FILTRO_TIPO && soloProveedoresCount > 0 && (
                <p className={styles.providerHint}>
                  <BriefcaseBusiness size={14} aria-hidden />
                  {soloProveedoresCount === 1
                    ? "1 proveedor en la lista, fuera del conteo"
                    : `${soloProveedoresCount} proveedores en la lista, fuera del conteo`}
                </p>
              )}

              {MOSTRAR_FILTRO_TIPO && (
                <div
                  className={styles.tipoFilterRow}
                  role="group"
                  aria-label="Filtrar por tipo"
                >
                  <button
                    type="button"
                    className={styles.tipoFilterBtn}
                    aria-pressed={filtroTipo === "todos"}
                    onClick={() => setFiltroTipo("todos")}
                  >
                    <span>Todos</span>
                    <span className={styles.tipoFilterCount}>{totalInvitados}</span>
                  </button>
                  <button
                    type="button"
                    className={styles.tipoFilterBtn}
                    aria-pressed={filtroTipo === "Invitado"}
                    onClick={() => setFiltroTipo("Invitado")}
                  >
                    <span>Invitados</span>
                    <span className={styles.tipoFilterCount}>{soloInvitadosCount}</span>
                  </button>
                  <button
                    type="button"
                    className={styles.tipoFilterBtn}
                    data-tipo="Proveedor"
                    aria-pressed={filtroTipo === "Proveedor"}
                    onClick={() => setFiltroTipo("Proveedor")}
                  >
                    <span>Proveedores</span>
                    <span className={styles.tipoFilterCount}>{soloProveedoresCount}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          <div className={styles.resultsArea}>
            <div className={styles.resultsInner}>
              {searchMode && !hayBusqueda && totalInvitados > 0 ? (
                <div className={styles.searchHint}>
                  <strong>{config.nombreEvento} · {config.ingresoPor}</strong>
                  <span>Busca por nombre, cédula, placa o nota.</span>
                </div>
              ) : (
                  ((online && loadingInvitados) || esperandoPrimerCargaEvento) &&
                  !invitadosActivos.length ? (
                    <div
                      className={styles.skeletonCard}
                      aria-label="Cargando lista del evento"
                    >
                      {[0, 1, 2, 3, 4].map((index) => (
                        <div key={index} className={styles.skeletonRow}>
                          <div className={styles.skeletonBody}>
                            <div className={styles.skeletonLine} />
                            <div className={styles.skeletonLineShort} />
                          </div>
                          <div className={styles.skeletonCheck} />
                        </div>
                      ))}
                    </div>
                  ) : !listaDisponible ? (
                    <div className={styles.emptyCard}>
                      <span className={styles.emptyIcon} aria-hidden>
                        {online ? <TriangleAlert size={26} /> : <WifiOff size={26} />}
                      </span>
                      <h2>{online ? "No se pudo cargar la lista" : "Lista no disponible sin conexión"}</h2>
                      <p>
                        {online
                          ? "Vuelve a intentarlo o elige otro evento."
                          : "La lista se descargará cuando vuelvas a tener conexión."}
                      </p>
                      <div className={styles.emptyActions}>
                        {online && (
                          <button
                            type="button"
                            className={styles.primaryBtn}
                            onClick={() => void cargarInvitados(config.nombreEvento, config.fechaEvento)}
                          >
                            <RefreshCw size={18} aria-hidden /> Reintentar
                          </button>
                        )}
                        <button type="button" className={styles.secondaryBtn} onClick={abrirSelector}>
                          Cambiar evento
                        </button>
                      </div>
                    </div>
                  ) : totalInvitados === 0 ? (
                    <div className={styles.emptyCard}>
                      <span className={styles.emptyIcon} aria-hidden>
                        <CalendarCheck2 size={26} />
                      </span>
                      <h2>Este evento no tiene registros</h2>
                      <p>
                        {online ? "Agrega un invitado o proveedor para comenzar." : "No hay personas en la lista guardada."}
                      </p>
                      <div className={styles.emptyActions}>
                        <button
                          type="button"
                          className={styles.primaryBtn}
                          disabled={!online}
                          onClick={() => abrirNuevoInvitado()}
                        >
                          <UserPlus size={18} aria-hidden />
                          Agregar persona
                        </button>
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          onClick={abrirSelector}
                        >
                          Cambiar evento
                        </button>
                      </div>
                    </div>
                  ) : filtradosTotal === 0 ? (
                    <div className={styles.emptyCard}>
                      <span className={styles.emptyIcon} aria-hidden>
                        <Search size={24} />
                      </span>
                      <h2>
                        {hayBusqueda
                          ? "Sin coincidencias"
                          : tipoTotalCount === 0 && filtroTipoActivo !== "todos"
                            ? filtroTipoActivo === "Proveedor"
                              ? "Sin proveedores registrados"
                              : "Sin invitados registrados"
                            : filtro === "pendientes"
                              ? filtroTipoActivo === "Proveedor"
                                ? "Todos los proveedores ingresaron"
                                : filtroTipoActivo === "Invitado"
                                  ? "Todos los invitados ingresaron"
                                  : "Todos ingresaron"
                              : "Aún no hay ingresos"}
                      </h2>
                      <p>
                        {hayBusqueda
                          ? `No encontramos «${busquedaLimpia}» en invitados ni proveedores de este evento.`
                          : tipoTotalCount === 0 && filtroTipoActivo !== "todos"
                            ? filtroTipoActivo === "Proveedor"
                              ? "Este evento todavía no tiene proveedores en la lista."
                              : "Este evento todavía no tiene invitados en la lista."
                            : filtro === "pendientes"
                              ? "Ya se registró el ingreso de todas las personas en este filtro."
                              : online
                                ? "Toca el círculo junto al nombre para registrar la llegada."
                                : "No hay ingresos en la lista guardada."}
                      </p>
                      <div className={styles.emptyActions}>
                        {hayBusqueda ? (
                          <>
                            <button
                              type="button"
                              className={styles.primaryBtn}
                              disabled={!online}
                              onClick={() => abrirNuevoInvitado(busquedaLimpia)}
                            >
                              <UserPlus size={18} aria-hidden />
                              Agregar persona
                            </button>
                            <button
                              type="button"
                              className={styles.secondaryBtn}
                              data-preserve-keyboard
                              onClick={() => {
                                setBusqueda("");
                                searchInputRef.current?.focus();
                              }}
                            >
                              Limpiar búsqueda
                            </button>
                          </>
                        ) : tipoTotalCount === 0 && filtroTipoActivo !== "todos" ? (
                          <>
                            <button
                              type="button"
                              className={styles.primaryBtn}
                              onClick={() => abrirNuevoInvitado()}
                            >
                              <UserPlus size={18} aria-hidden />
                              {filtroTipoActivo === "Proveedor"
                                ? "Agregar proveedor"
                                : "Agregar invitado"}
                            </button>
                            <button
                              type="button"
                              className={styles.secondaryBtn}
                              onClick={() => {
                                setFiltroTipo("todos");
                                setFiltro("todos");
                              }}
                            >
                              Ver todos ({totalInvitados})
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className={styles.secondaryBtn}
                            onClick={() => setFiltro("todos")}
                          >
                            {estadoTodosCount > 0
                              ? `Ver todos (${estadoTodosCount})`
                              : "Ver todos"}
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className={styles.listGroup}>
                      {searchMode && hayBusqueda ? (
                        <>
                          {/* Reversed so the best match sits right above the search field. */}
                          {listaIngresaronBusqueda.length > 0 && (
                            <>
                              <p className={styles.listSectionHeading}>
                                Ya ingresaron ({listaIngresaronBusqueda.length})
                              </p>
                              <ul className={styles.list}>
                                {[...listaIngresaronBusqueda].reverse().map(renderGuestRow)}
                              </ul>
                            </>
                          )}
                          {listaPrincipal.length > 0 && (
                            <>
                              {listaIngresaronBusqueda.length > 0 && (
                                <p className={styles.listSectionHeading}>
                                  Pendientes ({listaPrincipal.filter((item) => !invitadoAsistio(item)).length})
                                </p>
                              )}
                              <ul className={styles.list}>
                                {[...listaPrincipal].reverse().map(renderGuestRow)}
                              </ul>
                            </>
                          )}
                        </>
                      ) : (
                        <>
                          {listaPrincipal.length > 0 && (
                            <ul className={styles.list}>
                              {listaPrincipal.map(renderGuestRow)}
                            </ul>
                          )}

                          {hayBusqueda && listaIngresaronBusqueda.length > 0 && (
                            <>
                              <p className={styles.listSectionHeading}>
                                Ya ingresaron ({listaIngresaronBusqueda.length})
                              </p>
                              <ul className={styles.list}>
                                {listaIngresaronBusqueda.map(renderGuestRow)}
                              </ul>
                            </>
                          )}
                        </>
                      )}
                    </div>
                  )
              )}
            </div>
          </div>
        </>
      )}

      {/* Floating Bottom Toast */}
      {active && toast && (
        <div
          className={`${styles.toast} ${
            toast.tone === "error" ? styles.toastError : ""
          }`}
          role={toast.tone === "error" ? "alert" : "status"}
          aria-live={toast.tone === "error" ? "assertive" : "polite"}
        >
          {toast.tone === "pending" && <LoaderCircle size={18} className={styles.spin} aria-hidden />}
          <span className={styles.toastMessage}>{toast.message}</span>
          {toast.undoInvitado && (
            <button
              type="button"
              className={styles.toastAction}
              disabled={pendingIds.has(toast.undoInvitado.id)}
              onClick={() => {
                const objetivo = toast.undoInvitado;
                dismissToast();
                if (objetivo) void handleToggleIngreso(objetivo, true);
              }}
            >
              Deshacer
            </button>
          )}
          {toast.tone === "error" && (
            <button
              type="button"
              className={styles.toastClose}
              aria-label="Cerrar aviso"
              onClick={dismissToast}
            >
              <X size={18} aria-hidden />
            </button>
          )}
        </div>
      )}

      {/* Options Sheet ("⋯") */}
      <BottomSheet
        open={opcionesAbierto}
        onClose={() => setOpcionesAbierto(false)}
        title="Opciones"
        swipeToClose
      >
        <div className={styles.sheetStack}>
          <div className={styles.optionsList}>
            <button
              type="button"
              className={styles.optionItem}
              onClick={() => {
                setOpcionesAbierto(false);
                abrirSelector();
              }}
            >
              <span className={styles.optionIcon} aria-hidden>
                <SlidersHorizontal size={18} />
              </span>
              <span className={styles.optionText}>
                <strong>Cambiar evento o puesto</strong>
                <span className={styles.optionMeta}>
                  {config.nombreEvento} · {config.ingresoPor}
                </span>
              </span>
            </button>

            <button
              type="button"
              className={styles.optionItem}
              disabled={!config.nombreEvento || !config.fechaEvento}
              onClick={() => {
                setOpcionesAbierto(false);
                setCompartirAbierto(true);
              }}
            >
              <span className={styles.optionIcon} aria-hidden>
                <Share2 size={18} />
              </span>
              <span className={styles.optionText}>
                <strong>Compartir vista en vivo</strong>
                <span className={styles.optionMeta}>
                  {!online
                    ? "Sin conexión"
                    : "Enlace de solo lectura en tiempo real"}
                </span>
              </span>
            </button>

            <button
              type="button"
              className={styles.optionItem}
              disabled={totalInvitados === 0}
              onClick={() => {
                setOpcionesAbierto(false);
                setExportarAbierto(true);
              }}
            >
              <span className={styles.optionIcon} aria-hidden>
                <Download size={18} />
              </span>
              <span className={styles.optionText}>
                <strong>Exportar a Google Sheets</strong>
                <span className={styles.optionMeta}>
                  {totalInvitados === 0
                    ? "Sin registros para exportar"
                    : soloProveedoresCount > 0
                      ? `${soloInvitadosCount} inv. · ${soloProveedoresCount} prov.`
                      : `${totalInvitados} ${
                          totalInvitados === 1 ? "persona" : "personas"
                        }`}
                </span>
              </span>
            </button>

            <button
              type="button"
              className={styles.optionItem}
              disabled={!online || loadingEventos || loadingInvitados}
              onClick={() => {
                setOpcionesAbierto(false);
                void cargarEventos();
                if (config.nombreEvento && config.fechaEvento) {
                  void cargarInvitados(config.nombreEvento, config.fechaEvento);
                }
              }}
            >
              <span className={styles.optionIcon} aria-hidden>
                <RefreshCw
                  size={18}
                  className={
                    loadingEventos || loadingInvitados ? styles.spin : undefined
                  }
                />
              </span>
              <span className={styles.optionText}>
                <strong>Actualizar lista</strong>
                <span className={styles.optionMeta}>
                  {!online
                    ? "Sin conexión"
                    : loadingInvitados
                      ? "Actualizando…"
                      : "Sincronizar con el servidor"}
                </span>
              </span>
            </button>
          </div>

          <div className={styles.optionsFooter}>
            {online && realtimeLive && (
              <span className={styles.liveDot} aria-hidden />
            )}
            <span>
              {!online
                ? syncTimeLabel
                  ? `Sin conexión · Guardado ${syncTimeLabel}`
                  : "Sin conexión"
                : loadError
                  ? "No se pudo sincronizar"
                  : cached
                    ? syncTimeLabel
                      ? `Datos guardados · ${syncTimeLabel}`
                      : "Mostrando datos guardados"
                    : !ultimaSyncIso && invitadosClave !== eventoSeleccionadoClave
                      ? "Sin sincronizar"
                      : realtimeLive
                        ? syncTimeLabel
                          ? `En vivo · Actualizado ${syncTimeLabel}`
                          : "En vivo"
                        : syncTimeLabel
                          ? `Actualizado ${syncTimeLabel}`
                          : "Lista actualizada"}
            </span>
          </div>
        </div>
      </BottomSheet>

      {/* Sheet to switch Event / Entry Gate */}
      <BottomSheet
        open={selectorAbierto}
        onClose={() => setSelectorAbierto(false)}
        title="Evento y puesto"
        swipeToClose
      >
        {online && eventosError && eventos.length > 0 && (
          <p className={`${styles.noticeBar} ${styles.noticeError}`} role="alert">
            <TriangleAlert size={15} aria-hidden />
            {eventosError}
          </p>
        )}
        <SelectorEventoForm
          eventos={eventos}
          loadingEventos={loadingEventos}
          online={online}
          loadError={eventosError}
          hoyCR={hoyCR}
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

      {/* Sheet to view / edit guest details */}
      <BottomSheet
        open={editando !== null}
        onClose={() => {
          if (!savingEdit) {
            setEditando(null);
            setConfirmarAnularInline(false);
          }
        }}
        title={editando?.nombre_invitado ?? "Detalle"}
        swipeToClose
      >
        {editando && (
          <div className={styles.sheetStack}>
            {!online && avisoEstado}
            <div className={styles.verifyCard}>
              <div
                className={styles.verifyStatus}
                data-checked={invitadoAsistio(editando) ? "true" : undefined}
              >
                <strong>
                  {invitadoAsistio(editando)
                    ? "Ingreso registrado"
                    : "Pendiente de ingreso"}
                </strong>
                <span>
                  {invitadoAsistio(editando)
                    ? `${formatoHoraIngreso(editando.hora_ingreso)}${
                        editando.ingreso_por ? ` · ${editando.ingreso_por}` : ""
                      }`
                    : config.ingresoPor}
                </span>
              </div>

              <div className={styles.verifyFacts}>
                <div className={styles.verifyFact}>
                  <span>Placa</span>
                  <strong>{editando.placa || "Sin placa"}</strong>
                </div>
                <div className={styles.verifyFact}>
                  <span>Cédula</span>
                  <strong>{editando.id_invitado || "Sin cédula"}</strong>
                </div>
              </div>
            </div>

            <TipoPersona
              value={editTipo}
              onChange={setEditTipo}
              disabled={!online || savingEdit}
            />
            <label className={styles.sheetField}>
              <span>Nota</span>
              <textarea
                className={styles.noteInput}
                rows={2}
                placeholder="Ej. Acompañante, equipo de sonido, VIP…"
                maxLength={INVITADO_NOTA_MAX}
                value={editNota}
                readOnly={!online}
                disabled={savingEdit}
                onChange={(event) => setEditNota(event.target.value)}
              />
              {editNota.length >= 400 && (
                <span className={styles.charCount}>
                  {editNota.length}/{INVITADO_NOTA_MAX}
                </span>
              )}
            </label>

            <label className={styles.sheetField}>
              <span>Placa de vehículo</span>
              <input
                type="text"
                className={`${styles.textInput} ${styles.plateInput}`}
                placeholder="Ej. ABC-123"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                maxLength={32}
                value={editPlaca}
                readOnly={!online}
                disabled={savingEdit}
                onChange={(event) => setEditPlaca(event.target.value)}
              />
            </label>

            <button
              type="button"
              className={styles.identityToggle}
              aria-expanded={mostrarEditarIdentidad}
              disabled={!online || savingEdit}
              onClick={() => setMostrarEditarIdentidad((prev) => !prev)}
            >
              <span>Editar nombre o cédula</span>
              <ChevronDown
                size={16}
                className={styles.identityChevron}
                aria-hidden
              />
            </button>

            {mostrarEditarIdentidad && (
              <>
                <label className={styles.sheetField}>
                  <span>Nombre completo</span>
                  <input
                    type="text"
                    className={styles.textInput}
                    maxLength={200}
                    value={editNombre}
                    readOnly={!online}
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
                    readOnly={!online}
                    disabled={savingEdit}
                    onChange={(event) => setEditIdInvitado(event.target.value)}
                  />
                </label>
              </>
            )}

            {invitadoAsistio(editando) && (
              <label className={styles.sheetField}>
                <span>Hora de ingreso</span>
                <input
                  type="time"
                  className={`${styles.textInput} ${styles.timeInput}`}
                  required
                  value={editHora}
                  readOnly={!online}
                  disabled={savingEdit}
                  onChange={(event) => setEditHora(event.target.value)}
                />
              </label>
            )}

            {invitadoAsistio(editando) && (
              <div className={styles.sheetField}>
                <span>Ingresó por</span>
                <Puestos
                  value={editIngresoPor}
                  onChange={setEditIngresoPor}
                  disabled={!online || savingEdit}
                />
              </div>
            )}

            {editError && (
              <p className={styles.sheetError} role="alert">
                <TriangleAlert size={16} aria-hidden />
                <span>{editError}</span>
              </p>
            )}

            <div className={styles.sheetActions}>
              {!invitadoAsistio(editando) ? (
                <>
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    disabled={!online || savingEdit || !editNombre.trim()}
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
                    {hayCambiosEdicion
                      ? "Guardar y dar ingreso"
                      : "Dar ingreso"}
                  </button>

                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    disabled={
                      !online || savingEdit || !editNombre.trim() || !hayCambiosEdicion
                    }
                    onClick={() => void guardarEdicion()}
                  >
                    Guardar cambios
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    disabled={
                      !online ||
                      savingEdit ||
                      !editNombre.trim() ||
                      !editHora ||
                      !hayCambiosEdicion
                    }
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

                  {!confirmarAnularInline ? (
                    <button
                      type="button"
                      className={styles.ghostDangerBtn}
                      disabled={!online || savingEdit}
                      onClick={() => setConfirmarAnularInline(true)}
                    >
                      Anular ingreso
                    </button>
                  ) : (
                    <div className={styles.inlineConfirm} role="alert">
                      <p>
                        ¿Anular el ingreso de {editando.nombre_invitado}? Se
                        borrará la hora y el puesto registrados.
                      </p>
                      <div className={styles.inlineConfirmActions}>
                        <button
                          type="button"
                          className={styles.dangerBtn}
                          disabled={!online || savingEdit}
                          onClick={() => void guardarEdicion(false)}
                        >
                          {savingEdit && (
                            <LoaderCircle
                              size={18}
                              className={styles.spin}
                              aria-hidden
                            />
                          )}
                          Sí, anular ingreso
                        </button>
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          disabled={savingEdit}
                          onClick={() => setConfirmarAnularInline(false)}
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </BottomSheet>

      {/* Sheet to add a walk-in guest / provider */}
      <BottomSheet
        open={nuevoAbierto}
        onClose={() => {
          if (!savingNuevo) {
            setNuevoAbierto(false);
            setDuplicadoWalkIn(null);
            setNuevoError("");
          }
        }}
        title={duplicadoWalkIn ? "Dato repetido" : "Agregar persona"}
        swipeToClose
      >
        {duplicadoWalkIn ? (
          <div className={styles.sheetStack}>
            <div className={styles.dupBanner} role="alert">
              <div className={styles.dupBannerHead}>
                <TriangleAlert size={18} aria-hidden />
                <strong>Ya existe un registro parecido</strong>
              </div>
              <span className={styles.dupReasonChip}>
                {textoMotivoDuplicado(duplicadoWalkIn.grupo.motivo)}
              </span>
              <p className={styles.dupBannerCopy}>
                Toca el registro que deseas dejar en la lista del evento.
              </p>
            </div>

            <div className={styles.dupChoices}>
              {duplicadoWalkIn.existentes.map((existente) => {
                const asistioExistente = invitadoAsistio(existente);
                const tipoExistente = tipoInvitadoEfectivo(existente.tipo);
                const horaExistente = formatoHoraIngreso(existente.hora_ingreso);
                const notaExistente = existente.nota?.trim() ?? "";
                const busyThis = resolviendoDuplicadoId === existente.id;
                return (
                  <button
                    key={existente.id}
                    type="button"
                    className={styles.dupCard}
                    data-origin="existente"
                    disabled={!online || savingNuevo}
                    onClick={() => void handleElegirExistenteDuplicado(existente)}
                  >
                    <span className={styles.dupCardBadges}>
                      <span className={styles.dupOriginBadge}>Ya en la lista</span>
                      <span
                        className={styles.dupStatusBadge}
                        data-checked={asistioExistente ? "true" : undefined}
                      >
                        {asistioExistente
                          ? `Ingresó${horaExistente ? ` · ${horaExistente}` : ""}`
                          : "Pendiente"}
                      </span>
                    </span>

                    <span className={styles.dupCardNameBlock}>
                      <strong className={styles.dupCardName}>
                        {existente.nombre_invitado}
                      </strong>
                      <span className={styles.guestTipo} data-tipo={tipoExistente}>
                        {tipoExistente}
                      </span>
                    </span>

                    {(existente.id_invitado ||
                      existente.placa ||
                      (asistioExistente && existente.ingreso_por)) && (
                      <span className={styles.dupCardMeta}>
                        {existente.id_invitado && (
                          <span>Cédula: {existente.id_invitado}</span>
                        )}
                        {existente.placa && (
                          <span className={styles.plateChip}>{existente.placa}</span>
                        )}
                        {asistioExistente && existente.ingreso_por && (
                          <span className={styles.otherGate}>
                            <MapPin size={11} aria-hidden />
                            {existente.ingreso_por}
                          </span>
                        )}
                      </span>
                    )}

                    {notaExistente && (
                      <span className={styles.dupCardNote}>
                        <StickyNote size={12} aria-hidden />
                        <span>{notaExistente}</span>
                      </span>
                    )}

                    <span className={styles.dupCardAction}>
                      {busyThis ? (
                        <LoaderCircle size={15} className={styles.spin} aria-hidden />
                      ) : (
                        <Check size={15} aria-hidden />
                      )}
                      {duplicadoWalkIn.marcarIngreso && !asistioExistente
                        ? "Dejar este y dar ingreso"
                        : "Dejar este registro"}
                    </span>
                  </button>
                );
              })}

              {(() => {
                const objetivoPrincipal = duplicadoWalkIn.existentes[0];
                const objetivoAsistio = invitadoAsistio(objetivoPrincipal);
                const placaNueva = nuevoPlaca.trim().toUpperCase();
                const notaNueva = limpiarNotaInvitado(nuevoNota);
                const busyNuevo = resolviendoDuplicadoId === "nuevo";
                return (
                  <button
                    type="button"
                    className={styles.dupCard}
                    data-origin="nuevo"
                    disabled={!online || savingNuevo}
                    onClick={() => void handleElegirNuevoDuplicado(objetivoPrincipal)}
                  >
                    <span className={styles.dupCardBadges}>
                      <span className={styles.dupOriginBadge} data-new="true">
                        Dato nuevo
                      </span>
                      {objetivoAsistio && (
                        <span className={styles.dupStatusBadge} data-checked="true">
                          Conserva ingreso
                        </span>
                      )}
                    </span>

                    <span className={styles.dupCardNameBlock}>
                      <strong className={styles.dupCardName}>
                        {nuevoNombre.trim()}
                      </strong>
                      <span className={styles.guestTipo} data-tipo={nuevoTipo}>
                        {nuevoTipo}
                      </span>
                    </span>

                    {(nuevoId.trim() || placaNueva) && (
                      <span className={styles.dupCardMeta}>
                        {nuevoId.trim() && <span>Cédula: {nuevoId.trim()}</span>}
                        {placaNueva && (
                          <span className={styles.plateChip}>{placaNueva}</span>
                        )}
                      </span>
                    )}

                    {notaNueva && (
                      <span className={styles.dupCardNote}>
                        <StickyNote size={12} aria-hidden />
                        <span>{notaNueva}</span>
                      </span>
                    )}

                    <span className={styles.dupCardAction} data-primary="true">
                      {busyNuevo ? (
                        <LoaderCircle size={15} className={styles.spin} aria-hidden />
                      ) : (
                        <Check size={15} aria-hidden />
                      )}
                      {duplicadoWalkIn.existentes.length > 1
                        ? `Reemplazar a ${objetivoPrincipal.nombre_invitado}`
                        : duplicadoWalkIn.marcarIngreso && !objetivoAsistio
                          ? "Reemplazar con este y dar ingreso"
                          : "Reemplazar con este dato"}
                    </span>
                  </button>
                );
              })()}
            </div>

            {!online && avisoEstado}
            {nuevoError && (
              <p className={styles.sheetError} role="alert">
                <TriangleAlert size={16} aria-hidden />
                <span>{nuevoError}</span>
              </p>
            )}

            <button
              type="button"
              className={styles.secondaryBtn}
              disabled={savingNuevo}
              onClick={() => {
                setDuplicadoWalkIn(null);
                setNuevoError("");
              }}
            >
              Volver y corregir datos
            </button>
          </div>
        ) : (
          <form
            className={styles.sheetStack}
            onSubmit={(event) => {
              event.preventDefault();
              void guardarNuevoInvitado(true);
            }}
          >
            <TipoPersona
              value={nuevoTipo}
              onChange={setNuevoTipo}
              disabled={!online || savingNuevo}
            />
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

            <div className={styles.optionalFields}>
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
                  className={`${styles.textInput} ${styles.plateInput}`}
                  placeholder="Ej. ABC-123"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={32}
                  value={nuevoPlaca}
                  disabled={savingNuevo}
                  onChange={(event) => setNuevoPlaca(event.target.value)}
                />
              </label>
            </div>

            <label className={styles.sheetField}>
              <span>Nota (opcional)</span>
              <textarea
                className={styles.noteInput}
                rows={2}
                placeholder="Ej. Empresa, equipo o indicación…"
                maxLength={INVITADO_NOTA_MAX}
                value={nuevoNota}
                disabled={savingNuevo}
                onChange={(event) => setNuevoNota(event.target.value)}
              />
              {nuevoNota.length >= 400 && (
                <span className={styles.charCount}>
                  {nuevoNota.length}/{INVITADO_NOTA_MAX}
                </span>
              )}
            </label>

            {nuevoError && (
              <p className={styles.sheetError} role="alert">
                <TriangleAlert size={16} aria-hidden />
                <span>{nuevoError}</span>
              </p>
            )}

            <div className={styles.sheetActions}>
              <button
                type="submit"
                className={styles.primaryBtn}
                disabled={!online || savingNuevo || !nuevoNombre.trim()}
              >
                {savingNuevoMode === "ingresar" ? (
                  <LoaderCircle size={18} className={styles.spin} aria-hidden />
                ) : (
                  <UserPlus size={18} aria-hidden />
                )}
                Agregar y dar ingreso
              </button>

              <button
                type="button"
                className={styles.secondaryBtn}
                disabled={!online || savingNuevo || !nuevoNombre.trim()}
                onClick={() => void guardarNuevoInvitado(false)}
              >
                {savingNuevoMode === "solo" && (
                  <LoaderCircle size={16} className={styles.spin} aria-hidden />
                )}
                Solo agregar a la lista
              </button>
            </div>
          </form>
        )}
      </BottomSheet>

      {/* Confirmation sheet before unchecking directly from the list */}
      <BottomSheet
        open={confirmarDesmarcar !== null}
        onClose={() => setConfirmarDesmarcar(null)}
        title="¿Quitar ingreso?"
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
                Ingreso registrado
                {confirmarDesmarcar.hora_ingreso
                  ? ` a las ${formatoHoraIngreso(confirmarDesmarcar.hora_ingreso)}`
                  : ""}
                {confirmarDesmarcar.ingreso_por
                  ? ` en ${confirmarDesmarcar.ingreso_por}`
                  : ""}
                {confirmarDesmarcar.fecha_ingreso
                  ? ` (${fechaTexto(confirmarDesmarcar.fecha_ingreso, hoyCR)})`
                  : ""}
                .
              </p>
            </div>

            <p className={styles.warningCopy}>
              Si confirmas, se borrará la hora y el puesto registrados para esta
              persona.
            </p>

            <div className={styles.sheetActions}>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => setConfirmarDesmarcar(null)}
              >
                Mantener ingreso
              </button>
              <button
                type="button"
                className={styles.dangerBtn}
                disabled={!online}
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

      {exportarAbierto && (
        <EventosExportSheet
          open={exportarAbierto}
          onClose={() => setExportarAbierto(false)}
          nombreEvento={config.nombreEvento}
          fechaEvento={config.fechaEvento}
          invitados={invitadosActivos}
          alcanceInicial={filtro}
        />
      )}

      {compartirAbierto && (
        <EventosShareSheet
          open={compartirAbierto}
          onClose={() => setCompartirAbierto(false)}
          nombreEvento={config.nombreEvento}
          fechaEvento={config.fechaEvento}
        />
      )}
    </section>
  );
}
