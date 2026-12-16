import { NextResponse } from "next/server";
import { z } from "zod";
import { requireDona } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { logAudit } from "@/lib/audit";
import { rateLimit } from "@/lib/rate-limit";
import { chamarUazapi, hostDoServidor, interpretarEstado, lerInstancias, limparCacheStatus } from "@/lib/uazapi";
import { infoConfigUazapi, normalizarBaseUrl, obterConfigUazapi, salvarConfigUazapi } from "@/lib/uazapi-config";

export const dynamic = "force-dynamic";

/**
 * POST /api/configuracoes/uazapi/instancias
 * Quando a dona cola o ADMIN TOKEN do servidor (em vez do token da instância),
 * o CRM usa esse admin token SÓ nesta requisição pra achar a instância certa:
 *
 *  { acao: "listar", baseUrl, adminToken }
 *      → instâncias do servidor (nome, status, número), sem nenhum token;
 *  { acao: "usar", baseUrl, adminToken, instanciaId }
 *      → pega o token DAQUELA instância, valida em /instance/status e salva;
 *  { acao: "criar", baseUrl, adminToken, nome? }
 *      → cria uma instância nova (desconectada), valida e salva o token dela.
 *
 * O admin token nunca é gravado, nunca volta pro navegador e nunca vai pra
 * logs/auditoria. Só a dona pode chamar.
 */

const corpoSchema = z.object({
  acao: z.enum(["listar", "usar", "criar"]),
  baseUrl: z.string().trim().max(200),
  adminToken: z.string().trim().min(8).max(300).regex(/^\S+$/),
  instanciaId: z.string().trim().max(200).optional(),
  nome: z
    .string()
    .trim()
    .max(40)
    .regex(/^[a-zA-Z0-9_-]*$/)
    .optional(),
});

const NOME_PADRAO = "farmacia-preco-bom";

function erroAdmin(status: number, erro: string) {
  if (status === 401 || status === 403) {
    return "O servidor recusou esse Admin Token. Confira se ele é do mesmo servidor da URL informada.";
  }
  return erro;
}

/** Valida o token da instância e salva como credencial ativa (mesmo fluxo do cadastro manual). */
async function validarESalvar(
  baseUrl: string,
  token: string,
  usuarioId: string,
  detalhe: { como: "instancia_existente" | "instancia_criada"; nome: string }
) {
  const status = await chamarUazapi({ baseUrl, token }, "/instance/status", { tentativas: 1 });
  if (!status.ok) {
    return NextResponse.json(
      { ok: false, salvo: false, error: `A instância foi encontrada, mas o token dela não passou na validação: ${status.erro}` },
      { status: 422 }
    );
  }
  const anterior = await obterConfigUazapi();
  const salvo = await salvarConfigUazapi({ baseUrl, token }, usuarioId);
  if (!salvo.ok) return NextResponse.json({ ok: false, salvo: false, error: salvo.erro }, { status: 500 });
  limparCacheStatus();

  await logAudit(
    createServiceClient(),
    "configuracoes_atualizadas",
    "integracao_credenciais",
    null,
    {
      acao: "uazapi_credenciais_trocadas",
      via: detalhe.como,
      instancia: detalhe.nome,
      servidor: hostDoServidor(baseUrl),
      servidor_anterior: anterior ? hostDoServidor(anterior.baseUrl) : null,
      origem_anterior: anterior?.origem ?? null,
    },
    usuarioId
  );

  return NextResponse.json({ ok: true, salvo: true, estado: interpretarEstado(status.dados), ...(await infoConfigUazapi()) });
}

export async function POST(request: Request) {
  const usuario = await requireDona();
  const limite = rateLimit(`uazapi-instancias:${usuario.id}`, { limit: 10, windowMs: 60_000 });
  if (!limite.success) {
    return NextResponse.json({ error: "Muitas tentativas seguidas. Aguarde um minuto." }, { status: 429 });
  }

  const corpo = corpoSchema.safeParse(await request.json().catch(() => null));
  if (!corpo.success) return NextResponse.json({ error: "Dados inválidos." }, { status: 400 });
  const { acao, adminToken, instanciaId } = corpo.data;

  const baseUrl = normalizarBaseUrl(corpo.data.baseUrl);
  if (!baseUrl) {
    return NextResponse.json({ error: "Informe a URL do servidor com https, ex.: https://suaempresa.orkesio.dev" }, { status: 400 });
  }
  const admin = { baseUrl, token: adminToken };

  if (acao === "criar") {
    const nome = corpo.data.nome || NOME_PADRAO;
    const criada = await chamarUazapi(admin, "/instance/create", {
      method: "POST",
      admin: true,
      body: { name: nome, systemName: "Farmácia Preço Bom" },
    });
    if (!criada.ok) {
      const erro =
        criada.status === 429
          ? "O servidor atingiu o limite de instâncias do plano. Apague uma instância sem uso no painel da uazapi ou amplie o plano."
          : erroAdmin(criada.status, criada.erro);
      return NextResponse.json({ ok: false, error: erro }, { status: 422 });
    }
    const dados = (criada.dados ?? {}) as { token?: unknown; instance?: { token?: unknown } };
    const token = typeof dados.token === "string" ? dados.token : typeof dados.instance?.token === "string" ? dados.instance.token : null;
    if (!token) {
      return NextResponse.json(
        { ok: false, error: "A instância foi criada, mas a uazapi não devolveu o token dela. Clique em Buscar instâncias e escolha-a na lista." },
        { status: 502 }
      );
    }
    return validarESalvar(baseUrl, token, usuario.id, { como: "instancia_criada", nome });
  }

  const lista = await chamarUazapi(admin, "/instance/all", { admin: true, tentativas: 1 });
  if (!lista.ok) return NextResponse.json({ ok: false, error: erroAdmin(lista.status, lista.erro) }, { status: 422 });
  const instancias = lerInstancias(lista.dados);

  if (acao === "listar") {
    return NextResponse.json({ ok: true, servidor: hostDoServidor(baseUrl), instancias: instancias.map((i) => i.resumo) });
  }

  const escolhida = instancias.find((i) => i.id === instanciaId);
  if (!escolhida) {
    return NextResponse.json({ ok: false, error: "Essa instância não existe mais neste servidor. Busque a lista de novo." }, { status: 404 });
  }
  return validarESalvar(baseUrl, escolhida.token, usuario.id, { como: "instancia_existente", nome: escolhida.resumo.nome });
}
