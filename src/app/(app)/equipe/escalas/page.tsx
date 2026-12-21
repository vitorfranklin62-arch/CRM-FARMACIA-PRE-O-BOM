import { requireGestor } from "@/lib/auth";
import { AvisoMigracao, Titulo } from "@/components/equipe/ui";
import { Calendario, type ModeloEscala, type Visao } from "@/components/equipe/Calendario";
import { carregarContexto, carregarEscala, db } from "@/lib/equipe/dados";
import { dataValida, fimMes, hoje, inicioMes, inicioSemana, somarDias } from "@/lib/equipe/datas";

const VISOES: Visao[] = ["dia", "semana", "mes", "funcionario", "turno"];

export default async function EscalasPage({ searchParams }: { searchParams: { data?: string; visao?: string } }) {
  await requireGestor();
  const ctx = await carregarContexto();
  if (!ctx) return <AvisoMigracao />;
  const data = dataValida(searchParams.data) ? searchParams.data : hoje();
  const visao = VISOES.includes(searchParams.visao as Visao) ? (searchParams.visao as Visao) : "semana";
  // Mês inteiro + folga nas pontas: serve pra copiar do mês anterior e validar descanso.
  const de = somarDias(inicioSemana(inicioMes(data)), -42);
  const ate = somarDias(fimMes(data), 14);
  const s = await db();
  const [rascunho, publicada, modelos, trocas, publicacao] = await Promise.all([
    carregarEscala("escala_rascunho", de, ate),
    carregarEscala("escala_alocacoes", de, ate),
    s.from("escala_modelos").select("id, nome, itens").order("nome"),
    s.from("solicitacoes").select("colaborador_id, colega_id, data, data_colega").eq("tipo", "troca").in("status", ["aguardando_colega", "aguardando_gestor"]),
    s.from("escala_publicacoes").select("id, numero, itens").order("numero", { ascending: false }).limit(1).maybeSingle(),
  ]);

  let visualizaram = null;
  if (publicacao.data) {
    const { data: leituras } = await s.from("escala_leituras").select("colaborador_id").eq("publicacao_id", publicacao.data.id);
    const lidas = new Set((leituras ?? []).map((l) => l.colaborador_id));
    const envolvidos = new Set((publicacao.data.itens as { colaborador_id: string }[]).map((i) => i.colaborador_id));
    const pessoas = ctx.colaboradores.filter((c) => c.usuario_id && envolvidos.has(c.id));
    visualizaram = {
      numero: publicacao.data.numero as number,
      lidas: pessoas.filter((c) => lidas.has(c.id)).map((c) => c.nome),
      pendentes: pessoas.filter((c) => !lidas.has(c.id)).map((c) => c.nome),
    };
  }

  return (
    <div className="space-y-4">
      <Titulo>Escalas de trabalho</Titulo>
      <Calendario
        key={data}
        ctx={ctx}
        rascunho={rascunho}
        publicada={publicada}
        modelos={(modelos.data ?? []) as ModeloEscala[]}
        trocas={(trocas.data ?? []).flatMap((t) => [`${t.colaborador_id}|${t.data}`, `${t.colega_id}|${t.data_colega}`])}
        data={data}
        visaoInicial={visao}
        visualizaram={visualizaram}
      />
    </div>
  );
}
