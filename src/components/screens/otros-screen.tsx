"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowLeftRight, ArrowRight, CalendarDays, Camera, ClipboardCheck, Hash, MapPin, Monitor, Plus, RefreshCw, FileDown, FileSpreadsheet, Search, X } from "lucide-react";
import { fetchPantallas, updatePantallaCodigo } from "@/app/actions/pantallas";
import { AdminUsuariosFeature, AdminUsuariosScreen } from "@/components/screens/admin-usuarios";
import { HorariosScreen } from "@/components/screens/horarios-screen";
import { ReportesScreen } from "@/components/screens/reportes-screen";
import { LoginLogsFeature, LoginLogsScreen } from "@/components/screens/login-logs-screen";
import { EliminarRevisionesFeature, EliminarRevisionesScreen } from "@/components/screens/eliminar-revisiones-screen";
import { EscanearMenuFeature, EscanearMenuScreen } from "@/components/screens/escanear-menu-screen";
import { AgregarEventoFeature, AgregarEventoScreen } from "@/components/screens/agregar-evento-screen";
import { EditarImagenFeature, EditarImagenScreen } from "@/components/screens/editar-imagen-screen";
import { PantallaForm } from "@/components/screens/pantalla-form";
import { PantallaPhotoGallery } from "@/components/screens/pantalla-photo-gallery";
import { PantallaPdfSheet, type PantallaExportFormat } from "@/components/screens/pantalla-pdf-sheet";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { SegmentIndicator } from "@/components/ui/segment-indicator";
import { useSlideDirection } from "@/hooks/use-slide-direction";
import { idbGet, idbPut, IDB_STORES } from "@/lib/idb/database";
import { CODIGO_PANTALLA_MAX, ESTADO_PANTALLA_LABELS, UBICACIONES, actividadPantallas, buscarRastreoPorCodigo, casitaTienePantallasSinCodigo, codigosEnUbicacion, codigosEquivalentes, consolidarReportesPantallas, filtrarActividadPantallas, filtrarReportesConsolidados, habitaciones, inventarioPantallas, latestPantallaReports, limpiarCodigoPantalla, pantallaTime, rastrearPantallasPorCodigo, ubicacionLabel, type PantallaEstado, type PantallaReport, type PantallaSnapshot } from "@/lib/pantallas";
import { useOnline } from "@/lib/use-online";
import { esRolAdmin } from "@/lib/usuarios-admin";
import { fechaHora } from "@/lib/fechas";
import { puedeEditarImagen } from "@/lib/editar-imagen";
import { screenFromPath } from "@/lib/navigation/screens";
import type { UsuarioShell } from "@/types/database";

const REPORTE_REVISIONES = "/reportes/revision-casitas";

function parentPath(target: string) {
  if (target === "/otros") return null;
  if (target === "/reporte-pantallas/nuevo") return "/reporte-pantallas";
  if (target.startsWith("/admin-usuarios/")) return "/admin-usuarios";
  return "/otros";
}

type CodeEditorTarget = {
  reporteId: number;
  title: string;
  subtitle: string;
  ubicacion: string;
  currentLocation: string;
  currentRoom: string;
  currentCode: string;
  previewUrl?: string;
};

export function OtrosScreen({ active, session, onOpenEventos }: { active: boolean; session: UsuarioShell; onOpenEventos?: () => void }) {
  const [path, setPath] = useState("/otros");
  const [snapshot, setSnapshot] = useState<PantallaSnapshot | null>(null);
  const [loading, setLoading] = useState(false); const fetching = useRef(false);
  const [error, setError] = useState(""); const [message, setMessage] = useState("");
  const [cached, setCached] = useState(true); const [tab, setTab] = useState("historial");
  const [location, setLocation] = useState(""); const [type, setType] = useState<"reporte" | "movimiento">("reporte");
  const [reportSearch, setReportSearch] = useState("");
  const [onlyWithoutCode, setOnlyWithoutCode] = useState(false);
  const [movementSearch, setMovementSearch] = useState("");
  const [movementSearchMode, setMovementSearchMode] = useState<"codigo" | "nota">("codigo");
  const [movementCategory, setMovementCategory] = useState<"todos" | "movimiento" | "reporte">("todos");
  const [codeEditor, setCodeEditor] = useState<CodeEditorTarget | null>(null);
  const [codeDraft, setCodeDraft] = useState("");
  const [codeSaving, setCodeSaving] = useState(false);
  const [codeError, setCodeError] = useState("");
  const [formVisited, setFormVisited] = useState(false); const [formKey, setFormKey] = useState(0);
  const [formRequest, setFormRequest] = useState<{ token: number; tipo: "reporte" | "movimiento"; casita: string } | null>(null);
  const [exportSheet, setExportSheet] = useState<{ reports: PantallaReport[]; format: PantallaExportFormat } | null>(null);
  const [adminVisited, setAdminVisited] = useState(false);
  const [horariosVisited, setHorariosVisited] = useState(false);
  const [reportesVisited, setReportesVisited] = useState(false);
  const [loginLogsVisited, setLoginLogsVisited] = useState(false);
  const [deleteVisited, setDeleteVisited] = useState(false);
  const [scanVisited, setScanVisited] = useState(false);
  const [agregarEventoVisited, setAgregarEventoVisited] = useState(false);
  const [imageVisited, setImageVisited] = useState(false);
  if (exportSheet && (!active || path !== "/reporte-pantallas")) setExportSheet(null);
  if (codeEditor && (!active || path !== "/reporte-pantallas")) setCodeEditor(null);
  if (!active && message) setMessage("");
  const keepMessageRef = useRef(false);
  const tabIndex = tab === "historial" ? 0 : 1;
  const tabDirection = useSlideDirection(tabIndex);
  const online = useOnline();
  const esAdmin = esRolAdmin(session.rol);
  const esSuperAdmin = session.rol === "SuperAdmin";
  const editaImagen = puedeEditarImagen(session.id);
  const otrosRef = useRef<HTMLDivElement>(null);
  const scrollMemory = useRef<Record<string, number>>({});
  const lastPath = useRef("/otros");
  const scrollKey = (target: string) => (target.startsWith("/admin-usuarios/") ? "/admin-usuarios" : target);
  const scroller = () => otrosRef.current?.closest<HTMLElement>(".app-screen") ?? null;
  useEffect(() => {
    const sync = () => {
      let next = window.location.pathname.replace(/\/$/, "") || "/";
      if (next === "/reportes") {
        next = REPORTE_REVISIONES;
        window.history.replaceState(window.history.state, "", next);
      }
      const previous = lastPath.current;
      if (previous !== next && screenFromPath(previous) === "otros") {
        const element = scroller();
        if (element) scrollMemory.current[scrollKey(previous)] = element.scrollTop;
      }
      lastPath.current = next;
      setPath(next);
      if (previous !== next) {
        if (keepMessageRef.current && next === "/reporte-pantallas") keepMessageRef.current = false;
        else setMessage("");
      }
      if (next !== "/reporte-pantallas") setExportSheet(null);
      if (next === "/reporte-pantallas/nuevo") setFormVisited(true);
      if (next.startsWith("/admin-usuarios")) setAdminVisited(true);
      if (next === "/horarios") setHorariosVisited(true);
      if (next.startsWith("/reportes")) setReportesVisited(true);
      if (next === "/historial-accesos") setLoginLogsVisited(true);
      if (next === "/eliminar-revisiones") setDeleteVisited(true);
      if (next === "/escanear-menu") setScanVisited(true);
      if (next === "/agregar-evento") setAgregarEventoVisited(true);
      if (next === "/editar-imagen") setImageVisited(true);
      if (previous !== next && screenFromPath(next) === "otros") requestAnimationFrame(() => {
        if ((window.location.pathname.replace(/\/$/, "") || "/") !== next) return;
        const element = scroller();
        if (element) element.scrollTop = next === "/reporte-pantallas/nuevo" ? 0 : scrollMemory.current[scrollKey(next)] ?? 0;
      });
    };
    sync(); window.addEventListener("popstate", sync); window.addEventListener("casitas:navigate", sync);
    return () => { window.removeEventListener("popstate", sync); window.removeEventListener("casitas:navigate", sync); };
  }, []);
  const navigate = (next: string) => {
    const current = window.location.pathname.replace(/\/$/, "") || "/";
    if (next === current) return;
    if (next === parentPath(current)) {
      if (window.history.state?.otrosFrom === next) {
        window.history.back();
        return;
      }
      window.history.replaceState({ ...window.history.state, screen: "otros", otrosFrom: undefined }, "", next);
    } else {
      window.history.pushState({ ...window.history.state, screen: "otros", otrosFrom: current }, "", next);
    }
    window.dispatchEvent(new Event("casitas:navigate"));
  };
  const backToOtros = () => navigate("/otros");
  const refresh = useCallback(async (keepMessage = false) => {
    if (fetching.current || !navigator.onLine) return;
    await Promise.resolve();
    if (fetching.current) return;
    fetching.current = true; setLoading(true);
    if (!keepMessage) setMessage("");
    try {
      const result = await fetchPantallas();
      if (result.snapshot) { setSnapshot(result.snapshot); setCached(false); setError(""); await idbPut(IDB_STORES.snapshots, { id: "pantallas-v1", ...result.snapshot }).catch(() => setMessage("Datos actualizados. Este dispositivo no pudo guardar una copia sin conexión.")); }
      else setError(result.error || "No se pudo actualizar.");
    } catch { setError("No se pudo actualizar. Conservamos los últimos datos disponibles."); }
    finally { setLoading(false); fetching.current = false; }
  }, []);
  useEffect(() => {
    let live = true;
    void idbGet<PantallaSnapshot>(IDB_STORES.snapshots, "pantallas-v1").then(data => { if (live && data) { setSnapshot(previous => previous || data); } }).catch(() => {});
    return () => { live = false; };
  }, []);
  useEffect(() => {
    if (!active || !path.startsWith("/reporte-pantallas") || !online) return;
    const timer = setTimeout(() => void refresh(), 0);
    return () => clearTimeout(timer);
  }, [active, path, online, refresh]);
  const openPantallaForm = (nextTipo: "reporte" | "movimiento", nextCasita = "") => {
    setFormRequest(previous => ({ token: (previous?.token ?? 0) + 1, tipo: nextTipo, casita: nextCasita }));
    navigate("/reporte-pantallas/nuevo");
  };
  const openCodeEditor = (target: CodeEditorTarget) => {
    setCodeEditor(target);
    setCodeDraft(target.currentCode);
    setCodeError("");
  };
  const closeCodeEditor = () => {
    if (codeSaving) return;
    setCodeEditor(null);
    setCodeError("");
  };
  const traceCodeInMovements = (code: string) => {
    setCodeEditor(null);
    setTab("historial");
    setType("movimiento");
    setMovementSearchMode("codigo");
    setMovementCategory("todos");
    setMovementSearch(limpiarCodigoPantalla(code));
  };
  const saveEditedCode = async () => {
    if (!codeEditor || codeSaving) return;
    if (!online) { setCodeError("Conéctate a internet para guardar el código."); return; }
    const cleaned = limpiarCodigoPantalla(codeDraft);
    if (!cleaned && !codeEditor.currentCode) {
      setCodeError("Escribe un código numérico para esta pantalla.");
      return;
    }
    setCodeSaving(true);
    setCodeError("");
    try {
      const result = await updatePantallaCodigo({
        reporteId: codeEditor.reporteId,
        ubicacion: codeEditor.ubicacion,
        codigo: cleaned,
      });
      if (!result.saved) {
        setCodeError(result.error || "No se pudo guardar el código.");
        return;
      }
      setCodeEditor(null);
      setMessage(cleaned ? `Código #${cleaned} guardado en ${codeEditor.title}.` : `Código eliminado de ${codeEditor.title}.`);
      await refresh(true);
    } catch {
      setCodeError("No se pudo guardar el código. Revisa tu conexión e inténtalo de nuevo.");
    } finally {
      setCodeSaving(false);
    }
  };
  const allConsolidatedReports = useMemo(
    () => consolidarReportesPantallas(snapshot?.reports || []),
    [snapshot],
  );
  const sinCodigoCasitasCount = useMemo(
    () => allConsolidatedReports.filter(casitaTienePantallasSinCodigo).length,
    [allConsolidatedReports],
  );
  const consolidatedReports = useMemo(
    () => filtrarReportesConsolidados(allConsolidatedReports, { query: reportSearch, soloSinCodigo: onlyWithoutCode }),
    [allConsolidatedReports, reportSearch, onlyWithoutCode],
  );
  const trackedScreens = useMemo(() => rastrearPantallasPorCodigo(snapshot?.reports || []), [snapshot]);
  const reportTrackedMatches = useMemo(
    () => reportSearch ? buscarRastreoPorCodigo(trackedScreens, reportSearch) : [],
    [trackedScreens, reportSearch],
  );
  const movementTrackedMatches = useMemo(
    () => movementSearch ? buscarRastreoPorCodigo(trackedScreens, movementSearch) : [],
    [trackedScreens, movementSearch],
  );
  const activity = useMemo(() => actividadPantallas(snapshot?.reports || []), [snapshot]);
  const filteredActivity = useMemo(
    () => filtrarActividadPantallas(activity, { query: movementSearch, category: movementCategory }),
    [activity, movementSearch, movementCategory],
  );
  const inventory = useMemo(() => snapshot ? inventarioPantallas(snapshot.stock, snapshot.reports) : [], [snapshot]);
  const pdfCandidates = useMemo(() => {
    const visibleCasitas = new Set(consolidatedReports.map(report => report.numero_casita));
    return latestPantallaReports(snapshot?.reports || []).filter(report => report.numero_casita !== null && visibleCasitas.has(report.numero_casita));
  }, [snapshot, consolidatedReports]);
  const codeEditorDuplicate = useMemo(() => {
    const cleaned = limpiarCodigoPantalla(codeDraft);
    if (!codeEditor || !cleaned) return null;
    return trackedScreens.find(item =>
      codigosEquivalentes(item.codigo, cleaned)
      && !(item.ubicacion === codeEditor.currentLocation && (codeEditor.currentRoom ? item.habitacion === codeEditor.currentRoom : true))
    ) ?? null;
  }, [codeEditor, codeDraft, trackedScreens]);
  return <div className="otros-screen">
    <div ref={otrosRef} hidden={path !== "/otros"}>
      <p className="pantalla-eyebrow">HERRAMIENTAS</p><h1>Otros</h1>
      <button type="button" className="pantalla-feature" onClick={() => navigate(REPORTE_REVISIONES)}><span className="pantalla-feature-icon"><FileSpreadsheet size={27} aria-hidden /></span><span><strong>Reporte de revisiones</strong><small>Archivo CSV por rango de fechas</small></span><ArrowRight size={21} aria-hidden /></button>
      <button type="button" className="pantalla-feature" onClick={() => navigate("/horarios")}><span className="pantalla-feature-icon"><CalendarDays size={27} aria-hidden /></span><span><strong>Horario laboral</strong><small>Turnos, vacaciones, horas extras y feriados</small></span><ArrowRight size={21} aria-hidden /></button>
      <button type="button" className="pantalla-feature" onClick={() => navigate("/reporte-pantallas")}><span className="pantalla-feature-icon"><Monitor size={27} aria-hidden /></span><span><strong>Reporte de pantallas</strong><small>Revisiones, movimientos e inventario</small></span><ArrowRight size={21} aria-hidden /></button>
      <EscanearMenuFeature onOpen={() => navigate("/escanear-menu")} />
      <AgregarEventoFeature onOpen={() => navigate("/agregar-evento")} />
      {editaImagen && <EditarImagenFeature onOpen={() => navigate("/editar-imagen")} />}
      {esAdmin && <AdminUsuariosFeature onOpen={() => navigate("/admin-usuarios")} />}
      {esAdmin && <LoginLogsFeature onOpen={() => navigate("/historial-accesos")} />}
      {esSuperAdmin && <EliminarRevisionesFeature onOpen={() => navigate("/eliminar-revisiones")} />}
    </div>
    <div hidden={path !== "/reporte-pantallas"}>
      <button type="button" className="pantalla-back" onClick={backToOtros}><ArrowLeft size={18} aria-hidden />Otros</button>
      <div className="pantalla-toolbar"><h1>Reporte de pantallas</h1><button type="button" aria-label="Actualizar pantallas" disabled={loading || !online} onClick={() => void refresh()}><RefreshCw size={20} aria-hidden /></button></div>
      <p>Reporte estado de Pantallas, movimientos y inventario</p>
      <button type="button" className="pantalla-primary" onClick={() => openPantallaForm(tab === "historial" && type === "movimiento" ? "movimiento" : "reporte", tab === "historial" && type === "reporte" && reportSearch.length <= 2 && Number(reportSearch) >= 1 && Number(reportSearch) <= 50 ? String(Number(reportSearch)) : "")}><Plus size={20} aria-hidden /> Nuevo registro</button>
      <p role="status" className="pantalla-status">{loading ? "Actualizando…" : !online ? "Sin conexión · Últimos datos guardados" : cached || error ? "Últimos datos guardados" : snapshot ? "Datos actualizados" : "Sin datos disponibles"}{snapshot && ` · ${fechaHora(snapshot.updatedAt)}`}</p>
      {message && <p role="status" className="pantalla-notice">{message}</p>}{error && <p role="alert" className="pantalla-error">{error}</p>}
      <div className="pantalla-tabs" aria-label="Vista de pantallas"><SegmentIndicator activeIndex={tabIndex} />{["historial", "inventario"].map(t => <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}>{t === "historial" ? "Historial" : "Inventario"}</button>)}</div>
      <div key={tab} className="slide-enter" data-direction={tabDirection}>{tab === "historial" ? <>
        <div className="pantalla-type" role="group" aria-labelledby="pantalla-type-label"><span id="pantalla-type-label">Vista</span><div className="pantalla-type-options">{([["reporte", "Reportes", ClipboardCheck], ["movimiento", "Movimientos", ArrowLeftRight]] as const).map(([value, label, Icon]) => <button key={value} type="button" aria-pressed={type === value} onClick={() => setType(value)}><Icon size={18} aria-hidden />{label}</button>)}</div></div>
        {type === "reporte" ? <>
          <div className="pantalla-search">
            <Search size={18} className="pantalla-search-icon" aria-hidden />
            <input name="buscar-reportes" type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off" maxLength={CODIGO_PANTALLA_MAX} aria-label="Buscar por número de casita o código de pantalla" placeholder="Buscar casita (1–50) o código…" value={reportSearch} onChange={e => setReportSearch(limpiarCodigoPantalla(e.target.value))} />
            {reportSearch && <button type="button" className="pantalla-search-clear" aria-label="Limpiar búsqueda" onClick={() => setReportSearch("")}><X size={18} aria-hidden /></button>}
          </div>
          <div className="pantalla-chips pantalla-chips-two" role="group" aria-label="Filtrar reportes">
            <button type="button" aria-pressed={!onlyWithoutCode} onClick={() => setOnlyWithoutCode(false)}>Todas ({allConsolidatedReports.length})</button>
            <button type="button" aria-pressed={onlyWithoutCode} onClick={() => setOnlyWithoutCode(true)}>Sin código ({sinCodigoCasitasCount})</button>
          </div>
          {reportTrackedMatches.map(track => (
            <article className="pantalla-track-card" key={`report-track-${track.codigo}`}>
              <div className="pantalla-card-head">
                <div className="pantalla-card-title">
                  <span className="pantalla-badge" data-kind="codigo"><Hash size={12} aria-hidden />{track.codigo}</span>
                  <strong>{ubicacionLabel(track.ubicacion)}{track.habitacion ? ` · ${track.habitacion}` : ""}</strong>
                </div>
                <button type="button" className="pantalla-card-update" onClick={() => traceCodeInMovements(track.codigo)}>Historial ({track.eventos})</button>
              </div>
              <p className="pantalla-status">
                <MapPin size={12} className="pantalla-inline-icon" aria-hidden />
                {track.pendienteFoto ? "Pendiente foto nueva" : track.estado ? ESTADO_PANTALLA_LABELS[track.estado as PantallaEstado] || track.estado : "Ubicación actual"}
                {` · ${pantallaTime(track.fecha_hora)}`}
              </p>
            </article>
          ))}
          <div className="pantalla-toolbar pantalla-export-bar">
            <span>{loading && !snapshot ? "Cargando reportes…" : `${consolidatedReports.length} ${consolidatedReports.length === 1 ? "casita" : "casitas"}`}</span>
            <div className="pantalla-export-actions">
              <button type="button" disabled={!pdfCandidates.length} onClick={() => setExportSheet({ reports: pdfCandidates, format: "pdf" })}><FileDown size={18} aria-hidden /> PDF</button>
              <button type="button" disabled={!pdfCandidates.length} onClick={() => setExportSheet({ reports: pdfCandidates, format: "sheets" })}><FileSpreadsheet size={18} aria-hidden /> Sheets</button>
            </div>
          </div>
          {loading && !snapshot && <div className="pantalla-skeleton" aria-label="Cargando registros" />}
          {!loading && !consolidatedReports.length && <div className="pantalla-card">
            <h3>{snapshot ? (onlyWithoutCode && !reportSearch ? "Todas las pantallas ya tienen código" : "No hay reportes para esta búsqueda") : "Todavía no hay datos disponibles"}</h3>
            <p>{snapshot ? (onlyWithoutCode && !reportSearch ? "No quedan pantallas registradas sin código." : "Prueba otro número de casita o código de pantalla.") : "Conéctate y pulsa actualizar para cargar el historial."}</p>
            {snapshot && (reportSearch || onlyWithoutCode) && <button type="button" className="pantalla-clear-filters" onClick={() => { setReportSearch(""); setOnlyWithoutCode(false); }}>Limpiar filtros</button>}
          </div>}
          {consolidatedReports.map(row => {
            const totalRooms = habitaciones(String(row.numero_casita)).length;
            return <article className="pantalla-card" key={row.numero_casita}>
              <div className="pantalla-card-head">
                <div className="pantalla-card-title">
                  <strong>Casita {row.numero_casita}</strong>
                  {totalRooms > 0 && <span className="pantalla-badge">{row.fotos.length}/{totalRooms} {totalRooms === 1 ? "pantalla" : "pantallas"}</span>}
                </div>
                <button type="button" className="pantalla-card-update" onClick={() => openPantallaForm("reporte", String(row.numero_casita))} aria-label={`Actualizar pantallas de Casita ${row.numero_casita}`}>
                  <Camera size={16} aria-hidden /> Actualizar
                </button>
              </div>
              <p className="pantalla-status">Último cambio: {pantallaTime(row.fecha_hora)} · {row.nombre_usuario}</p>
              <PantallaPhotoGallery
                photos={row.fotos}
                notices={row.avisos}
                casita={row.numero_casita}
                reportId={row.id}
                active={active && path === "/reporte-pantallas"}
                showDates={row.tieneFotosDeVariosReportes}
                onEditCode={photo => openCodeEditor({
                  reporteId: photo.reporte_id ?? row.id,
                  title: `Casita ${row.numero_casita} · ${photo.ubicacion}`,
                  subtitle: photo.codigo ? `Activo actual: #${photo.codigo}` : "Esta pantalla aún no tiene código",
                  ubicacion: photo.ubicacion,
                  currentLocation: String(row.numero_casita),
                  currentRoom: photo.ubicacion,
                  currentCode: photo.codigo || "",
                  previewUrl: photo.url,
                })}
              />
              {row.notas && <p className="pantalla-notes">{row.notas}</p>}
            </article>;
          })}
        </> : <>
          <div className="pantalla-chips pantalla-chips-two" role="group" aria-label="Modo de búsqueda en movimientos">
            <button type="button" aria-pressed={movementSearchMode === "codigo"} onClick={() => { setMovementSearchMode("codigo"); setMovementSearch(prev => limpiarCodigoPantalla(prev)); }}><Hash size={15} aria-hidden /> Código / Casita</button>
            <button type="button" aria-pressed={movementSearchMode === "nota"} onClick={() => setMovementSearchMode("nota")}><Search size={15} aria-hidden /> Nota / Texto</button>
          </div>
          <div className="pantalla-search">
            {movementSearchMode === "codigo"
              ? <Hash size={18} className="pantalla-search-icon" aria-hidden />
              : <Search size={18} className="pantalla-search-icon" aria-hidden />}
            {movementSearchMode === "codigo" ? (
              <input key="mov-search-codigo" name="buscar-movimientos-codigo" type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off" maxLength={CODIGO_PANTALLA_MAX} aria-label="Buscar por código de pantalla o número de casita" placeholder="Buscar código de pantalla o casita…" value={movementSearch} onChange={e => setMovementSearch(limpiarCodigoPantalla(e.target.value))} />
            ) : (
              <input key="mov-search-nota" name="buscar-movimientos" type="search" inputMode="search" aria-label="Buscar por nota, casita o código" placeholder="Buscar por nota, casita o código…" value={movementSearch} onChange={e => setMovementSearch(e.target.value)} />
            )}
            {movementSearch && <button type="button" className="pantalla-search-clear" aria-label="Limpiar búsqueda" onClick={() => setMovementSearch("")}><X size={18} aria-hidden /></button>}
          </div>
          <div className="pantalla-chips" role="group" aria-label="Tipo de movimiento">
            {([["todos", "Todos"], ["movimiento", "Traslados"], ["reporte", "Reportes"]] as const).map(([value, label]) => (
              <button key={value} type="button" aria-pressed={movementCategory === value} onClick={() => setMovementCategory(value)}>{label}</button>
            ))}
          </div>
          {movementTrackedMatches.map(track => (
            <article className="pantalla-track-card" key={`mov-track-${track.codigo}`}>
              <div className="pantalla-card-head">
                <div className="pantalla-card-title">
                  <span className="pantalla-badge" data-kind="codigo"><Hash size={12} aria-hidden />{track.codigo}</span>
                  <strong>Ubicación actual: {ubicacionLabel(track.ubicacion)}{track.habitacion ? ` · ${track.habitacion}` : ""}</strong>
                </div>
                <span className="pantalla-status">{track.eventos} {track.eventos === 1 ? "registro" : "registros"}</span>
              </div>
              <p className="pantalla-status">
                <MapPin size={12} className="pantalla-inline-icon" aria-hidden />
                {track.pendienteFoto ? "Pendiente foto nueva" : track.estado ? ESTADO_PANTALLA_LABELS[track.estado as PantallaEstado] || track.estado : "Registrada"}
                {track.puntos != null && track.estado !== "en buen estado" && track.estado !== "no hay pantalla" ? ` · ${track.puntos} ${track.puntos === 1 ? "punto" : "puntos"}` : ""}
                {` · ${pantallaTime(track.fecha_hora)} · ${track.nombre_usuario}`}
              </p>
            </article>
          ))}
          <div className="pantalla-toolbar"><span>{loading && !snapshot ? "Cargando movimientos…" : `${filteredActivity.length} ${filteredActivity.length === 1 ? "movimiento" : "movimientos"}`}</span></div>
          {loading && !snapshot && <div className="pantalla-skeleton" aria-label="Cargando movimientos" />}
          {!loading && !filteredActivity.length && <div className="pantalla-card">
            <h3>{snapshot ? "No hay movimientos para esta búsqueda" : "Todavía no hay datos disponibles"}</h3>
            <p>{snapshot ? "Prueba con otro código de pantalla, casita o palabra de las notas." : "Conéctate y pulsa actualizar para cargar el historial."}</p>
            {snapshot && (movementSearch || movementCategory !== "todos") && <button type="button" className="pantalla-clear-filters" onClick={() => { setMovementSearch(""); setMovementCategory("todos"); }}>Limpiar filtros</button>}
          </div>}
          {filteredActivity.map(item => <article className="pantalla-card" key={item.report.id}>
            <div className="pantalla-card-head">
              <div className="pantalla-card-title">
                <span className="pantalla-badge" data-kind={item.kind}>{item.etiqueta}</span>
                <strong>{item.titulo}</strong>
                {item.codigos.map(code => (
                  <button key={code} type="button" className="pantalla-code-chip" onClick={() => traceCodeInMovements(code)} aria-label={`Rastrear código ${code}`}>
                    <Hash size={12} aria-hidden />{code}
                  </button>
                ))}
              </div>
              <span className="pantalla-status">#{item.report.id}</span>
            </div>
            <p className="pantalla-status">{pantallaTime(item.report.fecha_hora)} · {item.report.nombre_usuario}</p>
            <p className="pantalla-activity-summary">{item.resumen}</p>
            {item.detalle && <p className="pantalla-activity-detail">{item.detalle}</p>}
            {item.report.notas && <p className="pantalla-notes">{item.report.notas}</p>}
            {item.kind !== "movimiento" && item.report.fotos?.length > 0 && (
              <div className="pantalla-activity-actions">
                <PantallaPhotoGallery compact photos={item.report.fotos} casita={item.report.numero_casita} reportId={item.report.id} active={active && path === "/reporte-pantallas"} />
              </div>
            )}
          </article>)}
        </>}
      </> : <>{snapshot ? <>
        <label>Ubicación<select name="ubicacion-inventario" aria-label="Ubicación" value={location} onChange={e => setLocation(e.target.value)}><option value="">Todas las ubicaciones</option>{UBICACIONES.map(v => <option key={v} value={v}>{ubicacionLabel(v)}</option>)}</select></label>
        <p className="pantalla-status">{snapshot.reports.length ? "Calculado desde reportes y movimientos en orden de fecha." : "Inventario guardado; todavía no hay historial."}</p><div className="pantalla-inventory">{UBICACIONES.filter(v => !location || v === location).map(v => { const rooms = inventory.filter(item => item.ubicacion === v); const total = rooms.reduce((sum, r) => sum + r.cantidad, 0); return <article className="pantalla-card" key={v}><div className="pantalla-toolbar"><h3>{ubicacionLabel(v)}</h3><strong>{total === 0 && rooms.length && rooms.every(r => r.sinPantalla) ? "No tiene" : total}</strong></div>{rooms.map(r => { const roomCodes = codigosEnUbicacion(snapshot.reports, v, r.habitacion || undefined); return <div className="pantalla-stock-row" key={r.habitacion}><span>{r.habitacion || "General"}{roomCodes.length > 0 && <small className="pantalla-stock-codes">{roomCodes.map(c => `#${c}`).join(" · ")}</small>}</span><strong>{r.cantidad === 0 && r.sinPantalla ? "No tiene" : r.cantidad}</strong></div>; })}</article>; })}</div></> : <p>Carga los datos para consultar el inventario.</p>}</>}</div>
    </div>
    {formVisited && <div hidden={path !== "/reporte-pantallas/nuevo"}><PantallaForm key={formKey} active={active && path === "/reporte-pantallas/nuevo"} session={session} existingReports={snapshot?.reports ?? []} draftRequest={formRequest} onClose={() => navigate("/reporte-pantallas")} onSaved={text => { keepMessageRef.current = true; setMessage(text); setFormRequest(null); setFormKey(k => k + 1); navigate("/reporte-pantallas"); void refresh(true); }} /></div>}
    {exportSheet && active && path === "/reporte-pantallas" && <PantallaPdfSheet reports={exportSheet.reports} initialFormat={exportSheet.format} onClose={() => setExportSheet(null)} />}
    <BottomSheet
      open={Boolean(codeEditor && active && path === "/reporte-pantallas")}
      onClose={closeCodeEditor}
      title={codeEditor?.currentCode ? "Código de la pantalla" : "Asignar código a la pantalla"}
    >
      {codeEditor && <form className="pantalla-code-sheet" onSubmit={e => { e.preventDefault(); void saveEditedCode(); }}>
        <div className="pantalla-classification-context">
          {codeEditor.previewUrl && (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img src={codeEditor.previewUrl} alt="" />
          )}
          <div>
            <strong>{codeEditor.title}</strong>
            <span>{codeEditor.subtitle}</span>
          </div>
        </div>
        <label>
          Código numérico
          <input
            name="asignar-codigo"
            aria-label="Código numérico de la pantalla"
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            maxLength={CODIGO_PANTALLA_MAX}
            placeholder="Ej. 045"
            value={codeDraft}
            disabled={codeSaving}
            onChange={e => { setCodeDraft(limpiarCodigoPantalla(e.target.value)); setCodeError(""); }}
          />
        </label>
        <p className="pantalla-status">Solo números. Te permite rastrear cada traslado y reporte de esta pantalla.</p>
        {codeEditorDuplicate && (
          <p className="pantalla-warning" role="status">
            Aviso: el código #{limpiarCodigoPantalla(codeDraft)} figura actualmente en {ubicacionLabel(codeEditorDuplicate.ubicacion)}{codeEditorDuplicate.habitacion ? ` · ${codeEditorDuplicate.habitacion}` : ""}.
          </p>
        )}
        {!online && <p className="pantalla-status" role="status">Sin conexión. Conéctate para guardar el código.</p>}
        {codeError && <p className="pantalla-error" role="alert">{codeError}</p>}
        <div className="pantalla-code-sheet-actions">
          <button type="submit" className="pantalla-primary" disabled={codeSaving || !online}>
            {codeSaving ? "Guardando…" : "Guardar código"}
          </button>
          {codeEditor.currentCode && (
            <button type="button" className="pantalla-clear-filters" disabled={codeSaving} onClick={() => traceCodeInMovements(codeEditor.currentCode)}>
              <Search size={17} aria-hidden /> Ver historial de #{codeEditor.currentCode}
            </button>
          )}
        </div>
      </form>}
    </BottomSheet>
    {horariosVisited && <div hidden={path !== "/horarios"}><HorariosScreen key={session.id} visible={active && path === "/horarios"} session={session} onBack={backToOtros} /></div>}
    {scanVisited && <div hidden={path !== "/escanear-menu"}><EscanearMenuScreen key={session.id} onBack={backToOtros} /></div>}
    {agregarEventoVisited && <div hidden={path !== "/agregar-evento"}><AgregarEventoScreen key={session.id} visible={active && path === "/agregar-evento"} onBack={backToOtros} onOpenEventos={onOpenEventos} /></div>}
    {editaImagen && imageVisited && <div hidden={path !== "/editar-imagen"}><EditarImagenScreen key={session.id} onBack={backToOtros} /></div>}
    {esAdmin && loginLogsVisited && <div hidden={path !== "/historial-accesos"}><LoginLogsScreen key={session.id} visible={active && path === "/historial-accesos"} ownerId={session.id} onBack={backToOtros} /></div>}
    {esSuperAdmin && deleteVisited && <div hidden={path !== "/eliminar-revisiones"}><EliminarRevisionesScreen key={session.id} visible={active && path === "/eliminar-revisiones"} onBack={backToOtros} /></div>}
    {!editaImagen && path === "/editar-imagen" && <section><button type="button" className="pantalla-back" onClick={backToOtros}><ArrowLeft size={18} aria-hidden />Otros</button><p role="alert">No tienes acceso a esta opción.</p></section>}
    {!esAdmin && path === "/historial-accesos" && <section><button type="button" className="pantalla-back" onClick={backToOtros}><ArrowLeft size={18} aria-hidden />Otros</button><p role="alert">Solo los administradores pueden acceder a esta opción.</p></section>}
    {!esAdmin && path.startsWith("/admin-usuarios") && <section><button type="button" className="pantalla-back" onClick={backToOtros}><ArrowLeft size={18} aria-hidden />Otros</button><p role="alert">Solo los administradores pueden acceder a esta opción.</p></section>}
    {!esSuperAdmin && path === "/eliminar-revisiones" && <section><button type="button" className="pantalla-back" onClick={backToOtros}><ArrowLeft size={18} aria-hidden />Otros</button><p role="alert">Solo los usuarios SuperAdmin pueden acceder a esta opción.</p></section>}
    {reportesVisited && <div hidden={!path.startsWith("/reportes")}><ReportesScreen key={session.id} visible={active && path.startsWith("/reportes")} usuarioId={session.id} onBack={backToOtros} /></div>}
    {esAdmin && adminVisited && <div hidden={!path.startsWith("/admin-usuarios")}><AdminUsuariosScreen visible={active && path.startsWith("/admin-usuarios")} path={path} navigate={navigate} session={session} /></div>}
  </div>;
}
