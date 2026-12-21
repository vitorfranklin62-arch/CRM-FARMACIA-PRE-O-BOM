/**
 * Webhook de mensagens da instância (uazapi → n8n): análise e reparo seguros.
 *
 * Regras:
 *  - A URL de PRODUÇÃO do n8n vem de N8N_MENSAGEM_WEBHOOK_URL (o caminho dela
 *    funciona como senha; nunca vai pra tela nem pro log).
 *  - URL de teste do n8n (`/webhook-test/`) nunca é aceita como destino.
 *  - O reparo só mexe no webhook que aponta pra URL esperada (ou cria um novo).
 *    Outros webhooks legítimos da instância não são tocados.
 *  - Só repara com a instância conectada (o monitor decide isso).
 */
import { chamarUazapi, respostaSegura, type ConfigUazapi } from "@/lib/uazapi";

export const EVENTOS_MENSAGENS = ["messages"];
/** Mensagens mandadas pela API (a própria IA/CRM) não voltam como evento: evita eco e loop. */
export const EXCLUIR_MENSAGENS = ["wasSentByApi"];

export type SituacaoWebhook =
  | "ok"
  | "ausente"
  | "inativo"
  | "sem_evento_messages"
  | "destino_de_teste"
  | "destino_diferente"
  | "sem_referencia"
  | "ilegivel";

export type AnaliseWebhook = {
  situacao: SituacaoWebhook;
  /** Id do webhook que deve ser atualizado no reparo (quando existe um parecido). */
  idParaAtualizar: string | null;
  detalhe: string;
};

type WebhookBruto = { id?: unknown; url?: unknown; enabled?: unknown; events?: unknown };

/** Valida a URL de produção configurada. null = inválida/ausente. */
export function urlProducaoDoN8n(valor: string | undefined | null): string | null {
  const texto = (valor ?? "").trim();
  if (!texto) return null;
  try {
    const u = new URL(texto);
    if (u.protocol !== "https:" || u.username || u.password) return null;
    if (/webhook-test/i.test(u.pathname)) return null;
    if (!/\/webhook\//i.test(u.pathname)) return null;
    return u.toString();
  } catch {
    return null;
  }
}

function igualUrl(a: string, b: string): boolean {
  try {
    const x = new URL(a);
    const y = new URL(b);
    return x.origin === y.origin && x.pathname.replace(/\/+$/, "") === y.pathname.replace(/\/+$/, "");
  } catch {
    return false;
  }
}

function lista(dados: unknown): WebhookBruto[] {
  const itens = Array.isArray(dados) ? dados : dados ? [dados] : [];
  return itens.filter((w): w is WebhookBruto => !!w && typeof w === "object" && typeof (w as WebhookBruto).url === "string");
}

function eventosDe(w: WebhookBruto): string[] {
  return Array.isArray(w.events) ? w.events.filter((e): e is string => typeof e === "string") : [];
}

/**
 * Decide, só com o que a uazapi devolveu, se o webhook de mensagens está certo.
 * `urlEsperada` = URL de produção do n8n (null quando o CRM não a conhece).
 */
export function analisarWebhookMensagens(dados: unknown, urlEsperada: string | null): AnaliseWebhook {
  if (dados === null || dados === undefined) return { situacao: "ilegivel", idParaAtualizar: null, detalhe: "Não foi possível ler os webhooks da instância." };
  const todos = lista(dados);
  const comMensagens = todos.filter((w) => eventosDe(w).includes("messages"));

  const teste = todos.find((w) => /webhook-test/i.test(String(w.url)));
  if (teste && !comMensagens.some((w) => !/webhook-test/i.test(String(w.url)) && w.enabled !== false)) {
    return {
      situacao: "destino_de_teste",
      idParaAtualizar: typeof teste.id === "string" ? teste.id : null,
      detalhe: "O webhook de mensagens aponta para a URL de TESTE do n8n (só funciona com o editor aberto). Precisa apontar para a URL de produção.",
    };
  }

  if (!urlEsperada) {
    const ativo = comMensagens.find((w) => w.enabled !== false);
    if (ativo) return { situacao: "sem_referencia", idParaAtualizar: null, detalhe: "Há webhook ativo com \"messages\", mas o CRM não conhece a URL de produção esperada (N8N_MENSAGEM_WEBHOOK_URL), então não dá para confirmar o destino." };
    return { situacao: comMensagens.length ? "inativo" : "ausente", idParaAtualizar: null, detalhe: comMensagens.length ? "O webhook de mensagens está desativado." : "Nenhum webhook de mensagens cadastrado na instância." };
  }

  const alvo = todos.find((w) => igualUrl(String(w.url), urlEsperada));
  if (!alvo) {
    return {
      situacao: comMensagens.length ? "destino_diferente" : "ausente",
      idParaAtualizar: null,
      detalhe: comMensagens.length
        ? "Existe webhook de mensagens, mas ele NÃO aponta para a URL de produção do n8n esperada."
        : "Nenhum webhook de mensagens cadastrado na instância.",
    };
  }
  const id = typeof alvo.id === "string" ? alvo.id : null;
  if (alvo.enabled === false) return { situacao: "inativo", idParaAtualizar: id, detalhe: "O webhook do n8n existe, mas está desativado." };
  if (!eventosDe(alvo).includes("messages")) return { situacao: "sem_evento_messages", idParaAtualizar: id, detalhe: "O webhook do n8n existe, mas não recebe o evento \"messages\"." };
  return { situacao: "ok", idParaAtualizar: id, detalhe: "Webhook de mensagens ativo e apontando para o n8n de produção." };
}

export type ResultadoReparo =
  | { ok: true; acao: "nada" | "criado" | "atualizado" }
  | { ok: false; erro: string };

/**
 * Cria ou corrige SÓ o webhook do n8n. Idempotente: se já está certo, não faz nada.
 * Escrita na uazapi nunca é repetida automaticamente (chamarUazapi já garante).
 */
export async function repararWebhookMensagens(config: ConfigUazapi, urlEsperada: string): Promise<ResultadoReparo> {
  const atual = await chamarUazapi(config, "/webhook");
  if (!atual.ok) return { ok: false, erro: atual.erro || `A uazapi não listou os webhooks (HTTP ${atual.status}).` };
  // A uazapi devolve corpo `null` (não lista vazia) quando a instância não tem webhook algum.
  const analise = analisarWebhookMensagens(atual.dados ?? [], urlEsperada);
  if (analise.situacao === "ok") return { ok: true, acao: "nada" };

  const corpo = {
    ...(analise.idParaAtualizar ? { action: "update", id: analise.idParaAtualizar } : { action: "add" }),
    enabled: true,
    url: urlEsperada,
    events: EVENTOS_MENSAGENS,
    excludeMessages: EXCLUIR_MENSAGENS,
  };
  const salvo = await chamarUazapi(config, "/webhook", { method: "POST", body: corpo });
  if (!salvo.ok) return { ok: false, erro: `${salvo.erro} ${JSON.stringify(respostaSegura(salvo.detalhe) ?? "").slice(0, 160)}`.trim() };
  return { ok: true, acao: analise.idParaAtualizar ? "atualizado" : "criado" };
}
