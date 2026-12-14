import { NextResponse } from "next/server";
import { z } from "zod";
import { requireDona } from "@/lib/auth";
import { chamarUazapi, ERRO_SEM_CONFIG, interpretarEstado, limparCacheStatus, respostaSegura } from "@/lib/uazapi";
import { obterConfigUazapi } from "@/lib/uazapi-config";
import { telefoneParaWhatsapp } from "@/lib/telefone";

const corpoSchema = z.object({ telefone: z.string().trim().max(30).optional() }).optional();

/**
 * POST /api/configuracoes/uazapi/conectar   { telefone? }
 * Começa a conexão do número da farmácia na uazapi:
 *  - sem telefone → QR code pra ler com a câmera do celular;
 *  - com telefone → código de pareamento pra digitar no celular (sem câmera).
 * Se já houver uma conexão em andamento (409 da uazapi), devolve o status
 * atual em vez de erro — o QR/código que já existe continua valendo.
 * Também é o caminho pra REATIVAR uma instância hibernada: a uazapi retoma a
 * sessão guardada quando ela ainda é válida; se o WhatsApp já tiver derrubado
 * o aparelho, devolve um QR/código novo.
 * Só a dona pode chamar. Cliques repetidos enquanto uma tentativa ainda está
 * em andamento não abrem uma segunda conexão.
 */
let conexaoEmAndamento: Promise<Response> | null = null;

export async function POST(request: Request) {
  await requireDona();
  if (conexaoEmAndamento) {
    return NextResponse.json(
      { error: "Já existe uma tentativa de conexão em andamento. Aguarde alguns segundos." },
      { status: 409 }
    );
  }
  conexaoEmAndamento = conectar(request);
  try {
    return await conexaoEmAndamento;
  } finally {
    conexaoEmAndamento = null;
    limparCacheStatus();
  }
}

async function conectar(request: Request): Promise<Response> {

  const config = await obterConfigUazapi();
  if (!config) return NextResponse.json({ error: ERRO_SEM_CONFIG, configurado: false }, { status: 400 });

  const corpo = corpoSchema.safeParse(await request.json().catch(() => undefined));
  if (!corpo.success) return NextResponse.json({ error: "Dados inválidos." }, { status: 400 });

  let phone: string | undefined;
  if (corpo.data?.telefone) {
    const telefone = telefoneParaWhatsapp(corpo.data.telefone);
    if (!telefone) {
      return NextResponse.json(
        { error: "Número inválido. Use o número do WhatsApp da farmácia com DDD, ex.: (71) 99937-3863." },
        { status: 400 }
      );
    }
    phone = telefone;
  }

  const resposta = await chamarUazapi(config, "/instance/connect", { method: "POST", body: phone ? { phone } : {} });

  if (!resposta.ok && resposta.status === 409) {
    const status = await chamarUazapi(config, "/instance/status");
    if (status.ok) {
      return NextResponse.json({ estado: interpretarEstado(status.dados), dados: respostaSegura(status.dados), emAndamento: true });
    }
  }

  if (!resposta.ok) {
    return NextResponse.json({ error: resposta.erro, detalhe: respostaSegura(resposta.detalhe) }, { status: 502 });
  }

  return NextResponse.json({ estado: interpretarEstado(resposta.dados), dados: respostaSegura(resposta.dados) });
}
