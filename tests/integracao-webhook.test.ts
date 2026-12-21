import { test } from "node:test";
import assert from "node:assert/strict";
import { analisarWebhookMensagens, urlProducaoDoN8n } from "../src/lib/integracao-webhook.ts";
import { avaliarAlertaRecebimento } from "../src/lib/alerta-recebimento.ts";

const PROD = "https://n8n.exemplo.com/webhook/abc-secreto/whatsapp";

test("URL de produção: rejeita teste, http e caminho fora de /webhook/", () => {
  assert.equal(urlProducaoDoN8n(PROD), PROD);
  assert.equal(urlProducaoDoN8n("https://n8n.exemplo.com/webhook-test/abc"), null);
  assert.equal(urlProducaoDoN8n("http://n8n.exemplo.com/webhook/abc"), null);
  assert.equal(urlProducaoDoN8n("https://n8n.exemplo.com/outra/abc"), null);
  assert.equal(urlProducaoDoN8n(""), null);
});

test("webhook: ausente, teste, desativado, sem evento, destino diferente e ok", () => {
  assert.equal(analisarWebhookMensagens([], PROD).situacao, "ausente");
  assert.equal(analisarWebhookMensagens(null, PROD).situacao, "ilegivel");
  assert.equal(analisarWebhookMensagens([{ id: "1", url: "https://n8n.exemplo.com/webhook-test/x", enabled: true, events: ["messages"] }], PROD).situacao, "destino_de_teste");
  assert.equal(analisarWebhookMensagens([{ id: "2", url: PROD, enabled: false, events: ["messages"] }], PROD).situacao, "inativo");
  assert.equal(analisarWebhookMensagens([{ id: "2", url: PROD, enabled: true, events: ["sender"] }], PROD).situacao, "sem_evento_messages");
  assert.equal(analisarWebhookMensagens([{ id: "3", url: "https://velho.exemplo.com/webhook/y", enabled: true, events: ["messages"] }], PROD).situacao, "destino_diferente");
  const ok = analisarWebhookMensagens([{ id: "4", url: PROD + "/", enabled: true, events: ["messages"] }, { id: "5", url: "https://crm/api/webhooks/uazapi", enabled: true, events: ["sender"] }], PROD);
  assert.equal(ok.situacao, "ok");
});

test("webhook sem URL esperada: não afirma que está certo", () => {
  const r = analisarWebhookMensagens([{ id: "4", url: PROD, enabled: true, events: ["messages"] }], null);
  assert.equal(r.situacao, "sem_referencia");
});

const base = { ultimaRecebidaEm: "2026-12-21T12:00:00Z", recebidas14d: 600, saude: null };

test("alerta: silêncio incomum em horário comercial avisa; fora do horário e sem histórico não", () => {
  // 15:30 UTC = 12:30 em Salvador; última há 3,5h.
  assert.equal(avaliarAlertaRecebimento({ ...base, agora: new Date("2026-12-21T15:30:00Z") })?.tipo, "suspeita");
  // 04:00 UTC = 01:00 local: sem alarme.
  assert.equal(avaliarAlertaRecebimento({ ...base, agora: new Date("2026-12-22T04:00:00Z") }), null);
  // domingo
  assert.equal(avaliarAlertaRecebimento({ ...base, agora: new Date("2026-12-27T15:30:00Z") }), null);
  // farmácia de pouco movimento
  assert.equal(avaliarAlertaRecebimento({ ...base, recebidas14d: 20, agora: new Date("2026-12-21T15:30:00Z") }), null);
  // silêncio curto
  assert.equal(avaliarAlertaRecebimento({ ...base, ultimaRecebidaEm: "2026-12-21T15:00:00Z", agora: new Date("2026-12-21T15:30:00Z") }), null);
});

test("alerta: falha confirmada pelo monitor vale mesmo fora do horário, mas só se recente", () => {
  const agora = new Date("2026-12-22T04:00:00Z");
  const recente = { verificadoEm: "2026-12-22T03:55:00Z", falhas: ["sessao"] };
  assert.equal(avaliarAlertaRecebimento({ ...base, agora, saude: recente })?.tipo, "confirmado");
  const velha = { verificadoEm: "2026-12-22T01:00:00Z", falhas: ["sessao"] };
  assert.equal(avaliarAlertaRecebimento({ ...base, agora, saude: velha }), null);
});

import { podeReparar } from "../src/lib/integracao-monitor.ts";

test("monitor: limites contra loop de reparo", () => {
  const agora = new Date("2026-12-21T15:00:00Z");
  const min = (n: number) => new Date(agora.getTime() - n * 60_000).toISOString();
  assert.equal(podeReparar([], agora).pode, true);
  assert.equal(podeReparar([min(2)], agora).pode, false); // intervalo mínimo
  assert.equal(podeReparar([min(7)], agora).pode, true);
  assert.equal(podeReparar([min(50), min(30), min(10)], agora).pode, false); // 3 na hora
  assert.equal(podeReparar([min(90), min(80), min(70)], agora).pode, true); // fora da janela
});

import { mock } from "node:test";
import { repararWebhookMensagens } from "../src/lib/integracao-webhook.ts";
import { _reiniciarCircuitos } from "../src/lib/uazapi.ts";

test("reparo: corpo `null` da uazapi (instância sem webhook) é lista vazia e cria o webhook", async () => {
  _reiniciarCircuitos();
  const chamadas: { url: string; metodo: string; corpo: unknown }[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    chamadas.push({ url: String(url), metodo: init?.method ?? "GET", corpo: init?.body ? JSON.parse(String(init.body)) : null });
    const json = String(url).endsWith("/webhook") && (init?.method ?? "GET") === "GET" ? "null" : '{"ok":true}';
    return new Response(json, { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  try {
    const r = await repararWebhookMensagens({ baseUrl: "https://x.uazapi.example", token: "t" }, PROD);
    assert.deepEqual(r, { ok: true, acao: "criado" });
    const post = chamadas.find((c) => c.metodo === "POST");
    assert.ok(post, "deveria ter feito POST /webhook");
    const corpo = post.corpo as { action: string; url: string; events: string[]; excludeMessages: string[] };
    assert.equal(corpo.action, "add");
    assert.equal(corpo.url, PROD);
    assert.deepEqual(corpo.events, ["messages"]);
    assert.ok(corpo.excludeMessages.includes("wasSentByApi"));
  } finally {
    globalThis.fetch = original;
    mock.restoreAll();
  }
});
