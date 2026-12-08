import { NextResponse } from "next/server";
import { getSesionUsuario } from "@/lib/auth/session";
import {
  normalizarInvitadosEscaneados,
  normalizarTipoInvitado,
  type TipoInvitado,
} from "@/lib/eventos-invitados";

export const maxDuration = 60;

const MODEL = "gemini-4-hydrogen";
const RESPALDO_MODEL = "gpt-6-luna";
const GEMINI_MAX_MS = 42_000;
const RESPALDO_MAX_MS = 16_000;
const MAX_FILE_BYTES = 4_500_000;
const NO_STORE = { "Cache-Control": "private, no-store" };

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    invitados: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          nombre_invitado: {
            type: "string",
            description: "Nombre y apellidos exactos tal como aparecen en el archivo, sin corregir ni inventar.",
          },
          id_invitado: {
            type: ["string", "null"],
            description: "Cédula, documento o ID exacto si aparece en la lista; null si no hay ID.",
          },
          placa: {
            type: ["string", "null"],
            description: "Placa de vehículo si aparece en la lista; null si no hay.",
          },
          nota: {
            type: ["string", "null"],
            description:
              "Nota corta, empresa, servicio, cargo u observación si aparece en la lista para esta persona (sin repetir nombre, ID ni placa); null si no hay.",
          },
          duda_nombre: {
            type: "boolean",
            description: "true si alguna letra del nombre o apellido se ve borrosa, cortada o dudosa.",
          },
          duda_id: {
            type: "boolean",
            description: "true si algún dígito o carácter del ID se ve borroso o dudoso.",
          },
          motivo_duda: {
            type: ["string", "null"],
            description: "Nota corta (máx. 60 caracteres) explicando la duda si duda_nombre o duda_id es true; null si no hay duda.",
          },
        },
        required: [
          "nombre_invitado",
          "id_invitado",
          "placa",
          "nota",
          "duda_nombre",
          "duda_id",
          "motivo_duda",
        ],
      },
    },
  },
  required: ["invitados"],
};

function buildPrompt(tipoHint: TipoInvitado) {
  const esProveedor = tipoHint === "Proveedor";
  return [
    esProveedor
      ? "Extrae TODAS las personas de esta lista de proveedores, contratistas o personal de servicio visibles en este archivo (imagen o documento PDF; si es un PDF, recorre todas sus páginas: hoja de cálculo, documento impreso, lista manuscrita o captura de pantalla)."
      : "Extrae TODOS los invitados o asistentes visibles en este archivo (imagen o documento PDF; si es un PDF, recorre todas sus páginas: hoja de cálculo, documento impreso, lista manuscrita o captura de pantalla).",
    "REGLA ESTRICTA DE FIDELIDAD: Transcribe cada nombre y apellido EXACTAMENTE letra por letra tal como está escrito en el archivo.",
    "NUNCA inventes nombres, NUNCA completes apellidos faltantes, NUNCA corrijas la ortografía ni agregues o quites tildes que no estén en el archivo (si un nombre aparece sin tilde o con una grafía poco común, déjalo exacto).",
    "Si existe una columna o dato de cédula, pasaporte o ID de la persona, colócalo en id_invitado exactamente como aparece; si no hay ID, usa null.",
    "Si existe una columna o dato de placa vehicular, colócalo en placa; si no hay, usa null.",
    esProveedor
      ? "Si existe una columna o texto asociado con empresa, servicio, rol, área u observación del proveedor, colócalo brevemente en nota (sin repetir nombre, cédula ni placa); si no hay, usa null."
      : "Si existe una columna o texto asociado con notas, observaciones, comentarios, grupo o mesa para la persona, colócalo brevemente en nota (sin repetir nombre, cédula ni placa); si no hay, usa null.",
    "Ignora encabezados, títulos del evento, números de fila (#, 1, 2, 3...), contadores y texto que no corresponda a una persona.",
    "DETECCIÓN DE DUDAS: Marca duda_nombre=true si cualquier parte del nombre o apellido es borrosa, parcialmente cortada, ilegible, ambigua o genera cualquier duda al leerla. Marca duda_id=true si el ID tiene algún carácter dudoso o borroso. Si marcaste duda_nombre o duda_id como true, escribe en motivo_duda una nota breve de qué parte causó duda; si la lectura es clara, usa false y null.",
  ].join(" ");
}

class FalloLectura extends Error {
  constructor(readonly status: number) {
    super(`status ${status}`);
  }
}

function responseText(body: unknown) {
  const parts = (
    body as {
      candidates?: {
        content?: { parts?: { text?: unknown; thought?: unknown }[] };
      }[];
    }
  )?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return "";
  return parts
    .filter((part) => part?.thought !== true)
    .map((part) => (typeof part?.text === "string" ? part.text : ""))
    .join("")
    .trim();
}

function outputText(body: unknown) {
  const output = (
    body as { output?: { content?: { type?: unknown; text?: unknown }[] }[] }
  )?.output;
  if (!Array.isArray(output)) return "";
  return output
    .flatMap((item) => (Array.isArray(item?.content) ? item.content : []))
    .map((part) =>
      part?.type === "output_text" && typeof part.text === "string"
        ? part.text
        : "",
    )
    .join("")
    .trim();
}

function invitadosDesde(text: string, tipoPorDefecto: TipoInvitado) {
  if (!text) return [];
  try {
    return normalizarInvitadosEscaneados(JSON.parse(text), tipoPorDefecto);
  } catch {
    return [];
  }
}

async function leerConGemini(
  apiKey: string,
  image: string,
  mimeType: string,
  tipoHint: TipoInvitado,
) {
  const prompt = buildPrompt(tipoHint);
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      signal: AbortSignal.timeout(GEMINI_MAX_MS),
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [{ text: prompt }, { inlineData: { data: image, mimeType } }],
          },
        ],
        generationConfig: {
          responseMimeType: "application/json",
          responseJsonSchema: SCHEMA,
          mediaResolution: "MEDIA_RESOLUTION_HIGH",
          thinkingConfig: { thinkingLevel: "MEDIUM" },
        },
      }),
    },
  );
  if (!response.ok) throw new FalloLectura(response.status);
  return invitadosDesde(responseText(await response.json()), tipoHint);
}

async function leerConRespaldo(
  apiKey: string,
  data: string,
  mimeType: string,
  tipoHint: TipoInvitado,
) {
  const prompt = buildPrompt(tipoHint);
  const mediaPart =
    mimeType === "application/pdf"
      ? {
          type: "input_file",
          filename:
            tipoHint === "Proveedor"
              ? "lista-proveedores.pdf"
              : "lista-invitados.pdf",
          file_data: `data:application/pdf;base64,${data}`,
        }
      : {
          type: "input_image",
          image_url: `data:${mimeType};base64,${data}`,
        };

  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    signal: AbortSignal.timeout(RESPALDO_MAX_MS),
    body: JSON.stringify({
      model: RESPALDO_MODEL,
      reasoning: { effort: "none" },
      input: [
        {
          role: "user",
          content: [{ type: "input_text", text: prompt }, mediaPart],
        },
      ],
      text: {
        format: {
          type: "json_schema",
          name: "lista_invitados",
          strict: true,
          schema: SCHEMA,
        },
      },
    }),
  });
  if (!response.ok) throw new FalloLectura(response.status);
  return invitadosDesde(outputText(await response.json()), tipoHint);
}

export async function POST(request: Request) {
  if (!(await getSesionUsuario())) {
    return fail("Inicia sesión para escanear la lista.", 401);
  }
  const apiKey =
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.VITE_GEMINI_API_KEY?.trim();
  const respaldoKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey && !respaldoKey) {
    return fail("El escaneo con IA no está configurado en el servidor.", 503);
  }

  let tipoQuery: string | null = null;
  try {
    tipoQuery = new URL(request.url).searchParams.get("tipo");
  } catch {
    tipoQuery = null;
  }
  const tipoHint: TipoInvitado =
    normalizarTipoInvitado(request.headers.get("x-evento-tipo")) ??
    normalizarTipoInvitado(tipoQuery) ??
    "Invitado";

  const mimeType =
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ??
    "";
  const esPdf = mimeType === "application/pdf";
  if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(mimeType)) {
    return fail("El archivo enviado no es una imagen ni un PDF válido.", 415);
  }
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_FILE_BYTES) {
    return fail("El archivo es demasiado grande (máximo 4.5 MB).", 413);
  }

  let fileBase64: string;
  try {
    const bytes = await request.arrayBuffer();
    if (!bytes.byteLength) return fail("No se recibió un archivo.", 400);
    if (bytes.byteLength > MAX_FILE_BYTES) {
      return fail("El archivo es demasiado grande (máximo 4.5 MB).", 413);
    }
    const buffer = Buffer.from(bytes);
    if (esPdf && !buffer.subarray(0, 1024).includes("%PDF-")) {
      return fail("El archivo enviado no es un PDF válido.", 415);
    }
    fileBase64 = buffer.toString("base64");
  } catch {
    return fail("No se pudo leer el archivo.", 400);
  }

  const etiquetaPlural = tipoHint === "Proveedor" ? "proveedores" : "invitados";
  const sinInvitadosMsg = esPdf
    ? `No encontramos nombres de ${etiquetaPlural} en este PDF.`
    : `No encontramos nombres de ${etiquetaPlural} en la imagen. Prueba con otra foto más clara.`;

  let limite = false;
  if (apiKey) {
    try {
      const invitados = await leerConGemini(apiKey, fileBase64, mimeType, tipoHint);
      if (invitados.length) {
        return NextResponse.json({ invitados }, { headers: NO_STORE });
      }
      if (!respaldoKey) {
        return fail(sinInvitadosMsg, 422);
      }
      console.error("scan-eventos: Gemini no devolvió invitados");
    } catch (error) {
      limite = error instanceof FalloLectura && error.status === 429;
      console.error(
        "scan-eventos: Gemini falló",
        error instanceof FalloLectura
          ? error.status
          : error instanceof Error
            ? error.name
            : "error",
      );
    }
  }
  if (respaldoKey) {
    try {
      const invitados = await leerConRespaldo(respaldoKey, fileBase64, mimeType, tipoHint);
      if (invitados.length) {
        return NextResponse.json({ invitados }, { headers: NO_STORE });
      }
      return fail(sinInvitadosMsg, 422);
    } catch (error) {
      limite =
        (limite || !apiKey) &&
        error instanceof FalloLectura &&
        error.status === 429;
      console.error(
        "scan-eventos: OpenAI falló",
        error instanceof FalloLectura
          ? error.status
          : error instanceof Error
            ? error.name
            : "error",
      );
    }
  }
  return limite
    ? fail("Se alcanzó el límite de escaneos. Inténtalo en unos minutos.", 429)
    : fail("No se pudo leer el archivo. Inténtalo de nuevo.", 502);
}
