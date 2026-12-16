import { NextResponse } from "next/server";
import { z } from "zod";
import { requireDona } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { logAudit } from "@/lib/audit";
import { rateLimit } from "@/lib/rate-limit";
import {
  chamarUazapi,
  estadoDeFalha,
  hostDoServidor,
  interpretarEstado,
  limparCacheStatus,
  type ConfigUazapi,
  type EstadoWhatsapp,
} from "@/lib/uazapi";
import { infoConfigUazapi, normalizarBaseUrl, obterConfigUazapi, salvarConfigUazapi } from "@/lib/uazapi-config";

export const dynamic = "force-dynamic";

/**
 * Credenciais da uazapi cadastradas pelo painel (Configurações → Conexão do WhatsApp).
 *
 * GET  → resumo seguro: servidor, origem (painel/variáveis), token mascarado.
 * POST { acao: "testar" | "salvar", baseUrl?, token? }
 *   - testar sem campos → testa a credencial que está valendo agora;
 *   - testar com campos → testa os dados digitados SEM salvar;
 *   - salvar → só grava se GET /instance/status responder com sucesso usando
 *     a URL e o token informados (mesmo servidor, mesma instância). Se falhar,
 *     a configuração anterior continua valendo.
 * Só a dona. O token nunca volta para o navegador nem vai para logs/auditoria.
 */

const corpoSchema = z.object({
  acao: z.enum(["testar", "salvar"]),
  baseUrl: z.string().trim().max(200).optional().default(""),
  token: z.string().trim().max(300).optional().default(""),
});

export async function GET() {
  await requireDona();
  return NextResponse.json(await infoConfigUazapi());
}

type Validacao =
  | { ok: true; estado: EstadoWhatsapp }
  | { ok: false; status: number; erro: string; estado: EstadoWhatsapp; adminDetectado?: boolean };

/** Confere as credenciais na uazapi. Em 401, descobre se colaram o Admin Token por engano. */
async function validar(config: ConfigUazapi): Promise<Validacao> {
  const status = await chamarUazapi(config, "/instance/status", { tentativas: 1 });
  if (status.ok) return { ok: true, estado: interpretarEstado(status.dados) };

  let erro = status.erro;
  let adminDetectado = false;
  if (status.status === 401) {
    const comoAdmin = await chamarUazapi(config, "/instance/all", { admin: true, tentativas: 1 });
    if (comoAdmin.ok) {
      adminDetectado = true;
      erro =
        "Esse é o ADMIN TOKEN do servidor, não o token da instância. Escolha abaixo a instância da farmácia (ou crie uma) que o CRM pega o token certo sozinho.";
    }
  }
  return { ok: false, status: status.status, erro, estado: estadoDeFalha(status.status, erro), adminDetectado };
}

export async function POST(request: Request) {
  const usuario = await requireDona();
  const limite = rateLimit(`uazapi-credenciais:${usuario.id}`, { limit: 10, windowMs: 60_000 });
  if (!limite.success) {
    return NextResponse.json({ error: "Muitas tentativas seguidas. Aguarde um minuto antes de testar de novo." }, { status: 429 });
  }

  const corpo = corpoSchema.safeParse(await request.json().catch(() => null));
  if (!corpo.success) return NextResponse.json({ error: "Dados inválidos." }, { status: 400 });
  const { acao, baseUrl: urlDigitada, token } = corpo.data;

  // "Testar conexão" com os campos vazios: testa o que está valendo hoje.
  if (acao === "testar" && !urlDigitada && !token) {
    const atual = await obterConfigUazapi();
    if (!atual) return NextResponse.json({ error: "Nenhuma credencial cadastrada ainda.", configurado: false }, { status: 400 });
    const r = await validar(atual);
    limparCacheStatus();
    return NextResponse.json(
      { ok: r.ok, estado: r.estado, servidor: hostDoServidor(atual.baseUrl), origem: atual.origem, error: r.ok ? undefined : r.erro },
      { status: r.ok ? 200 : 422 }
    );
  }

  const baseUrl = normalizarBaseUrl(urlDigitada);
  if (!baseUrl) {
    return NextResponse.json(
      { error: "Informe a URL do servidor com https, ex.: https://suaempresa.orkesio.dev" },
      { status: 400 }
    );
  }
  if (token.length < 8 || /\s/.test(token)) {
    return NextResponse.json({ error: "Cole o token da instância completo (sem espaços)." }, { status: 400 });
  }

  const config = { baseUrl, token };
  const r = await validar(config);
  if (!r.ok) {
    // Nada é salvo: a configuração anterior continua valendo.
    return NextResponse.json(
      { ok: false, estado: r.estado, servidor: hostDoServidor(baseUrl), error: r.erro, salvo: false, adminDetectado: r.adminDetectado === true },
      { status: 422 }
    );
  }

  if (acao === "testar") {
    return NextResponse.json({ ok: true, estado: r.estado, servidor: hostDoServidor(baseUrl), salvo: false });
  }

  const anterior = await obterConfigUazapi();
  const salvo = await salvarConfigUazapi(config, usuario.id);
  if (!salvo.ok) return NextResponse.json({ error: salvo.erro, salvo: false }, { status: 500 });
  limparCacheStatus();

  await logAudit(
    createServiceClient(),
    "configuracoes_atualizadas",
    "integracao_credenciais",
    null,
    {
      acao: "uazapi_credenciais_trocadas",
      servidor: hostDoServidor(baseUrl),
      servidor_anterior: anterior ? hostDoServidor(anterior.baseUrl) : null,
      origem_anterior: anterior?.origem ?? null,
      mesmo_token: anterior?.token === token,
    },
    usuario.id
  );

  return NextResponse.json({ ok: true, salvo: true, estado: r.estado, ...(await infoConfigUazapi()) });
}
