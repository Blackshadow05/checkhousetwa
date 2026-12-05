"use server";

import { createPrivateSession } from "@/lib/auth/session";
import { desactivarEnlacesEvento } from "@/lib/db/eventos-enlaces";
import {
  actualizarDatosInvitado,
  actualizarIngresoInvitado,
  actualizarInvitadoIngresado,
  eliminarInvitadosPorEvento,
  getEventosResumen,
  getInvitadosPorEvento,
  getInvitadosPorEventoDesde,
  insertarInvitadoIndividual,
  insertarInvitadosEvento,
} from "@/lib/db/eventos-invitados";
import {
  EVENTO_NOMBRE_MAX,
  EVENTOS_SCAN_MAX_INVITADOS,
  fechaEventoValida,
  fechaIngresoActualCR,
  horaIngresoActualCR,
  INVITADO_ID_MAX,
  INVITADO_NOMBRE_MAX,
  limpiarOpcional,
  limpiarPlaca,
  limpiarTexto,
  normalizarHoraIngreso,
  normalizarIngresoPor,
  type EventoResumen,
} from "@/lib/eventos-invitados";
import type { EventoInvitadoInsert, EventoInvitadoRow } from "@/types/database";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function fetchCanalEventos(): Promise<string | null> {
  try {
    const session = await createPrivateSession();
    if (!session) return null;
    const { data, error } = await session.client.rpc("topic_eventos_invitados");
    return error || typeof data !== "string" ? null : data;
  } catch {
    return null;
  }
}

export async function fetchEventosResumen(): Promise<{
  eventos: EventoResumen[];
  error: string | null;
}> {
  try {
    const session = await createPrivateSession();
    if (!session) return { eventos: [], error: "Inicia sesión para ver los eventos." };
    const eventos = await getEventosResumen(session.client);
    return { eventos, error: null };
  } catch {
    return {
      eventos: [],
      error: "No pudimos cargar los eventos. Conservamos los últimos datos guardados.",
    };
  }
}

export async function fetchInvitadosEvento(
  nombreEvento: unknown,
  fechaEvento: unknown,
): Promise<{ invitados: EventoInvitadoRow[]; error: string | null }> {
  try {
    const session = await createPrivateSession();
    if (!session) {
      return { invitados: [], error: "Inicia sesión para consultar los invitados." };
    }
    const nombre = limpiarTexto(nombreEvento, EVENTO_NOMBRE_MAX);
    if (!nombre || !fechaEventoValida(fechaEvento)) {
      return { invitados: [], error: "Selecciona un evento válido." };
    }
    const invitados = await getInvitadosPorEvento(session.client, nombre, fechaEvento);
    return { invitados, error: null };
  } catch {
    return {
      invitados: [],
      error: "No pudimos actualizar la lista de invitados.",
    };
  }
}

export async function fetchInvitadosEventoDesde(
  nombreEvento: unknown,
  fechaEvento: unknown,
  desdeIso: unknown,
): Promise<{ invitados: EventoInvitadoRow[]; error: string | null }> {
  try {
    const session = await createPrivateSession();
    if (!session) {
      return { invitados: [], error: "Inicia sesión para consultar los invitados." };
    }
    const nombre = limpiarTexto(nombreEvento, EVENTO_NOMBRE_MAX);
    if (!nombre || !fechaEventoValida(fechaEvento)) {
      return { invitados: [], error: "Selecciona un evento válido." };
    }
    const desde = typeof desdeIso === "string" ? desdeIso.trim() : "";
    if (!desde || Number.isNaN(Date.parse(desde))) {
      return { invitados: [], error: "Marca de sincronización no válida." };
    }
    const invitados = await getInvitadosPorEventoDesde(
      session.client,
      nombre,
      fechaEvento,
      desde,
    );
    return { invitados, error: null };
  } catch {
    return {
      invitados: [],
      error: "No pudimos actualizar la lista de invitados.",
    };
  }
}

export async function guardarInvitadosEvento(input: {
  nombre_evento: unknown;
  fecha_evento: unknown;
  invitados: unknown;
}): Promise<{ guardados: number; error: null } | { error: string }> {
  try {
    const session = await createPrivateSession();
    if (!session) return { error: "Inicia sesión para guardar el evento." };
    const nombreEvento = limpiarTexto(input.nombre_evento, EVENTO_NOMBRE_MAX);
    if (!nombreEvento) return { error: "Escribe el nombre del evento." };
    if (!fechaEventoValida(input.fecha_evento)) {
      return { error: "Elige una fecha válida para el evento." };
    }
    const lista = Array.isArray(input.invitados) ? input.invitados : [];
    const filas: EventoInvitadoInsert[] = [];
    for (const item of lista) {
      if (filas.length >= EVENTOS_SCAN_MAX_INVITADOS) break;
      if (!item || typeof item !== "object") continue;
      const record = item as {
        nombre_invitado?: unknown;
        id_invitado?: unknown;
        placa?: unknown;
      };
      const nombreInvitado = limpiarTexto(record.nombre_invitado, INVITADO_NOMBRE_MAX);
      if (!nombreInvitado) continue;
      filas.push({
        nombre_invitado: nombreInvitado,
        id_invitado: limpiarOpcional(record.id_invitado, INVITADO_ID_MAX),
        placa: limpiarPlaca(record.placa),
        nombre_evento: nombreEvento,
        fecha_evento: input.fecha_evento,
      });
    }
    if (!filas.length) {
      return { error: "Agrega al menos un invitado con nombre antes de subir." };
    }
    const guardados = await insertarInvitadosEvento(session.client, filas);
    return { guardados, error: null };
  } catch {
    return { error: "No se pudo subir la lista de invitados. Inténtalo de nuevo." };
  }
}

export async function toggleIngresoInvitado(input: {
  id: unknown;
  asistio: unknown;
  ingreso_por: unknown;
  placa?: unknown;
}): Promise<
  { invitado: EventoInvitadoRow; yaRegistrado?: boolean; error: null } | { error: string }
> {
  try {
    const session = await createPrivateSession();
    if (!session) return { error: "Inicia sesión para registrar el ingreso." };
    if (typeof input.id !== "string" || !UUID_REGEX.test(input.id)) {
      return { error: "Invitado no válido." };
    }
    const asistio = input.asistio === true;
    const ingresoPor = normalizarIngresoPor(input.ingreso_por);
    if (asistio && !ingresoPor) {
      return { error: "Selecciona Puesto 1 o Puesto 2 antes de marcar asistencia." };
    }

    const cambios: {
      fecha_ingreso: string | null;
      hora_ingreso: string | null;
      ingreso_por: string | null;
      placa?: string | null;
    } = asistio
      ? {
          fecha_ingreso: fechaIngresoActualCR(),
          hora_ingreso: horaIngresoActualCR(),
          ingreso_por: ingresoPor,
        }
      : {
          fecha_ingreso: null,
          hora_ingreso: null,
          ingreso_por: null,
        };

    if (input.placa !== undefined) {
      cambios.placa = limpiarPlaca(input.placa);
    }

    const resultado = await actualizarIngresoInvitado(
      session.client,
      input.id,
      cambios,
      asistio,
    );
    if (!resultado.invitado) {
      return { error: "Este invitado ya no existe en el evento." };
    }
    return {
      invitado: resultado.invitado,
      yaRegistrado: resultado.yaRegistrado,
      error: null,
    };
  } catch {
    return { error: "No se pudo guardar el cambio. Revisa tu conexión e inténtalo de nuevo." };
  }
}

export async function editarInvitadoEvento(input: {
  id: unknown;
  nombre_invitado?: unknown;
  id_invitado?: unknown;
  placa?: unknown;
  ingreso_por?: unknown;
  hora_ingreso?: unknown;
  marcar_ingreso?: unknown;
}): Promise<
  { invitado: EventoInvitadoRow; yaRegistrado?: boolean; error: null } | { error: string }
> {
  try {
    const session = await createPrivateSession();
    if (!session) return { error: "Inicia sesión para editar el invitado." };
    if (typeof input.id !== "string" || !UUID_REGEX.test(input.id)) {
      return { error: "Invitado no válido." };
    }
    const cambios: {
      nombre_invitado?: string;
      id_invitado?: string | null;
      placa?: string | null;
      fecha_ingreso?: string | null;
      hora_ingreso?: string | null;
      ingreso_por?: string | null;
    } = {};

    if (input.nombre_invitado !== undefined) {
      const nombre = limpiarTexto(input.nombre_invitado, INVITADO_NOMBRE_MAX);
      if (!nombre) return { error: "El nombre del invitado no puede quedar vacío." };
      cambios.nombre_invitado = nombre;
    }
    if (input.id_invitado !== undefined) {
      cambios.id_invitado = limpiarOpcional(input.id_invitado, INVITADO_ID_MAX);
    }
    if (input.placa !== undefined) {
      cambios.placa = limpiarPlaca(input.placa);
    }
    const marcarIngreso = input.marcar_ingreso === true;
    if (marcarIngreso) {
      const ingresoPor = normalizarIngresoPor(input.ingreso_por);
      if (!ingresoPor) {
        return { error: "Selecciona Puesto 1 o Puesto 2 antes de marcar asistencia." };
      }
      cambios.fecha_ingreso = fechaIngresoActualCR();
      cambios.hora_ingreso = horaIngresoActualCR();
      cambios.ingreso_por = ingresoPor;
    } else if (input.marcar_ingreso === false) {
      cambios.fecha_ingreso = null;
      cambios.hora_ingreso = null;
      cambios.ingreso_por = null;
    } else if (input.ingreso_por !== undefined) {
      const ingresoPor = normalizarIngresoPor(input.ingreso_por);
      if (!ingresoPor) return { error: "Selecciona Puesto 1 o Puesto 2." };
      cambios.ingreso_por = ingresoPor;
    }

    // Corregir la hora solo aplica a quien ya ingresó (no al marcar ni anular).
    if (input.hora_ingreso !== undefined && input.marcar_ingreso === undefined) {
      const hora = normalizarHoraIngreso(input.hora_ingreso);
      if (!hora) return { error: "Escribe una hora de ingreso válida." };
      cambios.hora_ingreso = hora;
      const invitado = await actualizarInvitadoIngresado(session.client, input.id, cambios);
      if (!invitado) {
        return { error: "Este invitado ya no tiene un ingreso registrado." };
      }
      return { invitado, error: null };
    }

    const resultado = await actualizarDatosInvitado(
      session.client,
      input.id,
      cambios,
      marcarIngreso,
    );
    if (!resultado.invitado) {
      return { error: "Este invitado ya no existe en el evento." };
    }
    return {
      invitado: resultado.invitado,
      yaRegistrado: resultado.yaRegistrado,
      error: null,
    };
  } catch {
    return { error: "No se pudieron guardar los cambios del invitado." };
  }
}

export async function agregarInvitadoAlEvento(input: {
  nombre_evento: unknown;
  fecha_evento: unknown;
  nombre_invitado: unknown;
  id_invitado?: unknown;
  placa?: unknown;
  marcar_ingreso?: unknown;
  ingreso_por?: unknown;
}): Promise<{ invitado: EventoInvitadoRow; error: null } | { error: string }> {
  try {
    const session = await createPrivateSession();
    if (!session) return { error: "Inicia sesión para agregar un invitado." };
    const nombreEvento = limpiarTexto(input.nombre_evento, EVENTO_NOMBRE_MAX);
    const nombreInvitado = limpiarTexto(input.nombre_invitado, INVITADO_NOMBRE_MAX);
    if (!nombreEvento || !fechaEventoValida(input.fecha_evento)) {
      return { error: "Selecciona un evento válido." };
    }
    if (!nombreInvitado) {
      return { error: "Escribe el nombre completo del invitado." };
    }
    const marcar = input.marcar_ingreso === true;
    const ingresoPor = normalizarIngresoPor(input.ingreso_por);
    if (marcar && !ingresoPor) {
      return { error: "Selecciona Puesto 1 o Puesto 2 para registrar la entrada." };
    }

    const invitado = await insertarInvitadoIndividual(session.client, {
      nombre_evento: nombreEvento,
      fecha_evento: input.fecha_evento,
      nombre_invitado: nombreInvitado,
      id_invitado: limpiarOpcional(input.id_invitado, INVITADO_ID_MAX),
      placa: limpiarPlaca(input.placa),
      fecha_ingreso: marcar ? fechaIngresoActualCR() : null,
      hora_ingreso: marcar ? horaIngresoActualCR() : null,
      ingreso_por: marcar ? ingresoPor : null,
    });
    return { invitado, error: null };
  } catch {
    return { error: "No se pudo agregar el invitado." };
  }
}

export async function eliminarEvento(input: {
  nombre_evento: unknown;
  fecha_evento: unknown;
}): Promise<{ eliminados: number; error: null } | { error: string }> {
  try {
    const session = await createPrivateSession();
    if (!session) return { error: "Inicia sesión para eliminar un evento." };
    const nombreEvento = limpiarTexto(input.nombre_evento, EVENTO_NOMBRE_MAX);
    if (!nombreEvento || !fechaEventoValida(input.fecha_evento)) {
      return { error: "Selecciona un evento válido." };
    }
    const eliminados = await eliminarInvitadosPorEvento(
      session.client,
      nombreEvento,
      input.fecha_evento,
    );
    if (eliminados === 0) {
      return { error: "Este evento ya no existe o ya fue eliminado." };
    }
    try {
      await desactivarEnlacesEvento(session.client, nombreEvento, input.fecha_evento);
    } catch {
      // Mejor esfuerzo: no romper la eliminación del evento si no hay enlaces o falla la revocación.
    }
    return { eliminados, error: null };
  } catch {
    return {
      error: "No se pudo eliminar el evento. Revisa tu conexión e inténtalo de nuevo.",
    };
  }
}
