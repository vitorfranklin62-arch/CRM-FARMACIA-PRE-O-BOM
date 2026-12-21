import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { Card, CardHeader } from "@/components/ui/Card";
import { AvisoMigracao, Titulo, Vazio } from "@/components/equipe/ui";
import { carregarContexto, carregarEscala, carregarMovimentos, db } from "@/lib/equipe/dados";
import { saldos, disponivel, pendente, formatarQuantidade } from "@/lib/equipe/banco";
import { formatarData, formatarDataLonga, hoje, intervaloDatas, somarDias } from "@/lib/equipe/datas";
import { coberturaDoDia, semaforo, validar, type Semaforo } from "@/lib/equipe/validar";

const SEMAFORO: Record<Semaforo, { classe: string; rotulo: string }> = {
  completa: { classe: "bg-emerald-500 text-white", rotulo: "Completa" },
  limite: { classe: "bg-amber-400 text-amber-950", rotulo: "No limite" },
  insuficiente: { classe: "bg-red-500 text-white", rotulo: "Falta gente" },
  fechada: { classe: "bg-slate-200 text-slate-500 dark:bg-white/10 dark:text-gray-400", rotulo: "Fechada" },
};

export default async function VisaoGeralPage() {
  const usuario = await requireUser();
  if (usuario.role === "funcionaria") redirect("/equipe/meu");
  const ctx = await carregarContexto();
  if (!ctx) return <AvisoMigracao />;

  const dia = hoje();
  const fim = somarDias(dia, 13);
  const s = await db();
  const [escala, rascunho, movimentos, solicitacoes] = await Promise.all([
    carregarEscala("escala_alocacoes", somarDias(dia, -7), fim),
    carregarEscala("escala_rascunho", dia, fim),
    carregarMovimentos(),
    s.from("solicitacoes").select("id").eq("status", "aguardando_gestor"),
  ]);

  const ativos = ctx.colaboradores.filter((c) => c.ativo);
  const ids = new Set(ativos.map((c) => c.id));
  const deHoje = escala.filter((a) => a.data === dia && ids.has(a.colaborador_id));
  const conta = (...tipos: string[]) => deHoje.filter((a) => tipos.includes(a.tipo)).length;
  const soma = Array.from(saldos(movimentos)).filter(([id]) => ids.has(id)).map(([, v]) => v);
  const total = (conta: "horas" | "dias", f: (v: number) => number) => soma.reduce((t, v) => t + f(v[conta]), 0);
  const aguardando = solicitacoes.data?.length ?? 0;

  const proximos = intervaloDatas(dia, fim);
  const temEscala = new Set(escala.map((a) => a.data));
  const problemas = validar(ctx, escala, dia, fim).filter((p) => temEscala.has(p.data));
  const insuficientes = proximos.flatMap((d) =>
    temEscala.has(d) && semaforo(ctx, escala, d) === "insuficiente"
      ? coberturaDoDia(ctx, escala, d).filter((t) => t.presentes < t.minimo || t.farmaceuticos < t.minimoFarmaceuticos).map((t) => ({ d, t }))
      : [],
  );
  const nome = new Map(ctx.colaboradores.map((c) => [c.id, c.nome]));
  const folgas = escala.filter((a) => a.data >= dia && ids.has(a.colaborador_id) && (a.tipo === "folga" || a.tipo === "folga_compensatoria")).slice(0, 8);

  const publicado = new Map(escala.map((a) => [`${a.colaborador_id}|${a.data}`, a]));
  const naoPublicadas = rascunho.filter((r) => {
    const p = publicado.get(`${r.colaborador_id}|${r.data}`);
    return !p || p.tipo !== r.tipo || p.inicio !== r.inicio || p.fim !== r.fim;
  }).length;
  const semEscala = proximos.filter((d) => !temEscala.has(d) && ctx.config.dias_funcionamento.includes(new Date(d + "T00:00:00Z").getUTCDay()));
  const vencidos = movimentos.filter((m) => m.status === "aprovado" && m.quantidade < 0 && m.prazo && m.prazo < dia && (saldos(movimentos).get(m.colaborador_id)?.[m.conta] ?? 0) < 0);
  const aprovacoesBanco = movimentos.filter((m) => m.status === "pendente").length;

  const atencao: { texto: string; href: string }[] = [
    ...(!ativos.length ? [{ texto: "Cadastre os funcionários para começar.", href: "/equipe/funcionarios" }] : []),
    ...(aguardando ? [{ texto: `${aguardando} solicitação(ões) aguardando sua decisão.`, href: "/equipe/solicitacoes" }] : []),
    ...(aprovacoesBanco ? [{ texto: `${aprovacoesBanco} lançamento(s) de banco aguardando aprovação.`, href: "/equipe/banco" }] : []),
    ...(naoPublicadas ? [{ texto: `${naoPublicadas} alteração(ões) na escala ainda não publicadas.`, href: "/equipe/escalas" }] : []),
    ...(ativos.length && semEscala.length ? [{ texto: `${semEscala.length} dia(s) sem escala publicada nas próximas 2 semanas (a partir de ${formatarData(semEscala[0])}).`, href: `/equipe/escalas?data=${semEscala[0]}` }] : []),
    ...(vencidos.length ? [{ texto: `${vencidos.length} compensação(ões) com prazo vencido.`, href: "/equipe/banco" }] : []),
    ...problemas.slice(0, 6).map((p) => ({ texto: p.mensagem, href: `/equipe/escalas?data=${p.data}` })),
  ];

  const cartoes: [string, string | number][] = [
    ["Funcionários ativos", ativos.length],
    ["Trabalhando hoje", conta("trabalho")],
    ["De folga hoje", conta("folga", "folga_compensatoria")],
    ["De férias", conta("ferias")],
    ["Ausentes", conta("ausencia", "ausencia_justificada", "afastamento")],
    ["Horas a compensar", formatarQuantidade("horas", total("horas", pendente))],
    ["Horas disponíveis", formatarQuantidade("horas", total("horas", disponivel))],
    ["Dias a compensar", total("dias", pendente)],
    ["Folgas compensatórias", total("dias", disponivel)],
    ["Aguardando aprovação", aguardando],
  ];

  return (
    <div className="space-y-5">
      <Titulo>Gestão de Equipe · {formatarDataLonga(dia)}</Titulo>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {cartoes.map(([rotulo, valor]) => (
          <Card key={rotulo} className="p-4">
            <p className="text-xs text-gray-500 dark:text-gray-400">{rotulo}</p>
            <p className="mt-1 text-2xl font-bold text-gray-900 dark:text-white">{valor}</p>
          </Card>
        ))}
      </div>

      <Card comFaixa>
        <CardHeader title="Semáforo operacional" description="Cobertura da escala publicada nos próximos 14 dias." />
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
          {proximos.map((d) => {
            const estado = temEscala.has(d) ? SEMAFORO[semaforo(ctx, escala, d)] : { classe: "border border-dashed border-gray-300 text-gray-400 dark:border-white/15", rotulo: "Sem escala" };
            return (
              <Link key={d} href={`/equipe/escalas?data=${d}&visao=dia`} className={`rounded-xl px-2 py-2 text-center text-xs font-medium ${estado.classe}`}>
                {formatarDataLonga(d)}
                <span className="block text-[10px] opacity-90">{estado.rotulo}</span>
              </Link>
            );
          })}
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Atenção do gestor" />
          {atencao.length === 0 ? (
            <p className="flex items-center gap-2 text-sm text-emerald-600 dark:text-emerald-300">
              <CheckCircle2 size={16} /> Nada precisa da sua intervenção agora.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {atencao.map((a) => (
                <li key={a.texto}>
                  <Link href={a.href} className="flex items-start gap-2 rounded-lg px-2 py-1.5 text-sm text-gray-700 hover:bg-brand-50 dark:text-gray-200 dark:hover:bg-white/5">
                    <AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber-500" aria-hidden /> {a.texto}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <CardHeader title="Próximas folgas" />
          {folgas.length === 0 ? (
            <Vazio>Nenhuma folga publicada nos próximos dias.</Vazio>
          ) : (
            <ul className="divide-y divide-brand-50 text-sm dark:divide-white/5">
              {folgas.map((f) => (
                <li key={f.colaborador_id + f.data} className="flex justify-between py-1.5">
                  <span>{nome.get(f.colaborador_id)}</span>
                  <span className="text-gray-500 dark:text-gray-400">
                    {formatarDataLonga(f.data)}
                    {f.tipo === "folga_compensatoria" && " · compensatória"}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {insuficientes.length > 0 && (
            <p className="mt-3 text-sm font-medium text-red-600 dark:text-red-300">
              Turnos com gente a menos: {insuficientes.slice(0, 5).map((x) => `${formatarData(x.d)} ${x.t.nome}`).join(", ")}
              {insuficientes.length > 5 && ` e mais ${insuficientes.length - 5}`}
            </p>
          )}
        </Card>
      </div>
    </div>
  );
}
