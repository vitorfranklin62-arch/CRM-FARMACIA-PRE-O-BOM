import { test } from "node:test";
import assert from "node:assert/strict";
import {
  _reiniciarCircuitos,
  chamarUazapi,
  consultarStatus,
  esperaBackoff,
  estadoDeFalha,
  interpretarEstado,
  interpretarWebhooks,
  lerCorpo,
  limparCacheStatus,
  respostaSegura,
  situacaoDaFalha,
} from "../src/lib/uazapi.ts";
import {
  causaProvavel,
  checkFluxoMensagens,
  checkInstancia,
  checkServidor,
  checkSessao,
  checkWebhooks,
} from "../src/lib/diagnostico-whatsapp.ts";

// Mesmo formato que o servidor da uazapi devolveu em produção pra instância
// hibernada (valores sensíveis trocados por fictícios).
const STATUS_HIBERNADO = {
  instance: {
    id: "r0000000000000",
    token: "00000000-0000-0000-0000-000000000000",
    status: "hibernated",
    paircode: "",
    qrcode: "",
    name: "FARMACIA",
    profileName: "Farmácia preço bom",
    isBusiness: true,
    owner: "557100000000",
    openai_apikey: "",
    lastDisconnect: "2026-10-28 15:47:08.309Z",
    lastDisconnectReason: "connection attempt canceled by API",
  },
  status: { connected: false, jid: null, loggedIn: false, resetting: false },
};

const WEBHOOKS = [
  {
    enabled: true,
    events: ["messages"],
    excludeMessages: ["wasSentByApi"],
    health: { status: "unknown", failCount: 0, lastError: 'messages: Post "https://n8n.exemplo.com/webhook/RECEBEMENSAGEM-segredo-muito-longo-123": dial tcp: lookup falhou' },
    id: "w1",
    url: "https://n8n.exemplo.com/webhook/RECEBEMENSAGEM-segredo-muito-longo-123",
  },
  { enabled: true, events: ["sender", "messages_update"], id: "w2", url: "https://crm.exemplo.com/api/webhooks/uazapi" },
];

const CONFIG = { baseUrl: "https://servidor.exemplo.com", token: "tok" };

function respostaJson(status: number, corpo: unknown) {
  return new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json" } });
}

test("instância hibernada vira 'hibernado' (e não conectado), com motivo da queda", () => {
  const estado = interpretarEstado(STATUS_HIBERNADO);
  assert.equal(estado.situacao, "hibernado");
  assert.equal(estado.qrcode, null);
  assert.equal(estado.ultimaDesconexao.motivo, "connection attempt canceled by API");
  assert.equal(estado.perfil.numero, "557100000000");
});

test("conectado só quando a sessão está logada", () => {
  assert.equal(interpretarEstado({ instance: { status: "connected" }, status: { connected: true, loggedIn: true, jid: "5571999999999@s.whatsapp.net" } }).situacao, "conectado");
  assert.equal(interpretarEstado({ instance: { status: "connected" }, status: { connected: true, loggedIn: false } }).situacao, "desconectado");
});

test("falhas viram estados explicados", () => {
  assert.equal(situacaoDaFalha(401), "credenciais_invalidas");
  assert.equal(situacaoDaFalha(404), "credenciais_invalidas");
  assert.equal(situacaoDaFalha(504), "servidor_indisponivel");
  assert.equal(situacaoDaFalha(0), "servidor_indisponivel");
  assert.equal(situacaoDaFalha(400), "erro_comunicacao");
  assert.equal(estadoDeFalha(401, "x").situacao, "credenciais_invalidas");
});

test("resposta técnica nunca leva token nem chave da OpenAI", () => {
  const seguro = JSON.stringify(respostaSegura(STATUS_HIBERNADO));
  assert.ok(!seguro.includes("00000000-0000-0000-0000-000000000000"));
  assert.ok(seguro.includes("[oculto]"));
});

test("webhooks: mascara o caminho secreto e acusa o último erro", () => {
  const lista = interpretarWebhooks(WEBHOOKS);
  assert.equal(lista.length, 2);
  assert.equal(lista[0].recebeMensagens, true);
  assert.ok(!JSON.stringify(lista).includes("segredo-muito-longo"));
  assert.match(lista[0].ultimoErro ?? "", /lookup falhou/);
  assert.equal(lista[1].recebeMensagens, false);
});

test("GET repete em falha temporária com backoff; POST nunca repete", async () => {
  _reiniciarCircuitos();
  const original = globalThis.fetch;
  let chamadas = 0;
  globalThis.fetch = (async () => {
    chamadas++;
    return chamadas === 1 ? respostaJson(503, { erro: "ocupado" }) : respostaJson(200, { ok: true });
  }) as typeof fetch;
  try {
    const r = await chamarUazapi(CONFIG, "/instance/status");
    assert.equal(r.ok, true);
    assert.equal(chamadas, 2);

    chamadas = 0;
    globalThis.fetch = (async () => {
      chamadas++;
      return respostaJson(503, {});
    }) as typeof fetch;
    const p = await chamarUazapi(CONFIG, "/instance/connect", { method: "POST" });
    assert.equal(p.ok, false);
    assert.equal(chamadas, 1);
  } finally {
    globalThis.fetch = original;
  }
});

test("401 não é repetido (credencial errada não melhora tentando de novo)", async () => {
  _reiniciarCircuitos();
  const original = globalThis.fetch;
  let chamadas = 0;
  globalThis.fetch = (async () => {
    chamadas++;
    return respostaJson(401, { code: 401, message: "Invalid token." });
  }) as typeof fetch;
  try {
    const r = await chamarUazapi(CONFIG, "/instance/status");
    assert.equal(r.ok, false);
    assert.equal(r.status, 401);
    assert.equal(chamadas, 1);
  } finally {
    globalThis.fetch = original;
  }
});

test("circuit breaker: depois de 3 quedas de rede seguidas, para de chamar o servidor", async () => {
  _reiniciarCircuitos();
  const original = globalThis.fetch;
  let chamadas = 0;
  globalThis.fetch = (async () => {
    chamadas++;
    throw new TypeError("fetch failed");
  }) as typeof fetch;
  try {
    for (let i = 0; i < 3; i++) await chamarUazapi(CONFIG, "/instance/status", { tentativas: 1 });
    assert.equal(chamadas, 3);
    const r = await chamarUazapi(CONFIG, "/instance/status", { tentativas: 1 });
    assert.equal(chamadas, 3, "não deve chamar com o circuito aberto");
    assert.equal(r.ok, false);
    assert.equal(situacaoDaFalha(r.status), "servidor_indisponivel");
  } finally {
    globalThis.fetch = original;
    _reiniciarCircuitos();
  }
});

test("consultas de status simultâneas viram uma só (sem chamadas duplicadas)", async () => {
  _reiniciarCircuitos();
  limparCacheStatus();
  const original = globalThis.fetch;
  let chamadas = 0;
  globalThis.fetch = (async () => {
    chamadas++;
    return respostaJson(200, STATUS_HIBERNADO);
  }) as typeof fetch;
  try {
    await Promise.all([consultarStatus(CONFIG), consultarStatus(CONFIG), consultarStatus(CONFIG)]);
    assert.equal(chamadas, 1);
    await consultarStatus(CONFIG, { forcar: true });
    assert.equal(chamadas, 2);
  } finally {
    globalThis.fetch = original;
    limparCacheStatus();
  }
});

test("backoff cresce e respeita o teto", () => {
  for (let i = 0; i < 20; i++) {
    assert.ok(esperaBackoff(1) <= 800);
    assert.ok(esperaBackoff(10) <= 4_000);
    assert.ok(esperaBackoff(10) >= 2_000);
  }
});

test("diagnóstico aponta a primeira peça quebrada como causa", () => {
  const tokenRecusado = [checkServidor(401, 100, "s"), checkInstancia(401, "s"), checkSessao(null)];
  assert.match(causaProvavel(tokenRecusado) ?? "", /token da instância não vale/);

  const hibernado = [checkServidor(200, 100, "s"), checkInstancia(200, "s"), checkSessao(interpretarEstado(STATUS_HIBERNADO))];
  assert.match(causaProvavel(hibernado) ?? "", /sessão do WhatsApp não está conectada/);

  const semWebhook = [checkServidor(200, 1, "s"), checkInstancia(200, "s"), checkWebhooks([], null)];
  assert.equal(semWebhook[2].nivel, "falha");
  assert.match(causaProvavel(semWebhook) ?? "", /webhook/);

  assert.equal(checkWebhooks(interpretarWebhooks(WEBHOOKS), null).nivel, "alerta");
});

test("sem mensagem de cliente há mais de 24h é alerta", () => {
  const agora = new Date("2026-12-03T20:00:00Z");
  assert.equal(checkFluxoMensagens("2026-12-03T19:00:00Z", null, agora).nivel, "ok");
  assert.equal(checkFluxoMensagens("2026-11-20T19:00:00Z", null, agora).nivel, "alerta");
});

test("lerCorpo reconhece HTML pelo Content-Type e devolve trecho sem tags", async () => {
  const r = lerCorpo("text/html; charset=utf-8", "<!DOCTYPE html><html><head><style>x{}</style></head><body><h1>Not Found</h1></body></html>");
  assert.deepEqual(r, { tipo: "html", trecho: "Not Found" });
});

test("lerCorpo reconhece HTML sem Content-Type e aceita JSON válido", async () => {
  assert.equal(lerCorpo(null, "<html><body>Bad Gateway</body></html>").tipo, "html");
  assert.deepEqual(lerCorpo("application/json", '{"ok":true}'), { tipo: "json", dados: { ok: true } });
  assert.equal(lerCorpo("text/plain", "erro qualquer").tipo, "texto");
});

test("respostaSegura nunca repassa HTML", async () => {
  const r = String(respostaSegura("<html><body><h1>Not Found</h1></body></html>"));
  assert.ok(!r.includes("<"));
  assert.ok(r.includes("Not Found"));
});

test("chamada que recebe página HTML 200 vira erro claro, sem HTML", async () => {
  _reiniciarCircuitos();
  const original = globalThis.fetch;
  globalThis.fetch = (async () => new Response("<html><body><h1>Not Found</h1></body></html>", { status: 200, headers: { "content-type": "text/html" } })) as typeof fetch;
  try {
    const r = await chamarUazapi({ baseUrl: "https://html-teste.uazapi.com", token: "t" }, "/instance/connect", { method: "POST", body: {} });
    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.ok(r.erro.includes("página HTML"));
      assert.ok(!JSON.stringify(r.detalhe).includes("<"));
    }
  } finally {
    globalThis.fetch = original;
  }
});
