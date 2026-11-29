import type { Metadata } from "next";
import { getVistaEventoPublicoPorToken } from "@/lib/db/eventos-enlaces";
import { esTokenEnlaceValido } from "@/lib/eventos-enlaces";
import { EnlaceNoDisponible, EventoPublicoView } from "./evento-publico-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Lista de invitados en vivo",
  description: "Vista de solo lectura en tiempo real de la lista de invitados.",
  referrer: "no-referrer",
  robots: {
    index: false,
    follow: false,
  },
};

export default async function VerEventoPublicoPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const vista = esTokenEnlaceValido(token)
    ? await getVistaEventoPublicoPorToken(token)
    : null;

  if (!vista) {
    return <EnlaceNoDisponible />;
  }

  return <EventoPublicoView initialData={vista} token={token} />;
}
