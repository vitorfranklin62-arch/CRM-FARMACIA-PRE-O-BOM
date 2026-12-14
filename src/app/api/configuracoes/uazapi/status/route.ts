import { NextResponse } from "next/server";
import { requireDona } from "@/lib/auth";
import {
  consultarStatus,
  ERRO_SEM_CONFIG,
  estadoDeFalha,
  hostDoServidor,
  interpretarEstado,
  respostaSegura,
} from "@/lib/uazapi";
import { obterConfigUazapi } from "@/lib/uazapi-config";

/**
 * GET /api/configuracoes/uazapi/status[?forcar=1]
 * Estado REAL da instância do WhatsApp, consultado na uazapi a cada chamada
 * (com um cache de poucos segundos só pra juntar abas abertas ao mesmo tempo).
 *
 * Mesmo quando a uazapi falha, responde 200 com um `estado` que explica o
 * motivo (credenciais_invalidas, servidor_indisponivel, erro_comunicacao) —
 * a tela não confunde "servidor no ar" com "WhatsApp conectado".
 * Só a dona pode chamar; o token da instância nunca sai do servidor.
 */
export async function GET(request: Request) {
  await requireDona();

  const config = await obterConfigUazapi();
  if (!config) return NextResponse.json({ error: ERRO_SEM_CONFIG, configurado: false }, { status: 400 });

  const forcar = new URL(request.url).searchParams.get("forcar") === "1";
  const inicio = Date.now();
  const resposta = await consultarStatus(config, { forcar });
  const base = {
    servidor: hostDoServidor(config.baseUrl),
    origem: config.origem,
    verificadoEm: new Date().toISOString(),
    latenciaMs: Date.now() - inicio,
  };

  if (!resposta.ok) {
    return NextResponse.json({
      ...base,
      estado: estadoDeFalha(resposta.status, resposta.erro),
      error: resposta.erro,
      detalhe: respostaSegura(resposta.detalhe),
    });
  }

  return NextResponse.json({ ...base, estado: interpretarEstado(resposta.dados), dados: respostaSegura(resposta.dados) });
}
