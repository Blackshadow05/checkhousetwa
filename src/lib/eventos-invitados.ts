import type { EventoInvitadoRow } from "@/types/database";

export type InvitadoEscaneado = {
  key: string;
  nombre_invitado: string;
  id_invitado: string | null;
  placa: string | null;
  duda_nombre: boolean;
  duda_id: boolean;
  motivo_duda: string | null;
};

export type InvitadoEscaneadoBase = Omit<InvitadoEscaneado, "key">;

export type EventoResumen = {
  clave: string;
  nombre_evento: string;
  fecha_evento: string;
  total: number;
  asistieron: number;
};

export const EVENTOS_SCAN_MAX_INVITADOS = 500;
export const EVENTO_NOMBRE_MAX = 160;
export const INVITADO_NOMBRE_MAX = 200;
export const INVITADO_ID_MAX = 80;
export const INVITADO_PLACA_MAX = 32;
export const INGRESO_POR_MAX = 100;

export const INGRESO_POR_OPCIONES = ["Puesto 1", "Puesto 2"] as const;
export type IngresoPorOpcion = (typeof INGRESO_POR_OPCIONES)[number];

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

export function coincideBusquedaInvitado(
  invitado: Pick<EventoInvitadoRow, "nombre_invitado" | "id_invitado" | "placa">,
  consulta: string,
): boolean {
  const normalizada = normalizarBusquedaInvitado(consulta);
  if (!normalizada) return true;
  const tokens = normalizada.split(" ").filter(Boolean);
  if (!tokens.length) return true;
  const base = normalizarBusquedaInvitado(
    [invitado.nombre_invitado, invitado.id_invitado ?? "", invitado.placa ?? ""].join(" "),
  );
  return tokens.every((token) => base.includes(token));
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

export function normalizarInvitadosEscaneados(raw: unknown): InvitadoEscaneadoBase[] {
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
      duda_nombre?: unknown;
      duda_id?: unknown;
      motivo_duda?: unknown;
    };
    const nombre = limpiarTexto(record.nombre_invitado, INVITADO_NOMBRE_MAX);
    if (!nombre) continue;
    const idInvitado = limpiarOpcional(record.id_invitado, INVITADO_ID_MAX);
    const placa = limpiarPlaca(record.placa);
    const dudaNombre = record.duda_nombre === true;
    const dudaId = Boolean(idInvitado) && record.duda_id === true;
    const motivo = dudaNombre || dudaId ? limpiarOpcional(record.motivo_duda, 100) : null;
    salida.push({
      nombre_invitado: nombre,
      id_invitado: idInvitado,
      placa,
      duda_nombre: dudaNombre,
      duda_id: dudaId,
      motivo_duda: motivo,
    });
  }
  return salida;
}
