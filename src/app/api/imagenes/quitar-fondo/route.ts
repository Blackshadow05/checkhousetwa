import { NextResponse } from "next/server";
import { getSesionUsuario } from "@/lib/auth/session";
import { puedeEditarImagen } from "@/lib/editar-imagen";
import type { ChromaFondo } from "@/lib/quitar-fondo";

export const maxDuration = 120;

const MODEL = "gemini-nano-banana-2.1";
const RESPALDO_MODEL = "gpt-image-2.5-flare";
const GEMINI_MAX_MS = 75_000;
const RESPALDO_MAX_MS = 40_000;
const MAX_IMAGE_BYTES = 4_000_000;
const NO_STORE = { "Cache-Control": "private, no-store" };

const PROMPT_RESPALDO =
  "Elimina por completo el fondo de esta imagen y déjalo transparente. Conserva intactos y sin ningún cambio al sujeto (personas, personajes y objetos que sostienen) y todas las letras y textos, incluyendo sus contornos, colores, tipografía, posición y tamaño. No agregues, quites ni redibujes nada más; solo retira el fondo.";

function promptGemini(chroma: ChromaFondo) {
  const fondo =
    chroma === "magenta"
      ? "un fondo magenta puro completamente plano, sólido y uniforme (#FF00FF), sin sombras, sin degradados, sin texturas, sin cuadrícula y sin reflejos magenta sobre el sujeto"
      : "un fondo verde chroma key completamente plano, sólido y uniforme (#00FF00), sin sombras, sin degradados, sin texturas, sin cuadrícula y sin reflejos verdes sobre el sujeto";
  const hex = chroma === "magenta" ? "#FF00FF" : "#00FF00";
  return `Elimina por completo el fondo de esta imagen y reemplázalo ÚNICAMENTE por ${fondo}. Conserva intactos y sin ningún cambio al sujeto (personas, personajes y objetos que sostienen) y todas las letras y textos, incluyendo sus contornos, colores, tipografía, posición, proporciones y tamaño exacto. No agregues, quites ni redibujes nada más; solo cambia el fondo a ${hex} sólido.`;
}

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

class FalloEdicion extends Error {
  constructor(
    readonly status: number,
    readonly bloqueado = false,
  ) {
    super(`status ${status}`);
  }
}

type GeminiInlineData = { data?: unknown; mimeType?: unknown; mime_type?: unknown };
type GeminiPart = {
  thought?: unknown;
  inlineData?: GeminiInlineData;
  inline_data?: GeminiInlineData;
};
type GeminiCandidate = {
  finishReason?: unknown;
  content?: { parts?: GeminiPart[] };
};
type GeminiResponse = {
  promptFeedback?: { blockReason?: unknown };
  candidates?: GeminiCandidate[];
};

const RAZONES_BLOQUEO = new Set([
  "SAFETY",
  "IMAGE_SAFETY",
  "PROHIBITED_CONTENT",
  "IMAGE_PROHIBITED_CONTENT",
  "BLOCKLIST",
]);

function extraerImagenGemini(body: GeminiResponse) {
  const blockReason = typeof body?.promptFeedback?.blockReason === "string"
    ? body.promptFeedback.blockReason
    : "";
  if (blockReason) throw new FalloEdicion(422, true);

  const candidate = body?.candidates?.[0];
  const finishReason = typeof candidate?.finishReason === "string" ? candidate.finishReason : "";
  if (RAZONES_BLOQUEO.has(finishReason)) throw new FalloEdicion(422, true);

  const parts = candidate?.content?.parts;
  if (!Array.isArray(parts)) return null;
  for (let i = parts.length - 1; i >= 0; i--) {
    const part = parts[i];
    if (part?.thought === true) continue;
    const inline = part?.inlineData ?? part?.inline_data;
    if (typeof inline?.data === "string" && inline.data) {
      const mimeRaw = inline.mimeType ?? inline.mime_type;
      const mimeType = typeof mimeRaw === "string" && /^image\/(png|jpeg|webp)$/i.test(mimeRaw)
        ? mimeRaw.toLowerCase()
        : "image/png";
      return { data: inline.data, mimeType };
    }
  }
  return null;
}

async function editarConGemini(
  apiKey: string,
  imageBase64: string,
  mimeType: string,
  chroma: ChromaFondo,
) {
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
            parts: [
              { text: promptGemini(chroma) },
              { inlineData: { data: imageBase64, mimeType } },
            ],
          },
        ],
        generationConfig: {
          responseModalities: ["IMAGE"],
          imageConfig: { imageSize: "1K" },
          thinkingConfig: { thinkingLevel: "MEDIUM" },
        },
      }),
    },
  );
  if (!response.ok) throw new FalloEdicion(response.status);
  return extraerImagenGemini((await response.json()) as GeminiResponse);
}

async function editarConRespaldo(
  apiKey: string,
  bytes: ArrayBuffer,
  mimeType: string,
) {
  const form = new FormData();
  form.append("model", RESPALDO_MODEL);
  form.append("prompt", PROMPT_RESPALDO);
  form.append("image", new Blob([bytes], { type: mimeType }), `imagen.${mimeType.split("/")[1]}`);
  form.append("quality", "low");
  form.append("size", "auto");
  form.append("background", "transparent");
  form.append("output_format", "png");
  form.append("moderation", "low");
  form.append("n", "1");

  const response = await fetch("https://api.openai.com/v1/images/edits", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(RESPALDO_MAX_MS),
    body: form,
  });
  if (!response.ok) {
    const detalle = (await response.json().catch(() => null)) as { error?: { code?: unknown } } | null;
    const bloqueado = detalle?.error?.code === "moderation_blocked";
    throw new FalloEdicion(response.status, bloqueado);
  }
  const body = (await response.json()) as { data?: { b64_json?: unknown }[] };
  const b64 = body.data?.[0]?.b64_json;
  if (typeof b64 !== "string" || !b64) return null;
  return b64;
}

export async function POST(request: Request) {
  const usuario = await getSesionUsuario();
  if (!usuario) return fail("Inicia sesión para editar imágenes.", 401);
  if (!puedeEditarImagen(usuario.id)) return fail("No tienes acceso a esta herramienta.", 403);
  const apiKey = process.env.GEMINI_API_KEY?.trim() || process.env.VITE_GEMINI_API_KEY?.trim();
  const respaldoKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey && !respaldoKey) return fail("La edición de imágenes no está configurada en el servidor.", 503);

  const mimeType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
  if (!/^image\/(jpeg|png|webp)$/.test(mimeType)) return fail("El archivo enviado no es una imagen válida.", 415);
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_IMAGE_BYTES) return fail("La imagen es demasiado grande.", 413);

  const chroma: ChromaFondo = request.headers.get("x-chroma-fondo")?.trim().toLowerCase() === "magenta"
    ? "magenta"
    : "green";

  let bytes: ArrayBuffer;
  try {
    bytes = await request.arrayBuffer();
    if (!bytes.byteLength) return fail("No se recibió una imagen.", 400);
    if (bytes.byteLength > MAX_IMAGE_BYTES) return fail("La imagen es demasiado grande.", 413);
  } catch {
    return fail("No se pudo leer la imagen.", 400);
  }

  let limite = false;
  let bloqueado = false;
  let invalida = false;

  if (apiKey) {
    try {
      const imageBase64 = Buffer.from(bytes).toString("base64");
      const resultado = await editarConGemini(apiKey, imageBase64, mimeType, chroma);
      if (resultado) {
        return new Response(Buffer.from(resultado.data, "base64"), {
          headers: {
            ...NO_STORE,
            "Content-Type": resultado.mimeType,
            "X-Fondo-Recorte": "chroma",
            "X-Chroma-Fondo": chroma,
          },
        });
      }
      console.error("quitar-fondo: Gemini no devolvió una imagen");
    } catch (error) {
      if (error instanceof FalloEdicion) {
        limite = error.status === 429;
        bloqueado = error.bloqueado;
        invalida = error.status === 400;
        console.error("quitar-fondo: Gemini respondió", error.status, error.bloqueado ? "blocked" : "");
      } else {
        console.error("quitar-fondo: Gemini falló", error instanceof Error ? error.name : "error");
      }
    }
  }

  if (respaldoKey) {
    try {
      const b64 = await editarConRespaldo(respaldoKey, bytes, mimeType);
      if (b64) {
        return new Response(Buffer.from(b64, "base64"), {
          headers: {
            ...NO_STORE,
            "Content-Type": "image/png",
            "X-Fondo-Recorte": "transparente",
          },
        });
      }
      console.error("quitar-fondo: OpenAI no devolvió una imagen");
    } catch (error) {
      if (error instanceof FalloEdicion) {
        limite = (limite || !apiKey) && error.status === 429;
        bloqueado = bloqueado || error.bloqueado;
        invalida = invalida || error.status === 400;
        console.error("quitar-fondo: OpenAI respondió", error.status, error.bloqueado ? "blocked" : "");
      } else {
        console.error("quitar-fondo: OpenAI falló", error instanceof Error ? error.name : "error");
      }
    }
  }

  if (bloqueado) {
    return fail("La IA no permite editar esta imagen (contenido protegido o sensible). Prueba con otra.", 422);
  }
  if (limite) {
    return fail("Se alcanzó el límite de ediciones. Inténtalo en unos minutos.", 429);
  }
  if (invalida) {
    return fail("La IA no pudo procesar esta imagen. Prueba con otra.", 422);
  }
  return fail("No se pudo editar la imagen. Inténtalo de nuevo.", 502);
}
