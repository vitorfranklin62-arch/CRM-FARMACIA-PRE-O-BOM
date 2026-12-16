import { createServiceClient } from "@/lib/supabase/server";
import { cifrar, decifrar } from "@/lib/cripto";
import { configUazapiAmbiente, hostDoServidor, type ConfigUazapi } from "@/lib/uazapi";

/**
 * De onde o CRM tira a URL e o token da instância da uazapi — UMA fonte só,
 * usada por todas as rotas (status, QR code, campanhas, avisos, webhook):
 *
 *  1. o que a dona salvou em Configurações → Conexão do WhatsApp (tabela
 *     integracao_credenciais, token cifrado);
 *  2. se nada foi salvo pelo painel, as variáveis UAIZAP_BASE_URL /
 *     UAIZAP_API_KEY do servidor (comportamento antigo).
 *
 * Assim URL e token sempre vêm do MESMO lugar (nunca URL do painel com token
 * do ambiente). Cache de 30s pra não ir ao banco a cada mensagem; salvar pelo
 * painel limpa o cache na hora.
 */

export type OrigemConfig = "painel" | "ambiente";
export type ConfigUazapiAtiva = ConfigUazapi & { origem: OrigemConfig };

export type InfoConfigUazapi = {
  configurado: boolean;
  origem: OrigemConfig | null;
  baseUrl: string | null;
  servidor: string | null;
  /** "••••ab12" — nunca o token. */
  tokenMascarado: string | null;
  atualizadoEm: string | null;
  /** Há credencial salva no painel, mas não abriu (chave de cifra trocada). */
  painelIlegivel: boolean;
};

const CACHE_MS = 30_000;
/** Leitura que caiu na reserva por falha do banco: cache curto, pra voltar ao painel logo. */
const CACHE_FALHA_MS = 5_000;
let cache: { ate: number; valor: Promise<Lido> } | null = null;

type Lido = {
  ativa: ConfigUazapiAtiva | null;
  atualizadoEm: string | null;
  tokenFinal: string | null;
  painelIlegivel: boolean;
  /** true = o banco falhou e a leitura é provisória (cache curto). */
  provisorio?: boolean;
};

/** Aceita só https e guarda só a origem (sem caminho, query ou barra final). */
export function normalizarBaseUrl(entrada: string): string | null {
  const texto = entrada.trim();
  if (!texto) return null;
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(texto) ? texto : `https://${texto}`);
    if (url.protocol !== "https:" || !url.hostname.includes(".") || url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function mascararToken(final: string | null | undefined): string | null {
  return final ? `••••${final}` : null;
}

function tabelaInexistente(error: { code?: string; message?: string }): boolean {
  return error.code === "42P01" || error.code === "PGRST205" || /does not exist|could not find/i.test(error.message ?? "");
}

/**
 * Regra de prioridade (explícita):
 *  - existe credencial salva pelo painel → vale SÓ ela. Se ela não abrir (chave
 *    de cifra trocada), o CRM NÃO volta para as variáveis de ambiente: o token
 *    antigo de lá gerava "401 credenciais inválidas" sem ninguém entender por quê.
 *    A tela pede pra salvar de novo.
 *  - não existe credencial no painel (ou a tabela ainda não foi criada) → variáveis.
 *  - banco fora do ar → variáveis, mas com cache curto (5s) pra não prender a
 *    configuração antiga por 30s.
 */
async function lerDoBanco(): Promise<Lido> {
  const ambiente = configUazapiAmbiente();
  const reserva = (provisorio = false): Lido => ({
    ativa: ambiente ? { ...ambiente, origem: "ambiente" } : null,
    atualizadoEm: null,
    tokenFinal: ambiente ? ambiente.token.slice(-4) : null,
    painelIlegivel: false,
    provisorio,
  });
  try {
    const { data, error } = await createServiceClient()
      .from("integracao_credenciais")
      .select("base_url, token_cifrado, token_final, atualizado_em")
      .eq("chave", "uazapi")
      .maybeSingle();
    if (error) return reserva(!tabelaInexistente(error));
    if (!data) return reserva();
    const linha = data as { base_url: string; token_cifrado: string; token_final: string; atualizado_em: string };
    const token = decifrar(linha.token_cifrado);
    const baseUrl = normalizarBaseUrl(linha.base_url);
    if (!token || !baseUrl) {
      return { ativa: null, atualizadoEm: linha.atualizado_em, tokenFinal: linha.token_final, painelIlegivel: true };
    }
    return { ativa: { baseUrl, token, origem: "painel" }, atualizadoEm: linha.atualizado_em, tokenFinal: linha.token_final, painelIlegivel: false };
  } catch {
    return reserva(true);
  }
}

function lido(): Promise<Lido> {
  const agora = Date.now();
  if (!cache || cache.ate <= agora) {
    const valor = lerDoBanco();
    const entrada = { ate: agora + CACHE_MS, valor };
    cache = entrada;
    valor.then((l) => {
      if (l.provisorio && cache === entrada) entrada.ate = Date.now() + CACHE_FALHA_MS;
    });
  }
  return cache.valor;
}

export function limparCacheConfigUazapi() {
  cache = null;
}

/** URL + token ativos (painel → ambiente). null = nada configurado. */
export async function obterConfigUazapi(): Promise<ConfigUazapiAtiva | null> {
  return (await lido()).ativa;
}

/** Resumo seguro pra tela (sem token). */
export async function infoConfigUazapi(): Promise<InfoConfigUazapi> {
  const l = await lido();
  return {
    configurado: !!l.ativa,
    origem: l.ativa?.origem ?? null,
    baseUrl: l.ativa?.baseUrl ?? null,
    servidor: l.ativa ? hostDoServidor(l.ativa.baseUrl) : null,
    tokenMascarado: mascararToken(l.tokenFinal),
    atualizadoEm: l.atualizadoEm,
    painelIlegivel: l.painelIlegivel,
  };
}

/** Grava (cifrado) e já passa a valer neste servidor. Só chamar DEPOIS de validar na uazapi. */
export async function salvarConfigUazapi(config: ConfigUazapi, usuarioId: string): Promise<{ ok: true } | { ok: false; erro: string }> {
  const { error } = await createServiceClient()
    .from("integracao_credenciais")
    .upsert(
      {
        chave: "uazapi",
        base_url: config.baseUrl,
        token_cifrado: cifrar(config.token),
        token_final: config.token.slice(-4),
        atualizado_por: usuarioId,
      },
      { onConflict: "chave" }
    );
  limparCacheConfigUazapi();
  if (error) {
    const semTabela = tabelaInexistente(error);
    return {
      ok: false,
      erro: semTabela
        ? "O banco ainda não tem a tabela de credenciais. Rode a migração 20261214_credenciais_integracao.sql no Supabase."
        : "Não foi possível salvar as credenciais no banco.",
    };
  }
  return { ok: true };
}
