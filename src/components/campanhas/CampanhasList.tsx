"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Megaphone, Send, Pause, ImageIcon, Eye } from "lucide-react";
import { Table, type Column } from "@/components/ui/Table";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { CampanhaForm } from "./CampanhaForm";
import { CampanhaDetalhes } from "./CampanhaDetalhes";
import { formatDateTime } from "@/lib/utils";
import type { Campanha, CampanhaLote, FiltroCampanha } from "@/types/database";

const STATUS_VARIANT = { rascunho: "gray", agendada: "yellow", enviada: "green", pausada: "red" } as const;
const STATUS_LABEL = { rascunho: "Rascunho", agendada: "Em andamento", enviada: "Enviada", pausada: "Pausada" } as const;

/** Resume o filtro da campanha em texto legível (ex.: "WhatsApp · 3 tags · 5 contatos"). */
function descreverPublico(c: Campanha): string {
  if (c.clientes_alvo === "todos") return "Todos";
  const f = (c.filtro_json ?? {}) as FiltroCampanha;
  const partes: string[] = [];
  if (f.origem_chat) partes.push(f.origem_chat === "whatsapp" ? "WhatsApp" : "Instagram");
  if (f.cliente_ids?.length) partes.push(`${f.cliente_ids.length} ${f.cliente_ids.length === 1 ? "contato" : "contatos"}`);
  if (f.tag_ids?.length) partes.push(`${f.tag_ids.length} ${f.tag_ids.length === 1 ? "tag" : "tags"}`);
  if (f.interagiu_ultimos_dias) partes.push(`falaram nos últimos ${f.interagiu_ultimos_dias} dias`);
  if (f.inativos_ha_dias) partes.push(`sem falar há ${f.inativos_ha_dias}+ dias`);
  return partes.length > 0 ? partes.join(" · ") : "Filtro";
}

export type ResumoEnvio = {
  agendado: number;
  enviado: number;
  entregue: number;
  lido: number;
  falhou: number;
  sem_whatsapp: number;
  invalido: number;
};

/** Situação do lote em aberto (o que está na fila da uazapi agora), em uma linha. */
function descreverLote(l: CampanhaLote): string {
  if (l.status === "criando") return `Entregando lote de ${l.total} à uazapi...`;
  if (l.status === "pausado") return l.pausado_pela_janela ? `Lote de ${l.total} parado até abrir o horário` : `Lote de ${l.total} pausado`;
  if (l.status === "enviando") return `Enviando lote de ${l.total}`;
  return `Lote de ${l.total} começa ${formatDateTime(l.agendado_para)}`;
}

export function CampanhasList({
  campanhas,
  userId,
  resumo = {},
  loteAberto = {},
  imagens = {},
}: {
  campanhas: Campanha[];
  userId: string;
  resumo?: Record<string, ResumoEnvio>;
  loteAberto?: Record<string, CampanhaLote>;
  /** midia_path → link temporário (1h) pra mostrar a imagem na tela. */
  imagens?: Record<string, string>;
}) {
  const [open, setOpen] = useState(false);
  const [detalhe, setDetalhe] = useState<Campanha | null>(null);
  const [disparando, setDisparando] = useState<string | null>(null);
  const router = useRouter();

  async function handleDisparar(c: Campanha) {
    const pergunta =
      c.status === "pausada"
        ? `Retomar "${c.titulo}"? Quem já recebeu não recebe de novo.`
        : `Disparar "${c.titulo}" agora? O envio é gradual (pausas entre mensagens, só em horário comercial), então pode levar horas.`;
    if (!confirm(pergunta)) return;
    setDisparando(c.id);
    const res = await fetch(`/api/campanhas/${c.id}/disparar`, { method: "POST" });
    const json = await res.json().catch(() => ({}));
    setDisparando(null);
    if (!res.ok) {
      alert(json.error ?? "Não foi possível disparar a campanha.");
      return;
    }
    // O que a rodada fez (lote criado, fora do horário, WhatsApp desconectado...).
    if (Array.isArray(json.acoes) && json.acoes.length > 0) alert(json.acoes.join("\n"));
    router.refresh();
  }

  async function handlePausar(c: Campanha, soAgendada = false) {
    const pergunta = soAgendada
      ? `Cancelar o agendamento de "${c.titulo}"? Ela fica pausada e não sai até você clicar em Retomar.`
      : `Pausar "${c.titulo}"? As mensagens que ainda estão na fila param; "Retomar" continua de onde parou.`;
    if (!confirm(pergunta)) return;
    setDisparando(c.id);
    const res = await fetch(`/api/campanhas/${c.id}/pausar`, { method: "POST" });
    const json = await res.json().catch(() => ({}));
    setDisparando(null);
    if (!res.ok) {
      alert(json.error ?? "Não foi possível pausar a campanha.");
      return;
    }
    if (json.aviso) alert(json.aviso);
    router.refresh();
  }

  const columns: Column<Campanha>[] = [
    {
      header: "Campanha",
      accessor: (c) => (
        <button type="button" onClick={() => setDetalhe(c)} className="text-left">
          <p className="flex items-center gap-1.5 font-medium text-gray-900 hover:text-brand-700 dark:text-white">
            {c.midia_path && (
              <span title="Campanha com imagem" className="text-brand-600 dark:text-brand-300">
                <ImageIcon size={14} aria-label="Com imagem" />
              </span>
            )}
            {c.titulo}
          </p>
          <p className="max-w-sm truncate text-xs text-gray-400 dark:text-gray-500">
            {c.mensagem || (c.midia_path ? "Somente imagem" : "")}
          </p>
        </button>
      ),
    },
    {
      header: "Público",
      accessor: (c) => (
        <span className="text-gray-500 dark:text-gray-400">
          {descreverPublico(c)}
        </span>
      ),
    },
    {
      header: "Agendada para",
      accessor: (c) => <span className="text-gray-500 dark:text-gray-400">{formatDateTime(c.agendada_para)}</span>,
    },
    {
      header: "Status",
      accessor: (c) => (
        <div className="space-y-1">
          <Badge variant={STATUS_VARIANT[c.status]}>{STATUS_LABEL[c.status]}</Badge>
          {c.status === "pausada" && c.motivo_pausa && (
            <p className="max-w-[16rem] text-xs text-red-500">{c.motivo_pausa}</p>
          )}
          {loteAberto[c.id] && (
            <p className="max-w-[16rem] text-xs text-gray-400 dark:text-gray-500">{descreverLote(loteAberto[c.id])}</p>
          )}
        </div>
      ),
    },
    {
      header: "Envios",
      accessor: (c) => {
        const r = resumo[c.id];
        if (!r) return <span className="text-xs text-gray-400">—</span>;
        return (
          <p className="text-xs text-gray-500 dark:text-gray-400">
            <span className="font-medium text-green-600">{r.enviado} enviadas</span>
            {r.entregue > 0 && <span> · {r.entregue} entregues</span>}
            {r.lido > 0 && <span className="text-brand-600"> · {r.lido} lidas</span>}
            {r.agendado > 0 && <span> · {r.agendado} na fila</span>}
            {r.falhou > 0 && <span className="text-red-500"> · {r.falhou} falhas</span>}
            {r.sem_whatsapp > 0 && <span> · {r.sem_whatsapp} sem WhatsApp</span>}
            {r.invalido > 0 && <span> · {r.invalido} inválidos</span>}
          </p>
        );
      },
    },
    {
      header: "",
      accessor: (c) => {
        const verDetalhes = (
          <button
            onClick={() => setDetalhe(c)}
            className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-gray-500 hover:bg-gray-50 dark:text-gray-400 dark:hover:bg-white/5"
          >
            <Eye size={13} /> Detalhes
          </button>
        );
        if (c.status === "enviada") return <div className="flex justify-end">{verDetalhes}</div>;
        // Em andamento: dá pra pausar. Rascunho/pausada: dá pra disparar/retomar.
        if (c.status === "agendada" && (loteAberto[c.id] || resumo[c.id])) {
          return (
            <div className="flex justify-end gap-1">
            {verDetalhes}
            <button
              onClick={() => handlePausar(c)}
              disabled={disparando === c.id}
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
            >
              <Pause size={13} /> {disparando === c.id ? "Pausando..." : "Pausar"}
            </button>
            </div>
          );
        }
        const paraDepois = c.status === "agendada" && !!c.agendada_para && new Date(c.agendada_para) > new Date();
        return (
          <div className="flex justify-end gap-1">
          {verDetalhes}
          {paraDepois && (
            <button
              onClick={() => handlePausar(c, true)}
              disabled={disparando === c.id}
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
            >
              <Pause size={13} /> Cancelar agendamento
            </button>
          )}
          <button
            onClick={() => handleDisparar(c)}
            disabled={disparando === c.id}
            className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-brand-600 hover:bg-brand-50 disabled:opacity-50"
          >
            <Send size={13} /> {disparando === c.id ? "Disparando..." : c.status === "pausada" ? "Retomar" : "Disparar agora"}
          </button>
          </div>
        );
      },
      className: "text-right",
    },
  ];

  return (
    <Card>
      <CardHeader
        title="Campanhas"
        description="Mensagens em massa enviadas via WhatsApp/Instagram."
        action={
          <Button size="sm" onClick={() => setOpen(true)}>
            <Plus size={15} /> Nova campanha
          </Button>
        }
      />
      {campanhas.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-12 text-gray-300">
          <Megaphone size={36} />
          <p className="text-sm text-gray-400 dark:text-gray-500">Nenhuma campanha criada ainda.</p>
        </div>
      ) : (
        <Table columns={columns} data={campanhas} keyField={(c) => c.id} />
      )}

      <CampanhaForm open={open} onClose={() => setOpen(false)} userId={userId} />
      <CampanhaDetalhes
        campanha={detalhe}
        imagemUrl={detalhe?.midia_path ? (imagens[detalhe.midia_path] ?? null) : null}
        onClose={() => setDetalhe(null)}
      />
    </Card>
  );
}
