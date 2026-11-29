import { type NextRequest, NextResponse } from "next/server";
import {
  getDeltaEventoPublicoPorToken,
  getVistaEventoPublicoPorToken,
} from "@/lib/db/eventos-enlaces";
import { esTokenEnlaceValido } from "@/lib/eventos-enlaces";

export const dynamic = "force-dynamic";

const PUBLIC_VIEW_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
} as const;

const NOT_FOUND_MESSAGE = "Este enlace no está disponible o ya expiró.";

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: PUBLIC_VIEW_HEADERS });
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  if (!esTokenEnlaceValido(token)) {
    return jsonResponse({ error: NOT_FOUND_MESSAGE }, 404);
  }

  try {
    const desdeRaw = request.nextUrl.searchParams.get("desde")?.trim() ?? "";
    const desdeMs = desdeRaw ? Date.parse(desdeRaw) : Number.NaN;

    if (desdeRaw && !Number.isNaN(desdeMs) && Number.isFinite(desdeMs)) {
      const desdeIso = new Date(desdeMs).toISOString();
      const delta = await getDeltaEventoPublicoPorToken(token, desdeIso);
      if (!delta) {
        return jsonResponse({ error: NOT_FOUND_MESSAGE }, 404);
      }
      return jsonResponse({ ...delta, completo: false });
    }

    const vista = await getVistaEventoPublicoPorToken(token);
    if (!vista) {
      return jsonResponse({ error: NOT_FOUND_MESSAGE }, 404);
    }
    return jsonResponse({
      ...vista,
      total: vista.invitados.length,
      completo: true,
    });
  } catch {
    return jsonResponse(
      { error: "No pudimos cargar la lista del evento. Inténtalo de nuevo." },
      500,
    );
  }
}
