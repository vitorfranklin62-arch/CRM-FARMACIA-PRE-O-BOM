/**
 * Monitor da integração (WhatsApp → uazapi → n8n → CRM). Roda a cada ~5 min
 * (batida do n8n em /api/automacoes/monitor-integracao) e:
 *  - confere servidor, token, sessão, webhook de mensagens e banco;
 *  - guarda o resultado em `configuracoes` (chave integracao_saude) pro alerta do Chat;
 *  - se a instância está conectada e o webhook sumiu/está errado, recria SÓ o
 *    webhook do n8n — no máximo 3 vezes por hora, nunca em loop.
 * Nunca envia mensagem a cliente e nunca guarda token nem conteúdo de conversa.
 */
import { createServiceClient } from "@/lib/supabase/server";
import { consultarStatus, hostDoServidor, interpretarEstado } from "@/lib/uazapi";
import { chamarUazapi } from "@/lib/uazapi";
import { obterConfigUazapi } from "@/lib/uazapi-config";
import { analisarWebhookMensagens, repararWebhookMensagens, urlProducaoDoN8n, type SituacaoWebhook } from "@/lib/integracao-webhook";
import type { SaudeMonitor } from "@/lib/alerta-recebimento";

export const CHAVE_SAUDE = "integracao_saude";
const MAX_REPAROS_POR_HORA = 3;
const INTERVALO_MIN_REPARO_MS = 5 * 60_000;

export type EstadoSalvo = SaudeMonitor & {
  sessao: string | null;
  webhook: SituacaoWebhook | null;
  ultimoErro: string | null;
  /** Instantes (ISO) dos reparos automáticos da última hora. */
  reparos: string[];
  ultimoReparo: { quando: string; resultado: string } | null;
};

/** Decide se pode tentar um reparo agora (limites contra loop). Pura, testável. */
export function podeReparar(reparos: string[], agora: Date): { pode: boolean; motivo?: string } {
  const naHora = reparos.filter((r) => agora.getTime() - new Date(r).getTime() < 3_600_000);
  if (naHora.length >= MAX_REPAROS_POR_HORA) return { pode: false, motivo: "limite de 3 reparos por hora atingido" };
  const ultimo = naHora.map((r) => new Date(r).getTime()).sort((a, b) => b - a)[0];
  if (ultimo && agora.getTime() - ultimo < INTERVALO_MIN_REPARO_MS) return { pode: false, motivo: "aguardando o intervalo mínimo entre reparos" };
  return { pode: true };
}

export async function lerEstadoSalvo(): Promise<EstadoSalvo | null> {
  const { data } = await createServiceClient().from("configuracoes").select("valor").eq("chave", CHAVE_SAUDE).maybeSingle();
  try {
    return data?.valor ? (JSON.parse(data.valor as string) as EstadoSalvo) : null;
  } catch {
    return null;
  }
}

async function salvar(estado: EstadoSalvo) {
  await createServiceClient()
    .from("configuracoes")
    .upsert({ chave: CHAVE_SAUDE, valor: JSON.stringify(estado), tipo: "json", atualizado_em: new Date().toISOString() }, { onConflict: "chave" });
}

export async function executarMonitor(agora = new Date()): Promise<EstadoSalvo> {
  const anterior = await lerEstadoSalvo();
  const reparos = (anterior?.reparos ?? []).filter((r) => agora.getTime() - new Date(r).getTime() < 3_600_000);
  const estado: EstadoSalvo = {
    verificadoEm: agora.toISOString(),
    falhas: [],
    sessao: null,
    webhook: null,
    ultimoErro: null,
    reparos,
    ultimoReparo: anterior?.ultimoReparo ?? null,
  };

  const config = await obterConfigUazapi();
  if (!config) {
    estado.falhas.push("instancia");
    estado.ultimoErro = "Credenciais da uazapi não configuradas.";
    await salvar(estado);
    return estado;
  }

  const status = await consultarStatus(config, { forcar: true });
  if (!status.ok) {
    estado.falhas.push(status.status === 401 || status.status === 403 || status.status === 404 ? "instancia" : "servidor");
    estado.ultimoErro = `uazapi ${hostDoServidor(config.baseUrl)}: HTTP ${status.status || "sem resposta"}`;
    await salvar(estado);
    return estado;
  }

  const sessao = interpretarEstado(status.dados);
  estado.sessao = sessao.situacao;
  if (sessao.situacao !== "conectado") estado.falhas.push("sessao");

  const webhooks = await chamarUazapi(config, "/webhook");
  const urlEsperada = urlProducaoDoN8n(process.env.N8N_MENSAGEM_WEBHOOK_URL);
  if (webhooks.ok) {
    // uazapi devolve `null` quando não há nenhum webhook: isso é lista vazia, não erro de leitura.
    let analise = analisarWebhookMensagens(webhooks.dados ?? [], urlEsperada);
    estado.webhook = analise.situacao;
    const reparavel = ["ausente", "inativo", "sem_evento_messages", "destino_de_teste", "destino_diferente"].includes(analise.situacao);
    // Só repara com a sessão conectada e com URL de produção conhecida e válida.
    if (reparavel && urlEsperada && sessao.situacao === "conectado") {
      const limite = podeReparar(reparos, agora);
      if (limite.pode) {
        const r = await repararWebhookMensagens(config, urlEsperada);
        estado.reparos.push(agora.toISOString());
        estado.ultimoReparo = { quando: agora.toISOString(), resultado: r.ok ? r.acao : `falhou: ${r.erro.slice(0, 120)}` };
        if (r.ok) {
          const de_novo = await chamarUazapi(config, "/webhook");
          analise = de_novo.ok ? analisarWebhookMensagens(de_novo.dados ?? [], urlEsperada) : analise;
          estado.webhook = analise.situacao;
        }
      } else {
        estado.ultimoErro = `Webhook ${analise.situacao}: ${limite.motivo}.`;
      }
    }
    if (estado.webhook && !["ok", "sem_referencia"].includes(estado.webhook)) estado.falhas.push("webhook");
  } else {
    estado.ultimoErro = `Não foi possível ler os webhooks (HTTP ${webhooks.status}).`;
  }

  await salvar(estado);
  return estado;
}
