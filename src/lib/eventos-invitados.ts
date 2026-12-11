import type { EventoInvitadoRow } from "@/types/database";

export const TIPO_INVITADO_OPCIONES = ["Invitado", "Proveedor"] as const;
export type TipoInvitado = (typeof TIPO_INVITADO_OPCIONES)[number];

export type InvitadoEscaneado = {
  key: string;
  nombre_invitado: string;
  id_invitado: string | null;
  placa: string | null;
  tipo: TipoInvitado;
  nota: string | null;
  duda_nombre: boolean;
  duda_id: boolean;
  motivo_duda: string | null;
  reemplazar_id?: string | null;
};

export type InvitadoEscaneadoBase = Omit<InvitadoEscaneado, "key">;

export type EventoResumen = {
  clave: string;
  nombre_evento: string;
  fecha_evento: string;
  total: number;
  asistieron: number;
  invitadosTotal?: number;
  proveedoresTotal?: number;
};

export const EVENTOS_SCAN_MAX_INVITADOS = 500;
export const EVENTO_NOMBRE_MAX = 160;
export const INVITADO_NOMBRE_MAX = 200;
export const INVITADO_ID_MAX = 80;
export const INVITADO_PLACA_MAX = 32;
export const INVITADO_NOTA_MAX = 500;
export const INGRESO_POR_MAX = 100;

export const INGRESO_POR_OPCIONES = ["Puesto 1", "Puesto 2"] as const;
export type IngresoPorOpcion = (typeof INGRESO_POR_OPCIONES)[number];

export function normalizarTipoInvitado(valor: unknown): TipoInvitado | null {
  if (typeof valor !== "string") return null;
  const limpio = valor
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  if (limpio === "invitado") return "Invitado";
  if (limpio === "proveedor") return "Proveedor";
  return null;
}

export function tipoInvitadoEfectivo(valor: unknown): TipoInvitado {
  return normalizarTipoInvitado(valor) ?? "Invitado";
}

export function limpiarNotaInvitado(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const limpio = valor
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, INVITADO_NOTA_MAX)
    .trim();
  return limpio.length > 0 ? limpio : null;
}

export function normalizarIngresoPor(valor: unknown): IngresoPorOpcion | null {
  if (typeof valor !== "string") return null;
  const limpio = valor.replace(/\s+/g, " ").trim().toLowerCase();
  if (limpio === "puesto 1" || limpio === "puesto uno") return "Puesto 1";
  if (limpio === "puesto 2" || limpio === "puesto dos") return "Puesto 2";
  return null;
}

const ZONA_CR = "America/Costa_Rica";

const FECHA_CR = new Intl.DateTimeFormat("en-CA", {
  timeZone: ZONA_CR,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const HORA_CR = new Intl.DateTimeFormat("en-GB", {
  timeZone: ZONA_CR,
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

export function fechaEventoValida(valor: unknown): valor is string {
  if (typeof valor !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const fecha = new Date(`${valor}T12:00:00Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === valor;
}

export function limpiarTexto(valor: unknown, maxLen: number): string {
  if (typeof valor !== "string") return "";
  return valor.replace(/\s+/g, " ").trim().slice(0, maxLen);
}

export function limpiarOpcional(valor: unknown, maxLen: number): string | null {
  const limpio = limpiarTexto(valor, maxLen);
  return limpio.length > 0 ? limpio : null;
}

export function limpiarPlaca(valor: unknown): string | null {
  const limpio = limpiarTexto(valor, INVITADO_PLACA_MAX).toUpperCase();
  return limpio.length > 0 ? limpio : null;
}

export function claveEvento(nombreEvento: string, fechaEvento: string): string {
  return `${fechaEvento}::${nombreEvento}`;
}

export function fechaIngresoActualCR(ahora: Date = new Date()): string {
  return FECHA_CR.format(ahora);
}

export function horaIngresoActualCR(ahora: Date = new Date()): string {
  return HORA_CR.format(ahora);
}

/** Hora de ingreso escrita por el usuario ("HH:MM" o "HH:MM:SS", 24 h) → "HH:MM:SS"; null si no es válida. */
export function normalizarHoraIngreso(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(valor.trim());
  return match ? `${match[1]}:${match[2]}:${match[3] ?? "00"}` : null;
}

/** Hora guardada → valor para un <input type="time"> ("HH:MM"). */
export function horaIngresoParaInput(hora: string | null | undefined): string {
  const match = /^(\d{1,2}):(\d{2})/.exec(hora?.trim() ?? "");
  return match ? `${match[1].padStart(2, "0")}:${match[2]}` : "";
}

export function formatoHoraIngreso(hora: string | null | undefined): string {
  if (!hora) return "";
  const match = /^(\d{1,2}):(\d{2})/.exec(hora.trim());
  if (!match) return hora;
  const h24 = Number(match[1]);
  const mins = match[2];
  if (!Number.isFinite(h24) || h24 < 0 || h24 > 23) return hora;
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 || 12;
  return `${h12}:${mins} ${period}`;
}

export function normalizarBusquedaInvitado(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export type InvitadoBuscable = Pick<
  EventoInvitadoRow,
  "nombre_invitado" | "id_invitado" | "placa"
> & {
  tipo?: TipoInvitado | string | null;
  nota?: string | null;
};

export type PuntajeBusquedaInvitado = {
  /** Columna de mayor prioridad con coincidencia: 0=nombre_invitado, 1=nota, 2=placa, 3=id_invitado, 4=tipo */
  mejorColumna: number;
  /** Columna de menor prioridad necesaria para cubrir todos los términos */
  peorColumna: number;
  /** Suma de columnas de los términos coincidentes */
  sumaColumnas: number;
  /** Calidad de la frase completa en la mejor columna: 0=exacta, 1=prefijo, 2=inicio palabra, 3=contiene, 4=no contigua */
  calidadFrase: number;
  /** Suma de calidades individuales de cada término */
  sumaCalidad: number;
};

const SEPARADOR_BUSQUEDA = /[^\p{L}\p{N}]/u;

function calidadCoincidenciaEnCampo(campo: string, termino: string): number {
  if (!campo || !termino) return -1;
  if (campo === termino) return 0;
  let idx = campo.indexOf(termino);
  if (idx === -1) return -1;
  if (idx === 0) return 1;
  while (idx !== -1) {
    if (SEPARADOR_BUSQUEDA.test(campo[idx - 1])) {
      return 2;
    }
    idx = campo.indexOf(termino, idx + 1);
  }
  return 3;
}

function evaluarBusquedaNormalizada(
  invitado: InvitadoBuscable,
  normalizada: string,
  tokens: readonly string[],
): PuntajeBusquedaInvitado | null {
  if (!tokens.length) {
    return {
      mejorColumna: 0,
      peorColumna: 0,
      sumaColumnas: 0,
      calidadFrase: 0,
      sumaCalidad: 0,
    };
  }

  // Prioridad de columnas: nombre_invitado -> nota -> placa -> id_invitado -> tipo
  const campos = [
    normalizarBusquedaInvitado(invitado.nombre_invitado),
    normalizarBusquedaInvitado(invitado.nota ?? ""),
    normalizarBusquedaInvitado(invitado.placa ?? ""),
    normalizarBusquedaInvitado(invitado.id_invitado ?? ""),
    normalizarBusquedaInvitado(invitado.tipo ?? ""),
  ];

  let mejorColumna = campos.length;
  let peorColumna = 0;
  let sumaColumnas = 0;
  let sumaCalidad = 0;

  for (const token of tokens) {
    let colEncontrada = -1;
    let calidadEncontrada = 3;
    for (let col = 0; col < campos.length; col += 1) {
      const calidad = calidadCoincidenciaEnCampo(campos[col], token);
      if (calidad !== -1) {
        colEncontrada = col;
        calidadEncontrada = calidad;
        break;
      }
    }
    if (colEncontrada === -1) return null;
    if (colEncontrada < mejorColumna) mejorColumna = colEncontrada;
    if (colEncontrada > peorColumna) peorColumna = colEncontrada;
    sumaColumnas += colEncontrada;
    sumaCalidad += calidadEncontrada;
  }

  const calidadFraseEnMejor = calidadCoincidenciaEnCampo(
    campos[mejorColumna],
    normalizada,
  );

  return {
    mejorColumna,
    peorColumna,
    sumaColumnas,
    calidadFrase: calidadFraseEnMejor === -1 ? 4 : calidadFraseEnMejor,
    sumaCalidad,
  };
}

export function puntajeBusquedaInvitado(
  invitado: InvitadoBuscable,
  consulta: string,
): PuntajeBusquedaInvitado | null {
  const normalizada = normalizarBusquedaInvitado(consulta);
  if (!normalizada) {
    return {
      mejorColumna: 0,
      peorColumna: 0,
      sumaColumnas: 0,
      calidadFrase: 0,
      sumaCalidad: 0,
    };
  }
  const tokens = normalizada.split(" ").filter(Boolean);
  return evaluarBusquedaNormalizada(invitado, normalizada, tokens);
}

export function compararPuntajeBusquedaInvitado(
  a: PuntajeBusquedaInvitado,
  b: PuntajeBusquedaInvitado,
): number {
  if (a.mejorColumna !== b.mejorColumna) return a.mejorColumna - b.mejorColumna;
  if (a.peorColumna !== b.peorColumna) return a.peorColumna - b.peorColumna;
  if (a.sumaColumnas !== b.sumaColumnas) return a.sumaColumnas - b.sumaColumnas;
  if (a.calidadFrase !== b.calidadFrase) return a.calidadFrase - b.calidadFrase;
  return a.sumaCalidad - b.sumaCalidad;
}

export function buscarInvitadosPriorizados<T extends InvitadoBuscable>(
  invitados: readonly T[],
  consulta: string,
): T[] {
  const normalizada = normalizarBusquedaInvitado(consulta);
  if (!normalizada) return [...invitados];
  const tokens = normalizada.split(" ").filter(Boolean);
  if (!tokens.length) return [...invitados];

  const coincidencias: Array<{ item: T; puntaje: PuntajeBusquedaInvitado }> = [];
  for (const item of invitados) {
    const objetivo =
      item.tipo === "Invitado" || item.tipo === "Proveedor"
        ? item
        : { ...item, tipo: tipoInvitadoEfectivo(item.tipo) };
    const puntaje = evaluarBusquedaNormalizada(objetivo, normalizada, tokens);
    if (puntaje !== null) {
      coincidencias.push({ item, puntaje });
    }
  }

  coincidencias.sort((a, b) => {
    const byScore = compararPuntajeBusquedaInvitado(a.puntaje, b.puntaje);
    if (byScore !== 0) return byScore;
    return a.item.nombre_invitado.localeCompare(b.item.nombre_invitado, "es", {
      sensitivity: "base",
    });
  });

  return coincidencias.map((entry) => entry.item);
}

export function coincideBusquedaInvitado(
  invitado: InvitadoBuscable,
  consulta: string,
): boolean {
  return puntajeBusquedaInvitado(invitado, consulta) !== null;
}

type InvitadoConGrupo = Pick<EventoInvitadoRow, "id" | "nombre_invitado"> & {
  grupo?: string | null;
};

function claveGrupoInvitado(grupo: string | null | undefined): string {
  return grupo ? normalizarBusquedaInvitado(grupo) : "";
}

export function expandirConGrupo<T extends InvitadoConGrupo>(
  coincidencias: readonly T[],
  todos: readonly T[],
): T[] {
  const porGrupo = new Map<string, T[]>();
  for (const item of todos) {
    const clave = claveGrupoInvitado(item.grupo);
    if (!clave) continue;
    const miembros = porGrupo.get(clave);
    if (miembros) {
      miembros.push(item);
    } else {
      porGrupo.set(clave, [item]);
    }
  }
  if (!porGrupo.size) return [...coincidencias];
  for (const [clave, miembros] of porGrupo) {
    porGrupo.set(clave, ordenarInvitados(miembros));
  }

  const vistos = new Set<string>();
  const resultado: T[] = [];
  for (const item of coincidencias) {
    if (vistos.has(item.id)) continue;
    vistos.add(item.id);
    resultado.push(item);
  }
  for (const item of coincidencias) {
    const miembros = porGrupo.get(claveGrupoInvitado(item.grupo));
    if (!miembros) continue;
    for (const miembro of miembros) {
      if (vistos.has(miembro.id)) continue;
      vistos.add(miembro.id);
      resultado.push(miembro);
    }
  }
  return resultado;
}

/**
 * Ids that appear in the search only because they share a group with a direct
 * match (shown as "Sugerencia").
 */
export function idsSugeridosPorGrupo<T extends { id: string }>(
  directos: readonly T[],
  expandidos: readonly T[],
): Set<string> {
  const directosIds = new Set(directos.map((item) => item.id));
  return new Set(
    expandidos.filter((item) => !directosIds.has(item.id)).map((item) => item.id),
  );
}

/**
 * Splits search results into pending / already checked in. People checked in
 * during the current search (`marcadosEnBusqueda`) stay in the pending list, in
 * the same place, so the row does not jump away right after tapping its check.
 */
export function separarResultadosBusqueda<
  T extends { id: string } & Pick<EventoInvitadoRow, "hora_ingreso" | "fecha_ingreso">,
>(coincidencias: readonly T[], marcadosEnBusqueda: ReadonlySet<string>) {
  const pendientes: T[] = [];
  const ingresaron: T[] = [];
  for (const item of coincidencias) {
    if (invitadoAsistio(item) && !marcadosEnBusqueda.has(item.id)) ingresaron.push(item);
    else pendientes.push(item);
  }
  return { pendientes, ingresaron };
}

export function invitadoAsistio(
  invitado: Pick<EventoInvitadoRow, "hora_ingreso" | "fecha_ingreso">,
): boolean {
  return Boolean(invitado.hora_ingreso || invitado.fecha_ingreso);
}

export function ordenarInvitados<T extends Pick<EventoInvitadoRow, "nombre_invitado">>(
  invitados: readonly T[],
): T[] {
  return [...invitados].sort((a, b) =>
    a.nombre_invitado.localeCompare(b.nombre_invitado, "es", { sensitivity: "base" }),
  );
}

type InvitadoConLlegada = Pick<
  EventoInvitadoRow,
  "nombre_invitado" | "fecha_ingreso" | "hora_ingreso"
> & {
  updated_at?: string | null;
};

function fechaIngresoComparable(fecha: string | null | undefined): string {
  const limpia = fecha?.trim() ?? "";
  return /^\d{4}-\d{2}-\d{2}$/.test(limpia) ? limpia : "";
}

function horaIngresoSegundos(hora: string | null | undefined): number {
  if (!hora) return -1;
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?$/.exec(hora.trim());
  if (!match) return -1;
  const horas = Number(match[1]);
  const minutos = Number(match[2]);
  const segundos = match[3] ? Number(match[3]) : 0;
  const fraccion = match[4] ? Number(`0.${match[4]}`) : 0;
  if (
    horas < 0 ||
    horas > 23 ||
    minutos < 0 ||
    minutos > 59 ||
    segundos < 0 ||
    segundos > 59
  ) {
    return -1;
  }
  return horas * 3600 + minutos * 60 + segundos + fraccion;
}

function subMilisegundosIso(iso: string): number {
  const match = /\.(\d+)/.exec(iso);
  if (!match) return 0;
  return Number(match[1].padEnd(9, "0").slice(3, 9));
}

function compararUpdatedAtDesc(
  aIso: string | null | undefined,
  bIso: string | null | undefined,
): number {
  const aMs = aIso ? Date.parse(aIso) : Number.NaN;
  const bMs = bIso ? Date.parse(bIso) : Number.NaN;
  const aValido = !Number.isNaN(aMs);
  const bValido = !Number.isNaN(bMs);
  if (aValido !== bValido) return bValido ? 1 : -1;
  if (aValido && bValido) {
    if (bMs !== aMs) return bMs - aMs;
    if (aIso && bIso) {
      const diffSubMs = subMilisegundosIso(bIso) - subMilisegundosIso(aIso);
      if (diffSubMs !== 0) return diffSubMs;
    }
  }
  return 0;
}

/**
 * Ordena a los invitados que ya ingresaron por orden de llegada, del más reciente
 * al más antiguo (`fecha_ingreso` + `hora_ingreso`), desempatando por `updated_at`
 * y finalmente por `nombre_invitado`.
 */
export function ordenarIngresadosPorLlegada<T extends InvitadoConLlegada>(
  invitados: readonly T[],
): T[] {
  return [...invitados].sort((a, b) => {
    const fechaA = fechaIngresoComparable(a.fecha_ingreso);
    const fechaB = fechaIngresoComparable(b.fecha_ingreso);
    if (fechaA !== fechaB) {
      return fechaB.localeCompare(fechaA);
    }

    const horaA = horaIngresoSegundos(a.hora_ingreso);
    const horaB = horaIngresoSegundos(b.hora_ingreso);
    if (horaA !== horaB) {
      return horaB - horaA;
    }

    const porUpdated = compararUpdatedAtDesc(a.updated_at, b.updated_at);
    if (porUpdated !== 0) return porUpdated;

    return a.nombre_invitado.localeCompare(b.nombre_invitado, "es", {
      sensitivity: "base",
    });
  });
}

function firmaInvitado(
  item: Pick<InvitadoEscaneadoBase, "nombre_invitado" | "id_invitado">,
): string {
  const nombre = normalizarBusquedaInvitado(item.nombre_invitado);
  const cedula = normalizarBusquedaInvitado(item.id_invitado ?? "");
  return `${nombre}|${cedula}`;
}

/**
 * Combina una nueva página escaneada con las anteriores eliminando únicamente
 * filas repetidas en el traslape exacto entre el final de la página previa
 * y el inicio de la nueva (típico al tomar varias capturas de pantalla).
 */
export function unirPaginasInvitados<
  T extends Pick<InvitadoEscaneadoBase, "nombre_invitado" | "id_invitado">,
>(actuales: readonly T[], nuevos: readonly T[]): { lista: T[]; omitidosPorTraslape: number } {
  if (!actuales.length || !nuevos.length) {
    return { lista: [...actuales, ...nuevos], omitidosPorTraslape: 0 };
  }
  const maxOverlap = Math.min(5, actuales.length, nuevos.length);
  let overlap = 0;
  for (let size = maxOverlap; size >= 1; size -= 1) {
    let matches = true;
    for (let i = 0; i < size; i += 1) {
      if (
        firmaInvitado(actuales[actuales.length - size + i]) !==
        firmaInvitado(nuevos[i])
      ) {
        matches = false;
        break;
      }
    }
    if (matches) {
      overlap = size;
      break;
    }
  }
  const sinTraslape = nuevos.slice(overlap);
  const limiteRestante = Math.max(0, EVENTOS_SCAN_MAX_INVITADOS - actuales.length);
  return {
    lista: [...actuales, ...sinTraslape.slice(0, limiteRestante)],
    omitidosPorTraslape: overlap,
  };
}

export function normalizarInvitadosEscaneados(
  raw: unknown,
  tipoPorDefecto: TipoInvitado = "Invitado",
): InvitadoEscaneadoBase[] {
  const lista =
    raw && typeof raw === "object" && Array.isArray((raw as { invitados?: unknown }).invitados)
      ? (raw as { invitados: unknown[] }).invitados
      : [];

  const salida: InvitadoEscaneadoBase[] = [];
  for (const item of lista) {
    if (salida.length >= EVENTOS_SCAN_MAX_INVITADOS) break;
    if (!item || typeof item !== "object") continue;
    const record = item as {
      nombre_invitado?: unknown;
      id_invitado?: unknown;
      placa?: unknown;
      tipo?: unknown;
      nota?: unknown;
      duda_nombre?: unknown;
      duda_id?: unknown;
      motivo_duda?: unknown;
    };
    const nombre = limpiarTexto(record.nombre_invitado, INVITADO_NOMBRE_MAX);
    if (!nombre) continue;
    const idInvitado = limpiarOpcional(record.id_invitado, INVITADO_ID_MAX);
    const placa = limpiarPlaca(record.placa);
    const tipo = normalizarTipoInvitado(record.tipo) ?? tipoPorDefecto;
    const nota = limpiarNotaInvitado(record.nota);
    const dudaNombre = record.duda_nombre === true;
    const dudaId = Boolean(idInvitado) && record.duda_id === true;
    const motivo = dudaNombre || dudaId ? limpiarOpcional(record.motivo_duda, 100) : null;
    salida.push({
      nombre_invitado: nombre,
      id_invitado: idInvitado,
      placa,
      tipo,
      nota,
      duda_nombre: dudaNombre,
      duda_id: dudaId,
      motivo_duda: motivo,
    });
  }
  return salida;
}

export type MotivoDuplicado = "nombre" | "id" | "nombre_y_id";

export type CandidatoDuplicado = {
  uid: string;
  origen: "nuevo" | "existente";
  key?: string;
  existingId?: string;
  nombre_invitado: string;
  id_invitado: string | null;
  placa: string | null;
  tipo: TipoInvitado;
  nota: string | null;
  yaIngreso?: boolean;
  hora_ingreso?: string | null;
  ingreso_por?: string | null;
};

export type GrupoDuplicado = {
  id: string;
  motivo: MotivoDuplicado;
  tieneExistente: boolean;
  candidatos: CandidatoDuplicado[];
};

export type InvitadoNuevoDuplicadoInput = Pick<
  InvitadoEscaneado,
  "key" | "nombre_invitado" | "id_invitado" | "placa"
> & {
  tipo?: TipoInvitado | null;
  nota?: string | null;
  reemplazar_id?: string | null;
};

function normalizarIdDuplicado(valor: string | null | undefined): string | null {
  if (typeof valor !== "string") return null;
  const alnum = valor
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\s.\-_/]+/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  return alnum.length >= 3 ? alnum : null;
}

export function detectarDuplicadosInvitados(
  nuevos: readonly InvitadoNuevoDuplicadoInput[],
  existentes: readonly EventoInvitadoRow[] = [],
): GrupoDuplicado[] {
  if (!nuevos.length) return [];

  const replacedExistingIds = new Set<string>();
  const existingIdSet = new Set<string>();
  for (const row of existentes) {
    existingIdSet.add(row.id);
  }
  for (const item of nuevos) {
    const rid = typeof item.reemplazar_id === "string" ? item.reemplazar_id.trim() : "";
    if (rid && existingIdSet.has(rid)) {
      replacedExistingIds.add(rid);
    }
  }

  type Nodo = {
    candidato: CandidatoDuplicado;
    normNombre: string;
    normId: string | null;
    reemplazarId: string | null;
  };

  const nodos: Nodo[] = [];

  for (const row of existentes) {
    if (replacedExistingIds.has(row.id)) continue;
    nodos.push({
      candidato: {
        uid: `existente:${row.id}`,
        origen: "existente",
        existingId: row.id,
        nombre_invitado: row.nombre_invitado,
        id_invitado: row.id_invitado,
        placa: row.placa,
        tipo: tipoInvitadoEfectivo(row.tipo),
        nota: row.nota ?? null,
        yaIngreso: invitadoAsistio(row),
        hora_ingreso: row.hora_ingreso,
        ingreso_por: row.ingreso_por,
      },
      normNombre: normalizarBusquedaInvitado(row.nombre_invitado),
      normId: normalizarIdDuplicado(row.id_invitado),
      reemplazarId: null,
    });
  }

  const startNuevos = nodos.length;
  for (const item of nuevos) {
    const nombreLimpio = limpiarTexto(item.nombre_invitado, INVITADO_NOMBRE_MAX);
    const idLimpio = limpiarOpcional(item.id_invitado, INVITADO_ID_MAX);
    const placaLimpia = limpiarPlaca(item.placa);
    const rid = typeof item.reemplazar_id === "string" && item.reemplazar_id.trim()
      ? item.reemplazar_id.trim()
      : null;
    nodos.push({
      candidato: {
        uid: `nuevo:${item.key}`,
        origen: "nuevo",
        key: item.key,
        nombre_invitado: nombreLimpio,
        id_invitado: idLimpio,
        placa: placaLimpia,
        tipo: tipoInvitadoEfectivo(item.tipo),
        nota: limpiarNotaInvitado(item.nota),
      },
      normNombre: normalizarBusquedaInvitado(nombreLimpio),
      normId: normalizarIdDuplicado(idLimpio),
      reemplazarId: rid,
    });
  }

  const total = nodos.length;
  const parent = Array.from({ length: total }, (_, idx) => idx);
  const find = (x: number): number => {
    let cur = x;
    while (parent[cur] !== cur) {
      parent[cur] = parent[parent[cur]];
      cur = parent[cur];
    }
    return cur;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const nameMatches = new Set<number>();
  const idMatches = new Set<number>();

  const porNombre = new Map<string, number[]>();
  const porId = new Map<string, number[]>();
  const porReemplazo = new Map<string, number[]>();

  for (let i = 0; i < total; i += 1) {
    const nodo = nodos[i];
    if (nodo.normNombre) {
      const bucket = porNombre.get(nodo.normNombre);
      if (bucket) bucket.push(i);
      else porNombre.set(nodo.normNombre, [i]);
    }
    if (nodo.normId) {
      const bucket = porId.get(nodo.normId);
      if (bucket) bucket.push(i);
      else porId.set(nodo.normId, [i]);
    }
    if (nodo.reemplazarId) {
      const bucket = porReemplazo.get(nodo.reemplazarId);
      if (bucket) bucket.push(i);
      else porReemplazo.set(nodo.reemplazarId, [i]);
    }
  }

  // Only connect collisions involving at least one `nuevo` node
  const conectarBucket = (indices: number[], marca: Set<number> | null) => {
    if (indices.length < 2) return;
    const firstNuevo = indices.find((idx) => idx >= startNuevos);
    if (firstNuevo === undefined) return;
    for (const idx of indices) {
      if (idx !== firstNuevo) {
        union(firstNuevo, idx);
      }
      if (marca) marca.add(idx);
    }
  };

  for (const indices of porNombre.values()) {
    conectarBucket(indices, nameMatches);
  }
  for (const indices of porId.values()) {
    conectarBucket(indices, idMatches);
  }
  for (const indices of porReemplazo.values()) {
    conectarBucket(indices, null);
  }

  const componentes = new Map<number, number[]>();
  for (let i = 0; i < total; i += 1) {
    const root = find(i);
    const list = componentes.get(root);
    if (list) list.push(i);
    else componentes.set(root, [i]);
  }

  const grupos: GrupoDuplicado[] = [];
  for (const indices of componentes.values()) {
    if (indices.length < 2) continue;
    const tieneNuevo = indices.some((idx) => idx >= startNuevos);
    if (!tieneNuevo) continue;

    // Preserve deterministic order: existentes first (in original order), then nuevos (in original order)
    indices.sort((a, b) => a - b);

    const hasName = indices.some((idx) => nameMatches.has(idx));
    const hasId = indices.some((idx) => idMatches.has(idx));
    const motivo: MotivoDuplicado =
      hasName && hasId ? "nombre_y_id" : hasId ? "id" : "nombre";

    const candidatos = indices.map((idx) => nodos[idx].candidato);
    const tieneExistente = candidatos.some((c) => c.origen === "existente");
    const id = `dup:${candidatos.map((c) => c.uid).sort().join("|")}`;

    grupos.push({
      id,
      motivo,
      tieneExistente,
      candidatos,
    });
  }

  return grupos;
}
