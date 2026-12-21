/**
 * Regras do "Centro de diagnóstico" (Configurações → Diagnóstico da integração).
 * Funções puras: recebem o que cada verificação encontrou e devolvem um
 * resultado legível. Nada aqui carrega token, conteúdo de mensagem ou dado de
 * cliente — só estados, horários e contagens.
 */
import type { EstadoWhatsapp, WebhookResumo } from "@/lib/uazapi";
import type { AnaliseWebhook } from "@/lib/integracao-webhook";

export type NivelCheck = "ok" | "alerta" | "falha" | "ignorado";

export type Check = {
  id: string;
  nome: string;
  nivel: NivelCheck;
  detalhe: string;
  latenciaMs?: number | null;
};

export function checkServidor(statusHttp: number, latenciaMs: number, servidor: string): Check {
  const alcancou = statusHttp > 0 && statusHttp !== 502 && statusHttp !== 503 && statusHttp !== 504;
  return {
    id: "servidor",
    nome: "Servidor uazapi",
    nivel: alcancou ? "ok" : "falha",
    detalhe: alcancou ? `${servidor} respondeu.` : `${servidor} não respondeu (HTTP ${statusHttp || "sem resposta"}).`,
    latenciaMs,
  };
}

export function checkInstancia(statusHttp: number, servidor: string): Check {
  if (statusHttp >= 200 && statusHttp < 300) {
    return { id: "instancia", nome: "Instância autenticada", nivel: "ok", detalhe: "O token da instância foi aceito." };
  }
  if (statusHttp === 401 || statusHttp === 403 || statusHttp === 404) {
    return {
      id: "instancia",
      nome: "Instância autenticada",
      nivel: "falha",
      detalhe: `O servidor ${servidor} recusou o token (HTTP ${statusHttp}). A instância não existe neste servidor ou o token é de outra assinatura.`,
    };
  }
  return { id: "instancia", nome: "Instância autenticada", nivel: "ignorado", detalhe: "Não deu pra verificar (servidor sem resposta)." };
}

export function checkSessao(estado: EstadoWhatsapp | null): Check {
  const base = { id: "sessao", nome: "Sessão do WhatsApp" };
  if (!estado) return { ...base, nivel: "ignorado", detalhe: "Não deu pra verificar." };
  const desde = estado.ultimaDesconexao.quando ? ` Última queda: ${estado.ultimaDesconexao.quando}` : "";
  const motivo = estado.ultimaDesconexao.motivo ? ` (${estado.ultimaDesconexao.motivo}).` : desde ? "." : "";
  switch (estado.situacao) {
    case "conectado":
      return { ...base, nivel: "ok", detalhe: `Conectado${estado.perfil.numero ? ` como ${estado.perfil.numero}` : ""}.` };
    case "conectando":
      return { ...base, nivel: "alerta", detalhe: "Aguardando o celular ler o QR code / código." };
    case "hibernado":
      return { ...base, nivel: "falha", detalhe: `Sessão hibernada: o número não envia nem recebe.${desde}${motivo}` };
    case "desconectado":
      return { ...base, nivel: "falha", detalhe: `Desconectado: precisa conectar de novo.${desde}${motivo}` };
    default:
      return { ...base, nivel: "ignorado", detalhe: "Não deu pra verificar." };
  }
}

export function checkWebhooks(webhooks: WebhookResumo[] | null, statusHttp: number | null): Check {
  const base = { id: "webhook", nome: "Webhook (WhatsApp → n8n)" };
  if (!webhooks) return { ...base, nivel: "ignorado", detalhe: `Não deu pra ler os webhooks${statusHttp ? ` (HTTP ${statusHttp})` : ""}.` };
  const mensagens = webhooks.filter((w) => w.ativo && w.recebeMensagens);
  if (!mensagens.length) {
    return { ...base, nivel: "falha", detalhe: "Nenhum webhook ativo envia o evento \"messages\": as mensagens dos clientes não chegam na IA nem no Chat." };
  }
  const comErro = mensagens.find((w) => w.ultimoErro);
  if (comErro) {
    return { ...base, nivel: "alerta", detalhe: `Ativo para ${comErro.destino}, mas a última entrega falhou: ${comErro.ultimoErro}` };
  }
  return { ...base, nivel: "ok", detalhe: `Ativo para ${mensagens.map((w) => w.destino).join(", ")}.` };
}

/**
 * Webhook conferido contra a URL de PRODUÇÃO do n8n (N8N_MENSAGEM_WEBHOOK_URL).
 * Sem essa referência, cai na checagem genérica (existe webhook com "messages").
 */
export function checkWebhookDestino(analise: AnaliseWebhook, generico: Check): Check {
  const base = { id: "webhook", nome: "Webhook (WhatsApp → n8n)" };
  if (analise.situacao === "sem_referencia" || analise.situacao === "ilegivel") return generico;
  if (analise.situacao === "ok") {
    return generico.nivel === "alerta" ? generico : { ...base, nivel: "ok", detalhe: analise.detalhe };
  }
  return { ...base, nivel: "falha", detalhe: analise.detalhe };
}

export function checkN8n(statusHttp: number | null, latenciaMs: number | null, configurado: boolean): Check {
  const base = { id: "n8n", nome: "n8n (automação)" };
  if (!configurado) return { ...base, nivel: "ignorado", detalhe: "N8N_BASE_URL não configurado no servidor." };
  if (statusHttp && statusHttp >= 200 && statusHttp < 300) return { ...base, nivel: "ok", detalhe: "Respondeu ao health check.", latenciaMs };
  return { ...base, nivel: "falha", detalhe: `Não respondeu ao health check (${statusHttp ? `HTTP ${statusHttp}` : "sem resposta"}).`, latenciaMs };
}

export function checkBanco(ok: boolean, latenciaMs: number): Check {
  return {
    id: "banco",
    nome: "Banco de dados",
    nivel: ok ? "ok" : "falha",
    detalhe: ok ? "Consulta respondida." : "A consulta ao banco falhou.",
    latenciaMs,
  };
}

/** Sem mensagem de cliente há muito tempo, com a sessão "ok", é sinal de webhook quebrado. */
export function checkFluxoMensagens(ultimaRecebida: string | null, ultimaEnviada: string | null, agora = new Date()): Check {
  const base = { id: "fluxo", nome: "Fluxo de mensagens" };
  if (!ultimaRecebida) return { ...base, nivel: "alerta", detalhe: "Nenhuma mensagem de cliente registrada ainda." };
  const horas = (agora.getTime() - new Date(ultimaRecebida).getTime()) / 3_600_000;
  const quando = `Última recebida: ${ultimaRecebida}${ultimaEnviada ? ` · última enviada: ${ultimaEnviada}` : ""}.`;
  if (horas > 24) return { ...base, nivel: "alerta", detalhe: `Nenhuma mensagem de cliente há ${Math.floor(horas)}h. ${quando}` };
  return { ...base, nivel: "ok", detalhe: quando };
}

/**
 * Lê os resultados na ordem em que as peças dependem umas das outras e diz a
 * causa mais provável em uma frase — a primeira peça que falhou explica as
 * seguintes (ex.: token recusado → sessão e webhook nem dão pra checar).
 */
export function causaProvavel(checks: Check[]): string | null {
  const falhou = (id: string) => checks.find((c) => c.id === id)?.nivel === "falha";
  if (falhou("servidor")) return "O servidor da uazapi configurado no CRM não responde. Confira a URL em Credenciais da uazapi e se a assinatura desse servidor está ativa.";
  if (falhou("instancia")) return "O token da instância não vale no servidor configurado (assinatura/servidor trocado). Cadastre a URL e o token da instância em Configurações → Conexão do WhatsApp → Credenciais da uazapi, e atualize a credencial da uazapi no n8n.";
  if (falhou("sessao")) return "O servidor e o token estão ok, mas a sessão do WhatsApp não está conectada. Clique em Reativar/Gerar QR code e leia com o celular da farmácia.";
  if (falhou("webhook")) return "O WhatsApp está conectado, mas a uazapi não está mandando as mensagens pro n8n. Configure o webhook da instância com o evento \"messages\".";
  if (falhou("n8n")) return "O n8n não respondeu: a IA e o envio pelo Chat ficam parados até ele voltar.";
  if (falhou("banco")) return "O banco de dados não respondeu.";
  return null;
}
