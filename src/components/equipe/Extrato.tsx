import { Badge } from "@/components/ui/Badge";
import { formatarData } from "@/lib/equipe/datas";
import { formatarQuantidade } from "@/lib/equipe/banco";
import type { Movimento } from "@/lib/equipe/dados";
import { cn } from "@/lib/utils";

/** Extrato tipo conta bancária: saldo acumulado por conta, do mais novo pro mais antigo. */
export function Extrato({ movimentos, acao }: { movimentos: Movimento[]; acao?: (m: Movimento) => React.ReactNode }) {
  const acumulado = { horas: 0, dias: 0 };
  const linhas = [...movimentos]
    .sort((a, b) => a.numero - b.numero)
    .map((m) => {
      if (m.status === "aprovado") acumulado[m.conta] += Number(m.quantidade);
      return { m, saldo: acumulado[m.conta] };
    })
    .reverse();

  return (
    <ul className="divide-y divide-brand-50 dark:divide-white/5">
      {linhas.map(({ m, saldo }) => (
        <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
          <div className="min-w-0">
            <p className="text-gray-800 dark:text-gray-100">{m.motivo}</p>
            <p className="text-xs text-gray-500">
              #{m.numero} · {formatarData(m.data_movimento)} · {m.conta}
              {m.prazo && ` · compensar até ${formatarData(m.prazo)}`}
              {m.status !== "aprovado" && <Badge className="ml-2" variant={m.status === "pendente" ? "yellow" : "gray"}>{m.status}</Badge>}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className="text-right">
              <p className={cn("font-semibold", Number(m.quantidade) > 0 ? "text-emerald-600 dark:text-emerald-300" : "text-red-600 dark:text-red-300")}>
                {Number(m.quantidade) > 0 ? "+" : ""}
                {formatarQuantidade(m.conta, Number(m.quantidade))}
              </p>
              <p className="text-xs text-gray-500">saldo {formatarQuantidade(m.conta, saldo)}</p>
            </div>
            {acao?.(m)}
          </div>
        </li>
      ))}
    </ul>
  );
}
