import { requireGestor } from "@/lib/auth";
import { AvisoMigracao, Titulo } from "@/components/equipe/ui";
import { Relatorios } from "@/components/equipe/Relatorios";
import { carregarContexto, carregarEscala, carregarMovimentos, db, type Solicitacao } from "@/lib/equipe/dados";
import { dataValida, diasEntre, fimMes, hoje, inicioMes, somarDias } from "@/lib/equipe/datas";

export default async function RelatoriosPage({ searchParams }: { searchParams: { de?: string; ate?: string } }) {
  await requireGestor();
  const ctx = await carregarContexto();
  if (!ctx) return <AvisoMigracao />;
  const de = dataValida(searchParams.de) ? searchParams.de : inicioMes(hoje());
  let ate = dataValida(searchParams.ate) ? searchParams.ate : fimMes(de);
  if (ate < de || diasEntre(de, ate) > 186) ate = somarDias(de, 186); // limite de 6 meses por consulta
  const s = await db();
  const [escala, movimentos, trocas] = await Promise.all([
    carregarEscala("escala_alocacoes", de, ate),
    carregarMovimentos(),
    s.from("solicitacoes").select("*").eq("tipo", "troca").gte("data", de).lte("data", ate).order("data"),
  ]);
  return (
    <div className="space-y-4">
      <Titulo>Relatórios</Titulo>
      <Relatorios key={`${de}${ate}`} dados={{ ctx, de, ate, escala, movimentos, trocas: (trocas.data ?? []) as Solicitacao[] }} />
    </div>
  );
}
