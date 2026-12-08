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
  reemplazarInvitadoEnEvento,
} from "@/lib/db/eventos-invitados";
import {
  EVENTO_NOMBRE_MAX,
  EVENTOS_SCAN_MAX_INVITADOS,
  fechaEventoValida,
  fechaIngresoActualCR,
  horaIngresoActualCR,
  INVITADO_ID_MAX,
  INVITADO_NOMBRE_MAX,
  limpiarNotaInvitado,
  limpiarOpcional,
  limpiarPlaca,
  limpiarTexto,
  normalizarHoraIngreso,
  normalizarIngresoPor,
  normalizarTipoInvitado,
  type EventoResumen,
  type TipoInvitado,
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
}): Promise<{ guardados: number; actualizados: number; error: null } | { error: string }> {
  try {
    const session = await createPrivateSession();
    if (!session) return { error: "Inicia sesión para guardar el evento." };
    const nombreEvento = limpiarTexto(input.nombre_evento, EVENTO_NOMBRE_MAX);
    if (!nombreEvento) return { error: "Escribe el nombre del evento." };
    if (!fechaEventoValida(input.fecha_evento)) {
      return { error: "Elige una fecha válida para el evento." };
    }
    const fechaEvento = input.fecha_evento;
    const lista = Array.isArray(input.invitados) ? input.invitados : [];
    const filas: EventoInvitadoInsert[] = [];
    const reemplazos: Array<{
      id: string;
      cambios: {
        nombre_invitado: string;
        id_invitado: string | null;
        placa: string | null;
        tipo: TipoInvitado;
        nota: string | null;
      };
      fallbackInsert: EventoInvitadoInsert;
    }> = [];
    const seenReplaceIds = new Set<string>();

    for (const item of lista) {
      if (filas.length + reemplazos.length >= EVENTOS_SCAN_MAX_INVITADOS) break;
      if (!item || typeof item !== "object") continue;
      const record = item as {
        nombre_invitado?: unknown;
        id_invitado?: unknown;
        placa?: unknown;
        tipo?: unknown;
        nota?: unknown;
        reemplazar_id?: unknown;
      };
      const nombreInvitado = limpiarTexto(record.nombre_invitado, INVITADO_NOMBRE_MAX);
      if (!nombreInvitado) continue;

      const tipoRaw = typeof record.tipo === "string" ? record.tipo.trim() : record.tipo;
      let tipo: TipoInvitado = "Invitado";
      if (tipoRaw !== undefined && tipoRaw !== null && tipoRaw !== "") {
        const normalizado = normalizarTipoInvitado(tipoRaw);
        if (!normalizado) {
          return { error: "Selecciona un tipo válido: Invitado o Proveedor." };
        }
        tipo = normalizado;
      }

      const idInvitado = limpiarOpcional(record.id_invitado, INVITADO_ID_MAX);
      const placa = limpiarPlaca(record.placa);
      const nota = limpiarNotaInvitado(record.nota);
      const filaInsert: EventoInvitadoInsert = {
        nombre_invitado: nombreInvitado,
        id_invitado: idInvitado,
        placa,
        tipo,
        nota,
        nombre_evento: nombreEvento,
        fecha_evento: fechaEvento,
      };

      const reemplazarId =
        typeof record.reemplazar_id === "string" ? record.reemplazar_id.trim() : "";
      if (reemplazarId && UUID_REGEX.test(reemplazarId) && !seenReplaceIds.has(reemplazarId)) {
        seenReplaceIds.add(reemplazarId);
        reemplazos.push({
          id: reemplazarId,
          cambios: {
            nombre_invitado: nombreInvitado,
            id_invitado: idInvitado,
            placa,
            tipo,
            nota,
          },
          fallbackInsert: filaInsert,
        });
      } else {
        filas.push(filaInsert);
      }
    }

    if (!filas.length && !reemplazos.length) {
      return { error: "Agrega al menos un invitado con nombre antes de subir." };
    }

    let actualizados = 0;
    for (let i = 0; i < reemplazos.length; i += 5) {
      const lote = reemplazos.slice(i, i + 5);
      const resultados = await Promise.all(
        lote.map((r) =>
          reemplazarInvitadoEnEvento(
            session.client,
            r.id,
            nombreEvento,
            fechaEvento,
            r.cambios,
          ),
        ),
      );
      for (let j = 0; j < lote.length; j += 1) {
        if (resultados[j]) {
          actualizados += 1;
        } else {
          filas.push(lote[j].fallbackInsert);
        }
      }
    }

    const guardados = await insertarInvitadosEvento(session.client, filas);
    return { guardados, actualizados, error: null };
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
  tipo?: unknown;
  nota?: unknown;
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
      tipo?: TipoInvitado;
      nota?: string | null;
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
    if (input.tipo !== undefined) {
      const tipo = normalizarTipoInvitado(input.tipo);
      if (!tipo) {
        return { error: "Selecciona un tipo válido: Invitado o Proveedor." };
      }
      cambios.tipo = tipo;
    }
    if (input.nota !== undefined) {
      cambios.nota = limpiarNotaInvitado(input.nota);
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
  tipo?: unknown;
  nota?: unknown;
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
    const tipoRaw = typeof input.tipo === "string" ? input.tipo.trim() : input.tipo;
    let tipo: TipoInvitado = "Invitado";
    if (tipoRaw !== undefined && tipoRaw !== null && tipoRaw !== "") {
      const normalizado = normalizarTipoInvitado(tipoRaw);
      if (!normalizado) {
        return { error: "Selecciona un tipo válido: Invitado o Proveedor." };
      }
      tipo = normalizado;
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
      tipo,
      nota: limpiarNotaInvitado(input.nota),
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
