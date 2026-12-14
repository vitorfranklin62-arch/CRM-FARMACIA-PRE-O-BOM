"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound, Loader2, Save, PlugZap, Eye, EyeOff, CheckCircle2, AlertCircle, ChevronDown } from "lucide-react";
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
              placeholder="https://suaempresa.uazapi.com"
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
              Use o token da <strong>instância</strong> (painel da uazapi → abra a instância da farmácia). O <strong>Admin Token</strong> do servidor não
              serve e não deve ser colado aqui.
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
