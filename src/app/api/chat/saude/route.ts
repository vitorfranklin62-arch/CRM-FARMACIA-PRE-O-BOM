import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { lerEstadoSalvo } from "@/lib/integracao-monitor";
import { avaliarAlertaRecebimento } from "@/lib/alerta-recebimento";

export const dynamic = "force-dynamic";

/** GET /api/chat/saude — alerta discreto do Chat (qualquer usuário ativo). Sem dados de cliente. */
export async function GET() {
  await requireUser();
  const service = createServiceClient();
  const desde = new Date(Date.now() - 14 * 86_400_000).toISOString();
  const [ultima, volume, saude] = await Promise.all([
    service.from("mensagens").select("criado_em").eq("remetente", "cliente").order("criado_em", { ascending: false }).limit(1).maybeSingle(),
    service.from("mensagens").select("id", { count: "exact", head: true }).eq("remetente", "cliente").gte("criado_em", desde),
    lerEstadoSalvo(),
  ]);
  const alerta = avaliarAlertaRecebimento({
    agora: new Date(),
    ultimaRecebidaEm: (ultima.data as { criado_em?: string } | null)?.criado_em ?? null,
    recebidas14d: volume.count ?? 0,
    saude,
  });
  return NextResponse.json({ alerta });
}
