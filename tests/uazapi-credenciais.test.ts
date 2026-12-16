/**
 * Troca de conta/servidor da uazapi pelo painel: cifra do token, prioridade
 * painel → variáveis de ambiente, validação antes de salvar e rotas que usam
 * a MESMA URL + token. Banco, login e uazapi simulados.
 */
import { test, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { banco, zerarBanco } from "./apoio/supabase-falso.ts";
import { sessao } from "./apoio/auth-falso.ts";
import { cifrar, decifrar } from "../src/lib/cripto.ts";
import { limparCacheConfigUazapi, normalizarBaseUrl, obterConfigUazapi, infoConfigUazapi } from "../src/lib/uazapi-config.ts";
import { limparCacheStatus, _reiniciarCircuitos } from "../src/lib/uazapi.ts";
import * as credenciais from "../src/app/api/configuracoes/uazapi/credenciais/route.ts";
import * as status from "../src/app/api/configuracoes/uazapi/status/route.ts";
import * as conectar from "../src/app/api/configuracoes/uazapi/conectar/route.ts";
import * as webhook from "../src/app/api/webhooks/uazapi/route.ts";
import * as instancias from "../src/app/api/configuracoes/uazapi/instancias/route.ts";

process.env.CREDENCIAIS_CHAVE = "chave-de-teste-bem-longa-e-aleatoria";
process.env.UAIZAP_BASE_URL = "https://antigo.uazapi.com";
process.env.UAIZAP_API_KEY = "token-antigo-do-ambiente";

const NOVO = { baseUrl: "https://conectflyapp.uazapi.com", token: "token-novo-da-instancia-1234" };
const ADMIN = "admin-token-do-servidor-9999";

const CONECTADO = {
  instance: { status: "connected", profileName: "Farmácia", token: NOVO.token, owner: "5571999990000" },
  status: { connected: true, loggedIn: true, jid: "5571999990000@s.whatsapp.net" },
};
const DESCONECTADO = { instance: { status: "disconnected", token: NOVO.token }, status: { connected: false, loggedIn: false, jid: null } };

type Chamada = { host: string; caminho: string; cabecalhos: Record<string, string> };
let chamadas: Chamada[] = [];
/** Simula a uazapi: só aceita NOVO.token em conectflyapp; ADMIN só nos endpoints admin. */
let respostaStatus: unknown = DESCONECTADO;
/** Instâncias que GET /instance/all devolve com o ADMIN. */
let listaInstancias: unknown[] = [];
let criadas: unknown[] = [];

mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
  const u = new URL(url);
  const cabecalhos = (init?.headers ?? {}) as Record<string, string>;
  chamadas.push({ host: u.host, caminho: u.pathname, cabecalhos });
  const json = (status: number, corpo: unknown) =>
    new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json" } });
  if (u.host !== "conectflyapp.uazapi.com") return json(401, { error: "Invalid token" });
  if (u.pathname === "/instance/all") return cabecalhos.admintoken === ADMIN ? json(200, listaInstancias) : json(401, { error: "Invalid AdminToken" });
  if (u.pathname === "/instance/create") {
    if (cabecalhos.admintoken !== ADMIN) return json(403, { error: "Invalid AdminToken Header" });
    criadas.push(JSON.parse(String(init?.body ?? "{}")));
    return json(200, { response: "Instance created successfully", token: NOVO.token, instance: { id: "novo", token: NOVO.token, status: "disconnected" } });
  }
  if (cabecalhos.token !== NOVO.token) return json(401, { error: "Invalid token" });
  if (u.pathname === "/instance/status") return json(200, respostaStatus);
  if (u.pathname === "/instance/connect") return json(200, { ...DESCONECTADO, instance: { status: "connecting", qrcode: "data:image/png;base64," + "A".repeat(40) } });
  return json(404, { error: "not found" });
});

function post(corpo: unknown) {
  return credenciais.POST(
    new Request("http://crm/api/configuracoes/uazapi/credenciais", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
    })
  );
}

beforeEach(() => {
  zerarBanco();
  banco.tabelas.integracao_credenciais = [];
  sessao.papel = "dona";
  chamadas = [];
  respostaStatus = DESCONECTADO;
  listaInstancias = [];
  criadas = [];
  limparCacheConfigUazapi();
  limparCacheStatus();
  _reiniciarCircuitos();
});

test("cifra: ida e volta, adulteração e chave trocada", () => {
  const c = cifrar("segredo-123");
  assert.ok(!c.includes("segredo"));
  assert.equal(decifrar(c), "segredo-123");
  const partes = c.split(".");
  partes[3] = Buffer.from("outra-coisa").toString("base64url");
  assert.equal(decifrar(partes.join(".")), null);
  const original = process.env.CREDENCIAIS_CHAVE;
  process.env.CREDENCIAIS_CHAVE = "outra-chave";
  assert.equal(decifrar(c), null);
  process.env.CREDENCIAIS_CHAVE = original;
});

test("URL do servidor: só https, guarda só a origem", () => {
  assert.equal(normalizarBaseUrl("https://conectflyapp.uazapi.com/"), "https://conectflyapp.uazapi.com");
  assert.equal(normalizarBaseUrl("conectflyapp.uazapi.com"), "https://conectflyapp.uazapi.com");
  assert.equal(normalizarBaseUrl("https://x.uazapi.com/instance/status?a=1"), "https://x.uazapi.com");
  assert.equal(normalizarBaseUrl("http://x.uazapi.com"), null);
  assert.equal(normalizarBaseUrl("https://user:senha@x.uazapi.com"), null);
  assert.equal(normalizarBaseUrl(""), null);
});

test("sem nada salvo no painel, vale a variável de ambiente", async () => {
  const c = await obterConfigUazapi();
  assert.deepEqual(c, { baseUrl: "https://antigo.uazapi.com", token: "token-antigo-do-ambiente", origem: "ambiente" });
});

test("credencial do painel que não abre NÃO volta para o token antigo das variáveis", async () => {
  const original = process.env.CREDENCIAIS_CHAVE;
  process.env.CREDENCIAIS_CHAVE = "chave-que-foi-trocada";
  const cifrado = cifrar(NOVO.token);
  process.env.CREDENCIAIS_CHAVE = original;
  banco.tabelas.integracao_credenciais = [
    { chave: "uazapi", base_url: NOVO.baseUrl, token_cifrado: cifrado, token_final: "1234", atualizado_em: "2026-12-16T12:00:00Z" },
  ];
  assert.equal(await obterConfigUazapi(), null);
  const info = await infoConfigUazapi();
  assert.equal(info.painelIlegivel, true);
  assert.equal(info.configurado, false);
  assert.equal(info.tokenMascarado, "••••1234");
  // Nenhuma chamada sai com o token antigo do ambiente.
  const res = await status.GET(new Request("http://crm/api/configuracoes/uazapi/status"));
  assert.equal(chamadas.filter((c) => c.cabecalhos.token === "token-antigo-do-ambiente").length, 0);
  assert.notEqual(res.status, 200);
});

test("credencial salva pelo painel tem prioridade sobre as variáveis de ambiente", async () => {
  banco.tabelas.integracao_credenciais = [
    { chave: "uazapi", base_url: NOVO.baseUrl, token_cifrado: cifrar(NOVO.token), token_final: "1234", atualizado_em: "2026-12-16T12:00:00Z" },
  ];
  assert.deepEqual(await obterConfigUazapi(), { ...NOVO, origem: "painel" });
  await status.GET(new Request("http://crm/api/configuracoes/uazapi/status"));
  assert.ok(chamadas.length > 0);
  assert.ok(chamadas.every((c) => c.host === "conectflyapp.uazapi.com" && c.cabecalhos.token === NOVO.token));
});

test("token antigo (401) não é salvo e a configuração anterior continua", async () => {
  const res = await post({ acao: "salvar", baseUrl: NOVO.baseUrl, token: "token-antigo-do-ambiente" });
  assert.equal(res.status, 422);
  const json = await res.json();
  assert.equal(json.salvo, false);
  assert.equal(json.estado.situacao, "credenciais_invalidas");
  assert.match(json.error, /token da INSTÂNCIA/);
  assert.equal(banco.tabelas.integracao_credenciais.length, 0);
  assert.equal((await obterConfigUazapi())?.origem, "ambiente");
});

test("Admin Token colado por engano: mensagem específica, nada salvo", async () => {
  const res = await post({ acao: "salvar", baseUrl: NOVO.baseUrl, token: ADMIN });
  const json = await res.json();
  assert.equal(res.status, 422);
  assert.match(json.error, /ADMIN TOKEN/);
  assert.equal(banco.tabelas.integracao_credenciais.length, 0);
});

test("credencial válida: salva cifrada, sem token na resposta nem na auditoria, e passa a valer", async () => {
  const res = await post({ acao: "salvar", baseUrl: NOVO.baseUrl + "/", token: NOVO.token });
  assert.equal(res.status, 200);
  const texto = await res.text();
  assert.ok(!texto.includes(NOVO.token), "token vazou na resposta");
  const json = JSON.parse(texto);
  assert.equal(json.salvo, true);
  assert.equal(json.origem, "painel");
  assert.equal(json.servidor, "conectflyapp.uazapi.com");
  assert.equal(json.tokenMascarado, "••••1234");

  const linha = banco.tabelas.integracao_credenciais[0];
  assert.ok(!String(linha.token_cifrado).includes(NOVO.token));
  assert.equal(linha.base_url, NOVO.baseUrl);
  assert.ok(!JSON.stringify(banco.tabelas.audit_log).includes(NOVO.token), "token vazou na auditoria");

  // Simula reinício do sistema: cache limpo, lê do banco de novo.
  limparCacheConfigUazapi();
  assert.deepEqual(await obterConfigUazapi(), { ...NOVO, origem: "painel" });
});

test("testar não salva; testar vazio testa a credencial atual", async () => {
  const r1 = await post({ acao: "testar", baseUrl: NOVO.baseUrl, token: NOVO.token });
  assert.equal(r1.status, 200);
  assert.equal(banco.tabelas.integracao_credenciais.length, 0);

  const r2 = await post({ acao: "testar" }); // atual = ambiente antigo → 401
  assert.equal(r2.status, 422);
  assert.equal((await r2.json()).origem, "ambiente");
});

test("status e QR code usam URL e token do painel, juntos", async () => {
  await post({ acao: "salvar", baseUrl: NOVO.baseUrl, token: NOVO.token });
  chamadas = [];
  const s = await (await status.GET(new Request("http://crm/api/configuracoes/uazapi/status?forcar=1"))).json();
  assert.equal(s.servidor, "conectflyapp.uazapi.com");
  assert.equal(s.origem, "painel");
  assert.equal(s.estado.situacao, "desconectado");

  const c = await conectar.POST(new Request("http://crm/x", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }));
  const cj = await c.json();
  assert.equal(cj.estado.situacao, "conectando");
  assert.ok(cj.estado.qrcode);
  assert.ok(chamadas.every((ch) => ch.host === "conectflyapp.uazapi.com" && ch.cabecalhos.token === NOVO.token));
});

test("número conectado aparece depois da leitura do QR", async () => {
  await post({ acao: "salvar", baseUrl: NOVO.baseUrl, token: NOVO.token });
  respostaStatus = CONECTADO;
  const s = await (await status.GET(new Request("http://crm/api/configuracoes/uazapi/status?forcar=1"))).json();
  assert.equal(s.estado.situacao, "conectado");
  assert.equal(s.estado.perfil.numero, "5571999990000");
  assert.ok(!JSON.stringify(s).includes(NOVO.token));
});

test("webhook da uazapi passa a aceitar o token novo e recusa o antigo", async () => {
  await post({ acao: "salvar", baseUrl: NOVO.baseUrl, token: NOVO.token });
  const enviar = (token: string) =>
    webhook.POST(new Request("http://crm/api/webhooks/uazapi", { method: "POST", body: JSON.stringify({ token, EventType: "outro" }) }));
  assert.equal((await enviar("token-antigo-do-ambiente")).status, 401);
  assert.notEqual((await enviar(NOVO.token)).status, 401);
});

test("funcionária não pode ver nem trocar credenciais", async () => {
  sessao.papel = "funcionaria";
  await assert.rejects(() => post({ acao: "salvar", baseUrl: NOVO.baseUrl, token: NOVO.token }));
  await assert.rejects(() => credenciais.GET());
});

test("resumo da tela nunca traz o token", async () => {
  await post({ acao: "salvar", baseUrl: NOVO.baseUrl, token: NOVO.token });
  const info = await infoConfigUazapi();
  assert.ok(!JSON.stringify(info).includes(NOVO.token));
});

function postInstancias(corpo: unknown) {
  return instancias.POST(
    new Request("http://crm/api/configuracoes/uazapi/instancias", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
    })
  );
}

test("Admin Token colado: a tela recebe o aviso pra escolher a instância", async () => {
  const json = await (await post({ acao: "salvar", baseUrl: NOVO.baseUrl, token: ADMIN })).json();
  assert.equal(json.adminDetectado, true);
});

test("listar instâncias com o Admin Token: nome e status, nunca tokens", async () => {
  listaInstancias = [
    { id: "i1", token: NOVO.token, name: "FARMACIA", status: "disconnected" },
    { id: "i2", token: "token-de-outra-loja-5555", name: "outra", status: "connected", profileName: "Loja", owner: "5571988887777" },
  ];
  const res = await postInstancias({ acao: "listar", baseUrl: NOVO.baseUrl, adminToken: ADMIN });
  const texto = await res.text();
  assert.equal(res.status, 200);
  assert.ok(!texto.includes(NOVO.token) && !texto.includes("token-de-outra-loja") && !texto.includes(ADMIN), "token vazou");
  const json = JSON.parse(texto);
  assert.deepEqual(json.instancias.map((i: { nome: string }) => i.nome), ["FARMACIA", "outra"]);
  assert.equal(json.instancias[1].situacao, "conectado");
  assert.equal(json.instancias[1].numero, "5571988887777");
});

test("usar instância: salva o token DELA (não o admin) e passa a valer", async () => {
  listaInstancias = [{ id: "i1", token: NOVO.token, name: "FARMACIA", status: "disconnected" }];
  const res = await postInstancias({ acao: "usar", baseUrl: NOVO.baseUrl, adminToken: ADMIN, instanciaId: "i1" });
  const texto = await res.text();
  assert.equal(res.status, 200);
  assert.ok(!texto.includes(NOVO.token) && !texto.includes(ADMIN));
  assert.equal(JSON.parse(texto).salvo, true);
  limparCacheConfigUazapi();
  const ativa = await obterConfigUazapi();
  assert.equal(ativa?.token, NOVO.token);
  assert.equal(ativa?.origem, "painel");
  const tudo = JSON.stringify(banco.tabelas);
  assert.ok(!tudo.includes(ADMIN), "admin token foi gravado");
});

test("usar instância inexistente ou admin errado: nada salvo", async () => {
  listaInstancias = [{ id: "i1", token: NOVO.token, name: "FARMACIA" }];
  assert.equal((await postInstancias({ acao: "usar", baseUrl: NOVO.baseUrl, adminToken: ADMIN, instanciaId: "zz" })).status, 404);
  const errado = await postInstancias({ acao: "listar", baseUrl: NOVO.baseUrl, adminToken: "admin-errado-0000" });
  assert.equal(errado.status, 422);
  assert.match((await errado.json()).error, /recusou esse Admin Token/);
  assert.equal(banco.tabelas.integracao_credenciais.length, 0);
});

test("criar instância nova: cria com o nome padrão e salva o token devolvido", async () => {
  const res = await postInstancias({ acao: "criar", baseUrl: NOVO.baseUrl, adminToken: ADMIN });
  assert.equal(res.status, 200);
  assert.equal((criadas[0] as { name: string }).name, "farmacia-preco-bom");
  limparCacheConfigUazapi();
  assert.equal((await obterConfigUazapi())?.token, NOVO.token);
});

test("funcionária não pode listar instâncias", async () => {
  sessao.papel = "funcionaria";
  await assert.rejects(() => postInstancias({ acao: "listar", baseUrl: NOVO.baseUrl, adminToken: ADMIN }));
});
