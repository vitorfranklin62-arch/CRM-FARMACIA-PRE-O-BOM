import { NextResponse } from "next/server";
import { authorizeWebhook } from "@/lib/webhook-auth";
import { executarMonitor } from "@/lib/integracao-monitor";

export const dynamic = "force-dynamic";

/**
 * POST /api/automacoes/monitor-integracao
 * Batida do agendador (n8n, a cada 5 min, com N8N_WEBHOOK_SECRET). Confere a
 * integração e recria o webhook do n8n se a instância estiver conectada e ele
 * tiver sumido (com limite de tentativas). Não envia mensagens a clientes.
 */
export async function POST(request: Request) {
  const unauthorized = authorizeWebhook(request, { limit: 20, windowMs: 60_000 });
  if (unauthorized) return unauthorized;
  const estado = await executarMonitor();
  return NextResponse.json({ ok: estado.falhas.length === 0, falhas: estado.falhas, webhook: estado.webhook, sessao: estado.sessao, ultimoReparo: estado.ultimoReparo });
}
