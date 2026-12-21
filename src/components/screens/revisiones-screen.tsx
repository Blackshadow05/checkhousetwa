"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  Binoculars,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  CircleAlert,
  CircleDashed,
  Clock3,
  ClipboardCheck,
  ClipboardPen,
  CloudOff,
  HatGlasses,
  LoaderCircle,
  ScanSearch,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  StickyNote,
  Vault,
  WifiOff,
  X,
} from "lucide-react";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { DateInput } from "@/components/ui/date-input";
import { StatusBadge } from "@/components/ui/status-badge";
import { useRevisiones } from "@/components/screens/revisiones-provider";
import { RespuestaBusqueda } from "@/components/screens/respuesta-busqueda";
import { useRevisionesArchive } from "@/hooks/use-revisiones-archive";
import { useSavedRevisionDrafts } from "@/hooks/use-revision-draft";
import { esPreguntaNatural, useBusquedaInteligente } from "@/hooks/use-busqueda-inteligente";
import { useCursorAlFinal } from "@/hooks/use-cursor-al-final";
import { CAJA_FUERTE_FILTERS, REPORT_FILTERS, type ReportFilter } from "@/lib/revisiones-archive";
import { chipsDeFiltros } from "@/lib/busqueda-filtros";
import { fechaCorta, fechaTexto } from "@/lib/fechas";
import { preserveKeyboardFocus } from "@/lib/keyboard-focus";
import {
  dayLabel,
  hasRevisionValue,
  revisionDay,
  revisionKey,
  shortTime,
  statusAppearance,
} from "@/lib/revisiones-display";
import type { RevisionDraft, RevisionMode } from "@/lib/revision-form";
import type { PendingRevision } from "@/lib/revision-outbox";
import type { InicioRevisionRow } from "@/types/database";
import styles from "./revisiones-screen.module.css";

/** Keyboard heights below this are toolbars or browser chrome, not a keyboard. */
const TECLADO_MIN_PX = 110;
/** Tallest window height seen, to tell when the keyboard closes on Android. */
let alturaCompletaVentana = 0;

// Encabezado de la lista de la búsqueda inteligente según qué representan sus revisiones.
function etiquetaConteoBusqueda(tipo: "lista" | "cobertura" | "conteo", total: number) {
  const revisiones = `${total} ${total === 1 ? "revisión" : "revisiones"}`;
  if (tipo === "cobertura") return `${revisiones} en el periodo y rango de casitas`;
  if (tipo === "conteo") return `${revisiones} ${total === 1 ? "contada" : "contadas"}`;
  return `${revisiones} ${total === 1 ? "encontrada" : "encontradas"}`;
}

const PERIODS = [
  { id: "all", label: "Todas" },
  { id: "today", label: "Hoy" },
  { id: "three-days", label: "3 días" },
  { id: "week", label: "7 días" },
] as const;

const DATE_SEGMENT = PERIODS.length;

type ReportOption = { id: ReportFilter; label: string; status?: string };

const REPORT_GROUPS: { label: string; icon: typeof StickyNote; options: ReportOption[] }[] = [
  {
    label: "Caja fuerte",
    icon: Vault,
    options: [
      { id: "caja_fuerte", label: "Todos" },
      ...CAJA_FUERTE_FILTERS.map((status) => ({
        id: "caja_fuerte" as const, label: statusAppearance(status).label, status,
      })),
    ],
  },
  { label: "Trapo de binoculares", icon: Binoculars, options: [{ id: "trapo_si", label: "Hay" }, { id: "trapo_no", label: "No hay" }] },
  { label: "Sombrero", icon: HatGlasses, options: [{ id: "sombrero_si", label: "Hay" }, { id: "sombrero_no", label: "No hay" }] },
  { label: "Bolso de yute", icon: ShoppingBag, options: [{ id: "yute_si", label: "Hay" }, { id: "yute_dos", label: "Hay 2" }, { id: "yute_no", label: "No hay" }] },
  { label: "Cola de caballo", icon: CircleDashed, options: [{ id: "cola_si", label: "Hay" }, { id: "cola_no", label: "No hay" }] },
  { label: "Notas", icon: StickyNote, options: [{ id: "nota", label: "Con nota" }, { id: "nota_extra", label: "Con nota extra" }] },
];

type ListDirection = "initial" | "none" | "forward" | "back";

function groupByDay(rows: InicioRevisionRow[]) {
  const result = new Map<string, InicioRevisionRow[]>();
  for (const row of rows) {
    const day = revisionDay(row.created_at);
    const current = result.get(day);
    if (current) current.push(row);
    else result.set(day, [row]);
  }
  return result;
}

function Casita({ numero }: { numero: string }) {
  return (
    <span className={styles.plaque} aria-hidden="true">
      {numero ? <strong className={styles.number}>{numero}</strong> : <ClipboardPen size={20} />}
    </span>
  );
}

const PENDING_LABEL: Record<PendingRevision["status"], string> = {
  saving: "Guardando…",
  waiting: "Sin conexión",
  error: "No se guardó",
};

function FilaRevision({ row, today, mostrarDia, pendiente, preserveKeyboard, onOpen }: {
  row: InicioRevisionRow;
  today: string;
  mostrarDia?: boolean;
  pendiente?: PendingRevision;
  preserveKeyboard?: boolean;
  onOpen: () => void;
}) {
  const estado = statusAppearance(row.caja_fuerte);
  const dia = revisionDay(row.created_at);
  const hora = shortTime(row.created_at);
  const nota = hasRevisionValue(row.notas) || hasRevisionValue(row.nota_extra);
  const nombre = row.pendiente
    ? `Marcada por ${row.marcada_por ?? row.quien_revisa}`
    : row.marcada_por && row.marcada_por !== row.quien_revisa
      ? `${row.quien_revisa} · marcó ${row.marcada_por}`
      : row.quien_revisa;
  const titulo = row.pendiente ? "Por completar" : estado.label;
  const accion = pendiente ? "Casita" : row.pendiente ? "Completar revisión de Casita" : "Ver revisión de Casita";

  return (
    <button
      type="button"
      className={styles.row}
      data-tone={row.pendiente ? "pendiente" : estado.tone}
      data-revision-card={row.id || undefined}
      data-preserve-keyboard={preserveKeyboard ? "" : undefined}
      aria-disabled={pendiente?.status === "saving" || undefined}
      onClick={onOpen}
      aria-label={`${accion} ${row.casita}, ${nombre}, ${dayLabel(dia, today)} ${hora}, ${titulo}${nota ? ", con nota" : ""}${pendiente ? ", " + PENDING_LABEL[pendiente.status] : ""}`}
    >
      <Casita numero={row.casita} />
      <span className={styles.content}>
        <span className={styles.top}>
          {row.pendiente ? (
            <span className={styles.laterChip}>
              <Clock3 size={14} aria-hidden="true" />
              {titulo}
            </span>
          ) : <StatusBadge value={row.caja_fuerte} />}
          {nota && (
            <span className={styles.noteChip}>
              <StickyNote size={13} aria-hidden="true" />
              <span>Nota</span>
            </span>
          )}
        </span>
        <span className={styles.name}>{nombre}</span>
        {pendiente && (
          <span className={styles.pending} data-status={pendiente.status}>
            {pendiente.status === "saving" ? <LoaderCircle size={15} className="revision-spinner" aria-hidden="true" />
              : pendiente.status === "waiting" ? <CloudOff size={15} aria-hidden="true" />
                : <CircleAlert size={15} aria-hidden="true" />}
            {PENDING_LABEL[pendiente.status]}
          </span>
        )}
      </span>
      <span className={styles.meta}>
        <span className={styles.time}>
          {hora}
          {mostrarDia && <span>{dia === "sin-fecha" ? "Sin fecha" : fechaCorta(dia, today)}</span>}
        </span>
        {pendiente?.status !== "saving" && <ChevronRight size={17} aria-hidden="true" />}
      </span>
    </button>
  );
}

export function RevisionesScreen({ active = true, onEditarPendiente, onCompletarPendiente, onContinuarGuardada }: {
  active?: boolean;
  onEditarPendiente: (draft: RevisionDraft) => void;
  onContinuarGuardada: (draft: RevisionDraft) => void;
  onCompletarPendiente: (row: InicioRevisionRow, mode: RevisionMode) => void;
}) {
  const archive = useRevisionesArchive();
  const guardadas = useSavedRevisionDrafts();
  const inteligente = useBusquedaInteligente();
  const cursorAlFinal = useCursorAlFinal();
  const { busqueda } = inteligente;
  const puedePreguntar = esPreguntaNatural(archive.searchInput) && busqueda?.pregunta !== archive.searchInput.replace(/\s+/g, " ").trim();
  const { pendientes, reintentarRevision, tomarRevision, descartarRevision } = useRevisiones();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [collapsedDays, setCollapsedDays] = useState<ReadonlySet<string>>(() => new Set());
  const [pendienteId, setPendienteId] = useState<string | null>(null);
  const [confirmarDescarte, setConfirmarDescarte] = useState(false);
  const [porCompletar, setPorCompletar] = useState<InicioRevisionRow | null>(null);
  const pendingById = useMemo(() => new Map(pendientes.map((item) => [item.draft.id, item])), [pendientes]);
  const pendienteAbierto = pendienteId ? pendingById.get(pendienteId) ?? null : null;
  const cerrarPendiente = () => {
    setPendienteId(null);
    setConfirmarDescarte(false);
  };
  const sentinelRef = useRef<HTMLDivElement>(null);
  const busquedaSentinelRef = useRef<HTMLDivElement>(null);
  const screenRef = useRef<HTMLElement>(null);
  const searchBarRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const resultsAreaRef = useRef<HTMLDivElement>(null);
  const searchStickySentinelRef = useRef<HTMLDivElement>(null);
  const [searchStuck, setSearchStuck] = useState(false);
  const [searchAway, setSearchAway] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  // On touch screens the focused field opens full-screen search:
  // the header, filters and chrome hide, the field docks above the keyboard and
  // only the search results fill the space above it (newest closest to the thumb).
  const [searchMode, setSearchMode] = useState(false);
  const searchActive = searchMode && active;
  const busquedaLimpia = archive.searchInput.trim();
  const hayBusqueda = busquedaLimpia.length > 0;
  const cargandoBusqueda = archive.loading || (hayBusqueda && !archive.search);
  // Con foco o con una búsqueda abierta la barra no se esconde; arriba del todo (sin pegar) tampoco.
  const searchHidden = !searchActive && searchAway && searchStuck && !searchFocused && !busqueda;
  const busquedaConMas = busqueda?.estado === "lista" && busqueda.revisiones.length < busqueda.total && !busqueda.errorMas;
  const chipsBusqueda = busqueda?.estado === "lista" ? chipsDeFiltros(busqueda.filtros) : [];
  const { cargarMas } = inteligente;
  // archive es un objeto nuevo en cada render; loadMore es un useCallback estable, así que el efecto depende solo de él.
  const { hasMore: archiveHasMore, loadMore: archiveLoadMore } = archive;
  const groups = useMemo(() => groupByDay(archive.rows), [archive.rows]);
  const periodIndex = archive.date
    ? DATE_SEGMENT
    : PERIODS.findIndex((item) => item.id === archive.period);
  const activeReport = REPORT_FILTERS.find((item) => item.id === archive.reportFilter);
  const activeLabel = archive.status ? `Caja fuerte · ${statusAppearance(archive.status).label}` : activeReport?.label;
  const periodoActivoLabel = archive.date
    ? fechaCorta(archive.date, archive.today)
    : archive.period !== "all"
      ? PERIODS.find((item) => item.id === archive.period)?.label
      : undefined;
  const contextoBusqueda = ["Revisiones", periodoActivoLabel, activeLabel].filter(Boolean).join(" · ");

  const [listTransition, setListTransition] = useState<{
    index: number;
    direction: ListDirection;
  }>({ index: periodIndex, direction: "initial" });
  if (listTransition.index !== periodIndex) {
    setListTransition({
      index: periodIndex,
      direction:
        listTransition.index < 0 || periodIndex < 0
          ? "none"
          : periodIndex > listTransition.index
            ? "forward"
            : "back",
    });
  }

  // Un encabezado está pegado si cruza la línea donde se pegan: el borde inferior de la barra, que se mueve con
  // ellos (misma transición), o su posición fija si la barra todavía no se pegó. Primero se leen todas las
  // posiciones y después se escriben los atributos, para no forzar un layout por encabezado.
  const marcarEncabezados = useCallback(() => {
    const bar = searchBarRef.current;
    const root = bar?.closest<HTMLElement>(".app-screen");
    const section = bar?.parentElement;
    if (!bar || !root || !section) return;
    const headings = Array.from(section.querySelectorAll<HTMLElement>(`.${styles.dayHeading}`));
    if (searchActive) {
      headings.forEach((heading) => heading.removeAttribute("data-stuck"));
      return;
    }
    const line = Math.min(bar.getBoundingClientRect().bottom, root.getBoundingClientRect().top + bar.offsetHeight) + 1;
    const stuck = headings.map((heading) => {
      const rect = heading.getBoundingClientRect();
      return rect.top <= line && rect.bottom > line;
    });
    headings.forEach((heading, index) => heading.toggleAttribute("data-stuck", stuck[index]));
  }, [searchActive]);

  // La lista cambia sin scroll (filtros, búsqueda, más filas) y la barra se esconde o aparece: se recalcula ya
  // aplicado el DOM; al terminar la transición de la barra (onTransitionEnd) se recalcula con la posición final.
  useLayoutEffect(marcarEncabezados, [marcarEncabezados, searchHidden, groups, busqueda, guardadas.length, collapsedDays]);

  // La altura de la barra fija queda en --search-bar-height (en el contenedor con scroll, que también la usa para su
  // scroll-padding) para que los encabezados de fecha se peguen justo debajo.
  useEffect(() => {
    const bar = searchBarRef.current;
    const root = bar?.closest<HTMLElement>(".app-screen");
    if (!bar || !root) return;
    const observer = new ResizeObserver(() => {
      if (bar.closest("[data-search-mode='true']")) return;
      root.style.setProperty("--search-bar-height", `${bar.offsetHeight}px`);
      marcarEncabezados();
    });
    observer.observe(bar);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--search-bar-height");
    };
  }, [marcarEncabezados]);

  useEffect(() => {
    const screen = screenRef.current;
    if (!searchActive || !screen) return;
    const viewport = window.visualViewport;
    const root = document.documentElement;
    // The app header, FABs and bottom navigation are useless while searching, and on
    // iOS the page scroll that opens the keyboard can paint them over the results.
    root.dataset.revisionesSearch = "";
    let frame = 0;
    let keyboardSeen = false;
    const dock = searchBarRef.current;
    const update = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        alturaCompletaVentana = Math.max(alturaCompletaVentana, window.innerHeight);
        // Fixed elements are laid out against the layout viewport; the visual
        // viewport (what is on screen above the keyboard) sits at offsetTop.
        const top = viewport ? Math.max(0, Math.round(viewport.offsetTop)) : 0;
        const visible = Math.round(viewport ? viewport.height : window.innerHeight);
        screen.style.setProperty("--rev-search-top", `${top}px`);
        screen.style.setProperty("--rev-search-vh", `${visible}px`);
        if (dock) screen.style.setProperty("--rev-dock-h", `${dock.offsetHeight}px`);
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
      delete root.dataset.revisionesSearch;
      screen.style.removeProperty("--rev-search-top");
      screen.style.removeProperty("--rev-search-vh");
      screen.style.removeProperty("--rev-dock-h");
    };
  }, [searchActive]);

  // Cuando el marcador previo a la barra sale por arriba, la barra está pegada: se muestra el borde y la sombra.
  useEffect(() => {
    const node = searchStickySentinelRef.current;
    if (!node) return;
    const root = node.closest(".app-screen");
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.rootBounds) return;
        setSearchStuck(!entry.isIntersecting && entry.boundingClientRect.top < entry.rootBounds.top);
      },
      { root: root instanceof Element ? root : null },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Bajar esconde la barra y subir la trae de vuelta tras 8 px acumulados.
  // Se mantiene visible cerca del inicio y del final.
  useEffect(() => {
    const root = searchBarRef.current?.closest<HTMLElement>(".app-screen");
    if (!root) return;
    let last = root.scrollTop;
    let frame = 0;
    const update = () => {
      frame = 0;
      const top = root.scrollTop;
      const delta = top - last;
      const atEdge = top < 80 || top + root.clientHeight >= root.scrollHeight - 24;
      if (atEdge || Math.abs(delta) > 8) {
        setSearchAway(!atEdge && delta > 0);
        last = top;
      }
      marcarEncabezados();
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    root.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      root.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [marcarEncabezados]);

  // Una consulta nueva empieza en el primer resultado, incluso si se escribe desde la barra fija o acoplada.
  const irAlInicio = () => {
    if (searchActive) {
      resultsAreaRef.current?.scrollTo({ top: 0, behavior: "instant" });
      return;
    }
    searchBarRef.current?.closest(".app-screen")?.scrollTo({ top: 0, behavior: "instant" });
  };

  const prepararFiltro = () => {
    if (busqueda) inteligente.cerrar();
    if (collapsedDays.size) setCollapsedDays(new Set());
    irAlInicio();
  };

  const toggleDay = (day: string, button: HTMLButtonElement) => {
    // Si se pliega un día desde su encabezado fijo, conserva a la vista el inicio
    // del grupo. De lo contrario el salto puede omitir varios días completos.
    const group = button.closest("section");
    const root = button.closest(".app-screen");
    const bar = searchBarRef.current;
    if (!searchActive && group && root && bar && group.getBoundingClientRect().top < button.getBoundingClientRect().top - 1) {
      root.scrollTop += group.getBoundingClientRect().top - root.getBoundingClientRect().top - bar.offsetHeight;
      setSearchAway(false);
    }
    setCollapsedDays((current) => {
      const next = new Set(current);
      if (next.has(day)) next.delete(day);
      else next.add(day);
      return next;
    });
  };

  const renderRevision = (row: InicioRevisionRow, index: number) => {
    const pendiente = pendingById.get(row.id);
    return (
      <FilaRevision
        key={revisionKey(row, index)}
        row={row}
        today={archive.today}
        mostrarDia={Boolean(busqueda)}
        pendiente={pendiente}
        preserveKeyboard={searchActive}
        onOpen={() => {
          if (pendiente) {
            if (pendiente.status !== "saving") {
              searchInputRef.current?.blur();
              setPendienteId(row.id);
            }
          } else if (row.pendiente) {
            searchInputRef.current?.blur();
            setPorCompletar(row);
          } else {
            archive.openRevision(row);
            searchInputRef.current?.blur();
          }
        }}
      />
    );
  };

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !archiveHasMore || (searchActive && !hayBusqueda)) return;
    const root = searchActive ? resultsAreaRef.current : node.closest(".app-screen");
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) archiveLoadMore();
      },
      {
        root: root instanceof Element ? root : null,
        rootMargin: "280px",
      },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [archiveHasMore, archiveLoadMore, archive.rows.length, busqueda, cargandoBusqueda, hayBusqueda, searchActive]);

  useEffect(() => {
    const node = busquedaSentinelRef.current;
    if (!node || !busquedaConMas) return;
    const root = searchActive ? resultsAreaRef.current : node.closest(".app-screen");
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) void cargarMas();
      },
      { root: root instanceof Element ? root : null, rootMargin: "280px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [busquedaConMas, cargarMas, busqueda, searchActive]);

  const botonPreguntar = puedePreguntar ? (
    <button
      type="button"
      className={styles.askButton}
      data-preserve-keyboard={searchActive ? "" : undefined}
      disabled={!archive.online}
      onClick={() => {
        void inteligente.preguntar(archive.searchInput);
        searchInputRef.current?.blur();
        searchBarRef.current?.closest(".app-screen")?.scrollTo({ top: 0, behavior: "instant" });
      }}
    >
      <Sparkles size={17} aria-hidden="true" />
      <span>{archive.online ? `Preguntar «${archive.searchInput.trim()}»` : "Preguntar requiere conexión"}</span>
    </button>
  ) : null;

  return (
    <section
      ref={screenRef}
      className={styles.screen}
      aria-label="Revisiones"
      data-search-hidden={searchHidden || undefined}
      data-search-mode={searchActive ? "true" : undefined}
      onMouseDown={searchActive ? preserveKeyboardFocus : undefined}
    >
      {!searchActive && !archive.online && (
        <div className="inline-notice" role="status">
          <WifiOff size={17} />
          <span>{archive.localAvailable ? "Sin conexión · datos guardados" : "Sin conexión"}</span>
        </div>
      )}
      {!searchActive && archive.error && archive.online && (
        <div className="inline-notice notice-error" role="status">
          <span>No pudimos actualizar</span>
          <button
            className="text-action"
            type="button"
            disabled={archive.refreshing}
            onClick={() => void archive.refresh()}
          >
            {archive.refreshing ? "Actualizando…" : "Reintentar"}
          </button>
        </div>
      )}
      {!searchActive && archive.archiveError && (
        <div className="inline-notice notice-error" role="status">
          {archive.archiveError}
        </div>
      )}
      {!searchActive && archive.storageError && (
        <div className="inline-notice" role="status">
          No se guardó copia en el dispositivo
        </div>
      )}

      <div className={styles.titleRow}>
        <h1>Revisiones</h1>
        {busqueda?.estado === "lista" ? (
          <span className={styles.titleCount}>{busqueda.total.toLocaleString("es-CR")}</span>
        ) : !busqueda && !archive.loading ? (
          <span className={styles.titleCount}>{archive.total.toLocaleString("es-CR")}</span>
        ) : busqueda?.estado !== "error" && <LoaderCircle className="revision-spinner" size={18} aria-hidden="true" />}
      </div>
      {/* Hijo directo de la sección para que el sticky abarque toda la pantalla y no solo la barra de herramientas. */}
      <div ref={searchStickySentinelRef} aria-hidden="true" />
      <div
        ref={searchBarRef}
        className={styles.searchBar}
        data-stuck={(!searchActive && searchStuck) || undefined}
        data-hidden={searchHidden || undefined}
        // Solo el campo (o un foco de teclado visible) la mantiene fija: al cerrar los filtros el foco vuelve a su
        // botón y no debe dejarla fija. Al perder el foco no se esconde hasta el próximo scroll hacia abajo: en Safari
        // tocar ✕ o filtros quita el foco del campo antes del click y la barra escondida no lo recibiría.
        onFocus={(event) => setSearchFocused(event.target instanceof HTMLInputElement || event.target.matches(":focus-visible"))}
        onBlur={() => {
          setSearchFocused(false);
          setSearchAway(false);
        }}
        onTransitionEnd={(event) => {
          if (event.target === event.currentTarget && event.propertyName === "top") marcarEncabezados();
        }}
      >
        <form
          className={styles.searchRow}
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            if (esPreguntaNatural(archive.searchInput) && archive.online) {
              void inteligente.preguntar(archive.searchInput);
            } else {
              inteligente.cerrar();
            }
            if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
            searchBarRef.current?.closest(".app-screen")?.scrollTo({ top: 0, behavior: "instant" });
          }}
        >
          <div
            className={styles.search}
            data-preserve-keyboard={searchActive ? "" : undefined}
            onMouseDown={preserveKeyboardFocus}
          >
            <label htmlFor="buscar-revision">
              <Search size={20} aria-hidden="true" />
            </label>
            <input
              ref={searchInputRef}
              id="buscar-revision"
              type="search"
              inputMode="search"
              name="buscar-revision"
              {...cursorAlFinal}
              onFocus={(event) => {
                cursorAlFinal.onFocus(event);
                setSearchMode(window.matchMedia("(pointer: coarse)").matches);
              }}
              onBlur={() => {
                cursorAlFinal.onBlur();
                setSearchMode(false);
              }}
              onKeyDown={(event) => {
                cursorAlFinal.onKeyDown();
                if (event.key === "Escape") {
                  event.preventDefault();
                  event.currentTarget.blur();
                }
              }}
              value={archive.searchInput}
              onChange={(event) => {
                prepararFiltro();
                archive.setSearchInput(event.target.value);
              }}
              placeholder={searchActive ? "Casita, quien revisa o pregunta" : "Buscar o preguntar"}
              aria-label="Buscar casita o quien revisa, o hacer una pregunta"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="search"
            />
            {archive.searchInput ? (
              <button
                type="button"
                className={styles.searchClear}
                aria-label="Limpiar búsqueda"
                // Clearing must not close the keyboard or leave search mode.
                data-preserve-keyboard
                onClick={() => {
                  prepararFiltro();
                  archive.setSearchInput("");
                  if (searchActive) searchInputRef.current?.focus();
                }}
              >
                <X size={14} />
              </button>
            ) : null}
          </div>
          {searchActive ? (
            <button
              type="button"
              className={styles.searchDone}
              onClick={() => searchInputRef.current?.blur()}
            >
              Listo
            </button>
          ) : (
            <button
              type="button"
              className={styles.filterButton}
              data-active={Boolean(activeLabel) || filtersOpen || undefined}
              aria-haspopup="dialog"
              aria-expanded={filtersOpen}
              onClick={() => setFiltersOpen(true)}
              aria-label={activeLabel ? `Filtrar revisiones, filtro activo ${activeLabel}` : "Filtrar revisiones"}
            >
              <SlidersHorizontal size={21} aria-hidden="true" />
              {activeLabel && <span className={styles.filterDot} />}
            </button>
          )}
        </form>
      </div>
      <div className={styles.toolbar}>
        {!searchActive && botonPreguntar}
        <div
          className={styles.segmented}
          role="group"
          aria-label="Filtrar por fecha"
          style={{ "--segment-index": Math.max(periodIndex, 0) } as CSSProperties}
        >
          <span
            className={styles.segmentIndicator}
            data-hidden={periodIndex < 0 || undefined}
            aria-hidden="true"
          />
          {PERIODS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={!archive.date && archive.period === item.id}
              onClick={() => {
                prepararFiltro();
                archive.setPeriod(item.id);
              }}
            >
              {item.label}
            </button>
          ))}
          <DateInput
            className={styles.dateSegment}
            name="fecha-revisiones"
            aria-label={archive.date ? `Fecha elegida ${fechaTexto(archive.date)}. Cambiar fecha` : "Elegir una fecha"}
            value={archive.date}
            max={archive.today}
            onValueChange={(value) => {
              prepararFiltro();
              archive.setDate(value);
            }}
            display={archive.date ? fechaCorta(archive.date, archive.today) : (
              <><CalendarDays size={16} aria-hidden="true" /><span>Fecha</span></>
            )}
          />
        </div>
        {activeLabel && !busqueda && (
          <div className={styles.chips}>
            <button
              type="button"
              aria-label={`Quitar filtro ${activeLabel}`}
              onClick={() => { prepararFiltro(); archive.setReportFilter(null); }}
            >
              {activeLabel}
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
      <span className="sr-only" role="status">
        {busqueda
          ? busqueda.estado === "buscando"
            ? "Buscando la respuesta"
            : busqueda.estado === "error"
              ? busqueda.error
              : busqueda.ajustando
                ? "Ajustando filtros"
                : busqueda.cargandoMas
                  ? "Cargando más revisiones"
                  : etiquetaConteoBusqueda(busqueda.tipo, busqueda.total)
          : cargandoBusqueda
            ? "Buscando revisiones"
            : archive.loadingMore
              ? "Cargando más revisiones"
              : `${archive.total} ${archive.total === 1 ? "revisión encontrada" : "revisiones encontradas"}`}
      </span>

      {!searchActive && guardadas.length > 0 && (
        <section className={styles.saved} aria-label="Revisiones sin terminar">
          <div className={styles.dayHeading}>
            <h2>Sin terminar</h2>
            <span className={styles.dayCount}>{guardadas.length}</span>
          </div>
          <div className={styles.list}>
            {guardadas.map(({ draft, savedAt }) => {
              const casita = draft.values.casita ? String(Number(draft.values.casita)) : "";
              const hora = new Date(savedAt).toLocaleTimeString("es-CR", { hour: "numeric", minute: "2-digit", hourCycle: "h23" });
              const modo = draft.mode === "reconocimiento" ? "Por reconocimiento" : "Ingreso manual";
              return (
                <button
                  key={draft.id}
                  type="button"
                  className={styles.row}
                  data-tone="amber"
                  onClick={() => onContinuarGuardada(draft)}
                  aria-label={`Continuar revisión${casita ? ` de Casita ${casita}` : ""}, ${modo}, guardada a las ${hora}`}
                >
                  <Casita numero={casita} />
                  <span className={styles.content}>
                    <span className={styles.top}>{modo}</span>
                    <span className={styles.name}>Guardada · {hora}</span>
                  </span>
                  <span className={styles.meta}>
                    <span className={styles.continue}>Continuar</span>
                    <ChevronRight size={16} aria-hidden="true" />
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <div ref={resultsAreaRef} className={styles.resultsArea}>
        <div className={styles.resultsInner}>
          {searchActive && !hayBusqueda && !busqueda ? (
            <div className={styles.searchHint}>
              <strong>{contextoBusqueda}</strong>
              <span>Busca por casita o quien revisa, o escribe una pregunta.</span>
            </div>
          ) : busqueda ? (
            <section className={styles.answer} aria-label="Respuesta de la búsqueda" aria-busy={busqueda.estado === "buscando"}>
              <div className={styles.answerHeading}>
                <Sparkles size={17} aria-hidden="true" />
                <span>{busqueda.pregunta}</span>
                <button
                  type="button"
                  data-preserve-keyboard={searchActive ? "" : undefined}
                  aria-label="Cerrar respuesta"
                  onClick={inteligente.cerrar}
                >
                  <X size={18} />
                </button>
              </div>
              {busqueda.estado === "buscando" ? (
                <div className={styles.answerBody} role="status">
                  <div className="skeleton" style={{ width: "85%", height: 14 }} />
                  <div className="skeleton" style={{ width: "55%", height: 14 }} />
                  <span className="sr-only">Buscando la respuesta</span>
                </div>
              ) : busqueda.estado === "error" ? (
                <div className={styles.answerBody} role="status">
                  <p>{busqueda.error}</p>
                  <button
                    type="button"
                    className="text-action"
                    data-preserve-keyboard={searchActive ? "" : undefined}
                    disabled={!archive.online}
                    onClick={() => void inteligente.preguntar(busqueda.pregunta)}
                  >
                    Reintentar
                  </button>
                </div>
              ) : (
                <>
                  {chipsBusqueda.length > 0 && (
                    <div className={styles.chips} aria-label="Filtros de la búsqueda">
                      {chipsBusqueda.map((chip) => (
                        <button
                          key={chip.id}
                          type="button"
                          data-preserve-keyboard={searchActive ? "" : undefined}
                          aria-label={`Quitar filtro ${chip.etiqueta}`}
                          disabled={busqueda.ajustando}
                          onClick={() => void inteligente.quitar(chip.id)}
                        >
                          {chip.etiqueta}
                          <X size={14} aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  )}
                  <div className={styles.answerBody} role="status" aria-busy={busqueda.ajustando}>
                    {!busqueda.ajustando && !busqueda.ajustada && busqueda.respuesta ? (
                      <RespuestaBusqueda key={busqueda.respuesta} texto={busqueda.respuesta} />
                    ) : (
                      <p>
                        {busqueda.ajustando
                          ? "Ajustando filtros…"
                          : busqueda.ajustada
                            ? `Filtros ajustados: ${busqueda.total} ${busqueda.total === 1 ? "revisión" : "revisiones"}.`
                            : busqueda.revisiones.length ? "Estas son las revisiones que coinciden." : "No encontramos revisiones que coincidan."}
                      </p>
                    )}
                    {busqueda.errorAjuste && <p>{busqueda.errorAjuste}</p>}
                  </div>
                  {busqueda.total > 0 && !busqueda.ajustando && (
                    <div className={styles.dayHeading}>
                      <h2>{etiquetaConteoBusqueda(busqueda.tipo, busqueda.total)}</h2>
                      {busqueda.revisiones.length < busqueda.total && (
                        <span className={styles.total}>{busqueda.revisiones.length} de {busqueda.total}</span>
                      )}
                    </div>
                  )}
                  {busqueda.revisiones.length > 0 && (
                    <div className={styles.list}>
                      {busqueda.revisiones.map(renderRevision)}
                    </div>
                  )}
                  <div ref={busquedaSentinelRef} className="list-sentinel">
                    {busqueda.cargandoMas ? "Cargando más…" : busqueda.errorMas ? (
                      <button
                        type="button"
                        className="text-action"
                        data-preserve-keyboard={searchActive ? "" : undefined}
                        onClick={() => void cargarMas()}
                      >
                        {busqueda.errorMas} Reintentar
                      </button>
                    ) : busquedaConMas && !busqueda.ajustando ? (
                      <button
                        type="button"
                        className="text-action"
                        data-preserve-keyboard={searchActive ? "" : undefined}
                        onClick={() => void cargarMas()}
                      >
                        Ver más revisiones ({busqueda.total - busqueda.revisiones.length})
                      </button>
                    ) : null}
                  </div>
                </>
              )}
            </section>
          ) : (<>
            {searchActive && (archiveHasMore || archive.loadingMore) && (
              <div ref={sentinelRef} className="list-sentinel">
                {archive.loadingMore ? "Cargando más…" : null}
              </div>
            )}
            <div
              key={`${archive.period}|${archive.date}`}
              className={styles.groups}
              data-direction={searchActive ? "none" : listTransition.direction}
              aria-busy={cargandoBusqueda || archive.loadingMore}
            >
              {cargandoBusqueda ? (
                <div className={styles.list} aria-hidden="true">
                  {(searchActive ? [0, 1, 2] : [0, 1, 2, 3]).map((item) => (
                    <div key={item} className={styles.row}>
                      <div className={`${styles.plaque} skeleton`} />
                      <div className={styles.content}>
                        <div className="skeleton" style={{ width: "42%", height: 18, borderRadius: 7 }} />
                        <div className="skeleton" style={{ width: "58%", height: 14, borderRadius: 7 }} />
                      </div>
                      <div className="skeleton" style={{ width: 42, height: 13, borderRadius: 6 }} />
                    </div>
                  ))}
                </div>
              ) : (
                // Reversed in searchMode so the newest match sits right above the search field.
                (searchActive ? Array.from(groups).reverse() : Array.from(groups)).map(([day, dayRows]) => {
                  const label = dayLabel(day, archive.today);
                  const collapsed = collapsedDays.has(day);
                  const rowsToRender = searchActive ? [...dayRows].reverse() : dayRows;
                  return (
                    <section key={day} aria-label={label}>
                      <h2 className={styles.dayHeading}>
                        <button
                          type="button"
                          data-preserve-keyboard={searchActive ? "" : undefined}
                          aria-expanded={!collapsed}
                          aria-controls={`revisiones-${day}`}
                          onClick={(event) => toggleDay(day, event.currentTarget)}
                        >
                          {label}
                          {(label === "Hoy" || label === "Ayer") && <span className={styles.dayDate}>{fechaCorta(day, archive.today)}</span>}
                          <span className={styles.dayCount}>{dayRows.length} {dayRows.length === 1 ? "revisión" : "revisiones"}</span>
                          <ChevronDown size={17} aria-hidden="true" />
                        </button>
                      </h2>
                      <div className={styles.list} id={`revisiones-${day}`} hidden={collapsed}>
                        {rowsToRender.map(renderRevision)}
                      </div>
                    </section>
                  );
                })
              )}
            </div>
            {!cargandoBusqueda && archive.rows.length === 0 ? (
              <div className="empty-state">
                <div className="empty-icon">
                  {archive.searchInput || archive.filterCount ? (
                    <Search size={27} />
                  ) : (
                    <ClipboardCheck size={27} />
                  )}
                </div>
                <h3>
                  {archive.searchInput || archive.filterCount
                    ? archive.date ? `Sin resultados el ${fechaTexto(archive.date)}` : "Sin resultados"
                    : archive.online ? "Aún no hay revisiones" : "Sin revisiones guardadas"}
                </h3>
                <p>
                  {archive.searchInput || archive.filterCount
                    ? "Prueba con otra casita, otro nombre o una fecha diferente."
                    : archive.online
                      ? "Toca el botón + para crear la primera revisión."
                      : "Cuando recuperes la conexión podrás consultar el historial."}
                </p>
                {archive.searchInput || archive.filterCount > 0 ? (
                  <button
                    className="secondary-button"
                    type="button"
                    data-preserve-keyboard={searchActive ? "" : undefined}
                    onClick={() => {
                      prepararFiltro();
                      if (searchActive && hayBusqueda && !archive.filterCount) {
                        archive.setSearchInput("");
                      } else {
                        archive.resetFilters();
                      }
                      if (searchActive) searchInputRef.current?.focus();
                    }}
                  >
                    {searchActive && hayBusqueda && !archive.filterCount ? "Limpiar búsqueda" : "Limpiar filtros"}
                  </button>
                ) : null}
              </div>
            ) : null}
            {!searchActive && (
              <div ref={sentinelRef} className="list-sentinel">
                {archive.loadingMore ? "Cargando más…" : null}
              </div>
            )}
            {searchActive && botonPreguntar}
          </>)}
        </div>
      </div>

      <BottomSheet
        swipeToClose
        open={Boolean(porCompletar)}
        onClose={() => setPorCompletar(null)}
        title={porCompletar ? `Casita ${porCompletar.casita}` : "Completar revisión"}
      >
        {porCompletar && (
          <p className="sheet-description">
            {porCompletar.marcada_por ?? porCompletar.quien_revisa} la marcó para completar después
            {" "}{revisionDay(porCompletar.created_at) === archive.today ? "hoy" : dayLabel(revisionDay(porCompletar.created_at), archive.today) === "Ayer" ? "ayer" : `el ${dayLabel(revisionDay(porCompletar.created_at), archive.today)}`}
            {" "}a las {shortTime(porCompletar.created_at)}. ¿Cómo quieres completarla?
          </p>
        )}
        <div className={styles.completeOptions}>
          {([
            { mode: "manual", label: "Ingreso manual", icon: ClipboardPen },
            { mode: "reconocimiento", label: "Por reconocimiento", icon: ScanSearch },
          ] as const).map(({ mode, label, icon: Icon }) => (
            <button
              key={mode}
              type="button"
              onClick={() => {
                setPorCompletar(null);
                if (porCompletar) onCompletarPendiente(porCompletar, mode);
              }}
            >
              <Icon size={22} aria-hidden="true" />
              <span>{label}</span>
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          ))}
        </div>
      </BottomSheet>

      <BottomSheet
        swipeToClose
        open={Boolean(pendienteAbierto)}
        onClose={cerrarPendiente}
        title={pendienteAbierto ? `Casita ${pendienteAbierto.row.casita}` : "Revisión pendiente"}
      >
        {pendienteAbierto && (
          <>
            <p className="sheet-description">
              {pendienteAbierto.status === "waiting"
                ? "Sin conexión. La revisión se enviará cuando vuelva la conexión."
                : pendienteAbierto.error ?? "No pudimos guardar la revisión."}
            </p>
            <div className="sheet-actions">
              <button
                type="button"
                className="secondary-button"
                onClick={() => {
                  const item = tomarRevision(pendienteAbierto.draft.id);
                  cerrarPendiente();
                  if (item) onEditarPendiente(item.draft);
                }}
              >
                Editar
              </button>
              <button
                type="button"
                className="primary-button"
                disabled={!archive.online}
                onClick={() => {
                  reintentarRevision(pendienteAbierto.draft.id);
                  cerrarPendiente();
                }}
              >
                Reintentar
              </button>
            </div>
            <button
              type="button"
              className={`text-action ${styles.discard}`}
              onClick={() => {
                if (!confirmarDescarte) {
                  setConfirmarDescarte(true);
                  return;
                }
                descartarRevision(pendienteAbierto.draft.id);
                cerrarPendiente();
              }}
            >
              {confirmarDescarte ? "Confirmar: descartar esta revisión" : "Descartar revisión"}
            </button>
          </>
        )}
      </BottomSheet>

      <BottomSheet
        swipeToClose
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filtrar revisiones"
      >
        <p className={styles.filterHint}>Elige un filtro para el periodo seleccionado.</p>
        <div className={styles.filterOptions}>
          {REPORT_GROUPS.map(({ label, icon: Icon, options }) => {
            const selected = options.find((option) =>
              option.id === archive.reportFilter && (option.status ?? null) === archive.status
            );
            return (
              <label key={label} data-active={selected ? "" : undefined}>
                <Icon size={20} aria-hidden="true" />
                <span>{label}</span>
                {selected && <strong>{selected.label}</strong>}
                <ChevronsUpDown size={16} aria-hidden="true" />
                <select
                  aria-label={label}
                  value={selected?.status ?? selected?.id ?? ""}
                  onChange={(event) => {
                    const option = options.find((item) => (item.status ?? item.id) === event.target.value);
                    prepararFiltro();
                    archive.setReportFilter(option?.id ?? null);
                    if (option?.status) archive.setStatus(option.status);
                  }}
                >
                  <option value="">Sin filtro</option>
                  {options.map(({ id, label, status }) => (
                    <option key={status ?? id} value={status ?? id}>{label}</option>
                  ))}
                </select>
              </label>
            );
          })}
        </div>
        <div className={`sheet-actions ${styles.filterActions}`}>
          <button
            type="button"
            className="secondary-button"
            disabled={!activeLabel}
            onClick={() => { prepararFiltro(); archive.setReportFilter(null); }}
          >
            Quitar filtro
          </button>
          <button
            type="button"
            className="primary-button"
            onClick={() => setFiltersOpen(false)}
          >
            {archive.loading ? "Buscando…" : `Ver ${archive.total} ${archive.total === 1 ? "resultado" : "resultados"}`}
          </button>
        </div>
      </BottomSheet>
    </section>
  );
}
