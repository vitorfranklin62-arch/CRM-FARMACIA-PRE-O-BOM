import { NextResponse } from "next/server";
import { requireDona } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { ERRO_SEM_CONFIG } from "@/lib/uazapi";
import { obterConfigUazapi } from "@/lib/uazapi-config";
import { repararWebhookMensagens, urlProducaoDoN8n } from "@/lib/integracao-webhook";

/**
 * POST /api/configuracoes/uazapi/reparar-webhook (só a dona, 3/min)
 * Cria/corrige o webhook de mensagens da instância apontando pro n8n de
 * PRODUÇÃO (N8N_MENSAGEM_WEBHOOK_URL). Idempotente; não toca em outros webhooks.
 */
export async function POST() {
  const dona = await requireDona();
  if (!rateLimit(`reparar-webhook:${dona.id}`, { limit: 3, windowMs: 60_000 }).success) {
    return NextResponse.json({ error: "Aguarde alguns segundos." }, { status: 429 });
  }
  const config = await obterConfigUazapi();
  if (!config) return NextResponse.json({ error: ERRO_SEM_CONFIG }, { status: 400 });
  const url = urlProducaoDoN8n(process.env.N8N_MENSAGEM_WEBHOOK_URL);
  if (!url) {
    return NextResponse.json(
      { error: "Defina N8N_MENSAGEM_WEBHOOK_URL no servidor com a URL de PRODUÇÃO do webhook do n8n (https://…/webhook/…, nunca /webhook-test/)." },
      { status: 400 }
    );
  }
  const r = await repararWebhookMensagens(config, url);
  if (!r.ok) return NextResponse.json({ error: r.erro }, { status: 502 });
  return NextResponse.json({ ok: true, acao: r.acao });
}
