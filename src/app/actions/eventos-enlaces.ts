"use server";

import { createPrivateSession } from "@/lib/auth/session";
import {
  crearEnlaceEvento,
  desactivarEnlacesEvento,
  getEnlaceActivoPorEvento,
} from "@/lib/db/eventos-enlaces";
import type { EventoEnlaceCompartido } from "@/lib/eventos-enlaces";
import {
  EVENTO_NOMBRE_MAX,
  fechaEventoValida,
  limpiarOpcional,
  limpiarTexto,
} from "@/lib/eventos-invitados";

const CREADO_POR_MAX = 120;

export async function fetchEnlaceCompartidoEvento(
  nombreEvento: unknown,
  fechaEvento: unknown,
): Promise<{ enlace: EventoEnlaceCompartido | null; error: string | null }> {
  try {
    const session = await createPrivateSession();
    if (!session) {
      return { enlace: null, error: "Inicia sesión para consultar el enlace compartido." };
    }
    const nombre = limpiarTexto(nombreEvento, EVENTO_NOMBRE_MAX);
    if (!nombre || !fechaEventoValida(fechaEvento)) {
      return { enlace: null, error: "Selecciona un evento válido." };
    }
    const enlace = await getEnlaceActivoPorEvento(session.client, nombre, fechaEvento);
    return { enlace, error: null };
  } catch {
    return {
      enlace: null,
      error: "No pudimos consultar el enlace compartido. Inténtalo de nuevo.",
    };
  }
}

export async function crearORecuperarEnlaceEvento(input: {
  nombre_evento: unknown;
  fecha_evento: unknown;
  regenerar?: boolean;
}): Promise<{ enlace: EventoEnlaceCompartido; error: null } | { error: string }> {
  try {
    const session = await createPrivateSession();
    if (!session) {
      return { error: "Inicia sesión para crear un enlace compartido." };
    }
    const nombreEvento = limpiarTexto(input.nombre_evento, EVENTO_NOMBRE_MAX);
    if (!nombreEvento || !fechaEventoValida(input.fecha_evento)) {
      return { error: "Selecciona un evento válido." };
    }
    const creadoPor = limpiarOpcional(session.usuario.nombre, CREADO_POR_MAX);
    const enlace = await crearEnlaceEvento(session.client, {
      nombre_evento: nombreEvento,
      fecha_evento: input.fecha_evento,
      creado_por: creadoPor,
      regenerar: input.regenerar === true,
    });
    return { enlace, error: null };
  } catch {
    return {
      error: "No pudimos generar el enlace compartido. Revisa tu conexión e inténtalo de nuevo.",
    };
  }
}

export async function revocarEnlaceEvento(input: {
  nombre_evento: unknown;
  fecha_evento: unknown;
}): Promise<{ ok: true; error: null } | { error: string }> {
  try {
    const session = await createPrivateSession();
    if (!session) {
      return { error: "Inicia sesión para desactivar el enlace." };
    }
    const nombreEvento = limpiarTexto(input.nombre_evento, EVENTO_NOMBRE_MAX);
    if (!nombreEvento || !fechaEventoValida(input.fecha_evento)) {
      return { error: "Selecciona un evento válido." };
    }
    await desactivarEnlacesEvento(session.client, nombreEvento, input.fecha_evento);
    return { ok: true, error: null };
  } catch {
    return {
      error: "No pudimos desactivar el enlace compartido. Inténtalo de nuevo.",
    };
  }
}
