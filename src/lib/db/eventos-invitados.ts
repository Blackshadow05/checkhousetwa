import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { EVENTOS_INVITADOS_TABLE } from "@/lib/constants";
import {
  claveEvento,
  invitadoAsistio,
  ordenarInvitados,
  type EventoResumen,
} from "@/lib/eventos-invitados";
import type {
  Database,
  EventoInvitadoInsert,
  EventoInvitadoRow,
} from "@/types/database";

type EventosClient = SupabaseClient<Database>;

const PAGE_SIZE = 500;

export async function getEventosResumen(
  client: EventosClient,
): Promise<EventoResumen[]> {
  const mapa = new Map<string, EventoResumen>();
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await client
      .from(EVENTOS_INVITADOS_TABLE)
      .select("nombre_evento, fecha_evento, hora_ingreso, fecha_ingreso")
      .order("fecha_evento", { ascending: false })
      .order("nombre_evento", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    for (const row of data ?? []) {
      const clave = claveEvento(row.nombre_evento, row.fecha_evento);
      const actual = mapa.get(clave);
      const asistio = invitadoAsistio(row) ? 1 : 0;
      if (actual) {
        actual.total += 1;
        actual.asistieron += asistio;
      } else {
        mapa.set(clave, {
          clave,
          nombre_evento: row.nombre_evento,
          fecha_evento: row.fecha_evento,
          total: 1,
          asistieron: asistio,
        });
      }
    }
    if (!data || data.length < PAGE_SIZE) break;
  }
  return [...mapa.values()].sort((a, b) => {
    const byDate = b.fecha_evento.localeCompare(a.fecha_evento);
    return byDate !== 0
      ? byDate
      : a.nombre_evento.localeCompare(b.nombre_evento, "es", {
          sensitivity: "base",
        });
  });
}

export async function getInvitadosPorEvento(
  client: EventosClient,
  nombreEvento: string,
  fechaEvento: string,
): Promise<EventoInvitadoRow[]> {
  const rows: EventoInvitadoRow[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await client
      .from(EVENTOS_INVITADOS_TABLE)
      .select("*")
      .eq("nombre_evento", nombreEvento)
      .eq("fecha_evento", fechaEvento)
      .order("nombre_invitado", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return ordenarInvitados(rows);
}

export async function insertarInvitadosEvento(
  client: EventosClient,
  filas: EventoInvitadoInsert[],
): Promise<number> {
  if (!filas.length) return 0;
  let guardados = 0;
  for (let index = 0; index < filas.length; index += 200) {
    const lote = filas.slice(index, index + 200);
    const { error } = await client.from(EVENTOS_INVITADOS_TABLE).insert(lote);
    if (error) throw error;
    guardados += lote.length;
  }
  return guardados;
}

export async function actualizarIngresoInvitado(
  client: EventosClient,
  id: string,
  cambios: {
    fecha_ingreso: string | null;
    hora_ingreso: string | null;
    ingreso_por: string | null;
    placa?: string | null;
  },
): Promise<EventoInvitadoRow> {
  const { data, error } = await client
    .from(EVENTOS_INVITADOS_TABLE)
    .update(cambios)
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

export async function actualizarDatosInvitado(
  client: EventosClient,
  id: string,
  cambios: {
    nombre_invitado?: string;
    id_invitado?: string | null;
    placa?: string | null;
    ingreso_por?: string | null;
  },
): Promise<EventoInvitadoRow> {
  const { data, error } = await client
    .from(EVENTOS_INVITADOS_TABLE)
    .update(cambios)
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

export async function insertarInvitadoIndividual(
  client: EventosClient,
  fila: EventoInvitadoInsert,
): Promise<EventoInvitadoRow> {
  const { data, error } = await client
    .from(EVENTOS_INVITADOS_TABLE)
    .insert(fila)
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

export async function eliminarInvitadosPorEvento(
  client: EventosClient,
  nombreEvento: string,
  fechaEvento: string,
): Promise<number> {
  const { count, error } = await client
    .from(EVENTOS_INVITADOS_TABLE)
    .delete({ count: "exact" })
    .eq("nombre_evento", nombreEvento)
    .eq("fecha_evento", fechaEvento);
  if (error) throw error;
  return count ?? 0;
}
