/**
 * Conversa com a uazapi (instância do WhatsApp da farmácia) — usada só no
 * servidor, pelas rotas de Configurações → Conexão do WhatsApp. O token da
 * instância nunca sai do servidor.
 *
 * Formatos conferidos na documentação oficial (docs.uazapi.com):
 *  GET  /instance/status  → { instance: { status, qrcode, paircode, profileName, ... },
 *                             status: { connected, loggedIn, jid } }
 *  POST /instance/connect → { connected, loggedIn, jid, instance: {...} }
 *                           (body vazio = QR code; body { phone } = código de pareamento)
 *  POST /instance/disconnect
 * instance.status: "disconnected" | "connecting" | "connected" | "hibernated".
 */

export type SituacaoWhatsapp =
  | "conectado"
  | "conectando"
  | "desconectado"
  | "hibernado"
  | "desconhecido"
  // Estados de falha: a uazapi não deu um status de sessão, mas sabemos o porquê.
  | "credenciais_invalidas"
  | "servidor_indisponivel"
  | "erro_comunicacao";

export type EstadoWhatsapp = {
  situacao: SituacaoWhatsapp;
  /** QR code pronto pra <img src> (data URI), só enquanto está conectando. */
  qrcode: string | null;
  /** Código de pareamento (conexão pelo número, sem câmera). */
  paircode: string | null;
  perfil: {
    nome: string | null;
    numero: string | null;
    fotoUrl: string | null;
    business: boolean;
  };
  ultimaDesconexao: { quando: string | null; motivo: string | null };
};

export type RespostaUazapi =
  | { ok: true; status: number; dados: unknown }
  | { ok: false; status: number; erro: string; detalhe: unknown };

const TIMEOUT_MS = 15_000;

export type ConfigUazapi = { baseUrl: string; token: string };

/**
 * Configuração vinda SÓ das variáveis de ambiente (reserva). As rotas devem
 * usar `obterConfigUazapi()` (src/lib/uazapi-config.ts), que dá prioridade ao
 * que a dona salvou pelo painel.
 */
export function configUazapiAmbiente(): ConfigUazapi | null {
  const baseUrl = process.env.UAIZAP_BASE_URL?.trim();
  const token = process.env.UAIZAP_API_KEY?.trim();
  if (!baseUrl || !token) return null;
  return { baseUrl: baseUrl.replace(/\/+$/, ""), token };
}

export const ERRO_SEM_CONFIG =
  "A conexão com a uazapi ainda não foi cadastrada. Informe a URL do servidor e o token da instância em Configurações → Conexão do WhatsApp.";

/** Mensagem clara pra cada código de erro que a uazapi documenta. */
function mensagemDeErro(status: number): string {
  if (status === 401) return "A uazapi recusou o token (401). Ele não existe neste servidor: confira se é o token da INSTÂNCIA (não o Admin Token) e se a URL é do mesmo servidor onde a instância foi criada.";
  if (status === 404) return "Instância não encontrada (404). Confira se a URL do servidor e o token são da mesma instância.";
  if (status === 403) return "A uazapi negou o acesso (403). A instância pode estar bloqueada ou a assinatura do servidor vencida.";
  if (status === 409) return "Já existe uma conexão em andamento pra esta instância. Aguarde ou leia o QR code que já está na tela.";
  if (status === 429) return "A uazapi atingiu o limite de conexões simultâneas. Tente de novo em alguns minutos.";
  if (status >= 500) return "A uazapi está com erro interno no momento. Tente de novo em alguns minutos.";
  return `A uazapi respondeu com erro (HTTP ${status}).`;
}

/** Chama um endpoint da uazapi com timeout e transforma qualquer falha numa resposta explicada. */
/**
 * Proteção contra martelar um servidor fora do ar (circuit breaker): depois de
 * FALHAS_PARA_ABRIR falhas de rede seguidas, as próximas chamadas respondem na
 * hora "servidor indisponível" por PAUSA_CIRCUITO_MS, sem sair do CRM. Uma
 * chamada bem-sucedida (ou a pausa acabar) fecha o circuito de novo.
 */
const FALHAS_PARA_ABRIR = 3;
const PAUSA_CIRCUITO_MS = 30_000;
const circuitos = new Map<string, { falhas: number; abertoAte: number }>();

function circuitoAberto(baseUrl: string, agora = Date.now()): boolean {
  const c = circuitos.get(baseUrl);
  return !!c && c.abertoAte > agora;
}

function registrarResultado(baseUrl: string, falhaDeRede: boolean, agora = Date.now()) {
  if (!falhaDeRede) {
    circuitos.delete(baseUrl);
    return;
  }
  const c = circuitos.get(baseUrl) ?? { falhas: 0, abertoAte: 0 };
  c.falhas += 1;
  if (c.falhas >= FALHAS_PARA_ABRIR) c.abertoAte = agora + PAUSA_CIRCUITO_MS;
  circuitos.set(baseUrl, c);
}

/** Só para os testes: zera o estado do circuit breaker. */
export function _reiniciarCircuitos() {
  circuitos.clear();
}

/** Falhas temporárias que valem nova tentativa (só em leituras — GET é seguro repetir). */
function falhaTemporaria(status: number): boolean {
  return status === 429 || status === 502 || status === 503 || status === 504 || status === 500;
}

/** Espera exponencial com "jitter" (variação aleatória) pra não sincronizar tentativas. */
export function esperaBackoff(tentativa: number, baseMs = 400, maxMs = 4_000): number {
  const teto = Math.min(maxMs, baseMs * 2 ** tentativa);
  return Math.round(teto / 2 + Math.random() * (teto / 2));
}

/**
 * Chama um endpoint da uazapi. Leituras (GET) são repetidas até `tentativas`
 * vezes em falha temporária (timeout, 429, 5xx) com espera crescente; escritas
 * (POST) nunca são repetidas automaticamente, pra não gerar dois QR codes ou
 * duas desconexões.
 */
export async function chamarUazapi(
  config: { baseUrl: string; token: string },
  caminho: string,
  opcoes: { method?: "GET" | "POST"; body?: Record<string, unknown>; tentativas?: number; admin?: boolean } = {}
): Promise<RespostaUazapi> {
  const method = opcoes.method ?? "GET";
  const maxTentativas = method === "GET" ? Math.max(1, opcoes.tentativas ?? 2) : 1;

  if (circuitoAberto(config.baseUrl)) {
    return {
      ok: false,
      status: 503,
      erro: "A uazapi falhou várias vezes seguidas; o CRM pausou as consultas por 30s pra não sobrecarregar o servidor.",
      detalhe: "circuit_breaker_aberto",
    };
  }

  let resposta: RespostaUazapi = { ok: false, status: 0, erro: "", detalhe: null };
  for (let tentativa = 0; tentativa < maxTentativas; tentativa++) {
    if (tentativa > 0) await new Promise((r) => setTimeout(r, esperaBackoff(tentativa)));
    resposta = await chamarUmaVez(config, caminho, method, opcoes.body, opcoes.admin === true);
    if (resposta.ok || !falhaTemporaria(resposta.status)) break;
  }
  registrarResultado(config.baseUrl, !resposta.ok && (resposta.status === 502 || resposta.status === 504));
  return resposta;
}

/**
 * Interpreta o corpo conforme o Content-Type. Só JSON vale como resposta da
 * uazapi; HTML e texto viram um trecho curto, sem tags, pra log/diagnóstico.
 */
export function lerCorpo(
  contentType: string | null,
  texto: string
): { tipo: "json"; dados: unknown } | { tipo: "html" | "texto"; trecho: string } {
  const ct = (contentType ?? "").toLowerCase();
  const inicio = texto.trimStart().slice(0, 15).toLowerCase();
  const pareceHtml = ct.includes("text/html") || inicio.startsWith("<!doctype") || inicio.startsWith("<html") || inicio.startsWith("<");
  if (!texto.trim()) return { tipo: "json", dados: null };
  if (!pareceHtml) {
    try {
      return { tipo: "json", dados: JSON.parse(texto) };
    } catch {
      // segue como texto
    }
  }
  const trecho = texto
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return { tipo: pareceHtml ? "html" : "texto", trecho };
}

async function chamarUmaVez(
  config: { baseUrl: string; token: string },
  caminho: string,
  method: "GET" | "POST",
  body: Record<string, unknown> | undefined,
  admin = false
): Promise<RespostaUazapi> {
  if (!/^https?:\/\//i.test(config.baseUrl)) {
    return {
      ok: false,
      status: 400,
      erro: "A URL do servidor da uazapi precisa começar com https:// (ex.: https://suaempresa.uazapi.com).",
      detalhe: null,
    };
  }

  try {
    const res = await fetch(`${config.baseUrl}${caminho}`, {
      method,
      headers: {
        // Endpoints de instância usam `token`; os administrativos, `admintoken`.
        ...(admin ? { admintoken: config.token } : { token: config.token }),
        Accept: "application/json",
        ...(method === "POST" ? { "Content-Type": "application/json" } : {}),
      },
      body: method === "POST" ? JSON.stringify(body ?? {}) : undefined,
      cache: "no-store",
      // Sem isso, uma uazapi fora do ar deixava a requisição pendurada até o
      // proxy na frente do servidor cortar sozinho, e a tela recebia uma
      // página de erro genérica em vez de uma explicação.
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    const texto = await res.text();
    const lido = lerCorpo(res.headers.get("content-type"), texto);

    if (lido.tipo !== "json") {
      // Página HTML (ex.: "Not Found" de proxy, servidor/rota errados) ou texto
      // solto NUNCA é tratado como resposta válida e nunca vai inteiro pra tela.
      const resumo =
        lido.tipo === "html"
          ? `O servidor ${hostDoServidor(config.baseUrl)} devolveu uma página HTML (HTTP ${res.status}) em vez de dados da uazapi.`
          : `O servidor ${hostDoServidor(config.baseUrl)} devolveu uma resposta que não é JSON (HTTP ${res.status}).`;
      return {
        ok: false,
        status: res.ok ? 502 : res.status,
        erro: res.ok ? `${resumo} Confira se a URL cadastrada aponta para o servidor certo da uazapi.` : `${mensagemDeErro(res.status)} ${resumo}`,
        detalhe: { formato: lido.tipo, httpStatus: res.status, trecho: lido.trecho },
      };
    }

    if (!res.ok) return { ok: false, status: res.status, erro: mensagemDeErro(res.status), detalhe: lido.dados };
    return { ok: true, status: res.status, dados: lido.dados };
  } catch (erro) {
    const timeout = erro instanceof Error && (erro.name === "TimeoutError" || erro.name === "AbortError");
    return {
      ok: false,
      status: timeout ? 504 : 502,
      erro: timeout
        ? `A uazapi não respondeu a tempo (${TIMEOUT_MS / 1000}s). Confira se a URL do servidor está certa e se ele está no ar.`
        : "Não foi possível falar com a uazapi. Confira se a URL do servidor está certa.",
      detalhe: erro instanceof Error ? `${erro.message}${erro.cause instanceof Error ? ` (${erro.cause.message})` : ""}` : String(erro),
    };
  }
}

function texto(valor: unknown): string | null {
  return typeof valor === "string" && valor.trim() ? valor.trim() : null;
}

function objeto(valor: unknown): Record<string, unknown> | null {
  return valor && typeof valor === "object" && !Array.isArray(valor) ? (valor as Record<string, unknown>) : null;
}

/** QR code vem como data URI ("data:image/png;base64,...") ou, em versões antigas, só o base64. */
function normalizarQr(valor: unknown): string | null {
  const qr = texto(valor);
  if (!qr || qr.length < 20) return null;
  return qr.startsWith("data:image") ? qr : `data:image/png;base64,${qr}`;
}

/** jid vem como objeto { user: "5511..." } ou como texto "5511...@s.whatsapp.net" (ou "5511...:12@..."). */
function numeroDoJid(jid: unknown): string | null {
  const obj = objeto(jid);
  const bruto = obj ? texto(obj.user) : texto(jid);
  if (!bruto) return null;
  const digitos = bruto.split("@")[0].split(":")[0].replace(/\D/g, "");
  return digitos.length >= 10 ? digitos : null;
}

/**
 * Junta as respostas de /instance/status e /instance/connect (formatos um
 * pouco diferentes) num estado só que a tela entende. Tolerante a campo
 * faltando — o que não der pra saber vira null/"desconhecido".
 */
export function interpretarEstado(dados: unknown): EstadoWhatsapp {
  const raiz = objeto(dados) ?? {};
  const instancia = objeto(raiz.instance) ?? {};
  // Em /instance/status, `status` é um objeto { connected, loggedIn, jid };
  // em /instance/connect esses campos vêm na raiz. (Tratar `status` como
  // texto era o motivo da tela antiga mostrar "Status não reconhecido".)
  const conexao = objeto(raiz.status) ?? raiz;
  const loggedIn = typeof conexao.loggedIn === "boolean" ? conexao.loggedIn : null;
  const connected = typeof conexao.connected === "boolean" ? conexao.connected : null;
  // `response: "Connecting"` aparece no /instance/connect logo que o pareamento começa.
  const statusTexto = (texto(instancia.status) ?? texto(raiz.status) ?? texto(raiz.response) ?? "").toLowerCase();

  const qrcode = normalizarQr(instancia.qrcode ?? raiz.qrcode ?? raiz.base64);
  const paircode = texto(instancia.paircode) ?? texto(raiz.paircode) ?? texto(raiz.pairingCode);

  let situacao: SituacaoWhatsapp = "desconhecido";
  if (loggedIn === true || (["connected", "open", "online"].includes(statusTexto) && loggedIn !== false)) {
    situacao = "conectado";
  } else if (statusTexto === "connecting" || qrcode || paircode) {
    situacao = "conectando";
  } else if (statusTexto === "hibernated") {
    situacao = "hibernado";
  } else if (statusTexto === "disconnected" || statusTexto === "close" || connected === false || loggedIn === false) {
    situacao = "desconectado";
  }

  const owner = texto(instancia.owner);
  const conectado = situacao === "conectado";

  return {
    situacao,
    qrcode: situacao === "conectando" ? qrcode : null,
    paircode: situacao === "conectando" ? paircode : null,
    perfil: {
      nome: texto(instancia.profileName),
      numero: numeroDoJid(conexao.jid) ?? numeroDoJid(raiz.jid) ?? (owner && /^\d{10,15}$/.test(owner) ? owner : null),
      fotoUrl: conectado ? texto(instancia.profilePicUrl) : null,
      business: instancia.isBusiness === true,
    },
    ultimaDesconexao: {
      quando: texto(instancia.lastDisconnect),
      motivo: texto(instancia.lastDisconnectReason),
    },
  };
}

const CAMPOS_SECRETOS = new Set(["token", "admintoken", "openai_apikey", "apikey", "api_key"]);

/**
 * Cópia da resposta bruta segura pra mandar ao navegador (bloco "Resposta
 * técnica"): a uazapi devolve o token da instância e a chave da OpenAI dentro
 * de `instance`, e isso nunca pode sair do servidor. O QR code (enorme) é
 * encurtado — a tela usa o que já vem em `estado`.
 */
export function respostaSegura(dados: unknown): unknown {
  if (typeof dados === "string" && /<[a-z!\/][^>]*>/i.test(dados)) {
    const l = lerCorpo("text/html", dados);
    return l.tipo === "json" ? l.dados : `[página HTML omitida] ${l.trecho}`.trim();
  }
  if (Array.isArray(dados)) return dados.map(respostaSegura);
  const obj = objeto(dados);
  if (!obj) return dados;
  return Object.fromEntries(
    Object.entries(obj).map(([chave, valor]) => {
      if (CAMPOS_SECRETOS.has(chave.toLowerCase())) return [chave, valor ? "[oculto]" : valor];
      if (chave === "qrcode" && typeof valor === "string" && valor.length > 60) return [chave, `${valor.slice(0, 40)}… (${valor.length} caracteres)`];
      return [chave, respostaSegura(valor)];
    })
  );
}

/** Endereço do servidor sem caminho nem token — seguro pra mostrar na tela. */
export function hostDoServidor(baseUrl: string): string {
  try {
    return new URL(baseUrl).host;
  } catch {
    return "endereço inválido";
  }
}

/**
 * Quando a uazapi não devolve um status de sessão, traduz a falha num estado
 * que a tela consegue mostrar com clareza (em vez de um erro genérico):
 *  - 401/404 → o token não vale neste servidor (credencial antiga/trocada);
 *  - sem resposta / 5xx / circuito aberto → servidor indisponível;
 *  - o resto → erro de comunicação.
 */
export function situacaoDaFalha(status: number): SituacaoWhatsapp {
  if (status === 401 || status === 403 || status === 404) return "credenciais_invalidas";
  if (status === 0 || status === 502 || status === 503 || status === 504 || status >= 500) return "servidor_indisponivel";
  return "erro_comunicacao";
}

export function estadoDeFalha(status: number, motivo: string | null = null): EstadoWhatsapp {
  return {
    situacao: situacaoDaFalha(status),
    qrcode: null,
    paircode: null,
    perfil: { nome: null, numero: null, fotoUrl: null, business: false },
    ultimaDesconexao: { quando: null, motivo },
  };
}

export type WebhookResumo = {
  id: string | null;
  /** Só o host e o começo do caminho: o caminho do n8n funciona como senha. */
  destino: string;
  ativo: boolean;
  eventos: string[];
  /** true quando aponta pro n8n e recebe o evento "messages" (o que alimenta IA/Chat). */
  recebeMensagens: boolean;
  ultimoErro: string | null;
  falhas: number;
};

function mascararDestino(url: string): string {
  try {
    const u = new URL(url);
    const partes = u.pathname.split("/").filter(Boolean);
    const caminho = partes.map((p) => (p.length > 12 ? `${p.slice(0, 6)}…` : p)).join("/");
    return `${u.host}/${caminho}`;
  } catch {
    return "endereço inválido";
  }
}

/** Resume a lista de GET /webhook sem expor caminhos secretos. */
export function interpretarWebhooks(dados: unknown): WebhookResumo[] {
  const lista = Array.isArray(dados) ? dados : dados ? [dados] : [];
  return lista
    .map((w) => objeto(w))
    .filter((w): w is Record<string, unknown> => !!w && typeof w.url === "string")
    .map((w) => {
      const eventos = Array.isArray(w.events) ? w.events.filter((e): e is string => typeof e === "string") : [];
      const saude = objeto(w.health) ?? {};
      const url = String(w.url);
      const ultimoErro = texto(saude.lastError);
      return {
        id: texto(w.id),
        destino: mascararDestino(url),
        ativo: w.enabled !== false,
        eventos,
        recebeMensagens: eventos.includes("messages"),
        // O erro pode citar a URL inteira; só o host fica.
        ultimoErro: ultimoErro ? ultimoErro.replace(/https?:\/\/[^\s"]+/g, (m) => mascararDestino(m)).slice(0, 240) : null,
        falhas: typeof saude.failCount === "number" ? saude.failCount : 0,
      };
    });
}

/**
 * Cache curtinho do status (deduplica a tela aberta em várias abas e o
 * diagnóstico rodando junto): várias chamadas no mesmo intervalo reaproveitam
 * a mesma consulta, inclusive uma que ainda está em andamento.
 */
const CACHE_STATUS_MS = 4_000;
let cacheStatus: { chave: string; ate: number; promessa: Promise<RespostaUazapi> } | null = null;

export function consultarStatus(config: { baseUrl: string; token: string }, { forcar = false } = {}): Promise<RespostaUazapi> {
  const agora = Date.now();
  // Chave inclui o token: trocar de conta no mesmo servidor não reaproveita o status antigo.
  const chave = `${config.baseUrl}|${config.token}`;
  if (!forcar && cacheStatus && cacheStatus.chave === chave && cacheStatus.ate > agora) return cacheStatus.promessa;
  const promessa = chamarUazapi(config, "/instance/status");
  cacheStatus = { chave, ate: agora + CACHE_STATUS_MS, promessa };
  return promessa;
}

/** Esquece o status guardado (depois de conectar/desconectar o estado muda na hora). */
export function limparCacheStatus() {
  cacheStatus = null;
}

/**
 * Instância do servidor, como aparece pra dona escolher quando ela cola o
 * Admin Token. NUNCA leva o token da instância (esse só existe no servidor).
 */
export type InstanciaResumo = {
  id: string;
  nome: string;
  situacao: SituacaoWhatsapp;
  perfilNome: string | null;
  numero: string | null;
};

/** Item cru de GET /instance/all (com token), só pra uso no servidor. */
export type InstanciaBruta = { id: string; token: string; resumo: InstanciaResumo };

/** Lê a resposta de GET /instance/all (array de instâncias) sem expor tokens no resumo. */
export function lerInstancias(dados: unknown): InstanciaBruta[] {
  const lista = Array.isArray(dados) ? dados : objeto(dados) && Array.isArray(objeto(dados)!.instances) ? (objeto(dados)!.instances as unknown[]) : [];
  return lista
    .map((item) => objeto(item))
    .filter((i): i is Record<string, unknown> => !!i && !!texto(i.id) && !!texto(i.token))
    .map((i) => {
      const estado = interpretarEstado({ instance: i });
      return {
        id: texto(i.id)!,
        token: texto(i.token)!,
        resumo: {
          id: texto(i.id)!,
          nome: texto(i.name) ?? "(sem nome)",
          situacao: estado.situacao,
          perfilNome: texto(i.profileName),
          numero: estado.perfil.numero,
        },
      };
    });
}
