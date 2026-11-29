"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowLeftRight, ArrowRight, CalendarDays, ClipboardCheck, Monitor, Plus, RefreshCw, FileDown, FileSpreadsheet } from "lucide-react";
import { fetchPantallas } from "@/app/actions/pantallas";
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
import { PantallaPdfSheet } from "@/components/screens/pantalla-pdf-sheet";
import { SegmentIndicator } from "@/components/ui/segment-indicator";
import { useSlideDirection } from "@/hooks/use-slide-direction";
import { idbGet, idbPut, IDB_STORES } from "@/lib/idb/database";
import { UBICACIONES, inventarioPantallas, latestPantallaReports, movimientoLabel, pantallaTime, ubicacionLabel, type PantallaReport, type PantallaSnapshot } from "@/lib/pantallas";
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

export function OtrosScreen({ active, session, onOpenEventos }: { active: boolean; session: UsuarioShell; onOpenEventos?: () => void }) {
  const [path, setPath] = useState("/otros");
  const [snapshot, setSnapshot] = useState<PantallaSnapshot | null>(null);
  const [loading, setLoading] = useState(false); const fetching = useRef(false);
  const [error, setError] = useState(""); const [message, setMessage] = useState("");
  const [cached, setCached] = useState(true); const [tab, setTab] = useState("historial");
  const [location, setLocation] = useState(""); const [type, setType] = useState("reporte");
  const [formVisited, setFormVisited] = useState(false); const [formKey, setFormKey] = useState(0);
  const [pdfReports, setPdfReports] = useState<PantallaReport[] | null>(null);
  const [adminVisited, setAdminVisited] = useState(false);
  const [horariosVisited, setHorariosVisited] = useState(false);
  const [reportesVisited, setReportesVisited] = useState(false);
  const [loginLogsVisited, setLoginLogsVisited] = useState(false);
  const [deleteVisited, setDeleteVisited] = useState(false);
  const [scanVisited, setScanVisited] = useState(false);
  const [agregarEventoVisited, setAgregarEventoVisited] = useState(false);
  const [imageVisited, setImageVisited] = useState(false);
  if (pdfReports && (!active || path !== "/reporte-pantallas")) setPdfReports(null);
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
      if (next !== "/reporte-pantallas") setPdfReports(null);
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
  const reports = useMemo(() => (snapshot?.reports || []).filter(r => (!type || (r.tipo || "reporte") === type) && (!location || String(r.numero_casita) === location || r.origen_ubicacion === location || r.destino_ubicacion === location)), [snapshot, type, location]);
  const inventory = useMemo(() => snapshot ? inventarioPantallas(snapshot.stock, snapshot.reports) : [], [snapshot]);
  const pdfCandidates = useMemo(() => {
    const visibleIds = new Set(reports.map(report => report.id));
    return latestPantallaReports(snapshot?.reports || []).filter(report => visibleIds.has(report.id));
  }, [snapshot, reports]);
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
      <button type="button" className="pantalla-primary" onClick={() => navigate("/reporte-pantallas/nuevo")}><Plus size={20} aria-hidden /> Nuevo registro</button>
      <p role="status" className="pantalla-status">{loading ? "Actualizando…" : !online ? "Sin conexión · Últimos datos guardados" : cached || error ? "Últimos datos guardados" : snapshot ? "Datos actualizados" : "Sin datos disponibles"}{snapshot && ` · ${fechaHora(snapshot.updatedAt)}`}</p>
      {message && <p role="status" className="pantalla-notice">{message}</p>}{error && <p role="alert" className="pantalla-error">{error}</p>}
      <div className="pantalla-tabs" aria-label="Vista de pantallas"><SegmentIndicator activeIndex={tabIndex} />{["historial", "inventario"].map(t => <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}>{t === "historial" ? "Historial" : "Inventario"}</button>)}</div>
      <label>Ubicación<select name="ubicacion" aria-label="Ubicación" value={location} onChange={e => setLocation(e.target.value)}><option value="">Todas las ubicaciones</option>{UBICACIONES.map(v => <option key={v} value={v}>{ubicacionLabel(v)}</option>)}</select></label>
      <div key={tab} className="slide-enter" data-direction={tabDirection}>{tab === "historial" ? <>
        <div className="pantalla-type" role="group" aria-labelledby="pantalla-type-label"><span id="pantalla-type-label">Tipo</span><div className="pantalla-type-options">{([["reporte", "Reportes", ClipboardCheck], ["movimiento", "Movimientos", ArrowLeftRight]] as const).map(([value, label, Icon]) => <button key={value} type="button" aria-pressed={type === value} onClick={() => setType(value)}><Icon size={18} aria-hidden />{label}</button>)}</div></div>
        <div className="pantalla-toolbar"><span>{loading && !snapshot ? "Cargando registros…" : `${reports.length} ${reports.length === 1 ? "registro" : "registros"}`}</span><button type="button" disabled={!pdfCandidates.length} onClick={() => setPdfReports(pdfCandidates)}><FileDown size={18} aria-hidden /> Crear PDF</button></div>
        {loading && !snapshot && <div className="pantalla-skeleton" aria-label="Cargando registros" />}
        {!loading && !reports.length && <div className="pantalla-card"><h3>{snapshot ? "No hay registros para esta búsqueda" : "Todavía no hay datos disponibles"}</h3><p>{snapshot ? "Prueba otra ubicación o crea el primer reporte." : "Conéctate y pulsa actualizar para cargar el historial."}</p></div>}
        {reports.map(row => <article className="pantalla-card" key={row.id}><div className="pantalla-toolbar"><strong>{row.tipo === "movimiento" ? "Movimiento" : `Casita ${row.numero_casita}`}</strong><span className="pantalla-status">#{row.id}</span></div><p className="pantalla-status">{pantallaTime(row.fecha_hora)} · {row.nombre_usuario}</p>
          {row.tipo === "movimiento" ? <p>{movimientoLabel(row)}</p> : <PantallaPhotoGallery photos={row.fotos || []} casita={row.numero_casita} reportId={row.id} active={active && path === "/reporte-pantallas"} />}
          {row.notas && <p className="pantalla-notes">{row.notas}</p>}
        </article>)}
      </> : <>{snapshot ? <><p className="pantalla-status">{snapshot.reports.length ? "Calculado desde reportes y movimientos en orden de fecha." : "Inventario guardado; todavía no hay historial."}</p><div className="pantalla-inventory">{UBICACIONES.filter(v => !location || v === location).map(v => { const rooms = inventory.filter(item => item.ubicacion === v); const total = rooms.reduce((sum, r) => sum + r.cantidad, 0); return <article className="pantalla-card" key={v}><div className="pantalla-toolbar"><h3>{ubicacionLabel(v)}</h3><strong>{total === 0 && rooms.length && rooms.every(r => r.sinPantalla) ? "No tiene" : total}</strong></div>{rooms.map(r => <div className="pantalla-stock-row" key={r.habitacion}><span>{r.habitacion || "General"}</span><strong>{r.cantidad === 0 && r.sinPantalla ? "No tiene" : r.cantidad}</strong></div>)}</article>; })}</div></> : <p>Carga los datos para consultar el inventario.</p>}</>}</div>
    </div>
    {formVisited && <div hidden={path !== "/reporte-pantallas/nuevo"}><PantallaForm key={formKey} active={active && path === "/reporte-pantallas/nuevo"} session={session} onClose={() => navigate("/reporte-pantallas")} onSaved={text => { keepMessageRef.current = true; setMessage(text); setFormKey(k => k + 1); navigate("/reporte-pantallas"); void refresh(true); }} /></div>}
    {pdfReports && active && path === "/reporte-pantallas" && <PantallaPdfSheet reports={pdfReports} onClose={() => setPdfReports(null)} />}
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
