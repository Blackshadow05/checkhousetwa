import {
  formatoHoraIngreso,
  invitadoAsistio,
  tipoInvitadoEfectivo,
} from "@/lib/eventos-invitados";
import type { EventoInvitadoRow } from "@/types/database";

export type AlcanceExportacion = "todos" | "ingresaron" | "pendientes";

export const COLUMNAS_EXPORTACION_EVENTO = [
  "#",
  "Nombre",
  "Tipo",
  "Cédula",
  "Placa",
  "Fecha ingreso",
  "Hora ingreso",
  "Ingresó por",
  "Nota",
] as const;

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

export function filtrarInvitadosExportacion(
  invitados: readonly EventoInvitadoRow[],
  alcance: AlcanceExportacion,
): EventoInvitadoRow[] {
  if (alcance === "ingresaron") {
    return invitados.filter((item) => invitadoAsistio(item));
  }
  if (alcance === "pendientes") {
    return invitados.filter((item) => !invitadoAsistio(item));
  }
  return [...invitados];
}

export function sanitizarCeldaHoja(valor: string): string {
  if (!valor) return "";
  return FORMULA_PREFIX_RE.test(valor) ? `'${valor}` : valor;
}

function escaparCeldaTsv(valor: string): string {
  const limpio = valor.replace(/[\t\r\n]+/g, " ").trim();
  return sanitizarCeldaHoja(limpio);
}

export function construirFilasExportacion(
  invitados: readonly EventoInvitadoRow[],
): string[][] {
  return invitados.map((invitado, index) => [
    String(index + 1),
    invitado.nombre_invitado,
    tipoInvitadoEfectivo(invitado.tipo),
    invitado.id_invitado ?? "",
    invitado.placa ?? "",
    invitado.fecha_ingreso ?? "",
    formatoHoraIngreso(invitado.hora_ingreso),
    invitado.ingreso_por ?? "",
    invitado.nota ?? "",
  ]);
}

export function generarTsvGoogleSheets(
  invitados: readonly EventoInvitadoRow[],
): string {
  const encabezado = COLUMNAS_EXPORTACION_EVENTO.map(escaparCeldaTsv).join("\t");
  const filas = construirFilasExportacion(invitados).map((fila) =>
    fila.map(escaparCeldaTsv).join("\t"),
  );
  return [encabezado, ...filas].join("\n");
}

function slugSeguroArchivo(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export function nombreArchivoXlsxEvento(
  nombreEvento: string,
  fechaEvento: string,
  alcance: AlcanceExportacion = "todos",
): string {
  const base = slugSeguroArchivo(nombreEvento) || "evento";
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(fechaEvento)
    ? fechaEvento
    : slugSeguroArchivo(fechaEvento);
  const sufijo = alcance === "todos" ? "" : `-${alcance}`;
  return [base, fecha].filter(Boolean).join("-") + `${sufijo}.xlsx`;
}
