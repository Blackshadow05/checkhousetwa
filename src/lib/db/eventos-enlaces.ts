import "server-only";

import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  EVENTOS_ENLACES_TABLE,
  EVENTOS_INVITADOS_TABLE,
} from "@/lib/constants";
import { ordenarInvitados } from "@/lib/eventos-invitados";
import {
  calcularExpiracionEnlace,
  esTokenEnlaceValido,
  type EventoEnlaceCompartido,
  type InvitadoPublico,
  type VistaEventoPublico,
} from "@/lib/eventos-enlaces";
import { createAdminClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";

type EventosClient = SupabaseClient<Database>;

const PAGE_SIZE = 500;

const ENLACE_COLUMNS =
  "id, token, nombre_evento, fecha_evento, activo, expira_en, creado_por, created_at" as const;

export const PUBLIC_GUEST_COLUMNS =
  "id, nombre_invitado, placa, tipo, nota, hora_ingreso, fecha_ingreso, ingreso_por, grupo, updated_at" as const;

export async function getEnlaceActivoPorEvento(
  client: EventosClient,
  nombreEvento: string,
  fechaEvento: string,
): Promise<EventoEnlaceCompartido | null> {
  const { data, error } = await client
    .from(EVENTOS_ENLACES_TABLE)
    .select(ENLACE_COLUMNS)
    .eq("nombre_evento", nombreEvento)
    .eq("fecha_evento", fechaEvento)
    .eq("activo", true)
    .gt("expira_en", new Date().toISOString())
    .maybeSingle();
  if (error) throw error;
  return data ?? null;
}

export async function desactivarEnlacesEvento(
  client: EventosClient,
  nombreEvento: string,
  fechaEvento: string,
): Promise<void> {
  const { error } = await client
    .from(EVENTOS_ENLACES_TABLE)
    .update({ activo: false })
    .eq("nombre_evento", nombreEvento)
    .eq("fecha_evento", fechaEvento)
    .eq("activo", true);
  if (error) throw error;
}

export async function crearEnlaceEvento(
  client: EventosClient,
  input: {
    nombre_evento: string;
    fecha_evento: string;
    creado_por?: string | null;
    regenerar?: boolean;
  },
): Promise<EventoEnlaceCompartido> {
  const regenerar = input.regenerar === true;
  if (!regenerar) {
    const existente = await getEnlaceActivoPorEvento(
      client,
      input.nombre_evento,
      input.fecha_evento,
    );
    if (existente) return existente;
  }

  const creadoPor = input.creado_por ?? null;

  for (let intento = 0; intento < 2; intento += 1) {
    await desactivarEnlacesEvento(
      client,
      input.nombre_evento,
      input.fecha_evento,
    );

    const token = crypto.randomBytes(32).toString("base64url");
    const expiraEn = calcularExpiracionEnlace(input.fecha_evento);

    const { data, error } = await client
      .from(EVENTOS_ENLACES_TABLE)
      .insert({
        token,
        nombre_evento: input.nombre_evento,
        fecha_evento: input.fecha_evento,
        activo: true,
        expira_en: expiraEn,
        creado_por: creadoPor,
      })
      .select(ENLACE_COLUMNS)
      .single();

    if (!error) return data;

    if (error.code === "23505") {
      if (!regenerar) {
        const concurrente = await getEnlaceActivoPorEvento(
          client,
          input.nombre_evento,
          input.fecha_evento,
        );
        if (concurrente) return concurrente;
      }
      continue;
    }

    throw error;
  }

  throw new Error("No se pudo crear el enlace compartido por conflicto concurrente.");
}

async function findEnlacePublico(
  client: EventosClient,
  token: string,
): Promise<EventoEnlaceCompartido | null> {
  if (!esTokenEnlaceValido(token)) return null;
  const { data, error } = await client
    .from(EVENTOS_ENLACES_TABLE)
    .select(ENLACE_COLUMNS)
    .eq("token", token)
    .eq("activo", true)
    .gt("expira_en", new Date().toISOString())
    .maybeSingle();
  if (error) throw error;
  return data ?? null;
}

export async function getEnlacePublicoPorToken(
  token: string,
): Promise<EventoEnlaceCompartido | null> {
  if (!esTokenEnlaceValido(token)) return null;
  const client = createAdminClient();
  return findEnlacePublico(client, token);
}

export async function getVistaEventoPublicoPorToken(
  token: string,
): Promise<VistaEventoPublico | null> {
  if (!esTokenEnlaceValido(token)) return null;
  const client = createAdminClient();
  const enlace = await findEnlacePublico(client, token);
  if (!enlace) return null;

  const rows: InvitadoPublico[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await client
      .from(EVENTOS_INVITADOS_TABLE)
      .select(PUBLIC_GUEST_COLUMNS)
      .eq("nombre_evento", enlace.nombre_evento)
      .eq("fecha_evento", enlace.fecha_evento)
      .order("nombre_invitado", { ascending: true })
      .order("id", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) break;
  }

  return {
    nombre_evento: enlace.nombre_evento,
    fecha_evento: enlace.fecha_evento,
    expira_en: enlace.expira_en,
    invitados: ordenarInvitados(rows),
  };
}

export async function getDeltaEventoPublicoPorToken(
  token: string,
  desdeIso: string,
): Promise<{
  nombre_evento: string;
  fecha_evento: string;
  expira_en: string;
  invitados: InvitadoPublico[];
  total: number;
} | null> {
  if (!esTokenEnlaceValido(token)) return null;
  const client = createAdminClient();
  const enlace = await findEnlacePublico(client, token);
  if (!enlace) return null;

  const countPromise = client
    .from(EVENTOS_INVITADOS_TABLE)
    .select("id", { count: "exact", head: true })
    .eq("nombre_evento", enlace.nombre_evento)
    .eq("fecha_evento", enlace.fecha_evento);

  const fetchDelta = async (): Promise<InvitadoPublico[]> => {
    const rows: InvitadoPublico[] = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data, error } = await client
        .from(EVENTOS_INVITADOS_TABLE)
        .select(PUBLIC_GUEST_COLUMNS)
        .eq("nombre_evento", enlace.nombre_evento)
        .eq("fecha_evento", enlace.fecha_evento)
        .gte("updated_at", desdeIso)
        .order("updated_at", { ascending: true })
        .order("id", { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);
      if (error) throw error;
      rows.push(...(data ?? []));
      if (!data || data.length < PAGE_SIZE) break;
    }
    return rows;
  };

  const [countRes, invitados] = await Promise.all([countPromise, fetchDelta()]);
  if (countRes.error) throw countRes.error;

  return {
    nombre_evento: enlace.nombre_evento,
    fecha_evento: enlace.fecha_evento,
    expira_en: enlace.expira_en,
    invitados,
    total: countRes.count ?? 0,
  };
}
