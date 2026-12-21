import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { Card, CardHeader } from "@/components/ui/Card";
import { AvisoMigracao, SeloDia, Titulo, Vazio } from "@/components/equipe/ui";
import { BotaoAcao } from "@/components/equipe/Acoes";
import { Extrato } from "@/components/equipe/Extrato";
import { CartaoSolicitacao } from "@/components/equipe/CartaoSolicitacao";
import { NovaSolicitacao, type DiaColega } from "@/components/equipe/NovaSolicitacao";
import { carregarContexto, carregarEscala, carregarMovimentos, db, type Solicitacao } from "@/lib/equipe/dados";
import { saldos, formatarQuantidade } from "@/lib/equipe/banco";
import { curta, formatarData, formatarDataLonga, hoje, inicioSemana, intervaloDatas, fimMes, inicioMes, somarDias, dataValida, diasEntre } from "@/lib/equipe/datas";
import type { Alocacao } from "@/lib/equipe/tipos";
import { cancelarSolicitacao, confirmarLeitura, lerNotificacoes, responderTroca } from "../actions";

const horario = (a?: Alocacao) => (a?.tipo === "trabalho" ? `${curta(a.inicio)} às ${curta(a.fim)}` : "");

export default async function MeuEspacoPage({ searchParams }: { searchParams: { mes?: string } }) {
  const usuario = await requireUser();
  const ctx = await carregarContexto();
  if (!ctx) return <AvisoMigracao />;
  const eu = ctx.colaboradores.find((c) => c.usuario_id === usuario.id && c.ativo);
  const s = await db();
  const [{ data: notificacoes }, { data: comunicados }] = await Promise.all([
    s.from("equipe_notificacoes").select("*").eq("usuario_id", usuario.id).order("criado_em", { ascending: false }).limit(10),
    s.from("equipe_comunicados").select("*").order("criado_em", { ascending: false }).limit(5),
  ]);

  const avisos = (
    <Card>
      <CardHeader
        title="Notificações"
        action={notificacoes?.some((n) => !n.lida_em) ? <BotaoAcao variante="ghost" acao={lerNotificacoes}>Marcar como lidas</BotaoAcao> : undefined}
      />
      {!notificacoes?.length ? (
        <Vazio>Sem notificações.</Vazio>
      ) : (
        <ul className="space-y-1 text-sm">
          {notificacoes.map((n) => (
            <li key={n.id} className={n.lida_em ? "text-gray-500" : "font-semibold"}>
              {!n.lida_em && "● "}
              <a href={n.link}>{n.titulo}</a>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );

  if (!eu) {
    return (
      <div className="space-y-4">
        <Titulo>Meu espaço</Titulo>
        <Vazio>Seu login ainda não está ligado a um cadastro de funcionário. Peça à administração para vincular em Gestão de Equipe → Funcionários.</Vazio>
        {avisos}
      </div>
    );
  }

  const dia = hoje();
  // Mês escolhido no calendário (limitado a um ano pra cada lado).
  const pedido = `${searchParams.mes}-01`;
  const doMes = dataValida(pedido) && Math.abs(diasEntre(dia, pedido)) <= 366 ? pedido : inicioMes(dia);
  const de = [inicioSemana(dia), doMes].sort()[0];
  const ate = [somarDias(fimMes(dia), 31), fimMes(doMes)].sort()[1];
  const [escala, movimentos, solicitacoes, publicacoes, colegas] = await Promise.all([
    carregarEscala("escala_alocacoes", de, ate),
    carregarMovimentos(eu.id),
    s.from("solicitacoes").select("*").order("criado_em", { ascending: false }).limit(30),
    s.rpc("minhas_publicacoes"),
    s.rpc("equipe_escala_publicada", { p_de: dia, p_ate: somarDias(dia, 45) }),
  ]);
  // Gestores enxergam todas as linhas pela RLS: o portal filtra só as próprias.
  const minha = new Map(escala.filter((a) => a.colaborador_id === eu.id).map((a) => [a.data, a]));
  const futuros = Array.from(minha.values()).filter((a) => a.data > dia);
  const deHoje = minha.get(dia);
  const proximoTurno = futuros.find((a) => a.tipo === "trabalho");
  const proximasFolgas = futuros.filter((a) => a.tipo === "folga" || a.tipo === "folga_compensatoria").slice(0, 4);
  const saldo = saldos(movimentos).get(eu.id) ?? { horas: 0, dias: 0 };
  const pedidos = ((solicitacoes.data ?? []) as Solicitacao[]).filter((x) => x.colaborador_id === eu.id || x.colega_id === eu.id);
  const escalaColegas = (colegas.data ?? []) as DiaColega[];
  const nomes = new Map([[eu.id, eu.nome], ...escalaColegas.map((d) => [d.colaborador_id, d.nome] as [string, string])]);
  const semNaoLida = ((publicacoes.data ?? []) as { id: string; de: string; ate: string; observacao: string | null; lida: boolean }[]).filter((p) => !p.lida);
  const semana = intervaloDatas(inicioSemana(dia), somarDias(inicioSemana(dia), 6));
  const mes = intervaloDatas(doMes, fimMes(doMes));
  const linkMes = (d: string) => `/equipe/meu?mes=${d.slice(0, 7)}`;

  const respostas: [string, string, string?][] = [
    ["Trabalho hoje?", !deHoje ? "Sem escala publicada" : deHoje.tipo === "trabalho" ? "Sim" : "Não", deHoje && deHoje.tipo !== "trabalho" ? undefined : horario(deHoje)],
    ["Próximo turno", proximoTurno ? formatarDataLonga(proximoTurno.data) : "—", horario(proximoTurno)],
    ["Próxima folga", proximasFolgas[0] ? formatarDataLonga(proximasFolgas[0].data) : "—"],
    [saldo.horas < 0 || saldo.dias < 0 ? "Você tem pendências" : "Banco de horas", formatarQuantidade("horas", saldo.horas), saldo.dias < 0 ? `${-saldo.dias} dia(s) a compensar` : undefined],
    ["Folga compensatória", saldo.dias > 0 ? formatarQuantidade("dias", saldo.dias) : "Nenhuma"],
  ];

  return (
    <div className="space-y-4">
      <Titulo acoes={<NovaSolicitacao eu={eu.id} escala={escalaColegas} />}>Olá, {eu.nome.split(" ")[0]}</Titulo>

      {semNaoLida.map((p) => (
        <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">
          <span>Nova escala de {formatarData(p.de)} a {formatarData(p.ate)}{p.observacao && ` · ${p.observacao}`}</span>
          <BotaoAcao variante="primary" acao={confirmarLeitura.bind(null, p.id)}>Li minha escala</BotaoAcao>
        </div>
      ))}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {respostas.map(([pergunta, resposta, detalhe], i) => (
          <Card key={pergunta} className={i === 0 ? "col-span-2 p-4 lg:col-span-1" : "p-4"}>
            <p className="text-xs text-gray-500 dark:text-gray-400">{pergunta}</p>
            <p className="mt-1 text-xl font-bold text-gray-900 dark:text-white">{resposta}</p>
            {detalhe && <p className="text-sm text-gray-600 dark:text-gray-300">{detalhe}</p>}
          </Card>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card comFaixa>
          <CardHeader title="Minha semana" />
          <ul className="divide-y divide-brand-50 dark:divide-white/5">
            {semana.map((d) => {
              const a = minha.get(d);
              return (
                <li key={d} className={`flex items-center justify-between py-2 text-sm ${d === dia ? "font-bold" : ""}`}>
                  <span>{formatarDataLonga(d)}{d === dia && " · hoje"}</span>
                  <span className="flex items-center gap-2">{horario(a)}{a ? <SeloDia tipo={a.tipo} /> : <span className="text-gray-400">—</span>}</span>
                </li>
              );
            })}
          </ul>
        </Card>
        <Card>
          <CardHeader
            title={`Meu mês · ${doMes.slice(5, 7)}/${doMes.slice(0, 4)}`}
            description={proximasFolgas.length ? `Próximas folgas: ${proximasFolgas.map((f) => formatarData(f.data)).join(", ")}` : undefined}
            action={
              <>
                <Link href={linkMes(somarDias(doMes, -1))} scroll={false} className="rounded-lg px-2 py-1 text-sm text-brand-600 dark:text-brand-300">‹ Anterior</Link>
                <Link href={linkMes(somarDias(fimMes(doMes), 1))} scroll={false} className="rounded-lg px-2 py-1 text-sm text-brand-600 dark:text-brand-300">Próximo ›</Link>
              </>
            }
          />
          <div className="grid grid-cols-7 gap-1 text-center text-[10px]">
            {["S", "T", "Q", "Q", "S", "S", "D"].map((d, i) => <span key={i} className="text-gray-400">{d}</span>)}
            {Array.from({ length: (new Date(mes[0] + "T00:00:00Z").getUTCDay() + 6) % 7 }, (_, i) => <span key={`v${i}`} />)}
            {mes.map((d) => {
              const a = minha.get(d);
              return (
                <div key={d} className={`rounded-md border border-brand-50 py-1 dark:border-white/10 ${d === dia ? "ring-2 ring-brand-500" : ""}`}>
                  <p>{+d.slice(8)}</p>
                  <p className="truncate font-medium">{!a ? "·" : a.tipo === "trabalho" ? curta(a.inicio) : <SeloDia tipo={a.tipo} className="!px-0.5 [&]:text-[0px] [&_svg]:h-3 [&_svg]:w-3" />}</p>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader title="Minhas solicitações" />
        {!pedidos.length ? (
          <Vazio>Nenhuma solicitação.</Vazio>
        ) : (
          <ul className="divide-y divide-brand-50 dark:divide-white/5">
            {pedidos.map((x) => (
              <CartaoSolicitacao key={x.id} s={x} nomes={nomes}>
                {x.colega_id === eu.id && x.status === "aguardando_colega" && (
                  <>
                    <BotaoAcao variante="success" acao={responderTroca.bind(null, x.id, true)}>Aceitar troca</BotaoAcao>
                    <BotaoAcao variante="danger" confirmar="Recusar a troca?" acao={responderTroca.bind(null, x.id, false)}>Recusar</BotaoAcao>
                  </>
                )}
                {x.colaborador_id === eu.id && ["pendente", "aguardando_colega", "aguardando_gestor"].includes(x.status) && (
                  <BotaoAcao variante="ghost" confirmar="Cancelar esta solicitação?" acao={cancelarSolicitacao.bind(null, x.id)}>Cancelar</BotaoAcao>
                )}
              </CartaoSolicitacao>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title="Meu extrato" description="Horas e dias são contas separadas." />
        {movimentos.length ? <Extrato movimentos={movimentos} /> : <Vazio>Nenhuma movimentação.</Vazio>}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        {avisos}
        <Card>
          <CardHeader title="Comunicados" />
          {!comunicados?.length ? (
            <Vazio>Nenhum comunicado.</Vazio>
          ) : (
            comunicados.map((c) => (
              <article key={c.id} className="mb-3 text-sm">
                <h3 className="font-semibold">{c.titulo}</h3>
                <p className="whitespace-pre-line text-gray-600 dark:text-gray-300">{c.texto}</p>
              </article>
            ))
          )}
        </Card>
      </div>
    </div>
  );
}
