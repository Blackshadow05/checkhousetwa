import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { EVENTOS_INVITADOS_TABLE } from "@/lib/constants";
import {
  claveEvento,
  invitadoAsistio,
  ordenarInvitados,
  tipoInvitadoEfectivo,
  type EventoResumen,
  type TipoInvitado,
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
      .select("nombre_evento, fecha_evento, hora_ingreso, fecha_ingreso, tipo")
      .order("fecha_evento", { ascending: false })
      .order("nombre_evento", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    for (const row of data ?? []) {
      const clave = claveEvento(row.nombre_evento, row.fecha_evento);
      const actual = mapa.get(clave);
      const asistio = invitadoAsistio(row) ? 1 : 0;
      const esProveedor = tipoInvitadoEfectivo(row.tipo) === "Proveedor";
      if (actual) {
        actual.total += 1;
        actual.asistieron += asistio;
        actual.invitadosTotal = (actual.invitadosTotal ?? 0) + (esProveedor ? 0 : 1);
        actual.proveedoresTotal = (actual.proveedoresTotal ?? 0) + (esProveedor ? 1 : 0);
      } else {
        mapa.set(clave, {
          clave,
          nombre_evento: row.nombre_evento,
          fecha_evento: row.fecha_evento,
          total: 1,
          asistieron: asistio,
          invitadosTotal: esProveedor ? 0 : 1,
          proveedoresTotal: esProveedor ? 1 : 0,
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
      .order("id", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return ordenarInvitados(rows);
}

export async function getInvitadosPorEventoDesde(
  client: EventosClient,
  nombreEvento: string,
  fechaEvento: string,
  desdeIso: string,
): Promise<EventoInvitadoRow[]> {
  const rows: EventoInvitadoRow[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await client
      .from(EVENTOS_INVITADOS_TABLE)
      .select("*")
      .eq("nombre_evento", nombreEvento)
      .eq("fecha_evento", fechaEvento)
      .gte("updated_at", desdeIso)
      .order("updated_at", { ascending: true })
      .order("id", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return rows;
}

export type ResultadoActualizacionInvitado =
  | { invitado: EventoInvitadoRow; yaRegistrado: boolean }
  | { invitado: null; yaRegistrado: false };

async function actualizarInvitado(
  client: EventosClient,
  id: string,
  cambios: Database["public"]["Tables"]["eventos_invitados"]["Update"],
  soloSiNoIngreso: boolean,
): Promise<ResultadoActualizacionInvitado> {
  if (!soloSiNoIngreso) {
    const { data, error } = await client
      .from(EVENTOS_INVITADOS_TABLE)
      .update(cambios)
      .eq("id", id)
      .select("*")
      .maybeSingle();
    if (error) throw error;
    if (!data) return { invitado: null, yaRegistrado: false };
    return { invitado: data, yaRegistrado: false };
  }

  for (let intento = 0; intento < 2; intento += 1) {
    const { data, error } = await client
      .from(EVENTOS_INVITADOS_TABLE)
      .update(cambios)
      .eq("id", id)
      .is("hora_ingreso", null)
      .is("fecha_ingreso", null)
      .select("*")
      .maybeSingle();
    if (error) throw error;
    if (data) {
      return { invitado: data, yaRegistrado: false };
    }

    const { data: actual, error: fetchError } = await client
      .from(EVENTOS_INVITADOS_TABLE)
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (fetchError) throw fetchError;
    if (!actual) {
      return { invitado: null, yaRegistrado: false };
    }
    if (invitadoAsistio(actual)) {
      return { invitado: actual, yaRegistrado: true };
    }
  }

  throw new Error("Conflicto concurrente al registrar el ingreso.");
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
  soloSiNoIngreso: boolean = Boolean(cambios.hora_ingreso || cambios.fecha_ingreso),
): Promise<ResultadoActualizacionInvitado> {
  return actualizarInvitado(client, id, cambios, soloSiNoIngreso);
}

export async function actualizarDatosInvitado(
  client: EventosClient,
  id: string,
  cambios: {
    nombre_invitado?: string;
    id_invitado?: string | null;
    placa?: string | null;
    tipo?: TipoInvitado;
    nota?: string | null;
    fecha_ingreso?: string | null;
    hora_ingreso?: string | null;
    ingreso_por?: string | null;
  },
  soloSiNoIngreso: boolean = Boolean(cambios.hora_ingreso || cambios.fecha_ingreso),
): Promise<ResultadoActualizacionInvitado> {
  return actualizarInvitado(client, id, cambios, soloSiNoIngreso);
}

/** Reemplaza datos editables de un registro existente dentro del mismo evento sin alterar su ingreso. */
export async function reemplazarInvitadoEnEvento(
  client: EventosClient,
  id: string,
  nombreEvento: string,
  fechaEvento: string,
  cambios: {
    nombre_invitado: string;
    id_invitado: string | null;
    placa: string | null;
    tipo: TipoInvitado;
    nota: string | null;
  },
): Promise<boolean> {
  const { data, error } = await client
    .from(EVENTOS_INVITADOS_TABLE)
    .update(cambios)
    .eq("id", id)
    .eq("nombre_evento", nombreEvento)
    .eq("fecha_evento", fechaEvento)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

/** Edita un invitado solo si ya tiene ingreso (p. ej. corregir la hora). null si no existe o no ha ingresado. */
export async function actualizarInvitadoIngresado(
  client: EventosClient,
  id: string,
  cambios: Database["public"]["Tables"]["eventos_invitados"]["Update"],
): Promise<EventoInvitadoRow | null> {
  const { data, error } = await client
    .from(EVENTOS_INVITADOS_TABLE)
    .update(cambios)
    .eq("id", id)
    .not("hora_ingreso", "is", null)
    .select("*")
    .maybeSingle();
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
