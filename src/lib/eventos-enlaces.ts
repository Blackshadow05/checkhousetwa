import type { TipoInvitado } from "@/lib/eventos-invitados";

export type EventoEnlaceCompartido = {
  id: string;
  token: string;
  nombre_evento: string;
  fecha_evento: string;
  activo: boolean;
  expira_en: string;
  creado_por: string | null;
  created_at: string;
};

export type InvitadoPublico = {
  id: string;
  nombre_invitado: string;
  placa: string | null;
  tipo: TipoInvitado;
  nota: string | null;
  hora_ingreso: string | null;
  fecha_ingreso: string | null;
  ingreso_por: string | null;
  grupo?: string | null;
  updated_at: string;
};

export type VistaEventoPublico = {
  nombre_evento: string;
  fecha_evento: string;
  expira_en: string;
  invitados: InvitadoPublico[];
};

export const TOKEN_ENLACE_REGEX = /^[A-Za-z0-9_-]{32,128}$/;

export function esTokenEnlaceValido(valor: unknown): valor is string {
  return typeof valor === "string" && TOKEN_ENLACE_REGEX.test(valor);
}

const MS_POR_HORA = 60 * 60 * 1000;
const OFFSET_CR_MS = 6 * MS_POR_HORA; // America/Costa_Rica es UTC-6 sin horario de verano.
const FECHA_ISO_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Calcula una expiración generosa por defecto: el mayor entre `ahora + 24 horas`
 * y el final del día siguiente a `fecha_evento` (23:59:59.999) en hora de Costa Rica (UTC-6).
 */
export function calcularExpiracionEnlace(
  fechaEvento: string,
  ahora: Date = new Date(),
): string {
  const ahoraMs = Number.isFinite(ahora.getTime()) ? ahora.getTime() : Date.now();
  const minExpiracionMs = ahoraMs + 24 * MS_POR_HORA;

  const match = FECHA_ISO_REGEX.exec(fechaEvento.trim());
  if (!match) {
    return new Date(minExpiracionMs).toISOString();
  }

  const anio = Number(match[1]);
  const mes = Number(match[2]);
  const dia = Number(match[3]);
  const verificacion = new Date(Date.UTC(anio, mes - 1, dia));
  if (
    verificacion.getUTCFullYear() !== anio ||
    verificacion.getUTCMonth() !== mes - 1 ||
    verificacion.getUTCDate() !== dia
  ) {
    return new Date(minExpiracionMs).toISOString();
  }

  // Final del día siguiente (dia + 1 a las 23:59:59.999 hora CR = +6h en UTC).
  const finDiaSiguienteCRMs =
    Date.UTC(anio, mes - 1, dia + 1, 23, 59, 59, 999) + OFFSET_CR_MS;

  return new Date(Math.max(minExpiracionMs, finDiaSiguienteCRMs)).toISOString();
}
