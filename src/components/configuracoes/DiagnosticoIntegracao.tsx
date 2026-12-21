"use client";

import { useState } from "react";
import { Activity, AlertTriangle, CheckCircle2, CircleSlash, Loader2, Stethoscope, Wrench, XCircle } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import type { Check, NivelCheck } from "@/lib/diagnostico-whatsapp";

type Resultado = { servidor: string; executadoEm: string; checks: Check[]; causaProvavel: string | null; reparoDisponivel?: boolean };

const ICONE: Record<NivelCheck, { icone: typeof CheckCircle2; cor: string; rotulo: string }> = {
  ok: { icone: CheckCircle2, cor: "text-emerald-500", rotulo: "OK" },
  alerta: { icone: AlertTriangle, cor: "text-amber-500", rotulo: "Atenção" },
  falha: { icone: XCircle, cor: "text-rose-500", rotulo: "Falha" },
  ignorado: { icone: CircleSlash, cor: "text-gray-400", rotulo: "Não verificado" },
};

/**
 * Centro de diagnóstico da integração WhatsApp (uazapi → n8n → CRM).
 * Roda só verificações de leitura e mostra o resultado de cada peça
 * separadamente — servidor no ar não é o mesmo que WhatsApp conectado.
 */
export function DiagnosticoIntegracao() {
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [rodando, setRodando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const [reparando, setReparando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  /** Recria/corrige só o webhook do n8n (URL de produção) e roda o diagnóstico de novo. */
  async function repararWebhook() {
    if (reparando) return;
    setReparando(true);
    setAviso(null);
    try {
      const res = await fetch("/api/configuracoes/uazapi/reparar-webhook", { method: "POST" });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setAviso(json?.error ?? `O reparo falhou (HTTP ${res.status}).`);
        return;
      }
      setAviso(json?.acao === "nada" ? "O webhook já estava correto." : "Webhook corrigido. Confira o resultado abaixo.");
    } catch (e) {
      setAviso(e instanceof Error ? e.message : "Não foi possível falar com o servidor do CRM.");
    } finally {
      setReparando(false);
    }
    await executar();
  }

  async function executar() {
    if (rodando) return;
    setRodando(true);
    setErro(null);
    try {
      const res = await fetch("/api/configuracoes/uazapi/diagnostico", { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.checks) {
        setErro(json?.error ?? `O diagnóstico falhou (HTTP ${res.status}).`);
        return;
      }
      setResultado(json as Resultado);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível falar com o servidor do CRM.");
    } finally {
      setRodando(false);
    }
  }

  return (
    <Card>
      <CardHeader
        title="Diagnóstico da integração"
        description="Confere, peça por peça, o caminho WhatsApp → uazapi → n8n → CRM. Não mostra tokens nem mensagens."
        action={
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-white/10 dark:text-brand-200">
            <Stethoscope size={17} />
          </span>
        }
      />
      <div className="space-y-3">
        <Button type="button" onClick={executar} disabled={rodando} className="w-full">
          {rodando ? <Loader2 size={15} className="animate-spin" /> : <Activity size={15} />}
          {rodando ? "Verificando..." : "Executar diagnóstico completo"}
        </Button>

        {erro && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">{erro}</p>}

        {resultado && (
          <>
            {resultado.causaProvavel ? (
              <p className="rounded-xl bg-rose-50 px-3 py-2.5 text-sm text-rose-800 ring-1 ring-inset ring-rose-200 dark:bg-rose-500/10 dark:text-rose-200 dark:ring-rose-400/20">
                <strong>Causa mais provável:</strong> {resultado.causaProvavel}
              </p>
            ) : (
              <p className="rounded-xl bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-200 dark:ring-emerald-400/20">
                Nenhuma falha encontrada.
              </p>
            )}
            {aviso && <p className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-gray-700 dark:bg-white/5 dark:text-gray-200">{aviso}</p>}
            {resultado.checks.some((c) => c.id === "webhook" && c.nivel === "falha") && (
              <Button type="button" onClick={repararWebhook} disabled={reparando || !resultado.reparoDisponivel} className="w-full">
                {reparando ? <Loader2 size={15} className="animate-spin" /> : <Wrench size={15} />}
                {resultado.reparoDisponivel ? "Reparar webhook" : "Reparar webhook (defina N8N_MENSAGEM_WEBHOOK_URL no servidor)"}
              </Button>
            )}
            <ul className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-100 dark:divide-white/5 dark:ring-white/10">
              {resultado.checks.map((c) => {
                const v = ICONE[c.nivel];
                return (
                  <li key={c.id} className="flex items-start gap-3 px-3 py-2.5">
                    <v.icone size={18} className={cn("mt-0.5 shrink-0", v.cor)} />
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-x-2 text-sm font-semibold text-gray-800 dark:text-gray-100">
                        {c.nome}
                        <span className={cn("text-[11px] font-medium", v.cor)}>{v.rotulo}</span>
                        {typeof c.latenciaMs === "number" && <span className="text-[11px] font-normal text-gray-400">{c.latenciaMs} ms</span>}
                      </p>
                      <p className="break-words text-xs text-gray-500 dark:text-gray-400">{c.detalhe}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="text-[11px] text-gray-400">
              Servidor {resultado.servidor} · executado às {new Date(resultado.executadoEm).toLocaleTimeString("pt-BR")}
            </p>
          </>
        )}
      </div>
    </Card>
  );
}
