"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound, Loader2, Save, PlugZap, Eye, EyeOff, CheckCircle2, AlertCircle, ChevronDown, Plus, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input, Label } from "@/components/ui/Field";
import { cn } from "@/lib/utils";

type Info = {
  configurado: boolean;
  origem: "painel" | "ambiente" | null;
  baseUrl: string | null;
  servidor: string | null;
  tokenMascarado: string | null;
  atualizadoEm: string | null;
  painelIlegivel: boolean;
};

type Resultado = { tipo: "ok" | "erro"; texto: string } | null;

type Instancia = { id: string; nome: string; situacao: string; perfilNome: string | null; numero: string | null };

const ROTULO_SITUACAO: Record<string, string> = {
  conectado: "conectada",
  conectando: "conectando",
  desconectado: "desconectada",
  hibernado: "hibernada",
};

async function lerJson(res: Response): Promise<Record<string, unknown> | null> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Servidor + token da instância da uazapi, editáveis pela dona. O token
 * digitado vai só pro servidor do CRM (que valida na uazapi antes de salvar)
 * e nunca volta pra tela — aqui só aparece "••••ab12".
 */
export function CredenciaisUazapi({ abrir, aoSalvar }: { abrir: boolean; aoSalvar: () => void }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [aberto, setAberto] = useState(abrir);
  const [baseUrl, setBaseUrl] = useState("");
  const [token, setToken] = useState("");
  const [verToken, setVerToken] = useState(false);
  const [acao, setAcao] = useState<"testar" | "salvar" | null>(null);
  const [resultado, setResultado] = useState<Resultado>(null);
  // Admin Token colado por engano: fica só na memória da tela enquanto a dona
  // escolhe a instância — o servidor usa e descarta, nunca grava.
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [instancias, setInstancias] = useState<Instancia[] | null>(null);
  const [acaoInstancia, setAcaoInstancia] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    const res = await fetch("/api/configuracoes/uazapi/credenciais", { cache: "no-store" }).catch(() => null);
    const json = res && res.ok ? ((await lerJson(res)) as Info | null) : null;
    if (json) {
      setInfo(json);
      setBaseUrl((atual) => atual || json.baseUrl || "");
    }
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  useEffect(() => {
    if (abrir) setAberto(true);
  }, [abrir]);

  async function enviar(tipo: "testar" | "salvar") {
    setAcao(tipo);
    setResultado(null);
    try {
      // "Testar" com o token vazio testa a credencial que já está valendo.
      const corpo = tipo === "testar" && !token.trim() ? { acao: tipo } : { acao: tipo, baseUrl, token };
      const res = await fetch("/api/configuracoes/uazapi/credenciais", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corpo),
      });
      const json = await lerJson(res);
      if (json?.adminDetectado === true) {
        setResultado({ tipo: "erro", texto: String(json.error) });
        setAdminToken(token.trim());
        await chamarInstancias("listar", token.trim());
        return;
      }
      if (!res.ok || !json?.ok) {
        setResultado({ tipo: "erro", texto: String(json?.error ?? `Falha (HTTP ${res.status}).`) + (tipo === "salvar" ? " Nada foi alterado." : "") });
        return;
      }
      const situacao = (json.estado as { situacao?: string } | undefined)?.situacao;
      const conectado = situacao === "conectado";
      if (tipo === "salvar") {
        setToken("");
        setVerToken(false);
        await carregar();
        aoSalvar();
        setResultado({
          tipo: "ok",
          texto: conectado
            ? "Credenciais salvas e validadas. O WhatsApp desta instância já está conectado."
            : "Credenciais salvas e validadas. Agora gere o QR code abaixo para conectar o número.",
        });
      } else {
        setResultado({
          tipo: "ok",
          texto: `Conexão OK com ${String(json.servidor ?? "o servidor")}: token aceito${conectado ? " e WhatsApp conectado" : " (WhatsApp ainda não conectado)"}.`,
        });
      }
    } catch {
      setResultado({ tipo: "erro", texto: "Não foi possível falar com o servidor do CRM." });
    } finally {
      setAcao(null);
    }
  }

  function concluido(conectado: boolean, nome: string) {
    setToken("");
    setVerToken(false);
    setAdminToken(null);
    setInstancias(null);
    setResultado({
      tipo: "ok",
      texto: conectado
        ? `Pronto: instância "${nome}" salva e o WhatsApp dela já está conectado.`
        : `Pronto: instância "${nome}" salva. Agora clique em Gerar QR code (acima) e leia com o celular da farmácia.`,
    });
  }

  /** Lista, usa ou cria instância com o Admin Token (o servidor pega o token certo sozinho). */
  async function chamarInstancias(acaoReq: "listar" | "usar" | "criar", admin = adminToken, instancia?: Instancia) {
    if (!admin) return;
    if (
      acaoReq === "criar" &&
      !confirm(
        "Criar uma instância NOVA no servidor da uazapi?\n\nUse só se a farmácia ainda não tem instância nesse servidor. Dependendo do plano, cada instância conta no limite contratado."
      )
    )
      return;
    setAcaoInstancia(instancia?.id ?? acaoReq);
    try {
      const res = await fetch("/api/configuracoes/uazapi/instancias", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ acao: acaoReq, baseUrl, adminToken: admin, instanciaId: instancia?.id }),
      });
      const json = await lerJson(res);
      if (!res.ok || !json?.ok) {
        setResultado({ tipo: "erro", texto: String(json?.error ?? `Falha (HTTP ${res.status}).`) });
        return;
      }
      if (acaoReq === "listar") {
        setInstancias((json.instancias as Instancia[]) ?? []);
        return;
      }
      await carregar();
      aoSalvar();
      const situacao = (json.estado as { situacao?: string } | undefined)?.situacao;
      concluido(situacao === "conectado", instancia?.nome ?? "nova");
    } catch {
      setResultado({ tipo: "erro", texto: "Não foi possível falar com o servidor do CRM." });
    } finally {
      setAcaoInstancia(null);
    }
  }

  const podeSalvar = baseUrl.trim().length > 0 && token.trim().length >= 8;

  return (
    <div className="rounded-2xl ring-1 ring-inset ring-slate-200 dark:ring-white/10">
      <button
        type="button"
        onClick={() => setAberto((a) => !a)}
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm font-semibold text-gray-700 dark:text-gray-200"
      >
        <KeyRound size={15} className="text-brand-600 dark:text-brand-300" />
        <span className="flex-1">
          Credenciais da uazapi
          <span className="ml-2 text-[11px] font-normal text-gray-400 dark:text-gray-500">
            {info?.configurado
              ? `${info.servidor} · token ${info.tokenMascarado ?? "cadastrado"} · ${info.origem === "painel" ? "salvo pelo painel" : "variáveis do servidor"}`
              : "não cadastradas"}
          </span>
        </span>
        <ChevronDown size={16} className={cn("transition", aberto && "rotate-180")} />
      </button>

      {aberto && (
        <div className="space-y-3 border-t border-slate-200 px-3 pb-3 pt-3 dark:border-white/10">
          {info?.painelIlegivel && (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 ring-1 ring-inset ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-400/20">
              A credencial salva no painel não pôde ser lida (a chave de segurança do servidor mudou). Salve o token de novo.
            </p>
          )}
          <div>
            <Label htmlFor="uazapi_base_url">URL do servidor uazapi</Label>
            <Input
              id="uazapi_base_url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://suaempresa.orkesio.dev"
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          <div>
            <Label htmlFor="uazapi_token">Token da instância</Label>
            <div className="relative">
              <Input
                id="uazapi_token"
                type={verToken ? "text" : "password"}
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder={info?.tokenMascarado ? `Atual: ${info.tokenMascarado} — cole um novo para trocar` : "Cole o token da instância"}
                autoComplete="new-password"
                spellCheck={false}
                className="pr-10"
              />
              <button
                type="button"
                onClick={() => setVerToken((v) => !v)}
                title={verToken ? "Esconder" : "Mostrar"}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
              >
                {verToken ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            <p className="mt-1 text-[11px] text-gray-400 dark:text-gray-500">
              Use o token da <strong>instância</strong> (painel da uazapi → abra a instância da farmácia). Se você só tiver o <strong>Admin Token</strong> do
              servidor, pode colar: o CRM lista as instâncias e pega o token certo sozinho (o Admin Token não fica salvo).
            </p>
          </div>

          {resultado && (
            <p
              className={cn(
                "flex items-start gap-1.5 rounded-xl px-3 py-2 text-xs ring-1 ring-inset",
                resultado.tipo === "ok"
                  ? "bg-emerald-50 text-emerald-800 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/20"
                  : "bg-red-50 text-red-700 ring-red-200 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-400/20"
              )}
            >
              {resultado.tipo === "ok" ? <CheckCircle2 size={14} className="mt-0.5 shrink-0" /> : <AlertCircle size={14} className="mt-0.5 shrink-0" />}
              {resultado.texto}
            </p>
          )}

          {adminToken && instancias && (
            <div className="space-y-2 rounded-xl bg-brand-50/50 p-3 ring-1 ring-inset ring-brand-100 dark:bg-white/5 dark:ring-white/10">
              <p className="text-xs font-semibold text-gray-700 dark:text-gray-200">
                {instancias.length > 0 ? "Qual destas instâncias é a da farmácia?" : "Nenhuma instância existe ainda neste servidor."}
              </p>
              {instancias.map((i) => (
                <div key={i.id} className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-xs shadow-sm dark:bg-white/10">
                  <Smartphone size={14} className="shrink-0 text-brand-600 dark:text-brand-300" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-gray-800 dark:text-gray-100">{i.nome}</p>
                    <p className="truncate text-[11px] text-gray-500 dark:text-gray-400">
                      {ROTULO_SITUACAO[i.situacao] ?? i.situacao}
                      {i.perfilNome && ` · ${i.perfilNome}`}
                      {i.numero && ` · ${i.numero}`}
                    </p>
                  </div>
                  <Button type="button" size="sm" onClick={() => chamarInstancias("usar", adminToken, i)} disabled={acaoInstancia !== null}>
                    {acaoInstancia === i.id ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                    Usar esta
                  </Button>
                </div>
              ))}
              <div className="flex flex-wrap gap-2 pt-1">
                <Button type="button" size="sm" variant="secondary" onClick={() => chamarInstancias("criar")} disabled={acaoInstancia !== null}>
                  {acaoInstancia === "criar" ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                  Criar instância nova
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setAdminToken(null);
                    setInstancias(null);
                  }}
                  disabled={acaoInstancia !== null}
                >
                  Cancelar
                </Button>
              </div>
              <p className="text-[11px] text-gray-400 dark:text-gray-500">
                O Admin Token é usado só agora pra achar a instância e não fica salvo no CRM.
              </p>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" onClick={() => enviar("salvar")} disabled={acao !== null || !podeSalvar}>
              {acao === "salvar" ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              {acao === "salvar" ? "Validando..." : "Salvar credenciais"}
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={() => enviar("testar")} disabled={acao !== null || (!info?.configurado && !podeSalvar)}>
              {acao === "testar" ? <Loader2 size={14} className="animate-spin" /> : <PlugZap size={14} />}
              {acao === "testar" ? "Testando..." : "Testar conexão"}
            </Button>
          </div>
          <p className="text-[11px] text-gray-400 dark:text-gray-500">
            O CRM só salva depois que a uazapi aceitar a URL e o token juntos. Se a validação falhar, a configuração anterior continua valendo.
          </p>
        </div>
      )}
    </div>
  );
}
