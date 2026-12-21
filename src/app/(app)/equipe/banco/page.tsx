import Link from "next/link";
import { randomUUID } from "node:crypto";
import { requireGestor } from "@/lib/auth";
import { Card, CardHeader } from "@/components/ui/Card";
import { AvisoMigracao, Titulo, Vazio } from "@/components/equipe/ui";
import { BotaoAcao, ModalForm } from "@/components/equipe/Acoes";
import { Extrato } from "@/components/equipe/Extrato";
import { CamposLancamento } from "@/components/equipe/CamposLancamento";
import { carregarContexto, carregarMovimentos } from "@/lib/equipe/dados";
import { saldos, disponivel, pendente, formatarQuantidade } from "@/lib/equipe/banco";
import { decidirMovimento, estornarMovimento, lancarMovimento } from "../actions";

export default async function BancoPage({ searchParams }: { searchParams: { c?: string } }) {
  const usuario = await requireGestor();
  const ctx = await carregarContexto();
  if (!ctx) return <AvisoMigracao />;
  const movimentos = await carregarMovimentos();
  const porPessoa = saldos(movimentos);
  const nome = new Map(ctx.colaboradores.map((c) => [c.id, c.nome]));
  const aprovacoes = movimentos.filter((m) => m.status === "pendente");
  const selecionado = ctx.colaboradores.find((c) => c.id === searchParams.c);
  const estornados = new Set(movimentos.map((m) => m.estorno_de));

  return (
    <div className="space-y-5">
      <Titulo
        acoes={
          <ModalForm titulo="Novo lançamento" rotulo="Novo lançamento" acao={lancarMovimento}>
            <CamposLancamento chave={randomUUID()} colaboradores={ctx.colaboradores.filter((c) => c.ativo)} inicial={selecionado?.id} />
          </ModalForm>
        }
      >
        Banco de horas e dias
      </Titulo>

      {aprovacoes.length > 0 && (
        <Card comFaixa>
          <CardHeader title="Aguardando aprovação" />
          <ul className="divide-y divide-brand-50 text-sm dark:divide-white/5">
            {aprovacoes.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <b>{nome.get(m.colaborador_id)}</b> · {formatarQuantidade(m.conta, Number(m.quantidade))} · {m.motivo}
                </span>
                <span className="flex gap-2">
                  <BotaoAcao variante="success" acao={decidirMovimento.bind(null, m.id, true)}>Aprovar</BotaoAcao>
                  <BotaoAcao variante="danger" confirmar="Recusar o lançamento?" acao={decidirMovimento.bind(null, m.id, false)}>Recusar</BotaoAcao>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <CardHeader title="Saldos" description="Toque em um nome para ver o extrato. Horas e dias são contas separadas." />
        <div className="rolagem-fina overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead className="text-xs uppercase text-gray-500">
              <tr><th className="py-2">Funcionário</th><th>Horas disponíveis</th><th>Horas pendentes</th><th>Dias disponíveis</th><th>Dias pendentes</th></tr>
            </thead>
            <tbody>
              {ctx.colaboradores.filter((c) => c.ativo || porPessoa.has(c.id)).map((c) => {
                const v = porPessoa.get(c.id) ?? { horas: 0, dias: 0 };
                return (
                  <tr key={c.id} className="border-t border-brand-50 dark:border-white/5">
                    <td className="py-2"><Link className="font-medium text-brand-600 dark:text-brand-300" href={`/equipe/banco?c=${c.id}`}>{c.nome}</Link></td>
                    <td>{formatarQuantidade("horas", disponivel(v.horas))}</td>
                    <td>{formatarQuantidade("horas", pendente(v.horas))}</td>
                    <td>{disponivel(v.dias)}</td>
                    <td>{pendente(v.dias)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {selecionado && (
        <Card>
          <CardHeader title={`Extrato de ${selecionado.nome}`} />
          {movimentos.some((m) => m.colaborador_id === selecionado.id) ? (
            <Extrato
              movimentos={movimentos.filter((m) => m.colaborador_id === selecionado.id)}
              acao={(m) =>
                usuario.role === "dona" && m.status === "aprovado" && m.origem !== "estorno" && !estornados.has(m.id) ? (
                  <BotaoAcao variante="ghost" perguntar="Motivo do estorno:" acao={estornarMovimento.bind(null, m.id)}>Estornar</BotaoAcao>
                ) : null
              }
            />
          ) : (
            <Vazio>Nenhuma movimentação.</Vazio>
          )}
        </Card>
      )}
    </div>
  );
}
