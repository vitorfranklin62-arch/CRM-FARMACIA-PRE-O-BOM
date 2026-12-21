import { requireGestor } from "@/lib/auth";
import { Card, CardHeader } from "@/components/ui/Card";
import { AvisoMigracao, Titulo, Vazio } from "@/components/equipe/ui";
import { BotaoAcao } from "@/components/equipe/Acoes";
import { CartaoSolicitacao } from "@/components/equipe/CartaoSolicitacao";
import { carregarContexto, db, type Solicitacao } from "@/lib/equipe/dados";
import { decidirSolicitacao } from "../actions";

export default async function SolicitacoesPage() {
  await requireGestor();
  const ctx = await carregarContexto();
  if (!ctx) return <AvisoMigracao />;
  const s = await db();
  const [abertas, fechadas] = await Promise.all([
    s.from("solicitacoes").select("*").in("status", ["pendente", "aguardando_colega", "aguardando_gestor"]).order("criado_em"),
    s.from("solicitacoes").select("*").in("status", ["aprovada", "recusada", "cancelada"]).order("atualizado_em", { ascending: false }).limit(50),
  ]);
  const nomes = new Map(ctx.colaboradores.map((c) => [c.id, c.nome]));
  const lista = (l: Solicitacao[] | null) => l ?? [];

  return (
    <div className="space-y-5">
      <Titulo>Solicitações e trocas</Titulo>
      <Card comFaixa>
        <CardHeader title="Em aberto" description="Trocas só entram na escala depois do aceite do colega, da sua aprovação e da validação das regras." />
        {lista(abertas.data).length === 0 ? (
          <Vazio>Nenhuma solicitação em aberto.</Vazio>
        ) : (
          <ul className="divide-y divide-brand-50 dark:divide-white/5">
            {lista(abertas.data).map((x) => (
              <CartaoSolicitacao key={x.id} s={x} nomes={nomes}>
                {x.status === "aguardando_gestor" && (
                  <>
                    <BotaoAcao variante="success" acao={decidirSolicitacao.bind(null, x.id, true)}>Aprovar</BotaoAcao>
                    <BotaoAcao variante="danger" perguntar="Motivo da recusa:" acao={decidirSolicitacao.bind(null, x.id, false)}>Recusar</BotaoAcao>
                  </>
                )}
              </CartaoSolicitacao>
            ))}
          </ul>
        )}
      </Card>
      <Card>
        <CardHeader title="Histórico" />
        {lista(fechadas.data).length === 0 ? (
          <Vazio>Sem histórico ainda.</Vazio>
        ) : (
          <ul className="divide-y divide-brand-50 dark:divide-white/5">
            {lista(fechadas.data).map((x) => <CartaoSolicitacao key={x.id} s={x} nomes={nomes} />)}
          </ul>
        )}
      </Card>
    </div>
  );
}
