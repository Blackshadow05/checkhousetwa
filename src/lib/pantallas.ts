import { fechaHoraRegistro } from "@/lib/fechas";

export const ESTADOS_PANTALLA = ["en buen estado", "moderada", "grave", "defectuosa", "no hay pantalla"] as const;
export type PantallaEstado = (typeof ESTADOS_PANTALLA)[number];
export const CODIGO_PANTALLA_MAX = 20;
export type PantallaFoto = { url: string; ubicacion: string; estado: string; puntos?: number | null; codigo?: string | null };

export function limpiarCodigoPantalla(value: string | null | undefined): string {
  return (value ?? "").replace(/\D/g, "").slice(0, CODIGO_PANTALLA_MAX);
}

export function normalizarCodigoPantalla(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim();
  return trimmed || null;
}

export function esCodigoPantallaValido(value: string): boolean {
  return /^\d{1,20}$/.test(value);
}

export function codigosEquivalentes(a: string, b: string): boolean {
  if (a === b) return true;
  const sa = a.replace(/^0+/, "") || "0";
  const sb = b.replace(/^0+/, "") || "0";
  return sa === sb;
}
export const ESTADO_PANTALLA_LABELS: Record<PantallaEstado, string> = {
  "en buen estado": "En buen estado",
  moderada: "Estado moderado",
  grave: "Estado grave",
  defectuosa: "Otro daño",
  "no hay pantalla": "No hay pantalla",
};

export function estadoPorPuntos(puntos: number): PantallaEstado {
  return puntos === 0 ? "en buen estado" : puntos <= 8 ? "moderada" : "grave";
}

type FotoConPuntos = Pick<PantallaFoto, "ubicacion" | "estado" | "puntos">;
export function notasDePantallas(fotos: FotoConPuntos[]): string {
  return fotos.filter(f => f.ubicacion && f.estado && f.estado !== "en buen estado" && f.estado !== "no hay pantalla")
    .map(f => {
      const puntos = typeof f.puntos === "number" && f.puntos > 0 ? f.puntos : null;
      if (f.estado === "defectuosa") {
        const label = ESTADO_PANTALLA_LABELS.defectuosa;
        return puntos !== null
          ? `Pantalla ${f.ubicacion} tiene daño (${label}) y ${puntos} ${puntos === 1 ? "punto" : "puntos"}`
          : `Pantalla ${f.ubicacion} tiene daño (${label})`;
      }
      return puntos !== null
        ? `Pantalla ${f.ubicacion} tiene ${puntos} ${puntos === 1 ? "punto" : "puntos"}`
        : `Pantalla ${f.ubicacion} tiene daño (${ESTADO_PANTALLA_LABELS[f.estado as PantallaEstado] || f.estado})`;
    })
    .join(". ");
}

/** Only replace the generated portion; preserve notes the user has written. */
export function actualizarNotasPantallas(notas: string, anteriores: FotoConPuntos[], siguientes: FotoConPuntos[]) {
  const anterior = notasDePantallas(anteriores);
  const siguiente = notasDePantallas(siguientes);
  if (anterior === siguiente) return notas;
  if (!anterior) return [siguiente, notas].filter(Boolean).join("\n");
  if (notas.includes(anterior)) return notas.replace(anterior, siguiente).trim();
  // A manually rewritten summary belongs to the user. Do not duplicate or erase it.
  return notas;
}
export type PantallaReport = {
  id: number; nombre_usuario: string; fecha_hora: string; numero_casita: number | null;
  fotos: PantallaFoto[]; notas: string | null; tipo?: "reporte" | "movimiento";
  origen_ubicacion: string | null; origen_habitacion: string | null;
  destino_ubicacion: string | null; destino_habitacion: string | null;
  codigo_pantalla?: string | null;
};
export type PantallaInput = Omit<PantallaReport, "id" | "nombre_usuario" | "fecha_hora">;
// sinPantalla: the latest report marked "no hay pantalla" for this room, so 0 can be shown as "No tiene".
export type PantallaStock = { ubicacion: string; habitacion: string; cantidad: number; sinPantalla?: boolean };
export type PantallaSnapshot = { reports: PantallaReport[]; stock: PantallaStock[]; updatedAt: string };
export const CASITAS = Array.from({ length: 50 }, (_, i) => String(i + 1));
export const UBICACIONES = ["casa_verde", ...CASITAS];
const SOLO_LIVING = new Set([5, 6, 16, 17, 18, 19, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 49, 50]);
const TRES = new Set([1, 2, 3, 4, 7, 8, 9, 10]);
const LIVING_Y_KING = new Set([15, 20, 21, 22, 23, 24, 25, 38, 39, 40, 43, 46, 47, 48]);
export function habitaciones(ubicacion: string): string[] {
  if (!CASITAS.includes(ubicacion)) return [];
  const numero = Number(ubicacion);
  return SOLO_LIVING.has(numero)
    ? ["Living"]
    : TRES.has(numero)
      ? ["Living", "Cuarto Queen", "Cuarto King"]
      : LIVING_Y_KING.has(numero)
        ? ["Living", "Cuarto King"]
        : ["Living", "Cuarto King"];
}
export function ubicacionLabel(value: string | null) {
  return value === "bodega" ? "Bodega" : value === "casa_verde" ? "Casa Verde" : value ? `Casita ${value}` : "—";
}
export function movimientoLabel(row: PantallaInput) {
  return `${ubicacionLabel(row.origen_ubicacion)}${row.origen_habitacion ? ` · ${row.origen_habitacion}` : ""} → ${ubicacionLabel(row.destino_ubicacion)}${row.destino_habitacion ? ` · ${row.destino_habitacion}` : ""}`;
}
export function validarPantalla(input: PantallaInput): string | null {
  if (!input || !["reporte", "movimiento"].includes(input.tipo ?? "") || !Array.isArray(input.fotos) || (input.notas !== null && (typeof input.notas !== "string" || input.notas.length > 4000))) return "Revisa los datos del formulario.";
  if (input.tipo === "movimiento") {
    if (input.fotos.length) return "Los movimientos no llevan fotos.";
    for (const side of ["origen", "destino"] as const) {
      const location = input[`${side}_ubicacion`] ?? "";
      const room = input[`${side}_habitacion`] ?? "";
      if (!UBICACIONES.includes(location) || (CASITAS.includes(location) ? !habitaciones(location).includes(room) : room !== "")) return `Selecciona una ubicación y habitación válidas de ${side}.`;
    }
    if (input.origen_ubicacion === input.destino_ubicacion && (input.origen_habitacion || "") === (input.destino_habitacion || "")) return "El origen y el destino deben ser diferentes.";
    const moveCode = normalizarCodigoPantalla(input.codigo_pantalla);
    if (moveCode && !esCodigoPantallaValido(moveCode)) return "El código de la pantalla debe contener solo números.";
  } else {
    const rooms = habitaciones(String(input.numero_casita));
    if (!rooms.length || !input.fotos.length || input.fotos.length > rooms.length) return "Elige una casita y agrega al menos una foto, una por habitación.";
    if (new Set(input.fotos.map(f => f?.ubicacion)).size !== input.fotos.length) return "No repitas habitaciones en las fotos.";
    if (input.fotos.some(f => !f || !rooms.includes(f.ubicacion) || !(ESTADOS_PANTALLA as readonly string[]).includes(f.estado) || typeof f.url !== "string")) return "Elige la habitación y el estado de cada foto.";
    if (input.fotos.some(f => f.puntos != null && (!Number.isSafeInteger(f.puntos) || f.puntos < 0 || f.puntos > 999))) return "Revisa la cantidad de puntos de cada pantalla.";
    const seenCodes: string[] = [];
    for (const f of input.fotos) {
      const code = normalizarCodigoPantalla(f.codigo);
      if (!code) continue;
      if (f.estado === "no hay pantalla") return "No asignes código cuando no hay pantalla.";
      if (!esCodigoPantallaValido(code)) return "El código de cada pantalla debe contener solo números.";
      if (seenCodes.some(existing => codigosEquivalentes(existing, code))) return "No repitas el mismo código en dos habitaciones.";
      seenCodes.push(code);
    }
  }
  return null;
}
// Timestamps are stored as Costa Rica wall time; never parse them in the device timezone.
export function pantallaTime(value: string) { return fechaHoraRegistro(value.replace("T", " ").slice(0, 16)); }

export type PantallaFotoActual = PantallaFoto & {
  reporte_id: number;
  fecha_hora: string;
  nombre_usuario: string;
  codigo?: string | null;
};

export type PantallaHabitacionAviso = {
  ubicacion: string;
  tipo: "movida_fuera" | "reemplazada";
  fecha_hora: string;
  nombre_usuario: string;
  detalle: string;
  codigo?: string | null;
};

export type PantallaReporteConsolidado = {
  id: number;
  numero_casita: number;
  fecha_hora: string;
  nombre_usuario: string;
  fotos: PantallaFotoActual[];
  avisos: PantallaHabitacionAviso[];
  notas: string | null;
  tieneFotosDeVariosReportes: boolean;
};

export type PantallaRastreo = {
  codigo: string;
  ubicacion: string;
  habitacion: string;
  estado: string | null;
  puntos: number | null;
  fecha_hora: string;
  nombre_usuario: string;
  reporte_id: number;
  eventos: number;
  pendienteFoto: boolean;
};

export type PantallaActividadTipo = "movimiento" | "reporte_nuevo" | "reporte_actualizado";

export type PantallaActividad = {
  report: PantallaReport;
  kind: PantallaActividadTipo;
  etiqueta: string;
  titulo: string;
  resumen: string;
  detalle: string | null;
  casitas: string[];
  codigos: string[];
  searchText: string;
};

function compareReportsAsc(a: PantallaReport, b: PantallaReport) {
  return a.fecha_hora.replace(" ", "T").localeCompare(b.fecha_hora.replace(" ", "T")) || a.id - b.id;
}

function isMovimiento(row: Pick<PantallaReport, "tipo">) {
  return row.tipo === "movimiento";
}

function normalizarBusqueda(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function extraerNotaManual(report: Pick<PantallaReport, "fotos" | "notas">): string {
  const raw = report.notas?.trim() || "";
  if (!raw) return "";
  const auto = notasDePantallas(report.fotos || []);
  if (auto && raw.includes(auto)) {
    return raw.replace(auto, "").replace(/\n{2,}/g, "\n").trim();
  }
  return raw;
}

function describirEstadoFoto(foto: Pick<PantallaFoto, "estado" | "puntos">): string {
  if (foto.estado === "no hay pantalla") return "Sin pantalla";
  const label = ESTADO_PANTALLA_LABELS[foto.estado as PantallaEstado] || foto.estado;
  if (foto.estado === "en buen estado") return label;
  const puntos = typeof foto.puntos === "number" && foto.puntos > 0 ? foto.puntos : null;
  return puntos !== null ? `${label} (${puntos} ${puntos === 1 ? "pt" : "pts"})` : label;
}

function orderByRooms<T extends { ubicacion: string }>(casita: number, items: Iterable<T>): T[] {
  const list = [...items];
  const rooms = habitaciones(String(casita));
  return list.sort((a, b) => {
    const ia = rooms.indexOf(a.ubicacion);
    const ib = rooms.indexOf(b.ubicacion);
    const rankA = ia === -1 ? rooms.length : ia;
    const rankB = ib === -1 ? rooms.length : ib;
    return rankA - rankB || a.ubicacion.localeCompare(b.ubicacion);
  });
}

type CasitaState = {
  numero_casita: number;
  latestReport: PantallaReport | null;
  lastActivityDate: string;
  lastActivityUser: string;
  lastActivityId: number;
  rooms: Map<string, PantallaFotoActual>;
  notices: Map<string, PantallaHabitacionAviso>;
};

type ReplayResult = {
  states: Map<number, CasitaState>;
  roomCode: Map<string, string>;
  poolCodes: Map<string, Set<string>>;
  byCode: Map<string, PantallaRastreo>;
};

function codeKey(code: string) {
  return code.replace(/^0+/, "") || "0";
}

function replayPantallas(reports: PantallaReport[]): ReplayResult {
  const states = new Map<number, CasitaState>();
  const roomCode = new Map<string, string>();
  const poolCodes = new Map<string, Set<string>>();
  const byCode = new Map<string, PantallaRastreo>();
  const slotKey = (location: string, room: string | null | undefined) => `${location}|${room || ""}`;

  const ensure = (casita: number, row: PantallaReport) => {
    let state = states.get(casita);
    if (!state) {
      state = {
        numero_casita: casita,
        latestReport: null,
        lastActivityDate: row.fecha_hora,
        lastActivityUser: row.nombre_usuario,
        lastActivityId: row.id,
        rooms: new Map(),
        notices: new Map(),
      };
      states.set(casita, state);
    }
    return state;
  };

  const clearCodeFromOtherLocations = (code: string, keepSlot?: string) => {
    for (const [key, value] of roomCode.entries()) {
      if (key !== keepSlot && codigosEquivalentes(value, code)) roomCode.delete(key);
    }
    for (const [loc, set] of poolCodes.entries()) {
      if (slotKey(loc, "") === keepSlot) continue;
      for (const existing of [...set]) {
        if (codigosEquivalentes(existing, code)) set.delete(existing);
      }
    }
  };

  const addCodeToPool = (location: string, code: string) => {
    let set = poolCodes.get(location);
    if (!set) { set = new Set(); poolCodes.set(location, set); }
    for (const existing of [...set]) {
      if (codigosEquivalentes(existing, code)) set.delete(existing);
    }
    set.add(code);
  };

  for (const row of [...reports].sort(compareReportsAsc)) {
    if (isMovimiento(row)) {
      const origLoc = row.origen_ubicacion || "";
      const origRoom = row.origen_habitacion || "";
      const destLoc = row.destino_ubicacion || "";
      const destRoom = row.destino_habitacion || "";
      const origSlot = slotKey(origLoc, origRoom);
      const destSlot = slotKey(destLoc, destRoom);
      const explicitCode = normalizarCodigoPantalla(row.codigo_pantalla);
      const effectiveCode = explicitCode ?? (CASITAS.includes(origLoc) ? roomCode.get(origSlot) ?? null : null);

      if (CASITAS.includes(origLoc) && origRoom) {
        roomCode.delete(origSlot);
        const casita = Number(origLoc);
        const state = ensure(casita, row);
        state.rooms.delete(origRoom);
        state.notices.set(origRoom, {
          ubicacion: origRoom,
          tipo: "movida_fuera",
          fecha_hora: row.fecha_hora,
          nombre_usuario: row.nombre_usuario,
          detalle: `Movida a ${ubicacionLabel(destLoc)}${destRoom ? ` · ${destRoom}` : ""}`,
          codigo: effectiveCode,
        });
        state.lastActivityDate = row.fecha_hora;
        state.lastActivityUser = row.nombre_usuario;
        state.lastActivityId = row.id;
      } else if (origLoc && effectiveCode) {
        const set = poolCodes.get(origLoc);
        if (set) {
          for (const existing of [...set]) {
            if (codigosEquivalentes(existing, effectiveCode)) set.delete(existing);
          }
        }
      }

      if (effectiveCode) {
        clearCodeFromOtherLocations(effectiveCode, destSlot);
      }

      if (CASITAS.includes(destLoc) && destRoom) {
        if (effectiveCode) roomCode.set(destSlot, effectiveCode);
        else roomCode.delete(destSlot);
        const casita = Number(destLoc);
        const state = ensure(casita, row);
        state.rooms.delete(destRoom);
        state.notices.set(destRoom, {
          ubicacion: destRoom,
          tipo: "reemplazada",
          fecha_hora: row.fecha_hora,
          nombre_usuario: row.nombre_usuario,
          detalle: `Llegó desde ${ubicacionLabel(origLoc)}${origRoom ? ` · ${origRoom}` : ""} · Pendiente foto`,
          codigo: effectiveCode,
        });
        state.lastActivityDate = row.fecha_hora;
        state.lastActivityUser = row.nombre_usuario;
        state.lastActivityId = row.id;
      } else if (destLoc && effectiveCode) {
        addCodeToPool(destLoc, effectiveCode);
      }

      if (effectiveCode && destLoc) {
        const key = codeKey(effectiveCode);
        const prev = byCode.get(key);
        byCode.set(key, {
          codigo: effectiveCode,
          ubicacion: destLoc,
          habitacion: destRoom,
          estado: prev?.estado ?? null,
          puntos: prev?.puntos ?? null,
          fecha_hora: row.fecha_hora,
          nombre_usuario: row.nombre_usuario,
          reporte_id: row.id,
          eventos: (prev?.eventos ?? 0) + 1,
          pendienteFoto: CASITAS.includes(destLoc),
        });
      }
      continue;
    }

    if (row.numero_casita === null) continue;
    const state = ensure(row.numero_casita, row);
    state.latestReport = row;
    state.lastActivityDate = row.fecha_hora;
    state.lastActivityUser = row.nombre_usuario;
    state.lastActivityId = row.id;
    for (const foto of row.fotos ?? []) {
      if (!foto?.ubicacion) continue;
      const rSlot = slotKey(String(row.numero_casita), foto.ubicacion);
      let effectiveCode: string | null = null;
      if (foto.estado === "no hay pantalla") {
        roomCode.delete(rSlot);
      } else {
        const explicitCode = normalizarCodigoPantalla(foto.codigo);
        effectiveCode = explicitCode ?? roomCode.get(rSlot) ?? null;
        if (effectiveCode) {
          clearCodeFromOtherLocations(effectiveCode, rSlot);
          roomCode.set(rSlot, effectiveCode);
          const key = codeKey(effectiveCode);
          const prev = byCode.get(key);
          byCode.set(key, {
            codigo: effectiveCode,
            ubicacion: String(row.numero_casita),
            habitacion: foto.ubicacion,
            estado: foto.estado,
            puntos: foto.puntos ?? null,
            fecha_hora: row.fecha_hora,
            nombre_usuario: row.nombre_usuario,
            reporte_id: row.id,
            eventos: (prev?.eventos ?? 0) + 1,
            pendienteFoto: false,
          });
        }
      }
      state.rooms.set(foto.ubicacion, {
        ...foto,
        codigo: effectiveCode,
        reporte_id: row.id,
        fecha_hora: row.fecha_hora,
        nombre_usuario: row.nombre_usuario,
      });
      state.notices.delete(foto.ubicacion);
    }
  }

  return { states, roomCode, poolCodes, byCode };
}

function buildCasitaStates(reports: PantallaReport[]): Map<number, CasitaState> {
  return replayPantallas(reports).states;
}

/** Current live location and status of every tracked screen code. */
export function rastrearPantallasPorCodigo(reports: PantallaReport[]): PantallaRastreo[] {
  return [...replayPantallas(reports).byCode.values()].sort((a, b) =>
    a.codigo.localeCompare(b.codigo, undefined, { numeric: true })
  );
}

/** Returns numeric screen code(s) currently located at the given ubicacion (and optional habitacion). */
export function codigosEnUbicacion(reports: PantallaReport[], ubicacion: string, habitacion?: string): string[] {
  if (!ubicacion) return [];
  const { roomCode, poolCodes } = replayPantallas(reports);
  if (CASITAS.includes(ubicacion)) {
    if (habitacion) {
      const code = roomCode.get(`${ubicacion}|${habitacion}`);
      return code ? [code] : [];
    }
    return habitaciones(ubicacion)
      .map(room => roomCode.get(`${ubicacion}|${room}`))
      .filter((code): code is string => Boolean(code));
  }
  return [...(poolCodes.get(ubicacion) ?? [])].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

export function buscarRastreoPorCodigo(rastreos: PantallaRastreo[], query: string): PantallaRastreo[] {
  const digits = limpiarCodigoPantalla(query);
  const raw = normalizarBusqueda(query);
  if (!digits || !/^(?:(?:codigo|código|pantalla)?\s*#?\s*)?\d+$/.test(raw)) return [];
  const exact = rastreos.filter(item => codigosEquivalentes(item.codigo, digits));
  if (exact.length || digits.length <= 2) return exact;
  return rastreos.filter(item => item.codigo.includes(digits));
}

export function casitaTienePantallasSinCodigo(report: PantallaReporteConsolidado): boolean {
  return report.fotos.some(foto => foto.estado !== "no hay pantalla" && !normalizarCodigoPantalla(foto.codigo));
}

export function filtrarReportesConsolidados(
  reports: PantallaReporteConsolidado[],
  options: { query?: string; soloSinCodigo?: boolean } = {},
): PantallaReporteConsolidado[] {
  const soloSinCodigo = Boolean(options.soloSinCodigo);
  const digits = limpiarCodigoPantalla(options.query);
  const casitaNum = digits && digits.length <= 2 ? Number(digits) : null;
  const hasExactCodeMatch = digits
    ? reports.some(r =>
        r.fotos.some(f => f.codigo && codigosEquivalentes(f.codigo, digits))
        || r.avisos.some(a => a.codigo && codigosEquivalentes(a.codigo, digits))
      )
    : false;

  return reports.filter(report => {
    if (soloSinCodigo && !casitaTienePantallasSinCodigo(report)) return false;
    if (!digits) return true;
    if (casitaNum !== null && report.numero_casita === casitaNum) return true;
    const codes = [
      ...report.fotos.map(f => f.codigo).filter((c): c is string => Boolean(c)),
      ...report.avisos.map(a => a.codigo).filter((c): c is string => Boolean(c)),
    ];
    if (codes.some(code => codigosEquivalentes(code, digits))) return true;
    if (!hasExactCodeMatch && digits.length >= 3 && codes.some(code => code.includes(digits))) return true;
    return false;
  });
}

function toConsolidatedReport(state: CasitaState): PantallaReporteConsolidado {
  const fotos = orderByRooms(state.numero_casita, state.rooms.values());
  const avisos = orderByRooms(state.numero_casita, state.notices.values());
  const latestReport = state.latestReport;
  const reportIds = new Set(fotos.map(f => f.reporte_id));
  const tieneFotosDeVariosReportes = reportIds.size > 1 || (latestReport !== null && fotos.some(f => f.reporte_id !== latestReport.id));

  let notas: string | null = null;
  if (latestReport) {
    if (!tieneFotosDeVariosReportes && fotos.length === (latestReport.fotos?.length ?? 0)) {
      notas = latestReport.notas;
    } else {
      const resumenActual = notasDePantallas(fotos);
      const manualReciente = extraerNotaManual(latestReport);
      notas = [resumenActual, manualReciente].filter(Boolean).join("\n") || null;
    }
  }

  return {
    id: latestReport?.id ?? state.lastActivityId,
    numero_casita: state.numero_casita,
    fecha_hora: state.lastActivityDate,
    nombre_usuario: state.lastActivityUser,
    fotos,
    avisos,
    notas,
    tieneFotosDeVariosReportes,
  };
}

/** Consolidated current state per casita (one card per casita, merging latest valid photo per room). */
export function consolidarReportesPantallas(reports: PantallaReport[]): PantallaReporteConsolidado[] {
  const states = buildCasitaStates(reports);
  const result: PantallaReporteConsolidado[] = [];
  for (const state of states.values()) {
    if (!state.latestReport) continue;
    if (!state.rooms.size && !state.notices.size) continue;
    result.push(toConsolidatedReport(state));
  }
  return result.sort((a, b) => a.numero_casita - b.numero_casita);
}

/** Current room state (photos + movement notices) for a single casita, used in the form. */
export function consolidarCasita(reports: PantallaReport[], casita: number): PantallaReporteConsolidado | null {
  const state = buildCasitaStates(reports).get(casita);
  if (!state || (!state.rooms.size && !state.notices.size)) return null;
  return toConsolidatedReport(state);
}

/** Latest consolidated report per casita (with at least one valid photo), sorted by casita number for PDF export. */
export function latestPantallaReports(reports: PantallaReport[]): PantallaReport[] {
  return consolidarReportesPantallas(reports)
    .filter(item => item.fotos.length > 0)
    .map<PantallaReport>(item => ({
      id: item.id,
      nombre_usuario: item.nombre_usuario,
      fecha_hora: item.fecha_hora,
      numero_casita: item.numero_casita,
      fotos: item.fotos.map(({ url, ubicacion, estado, puntos, codigo }) => ({
        url,
        ubicacion,
        estado,
        ...(puntos != null ? { puntos } : {}),
        ...(codigo ? { codigo } : {}),
      })),
      notas: item.notas,
      tipo: "reporte",
      origen_ubicacion: null,
      origen_habitacion: null,
      destino_ubicacion: null,
      destino_habitacion: null,
    }))
    .sort((a, b) => a.numero_casita! - b.numero_casita!);
}

/** Complete chronological activity feed (movements + report updates) describing exactly what was done. */
export function actividadPantallas(reports: PantallaReport[]): PantallaActividad[] {
  const roomsByCasita = new Map<number, Map<string, PantallaFoto>>();
  const roomCodes = new Map<string, string>();
  const slotKey = (location: string, room: string | null | undefined) => `${location}|${room || ""}`;
  const entries: PantallaActividad[] = [];

  for (const row of [...reports].sort(compareReportsAsc)) {
    if (isMovimiento(row)) {
      const origLoc = row.origen_ubicacion || "";
      const origRoom = row.origen_habitacion || "";
      const destLoc = row.destino_ubicacion || "";
      const destRoom = row.destino_habitacion || "";
      const origSlot = slotKey(origLoc, origRoom);
      const destSlot = slotKey(destLoc, destRoom);
      const explicitCode = normalizarCodigoPantalla(row.codigo_pantalla);
      const effectiveCode = explicitCode ?? (CASITAS.includes(origLoc) ? roomCodes.get(origSlot) ?? null : null);

      const casitas = [...new Set(
        [row.origen_ubicacion, row.destino_ubicacion, row.numero_casita != null ? String(row.numero_casita) : null]
          .filter((value): value is string => Boolean(value && CASITAS.includes(value)))
      )];
      if (CASITAS.includes(origLoc) && origRoom) {
        roomsByCasita.get(Number(origLoc))?.delete(origRoom);
        roomCodes.delete(origSlot);
      }
      if (CASITAS.includes(destLoc) && destRoom) {
        roomsByCasita.get(Number(destLoc))?.delete(destRoom);
        if (effectiveCode) roomCodes.set(destSlot, effectiveCode);
        else roomCodes.delete(destSlot);
      }
      const titulo = `${ubicacionLabel(row.origen_ubicacion)} → ${ubicacionLabel(row.destino_ubicacion)}`;
      const resumen = `Movió pantalla${effectiveCode ? ` #${effectiveCode}` : ""}: ${movimientoLabel(row)}`;
      const etiqueta = "Traslado";
      const codigos = effectiveCode ? [effectiveCode] : [];
      const searchParts = [
        etiqueta,
        titulo,
        resumen,
        row.notas || "",
        row.nombre_usuario,
        `#${row.id}`,
        ...casitas.map(c => `casita ${c}`),
        ...codigos.map(c => `codigo ${c} #${c}`),
      ];
      entries.push({
        report: row,
        kind: "movimiento",
        etiqueta,
        titulo,
        resumen,
        detalle: null,
        casitas,
        codigos,
        searchText: normalizarBusqueda(searchParts.join(" ")),
      });
      continue;
    }

    if (row.numero_casita === null) continue;
    const casita = row.numero_casita;
    const prevRooms = roomsByCasita.get(casita) ?? new Map<string, PantallaFoto>();
    const fotos = orderByRooms(casita, (row.fotos ?? []).filter(f => Boolean(f?.ubicacion)));
    const expectedRooms = habitaciones(String(casita));
    const isInitial = prevRooms.size === 0;
    const codigos: string[] = [];

    const effectiveFotos = fotos.map(foto => {
      const rSlot = slotKey(String(casita), foto.ubicacion);
      if (foto.estado === "no hay pantalla") return { ...foto, codigo: null };
      const code = normalizarCodigoPantalla(foto.codigo) ?? roomCodes.get(rSlot) ?? null;
      if (code && !codigos.some(c => codigosEquivalentes(c, code))) codigos.push(code);
      return { ...foto, codigo: code };
    });

    const formatRoomName = (foto: PantallaFoto) => `${foto.ubicacion}${foto.codigo ? ` [#${foto.codigo}]` : ""}`;

    let kind: PantallaActividadTipo;
    let etiqueta: string;
    let resumen: string;
    let detalle: string | null = null;

    if (isInitial) {
      kind = "reporte_nuevo";
      etiqueta = "Reporte inicial";
      const list = effectiveFotos.map(f => `${formatRoomName(f)} (${describirEstadoFoto(f)})`).join(" · ");
      resumen = effectiveFotos.length === expectedRooms.length && expectedRooms.length > 1
        ? `Reportó todas las pantallas (${effectiveFotos.length}/${expectedRooms.length}): ${list}`
        : `Reportó ${list || "pantallas"}`;
    } else {
      kind = "reporte_actualizado";
      etiqueta = "Actualización";
      const changes = effectiveFotos.map(foto => {
        const prev = prevRooms.get(foto.ubicacion);
        const nextDesc = describirEstadoFoto(foto);
        if (!prev) return `Agregó ${formatRoomName(foto)} (${nextDesc})`;
        const prevDesc = describirEstadoFoto(prev);
        if (prev.estado !== foto.estado || (prev.puntos ?? null) !== (foto.puntos ?? null)) {
          return `Actualizó ${formatRoomName(foto)}: ${prevDesc} → ${nextDesc}`;
        }
        return `Actualizó foto de ${formatRoomName(foto)} (${nextDesc})`;
      });
      resumen = changes.join(" · ") || "Actualizó reporte de pantallas";
      const updatedSet = new Set(effectiveFotos.map(f => f.ubicacion));
      const kept = orderByRooms(
        casita,
        [...prevRooms.keys()].filter(room => !updatedSet.has(room)).map(ubicacion => ({ ubicacion }))
      ).map(item => item.ubicacion);
      if (kept.length > 0) {
        detalle = `Se ${kept.length === 1 ? "mantuvo" : "mantuvieron"} del reporte anterior: ${kept.join(", ")}`;
      }
    }

    const nextRooms = new Map(prevRooms);
    for (const foto of effectiveFotos) {
      nextRooms.set(foto.ubicacion, foto);
      const rSlot = slotKey(String(casita), foto.ubicacion);
      if (foto.estado === "no hay pantalla") roomCodes.delete(rSlot);
      else if (foto.codigo) roomCodes.set(rSlot, foto.codigo);
    }
    roomsByCasita.set(casita, nextRooms);

    const titulo = `Casita ${casita}`;
    const casitas = [String(casita)];
    const searchParts = [
      etiqueta,
      titulo,
      resumen,
      detalle || "",
      row.notas || "",
      row.nombre_usuario,
      `#${row.id}`,
      ...codigos.map(c => `codigo ${c} #${c}`),
    ];
    entries.push({
      report: row,
      kind,
      etiqueta,
      titulo,
      resumen,
      detalle,
      casitas,
      codigos,
      searchText: normalizarBusqueda(searchParts.join(" ")),
    });
  }

  return entries.reverse();
}

function matchesSearchToken(haystack: string, token: string) {
  if (/^\d+$/.test(token)) {
    return new RegExp(`(^|\\D)${token}(\\D|$)`).test(haystack);
  }
  return haystack.includes(token);
}

export function filtrarActividadPantallas(
  items: PantallaActividad[],
  options: { query?: string; category?: "todos" | "movimiento" | "reporte" } = {},
): PantallaActividad[] {
  const category = options.category ?? "todos";
  const q = normalizarBusqueda(options.query || "");
  const casitaQuery = /^(?:casita\s*#?\s*)?(\d{1,2})$/.exec(q);
  const casitaNumber = casitaQuery ? String(Number(casitaQuery[1])) : null;
  const codeOnlyQuery = /^(?:(?:codigo|código|pantalla)?\s*#?\s*)?(\d{1,20})$/.exec(q);
  const codeDigits = codeOnlyQuery ? codeOnlyQuery[1] : null;
  const hasExactCodeMatch = codeDigits
    ? items.some(item => item.codigos.some(c => codigosEquivalentes(c, codeDigits)))
    : false;
  const tokens = q ? q.split(/\s+/).filter(Boolean) : [];

  return items.filter(item => {
    if (category === "movimiento" && item.kind !== "movimiento") return false;
    if (category === "reporte" && item.kind === "movimiento") return false;
    if (!q) return true;
    if (codeDigits) {
      if (q.startsWith("#") && String(item.report.id) === codeDigits) return true;
      if (item.codigos.some(code => codigosEquivalentes(code, codeDigits))) return true;
      if (!hasExactCodeMatch && codeDigits.length >= 3 && item.codigos.some(code => code.includes(codeDigits))) return true;
      if (casitaNumber && item.casitas.includes(casitaNumber)) return true;
      const notes = normalizarBusqueda(item.report.notas || "");
      return Boolean(notes) && matchesSearchToken(notes, codeDigits);
    }
    return tokens.every(token => matchesSearchToken(item.searchText, token));
  });
}

export function inventarioPantallas(stock: PantallaStock[], reports: PantallaReport[]): PantallaStock[] {
  const counts = new Map<string, number>();
  const sinPantalla = new Set<string>();
  const key = (location: string, room: string | null) => `${location}|${room || ""}`;
  if (!reports.length) for (const item of stock) counts.set(key(item.ubicacion, item.habitacion), item.cantidad);
  else for (const row of [...reports].sort((a, b) => a.fecha_hora.replace(" ", "T").localeCompare(b.fecha_hora.replace(" ", "T")) || a.id - b.id)) {
    if (row.tipo === "movimiento") {
      if (row.origen_ubicacion) { const k = key(row.origen_ubicacion, row.origen_habitacion); counts.set(k, Math.max(0, (counts.get(k) ?? 0) - 1)); sinPantalla.delete(k); }
      if (row.destino_ubicacion) { const k = key(row.destino_ubicacion, row.destino_habitacion); counts.set(k, (counts.get(k) ?? 0) + 1); }
    } else for (const foto of row.fotos ?? []) {
      const k = key(String(row.numero_casita), foto.ubicacion);
      counts.set(k, foto.estado === "no hay pantalla" ? 0 : 1);
      if (foto.estado === "no hay pantalla") sinPantalla.add(k); else sinPantalla.delete(k);
    }
  }
  return UBICACIONES.flatMap(ubicacion => (habitaciones(ubicacion).length ? habitaciones(ubicacion) : [""]).map(habitacion => {
    const k = key(ubicacion, habitacion);
    return { ubicacion, habitacion, cantidad: counts.get(k) ?? 0, sinPantalla: sinPantalla.has(k) };
  }));
}
