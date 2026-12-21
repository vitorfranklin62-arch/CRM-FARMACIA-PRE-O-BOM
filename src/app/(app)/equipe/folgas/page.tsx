import { requireGestor } from "@/lib/auth";
import { Card, CardHeader } from "@/components/ui/Card";
import { Input, Select } from "@/components/ui/Field";
import { AvisoMigracao, Campo, SeloDia, Titulo, Vazio } from "@/components/equipe/ui";
import { BotaoAcao, Formulario } from "@/components/equipe/Acoes";
import { carregarContexto, carregarEscala, carregarMovimentos } from "@/lib/equipe/dados";
import { saldos, disponivel } from "@/lib/equipe/banco";
import { diaSemana, formatarData, formatarDataLonga, hoje, somarDias, DIAS_CURTOS } from "@/lib/equipe/datas";
import { cancelarAfastamento, salvarAfastamento } from "../actions";

export default async function FolgasPage() {
  await requireGestor();
  const ctx = await carregarContexto();
  if (!ctx) return <AvisoMigracao />;
  const dia = hoje();
  const [escala, passadas, movimentos] = await Promise.all([
    carregarEscala("escala_alocacoes", dia, somarDias(dia, 30)),
    carregarEscala("escala_alocacoes", somarDias(dia, -90), somarDias(dia, -1)),
    carregarMovimentos(),
  ]);
  const ativos = ctx.colaboradores.filter((c) => c.ativo);
  const porPessoa = saldos(movimentos);
  const nome = new Map(ctx.colaboradores.map((c) => [c.id, c.nome]));

  return (
    <div className="space-y-5">
      <Titulo>Controle de folgas</Titulo>
      <Card comFaixa>
        <CardHeader title="Próximas folgas e distribuição" description="Próximas folgas (30 dias) e em que dias da semana cada um folgou nos últimos 90." />
        <div className="rolagem-fina overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="text-xs uppercase text-gray-500">
              <tr>
                <th className="py-2">Funcionário</th><th>Próximas folgas</th><th>Compensatórias</th>
                {ctx.config.dias_funcionamento.map((d) => <th key={d} className="text-center">{DIAS_CURTOS[d]}</th>)}
              </tr>
            </thead>
            <tbody>
              {ativos.map((c) => (
                <tr key={c.id} className="border-t border-brand-50 dark:border-white/5">
                  <td className="py-2 font-medium">{c.nome}</td>
                  <td>{escala.filter((a) => a.colaborador_id === c.id && a.tipo.startsWith("folga")).slice(0, 3).map((a) => formatarDataLonga(a.data)).join(" · ") || "—"}</td>
                  <td>{disponivel(porPessoa.get(c.id)?.dias ?? 0)}</td>
                  {ctx.config.dias_funcionamento.map((d) => (
                    <td key={d} className="text-center">{passadas.filter((a) => a.colaborador_id === c.id && a.tipo === "folga" && diaSemana(a.data) === d).length}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Registrar férias ou afastamento" description="Entra no rascunho da escala; publique para a equipe ver. Não gera débito." />
          <Formulario acao={salvarAfastamento} botao="Registrar">
            <Campo rotulo="Funcionário">
              <Select name="colaborador_id" required>
                {ativos.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
              </Select>
            </Campo>
            <Campo rotulo="Tipo">
              <Select name="tipo"><option value="ferias">Férias</option><option value="afastamento">Afastamento</option></Select>
            </Campo>
            <div className="grid grid-cols-2 gap-3">
              <Campo rotulo="De"><Input type="date" name="inicio" required /></Campo>
              <Campo rotulo="Até"><Input type="date" name="fim" required /></Campo>
            </div>
            <Campo rotulo="Observação (sem dados de saúde)"><Input name="observacao" maxLength={200} /></Campo>
          </Formulario>
        </Card>
        <Card>
          <CardHeader title="Férias e afastamentos" />
          {ctx.afastamentos.filter((a) => a.fim >= dia).length === 0 ? (
            <Vazio>Nada programado.</Vazio>
          ) : (
            <ul className="divide-y divide-brand-50 text-sm dark:divide-white/5">
              {ctx.afastamentos.filter((a) => a.fim >= dia).map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>{nome.get(a.colaborador_id)} · {formatarData(a.inicio)} a {formatarData(a.fim)} <SeloDia tipo={a.tipo} /></span>
                  <BotaoAcao variante="ghost" confirmar="Cancelar? Depois ajuste ou gere novamente a escala desses dias." acao={cancelarAfastamento.bind(null, a.id!)}>Cancelar</BotaoAcao>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
