import { Badge } from "@/components/ui/Badge";
import { formatarData, duracao, curta } from "@/lib/equipe/datas";
import { ROTULO_STATUS, TIPOS_SOLICITACAO, type TipoSolicitacao } from "@/lib/equipe/tipos";
import type { Solicitacao } from "@/lib/equipe/dados";

const COR = { pendente: "yellow", aguardando_colega: "yellow", aguardando_gestor: "yellow", aprovada: "green", recusada: "red", cancelada: "gray" } as const;

export function CartaoSolicitacao({ s, nomes, children }: { s: Solicitacao; nomes: Map<string, string>; children?: React.ReactNode }) {
  return (
    <li className="space-y-1 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">#{s.numero} {TIPOS_SOLICITACAO[s.tipo as TipoSolicitacao]}</span>
        <Badge variant={COR[s.status as keyof typeof COR]} comBolinha>{ROTULO_STATUS[s.status]}</Badge>
      </div>
      <p className="text-gray-600 dark:text-gray-300">
        {nomes.get(s.colaborador_id) ?? "Colega"} · {formatarData(s.data)}
        {s.data_fim && ` a ${formatarData(s.data_fim)}`}
        {s.colega_id && ` ↔ ${nomes.get(s.colega_id) ?? "colega"}${s.data_colega && s.data_colega !== s.data ? ` (${formatarData(s.data_colega)})` : ""}`}
        {s.minutos && ` · ${duracao(s.minutos)}`}
        {s.inicio && ` · ${curta(s.inicio)}–${curta(s.fim)}`}
      </p>
      {s.motivo && <p className="text-xs text-gray-500">Motivo: {s.motivo}</p>}
      {s.resposta && <p className="text-xs text-gray-500">Resposta: {s.resposta}</p>}
      {children && <div className="flex flex-wrap items-start gap-2 pt-1">{children}</div>}
    </li>
  );
}
