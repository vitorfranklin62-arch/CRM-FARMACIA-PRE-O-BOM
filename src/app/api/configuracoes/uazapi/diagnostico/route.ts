import { NextResponse } from "next/server";
import { requireDona } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/rate-limit";
import {
  chamarUazapi,
  consultarStatus,
  ERRO_SEM_CONFIG,
  hostDoServidor,
  interpretarEstado,
  interpretarWebhooks,
} from "@/lib/uazapi";
import { analisarWebhookMensagens, urlProducaoDoN8n } from "@/lib/integracao-webhook";
import { obterConfigUazapi } from "@/lib/uazapi-config";
import {
  causaProvavel,
  checkBanco,
  checkFluxoMensagens,
  checkInstancia,
  checkN8n,
  checkServidor,
  checkSessao,
  checkWebhookDestino,
  checkWebhooks,
  type Check,
} from "@/lib/diagnostico-whatsapp";

export const dynamic = "force-dynamic";

async function medir<T>(fn: () => Promise<T>): Promise<{ valor: T; ms: number }> {
  const inicio = Date.now();
  const valor = await fn();
  return { valor, ms: Date.now() - inicio };
}

/** n8n expõe GET /healthz (documentado pelo n8n) — não precisa de credencial. */
async function saudeN8n(): Promise<{ status: number | null; ms: number | null; configurado: boolean }> {
  const base = process.env.N8N_BASE_URL?.trim().replace(/\/+$/, "");
  if (!base || !/^https?:\/\//.test(base)) return { status: null, ms: null, configurado: false };
  const inicio = Date.now();
  try {
    const res = await fetch(`${base}/healthz`, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
    return { status: res.status, ms: Date.now() - inicio, configurado: true };
  } catch {
    return { status: null, ms: Date.now() - inicio, configurado: true };
  }
}

/**
 * GET /api/configuracoes/uazapi/diagnostico
 * Roda verificações seguras (só leitura) em cada peça da integração e devolve
 * o resultado de cada uma, mais a causa mais provável. Não mostra token,
 * conteúdo de mensagem nem dado de cliente. Só a dona; até 6 por minuto.
 */
export async function GET() {
  const usuario = await requireDona();
  const limite = rateLimit(`diagnostico-whatsapp:${usuario.id}`, { limit: 6, windowMs: 60_000 });
  if (!limite.success) return NextResponse.json({ error: "Aguarde alguns segundos antes de rodar o diagnóstico de novo." }, { status: 429 });

  const config = await obterConfigUazapi();
  if (!config) return NextResponse.json({ error: ERRO_SEM_CONFIG, configurado: false }, { status: 400 });
  const servidor = hostDoServidor(config.baseUrl);
  const service = createServiceClient();

  const [status, webhooks, n8n, banco, recebida, enviada] = await Promise.all([
    medir(() => consultarStatus(config, { forcar: true })),
    chamarUazapi(config, "/webhook"),
    saudeN8n(),
    medir(async () => (await service.from("configuracoes").select("chave").limit(1)).error === null),
    service.from("mensagens").select("criado_em").eq("remetente", "cliente").order("criado_em", { ascending: false }).limit(1).maybeSingle(),
    service.from("mensagens").select("criado_em").in("remetente", ["ia", "funcionaria"]).order("criado_em", { ascending: false }).limit(1).maybeSingle(),
  ]);

  const estado = status.valor.ok ? interpretarEstado(status.valor.dados) : null;
  const checks: Check[] = [
    checkServidor(status.valor.status, status.ms, servidor),
    checkInstancia(status.valor.status, servidor),
    checkSessao(estado),
    checkWebhookDestino(
      webhooks.ok ? analisarWebhookMensagens(webhooks.dados ?? [], urlProducaoDoN8n(process.env.N8N_MENSAGEM_WEBHOOK_URL)) : { situacao: "ilegivel", idParaAtualizar: null, detalhe: "" },
      checkWebhooks(webhooks.ok ? interpretarWebhooks(webhooks.dados) : null, webhooks.ok ? null : webhooks.status)
    ),
    checkN8n(n8n.status, n8n.ms, n8n.configurado),
    checkBanco(banco.valor, banco.ms),
    checkFluxoMensagens(
      (recebida.data as { criado_em?: string } | null)?.criado_em ?? null,
      (enviada.data as { criado_em?: string } | null)?.criado_em ?? null
    ),
  ];

  return NextResponse.json({
    servidor,
    executadoEm: new Date().toISOString(),
    checks,
    causaProvavel: causaProvavel(checks),
    webhooks: webhooks.ok ? interpretarWebhooks(webhooks.dados) : [],
    reparoDisponivel: !!urlProducaoDoN8n(process.env.N8N_MENSAGEM_WEBHOOK_URL),
  });
}
