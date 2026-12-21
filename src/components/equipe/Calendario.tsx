"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Printer, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Input, Select } from "@/components/ui/Field";
import { Campo, ESTILO_DIA, SeloDia, Vazio } from "./ui";
import { ListaProblemas, useAcao } from "./Acoes";
import { ModalGerar, ModalSimulador } from "./Gerador";
import { cn } from "@/lib/utils";
import { curta, diaSemana, fimMes, formatarData, formatarDataLonga, inicioMes, inicioSemana, intervaloDatas, somarDias } from "@/lib/equipe/datas";
import { chave, coberturaDoDia, indexar, sugerirCobertura, validar } from "@/lib/equipe/validar";
import { horarioDe } from "@/lib/equipe/motor";
import { exportar } from "@/lib/equipe/exportar";
import { ROTULO_DIA, TIPOS_DIA, type Alocacao, type Colaborador, type Contexto, type TipoDia } from "@/lib/equipe/tipos";
import { descartar, excluirRegistro, publicar, salvarDias, salvarModelo, type ItemEscala } from "@/app/(app)/equipe/actions";

export type Visao = "dia" | "semana" | "mes" | "funcionario" | "turno";
type Conteudo = Omit<Alocacao, "colaborador_id" | "data" | "versao">;
type Celula = { colaborador_id: string; data: string };
type ItemModelo = Conteudo & { colaborador_id: string; dia_semana: number };
export type ModeloEscala = { id: string; nome: string; itens: ItemModelo[] };

const conteudo = (a: Alocacao): Conteudo => ({ tipo: a.tipo, turno_id: a.turno_id, inicio: a.inicio, fim: a.fim, intervalo_min: a.intervalo_min, observacao: a.observacao });
const difere = (a?: Alocacao, b?: Alocacao) => JSON.stringify(a && conteudo(a)) !== JSON.stringify(b && conteudo(b));

export function Calendario({ ctx, rascunho, publicada, modelos, trocas, data, visaoInicial, visualizaram }: {
  ctx: Contexto; rascunho: Alocacao[]; publicada: Alocacao[]; modelos: ModeloEscala[]; trocas: string[];
  data: string; visaoInicial: Visao; visualizaram: { numero: number; lidas: string[]; pendentes: string[] } | null;
}) {
  const router = useRouter();
  const { executar, ocupado, resultado, limpar } = useAcao();
  const [visao, setVisao] = useState<Visao>(visaoInicial);
  const [unidade, setUnidade] = useState("");
  const [pessoa, setPessoa] = useState(ctx.colaboradores.find((c) => c.ativo)?.id ?? "");
  const [editando, setEditando] = useState<Celula | null>(null);
  const [janela, setJanela] = useState<"gerar" | "simular" | "publicar" | "modelos" | null>(null);
  const [arrastando, setArrastando] = useState<Celula | null>(null);
  const [historico, setHistorico] = useState<(Celula & { antes: Conteudo | null })[][]>([]);
  const [ciente, setCiente] = useState(false);
  const [observacao, setObservacao] = useState("");

  const mapa = indexar(rascunho);
  const publicado = indexar(publicada);
  const emTroca = new Set(trocas);
  const unidades = Array.from(new Set(ctx.colaboradores.map((c) => c.unidade)));
  const equipe = ctx.colaboradores.filter((c) => c.ativo && (!unidade || c.unidade === unidade) && (visao !== "funcionario" || c.id === pessoa));

  const [de, ate] =
    visao === "dia" ? [data, data]
    : visao === "mes" || visao === "funcionario" ? [inicioMes(data), fimMes(data)]
    : [inicioSemana(data), somarDias(inicioSemana(data), 6)];
  const dias = intervaloDatas(de, ate);
  const passo = visao === "dia" ? 1 : visao === "mes" || visao === "funcionario" ? 0 : 7;
  const ir = (sentido: number) => {
    const destino = passo ? somarDias(data, sentido * passo) : sentido > 0 ? somarDias(fimMes(data), 1) : somarDias(inicioMes(data), -1);
    router.push(`/equipe/escalas?data=${destino}&visao=${visao}`);
  };

  const problemas = validar(ctx, rascunho, de, ate);
  const comProblema = new Set(problemas.filter((p) => p.colaborador_id).map((p) => chave(p.colaborador_id!, p.data)));
  const noPeriodo = rascunho.filter((a) => a.data >= de && a.data <= ate);
  const alteradas = ctx.colaboradores.flatMap((c) => dias.flatMap((d) => {
    const k = chave(c.id, d);
    return difere(mapa.get(k), publicado.get(k)) ? [{ c, d }] : [];
  }));
  const assinatura = `${noPeriodo.length}:${noPeriodo.reduce((s, a) => s + (a.versao ?? 0), 0)}`;
  const nome = new Map(ctx.colaboradores.map((c) => [c.id, c.nome]));

  /** Única porta de gravação: guarda o estado anterior pra permitir desfazer. */
  function gravar(mudancas: (Celula & { depois: Conteudo | null })[], depois?: () => void, registrar = true) {
    const reais = mudancas.filter((m) => {
      const atual = mapa.get(chave(m.colaborador_id, m.data));
      return JSON.stringify(atual ? conteudo(atual) : null) !== JSON.stringify(m.depois);
    });
    if (!reais.length) return depois?.();
    const itens: ItemEscala[] = reais.map((m) => {
      const atual = mapa.get(chave(m.colaborador_id, m.data));
      const base = { colaborador_id: m.colaborador_id, data: m.data, versao: atual?.versao ?? null };
      return m.depois ? { ...base, ...m.depois } : { ...base, remover: true };
    });
    const anterior = reais.map((m) => {
      const atual = mapa.get(chave(m.colaborador_id, m.data));
      return { colaborador_id: m.colaborador_id, data: m.data, antes: atual ? conteudo(atual) : null };
    });
    executar(() => salvarDias(itens), () => {
      if (registrar) setHistorico((h) => [...h.slice(-19), anterior]);
      depois?.();
    });
  }

  function desfazer() {
    const ultimo = historico.at(-1);
    if (!ultimo) return;
    gravar(ultimo.map((u) => ({ colaborador_id: u.colaborador_id, data: u.data, depois: u.antes })), () => setHistorico((h) => h.slice(0, -1)), false);
  }

  /** Arrastar de uma célula pra outra troca o conteúdo das duas. */
  function soltar(destino: Celula) {
    const origem = arrastando;
    setArrastando(null);
    if (!origem || chave(origem.colaborador_id, origem.data) === chave(destino.colaborador_id, destino.data)) return;
    const a = mapa.get(chave(origem.colaborador_id, origem.data));
    const b = mapa.get(chave(destino.colaborador_id, destino.data));
    gravar([
      { ...origem, depois: b ? conteudo(b) : null },
      { ...destino, depois: a ? conteudo(a) : null },
    ]);
  }

  function copiar(origemDe: (d: string) => string) {
    if (!window.confirm("Isso substitui o rascunho do período visível pelos dias copiados. Continuar?")) return;
    gravar(equipe.flatMap((c) => dias.flatMap((d) => {
      const origem = mapa.get(chave(c.id, origemDe(d)));
      return origem ? [{ colaborador_id: c.id, data: d, depois: conteudo(origem) }] : [];
    })));
  }
  // Mês anterior alinhado por dia da semana (4 semanas, ou 5 se cair no próprio mês).
  const origemMensal = (d: string) => (somarDias(d, -28) >= inicioMes(d) ? somarDias(d, -35) : somarDias(d, -28));

  const linhasExportacao = () => [
    ["Funcionário", ...dias.map(formatarDataLonga)],
    ...equipe.map((c) => [c.nome, ...dias.map((d) => {
      const a = mapa.get(chave(c.id, d));
      return !a ? "" : a.tipo === "trabalho" ? `${curta(a.inicio)}-${curta(a.fim)}` : ROTULO_DIA[a.tipo];
    })]),
  ];

  function bloco(c: Colaborador, d: string) {
    const a = mapa.get(chave(c.id, d));
    const k = chave(c.id, d);
    const Icone = a ? ESTILO_DIA[a.tipo].icone : null;
    return (
      <button
        type="button"
        draggable={!!a && !ocupado}
        onDragStart={() => setArrastando({ colaborador_id: c.id, data: d })}
        onDragOver={(e) => e.preventDefault()}
        onDrop={() => soltar({ colaborador_id: c.id, data: d })}
        onClick={() => { limpar(); setEditando({ colaborador_id: c.id, data: d }); }}
        aria-label={`${c.nome}, ${formatarDataLonga(d)}: ${a ? ROTULO_DIA[a.tipo] : "sem escala"}`}
        title={a?.observacao ?? undefined}
        className={cn(
          "relative flex h-12 w-full min-w-[74px] flex-col items-center justify-center rounded-lg text-[11px] font-medium transition hover:brightness-95",
          a ? ESTILO_DIA[a.tipo].classe : "border border-dashed border-gray-200 text-gray-400 dark:border-white/10",
          difere(a, publicado.get(k)) && "ring-2 ring-amber-400",
          emTroca.has(k) && "ring-2 ring-orange-500",
        )}
      >
        {a && Icone ? (
          <>
            <Icone size={12} aria-hidden />
            {a.tipo === "trabalho" ? `${curta(a.inicio)}–${curta(a.fim)}` : <span className="max-w-full truncate px-1">{ROTULO_DIA[a.tipo]}</span>}
          </>
        ) : "+"}
        {emTroca.has(k) && <span className="text-[9px] text-orange-700 dark:text-orange-300">troca pedida</span>}
        {comProblema.has(k) && <span aria-label="há um conflito" className="absolute right-1 top-0.5 font-bold text-red-600">!</span>}
      </button>
    );
  }

  const celEdit = editando ? mapa.get(chave(editando.colaborador_id, editando.data)) : undefined;

  return (
    <div className="space-y-4">
      <div className="nao-imprimir flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" aria-label="Período anterior" onClick={() => ir(-1)}><ChevronLeft size={14} /></Button>
        <Input type="date" aria-label="Ir para a data" className="w-40" value={data} onChange={(e) => e.target.value && router.push(`/equipe/escalas?data=${e.target.value}&visao=${visao}`)} />
        <Button size="sm" variant="secondary" aria-label="Próximo período" onClick={() => ir(1)}><ChevronRight size={14} /></Button>
        <Select aria-label="Visualização" className="w-44" value={visao} onChange={(e) => setVisao(e.target.value as Visao)}>
          <option value="dia">Diária</option>
          <option value="semana">Semanal</option>
          <option value="mes">Mensal</option>
          <option value="funcionario">Por funcionário</option>
          <option value="turno">Por turno</option>
        </Select>
        {visao === "funcionario" && (
          <Select aria-label="Funcionário" className="w-44" value={pessoa} onChange={(e) => setPessoa(e.target.value)}>
            {ctx.colaboradores.filter((c) => c.ativo).map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </Select>
        )}
        {unidades.length > 1 && (
          <Select aria-label="Unidade" className="w-44" value={unidade} onChange={(e) => setUnidade(e.target.value)}>
            <option value="">Todas as unidades</option>
            {unidades.map((u) => <option key={u}>{u}</option>)}
          </Select>
        )}
      </div>

      <div className="nao-imprimir flex flex-wrap gap-2">
        <Button size="sm" onClick={() => setJanela("gerar")} disabled={!equipe.length}>Gerar escala</Button>
        <Button size="sm" variant="secondary" onClick={() => setJanela("simular")}>Simulador</Button>
        <Button size="sm" variant="secondary" onClick={() => copiar((d) => somarDias(d, -7))} disabled={visao === "mes"}>Copiar semana anterior</Button>
        <Button size="sm" variant="secondary" onClick={() => copiar(origemMensal)} disabled={visao !== "mes"}>Duplicar mês anterior</Button>
        <Button size="sm" variant="secondary" onClick={() => setJanela("modelos")}>Modelos</Button>
        <Button size="sm" variant="ghost" onClick={desfazer} disabled={!historico.length || ocupado}><Undo2 size={14} /> Desfazer</Button>
        <Button size="sm" variant="ghost" disabled={!alteradas.length || ocupado} onClick={() => window.confirm("Voltar este período para a última versão publicada?") && executar(() => descartar(de, ate), () => setHistorico([]))}>Descartar rascunho</Button>
        <Button size="sm" variant="success" disabled={!alteradas.length || ocupado} onClick={() => { limpar(); setCiente(false); setJanela("publicar"); }}>
          Publicar ({alteradas.length})
        </Button>
        <Button size="sm" variant="ghost" onClick={() => exportar(`escala-${de}`, linhasExportacao(), "xlsx")}>Excel</Button>
        <Button size="sm" variant="ghost" onClick={() => exportar(`escala-${de}`, linhasExportacao(), "csv")}>CSV</Button>
        <Button size="sm" variant="ghost" onClick={() => window.print()}><Printer size={14} /> Imprimir / PDF</Button>
      </div>

      {!janela && !editando && <ListaProblemas {...resultado} />}
      <p className="text-sm font-semibold text-gray-700 dark:text-gray-200">{formatarData(de)} a {formatarData(ate)}</p>
      <div className="flex flex-wrap gap-1.5">
        {TIPOS_DIA.map((t) => <SeloDia key={t} tipo={t} />)}
        <span className="rounded-md px-1.5 py-0.5 text-[11px] ring-2 ring-amber-400">Não publicado</span>
        <span className="rounded-md px-1.5 py-0.5 text-[11px] ring-2 ring-orange-500">Troca pedida</span>
      </div>

      {!equipe.length ? (
        <Vazio>Cadastre funcionários para montar a escala.</Vazio>
      ) : visao === "dia" ? (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {coberturaDoDia(ctx, rascunho, data).map((t) => {
            const turno = ctx.turnos.find((x) => x.id === t.turno_id)!;
            const falta = t.presentes < t.minimo || t.farmaceuticos < t.minimoFarmaceuticos;
            const sugestoes = falta ? sugerirCobertura(ctx, rascunho, data, t.turno_id, (c) => ({ colaborador_id: c.id, data, tipo: "trabalho", turno_id: turno.id, observacao: "Cobertura", ...horarioDe(ctx, c, turno) })) : [];
            return (
              <section
                key={t.turno_id}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  const o = arrastando && mapa.get(chave(arrastando.colaborador_id, arrastando.data));
                  const c = ctx.colaboradores.find((x) => x.id === arrastando?.colaborador_id);
                  setArrastando(null);
                  if (o && c && o.data === data) gravar([{ colaborador_id: c.id, data, depois: { ...conteudo(o), tipo: "trabalho", turno_id: turno.id, ...horarioDe(ctx, c, turno) } }]);
                }}
                className="rounded-2xl border border-brand-100 bg-white/80 p-3 dark:border-white/10 dark:bg-navy-800/60"
              >
                <h3 className={cn("font-semibold", falta ? "text-red-600 dark:text-red-300" : "text-gray-900 dark:text-white")}>
                  {t.nome} · {t.presentes}/{t.minimo} {falta ? "· falta gente" : t.presentes === t.minimo ? "· no limite" : "· completa"}
                </h3>
                <ul className="mt-2 space-y-2">
                  {equipe.filter((c) => mapa.get(chave(c.id, data))?.turno_id === t.turno_id).map((c) => (
                    <li key={c.id} className="flex items-center gap-2 text-sm">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: c.cor }} aria-hidden />
                      <span className="w-28 truncate">{c.nome}</span>
                      <div className="flex-1">{bloco(c, data)}</div>
                    </li>
                  ))}
                </ul>
                {sugestoes.length > 0 && (
                  <div className="mt-3 text-sm">
                    <p className="text-xs font-semibold uppercase text-gray-500">Podem cobrir</p>
                    {sugestoes.slice(0, 3).map((s) => (
                      <div key={s.colaborador.id} className="flex items-center justify-between py-1">
                        <span>{s.colaborador.nome}</span>
                        <Button size="sm" variant="secondary" disabled={ocupado} onClick={() => gravar([{ colaborador_id: s.colaborador.id, data, depois: conteudo(s.alocacao) }])}>Escalar</Button>
                      </div>
                    ))}
                    <p className="text-xs text-gray-500">Se passar da carga semanal, lance as horas no banco.</p>
                  </div>
                )}
              </section>
            );
          })}
          <section className="rounded-2xl border border-dashed border-brand-100 p-3 dark:border-white/10">
            <h3 className="font-semibold">Fora dos turnos</h3>
            <ul className="mt-2 space-y-2">
              {equipe.filter((c) => !mapa.get(chave(c.id, data))?.turno_id).map((c) => (
                <li key={c.id} className="flex items-center gap-2 text-sm">
                  <span className="w-28 truncate">{c.nome}</span>
                  <div className="flex-1">{bloco(c, data)}</div>
                </li>
              ))}
            </ul>
          </section>
        </div>
      ) : visao === "turno" ? (
        <div className="rolagem-fina overflow-x-auto">
          <table className="w-full min-w-[720px] text-xs">
            <thead><tr><th />{dias.map((d) => <th key={d} className="p-1">{formatarDataLonga(d)}</th>)}</tr></thead>
            <tbody>
              {ctx.turnos.filter((t) => t.ativo).map((t) => (
                <tr key={t.id} className="border-t border-brand-100 align-top dark:border-white/10">
                  <th className="p-2 text-left">{t.nome}</th>
                  {dias.map((d) => (
                    <td key={d} className="space-y-1 p-1">
                      {equipe.filter((c) => mapa.get(chave(c.id, d))?.turno_id === t.id).map((c) => (
                        <button key={c.id} type="button" onClick={() => setEditando({ colaborador_id: c.id, data: d })} className="block w-full truncate rounded-md border-l-4 bg-white px-1.5 py-1 text-left dark:bg-white/10" style={{ borderColor: c.cor }}>
                          {c.nome}
                        </button>
                      ))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="rolagem-fina overflow-x-auto">
          <table className="border-separate border-spacing-1 text-xs">
            <thead>
              <tr>
                <th className="sticky left-0 z-10 bg-[var(--background)]" />
                {dias.map((d) => <th key={d} className={cn("p-1 font-medium", diaSemana(d) === 0 && "text-gray-400")}>{formatarDataLonga(d)}</th>)}
              </tr>
            </thead>
            <tbody>
              {equipe.map((c) => (
                <tr key={c.id}>
                  <th className="sticky left-0 z-10 max-w-32 truncate border-l-4 bg-[var(--background)] pl-2 pr-2 text-left text-sm font-medium" style={{ borderColor: c.cor }}>{c.nome}</th>
                  {dias.map((d) => <td key={d}>{bloco(c, d)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {problemas.length > 0 && (
        <details className="nao-imprimir rounded-xl bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
          <summary className="cursor-pointer font-medium">{problemas.length} conflito(s) neste período</summary>
          <ul className="mt-1 list-disc pl-5">{problemas.map((p, i) => <li key={i}>{p.mensagem}</li>)}</ul>
        </details>
      )}
      {visualizaram && (
        <p className="nao-imprimir text-xs text-gray-500">
          Publicação #{visualizaram.numero}: {visualizaram.lidas.length} confirmaram leitura
          {visualizaram.pendentes.length > 0 && ` · faltam ${visualizaram.pendentes.join(", ")}`}
        </p>
      )}

      {editando && (
        <Modal open onClose={() => setEditando(null)} title={`${nome.get(editando.colaborador_id)} · ${formatarDataLonga(editando.data)}`}>
          <EditorDia
            key={chave(editando.colaborador_id, editando.data)}
            ctx={ctx}
            pessoa={ctx.colaboradores.find((c) => c.id === editando.colaborador_id)!}
            atual={celEdit}
            ocupado={ocupado}
            salvar={(depois) => gravar([{ ...editando, depois }], () => setEditando(null))}
          />
          <div className="mt-2"><ListaProblemas {...resultado} /></div>
        </Modal>
      )}
      {janela === "gerar" && (
        <ModalGerar
          ctx={ctx} de={de} ate={ate} existentes={rascunho} ocupado={ocupado} fechar={() => setJanela(null)}
          aplicar={(novas) => gravar(novas.map((a) => ({ colaborador_id: a.colaborador_id, data: a.data, depois: conteudo(a) })), () => setJanela(null))}
        />
      )}
      {janela === "simular" && <ModalSimulador ctx={ctx} de={inicioSemana(data)} fechar={() => setJanela(null)} />}
      {janela === "publicar" && (
        <Modal open onClose={() => setJanela(null)} title="Prévia da publicação" size="lg">
          <div className="space-y-3 text-sm">
            <p>{alteradas.length} alteração(ões) entre {formatarData(de)} e {formatarData(ate)}:</p>
            <ul className="rolagem-fina max-h-48 overflow-y-auto">
              {alteradas.map(({ c, d }) => {
                const texto = (a?: Alocacao) => !a ? "—" : a.tipo === "trabalho" ? `${curta(a.inicio)}–${curta(a.fim)}` : ROTULO_DIA[a.tipo];
                return <li key={chave(c.id, d)}>{c.nome} · {formatarDataLonga(d)}: {texto(publicado.get(chave(c.id, d)))} → <b>{texto(mapa.get(chave(c.id, d)))}</b></li>;
              })}
            </ul>
            {problemas.length > 0 && (
              <label className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
                <input type="checkbox" className="mt-1" checked={ciente} onChange={(e) => setCiente(e.target.checked)} />
                Há {problemas.length} conflito(s) (veja a lista abaixo do calendário). Estou ciente e quero publicar mesmo assim.
              </label>
            )}
            <Input placeholder="Observação para a equipe (opcional)" value={observacao} onChange={(e) => setObservacao(e.target.value)} maxLength={200} />
            <ListaProblemas {...resultado} />
            <Button variant="success" disabled={ocupado || (problemas.length > 0 && !ciente)} onClick={() => executar(() => publicar(de, ate, assinatura, ciente, observacao), () => { setJanela(null); setHistorico([]); setObservacao(""); })}>
              {ocupado ? "Publicando…" : "Publicar para a equipe"}
            </Button>
          </div>
        </Modal>
      )}
      {janela === "modelos" && (
        <Modal open onClose={() => setJanela(null)} title="Modelos de semana">
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const titulo = String(new FormData(e.currentTarget).get("nome"));
              const semana = inicioSemana(data);
              const itens = rascunho
                .filter((a) => a.data >= semana && a.data <= somarDias(semana, 6) && (a.tipo === "trabalho" || a.tipo === "folga" || a.tipo === "sem_expediente"))
                .map((a) => ({ ...conteudo(a), colaborador_id: a.colaborador_id, dia_semana: diaSemana(a.data) }));
              executar(() => salvarModelo(titulo, itens));
            }}
          >
            <Input name="nome" placeholder="Salvar a semana visível como…" required />
            <Button type="submit" disabled={ocupado}>Salvar</Button>
          </form>
          <ListaProblemas {...resultado} />
          <ul className="mt-3 divide-y divide-brand-50 dark:divide-white/5">
            {modelos.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                {m.nome}
                <span className="flex gap-1">
                  <Button size="sm" disabled={ocupado} onClick={() => gravar(dias.flatMap((d) => m.itens.filter((i) => i.dia_semana === diaSemana(d) && equipe.some((c) => c.id === i.colaborador_id)).map((i) => ({ colaborador_id: i.colaborador_id, data: d, depois: conteudo(i as unknown as Alocacao) }))), () => setJanela(null))}>
                    Aplicar no período
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => executar(() => excluirRegistro("escala_modelos", m.id))}>Excluir</Button>
                </span>
              </li>
            ))}
          </ul>
        </Modal>
      )}
    </div>
  );
}

function EditorDia({ ctx, pessoa, atual, ocupado, salvar }: { ctx: Contexto; pessoa: Colaborador; atual?: Alocacao; ocupado: boolean; salvar: (c: Conteudo | null) => void }) {
  const turnos = ctx.turnos.filter((t) => t.ativo);
  const inicial = turnos.find((t) => t.id === (atual?.turno_id ?? pessoa.turno_id)) ?? turnos[0];
  const padrao = inicial ? horarioDe(ctx, pessoa, inicial) : { inicio: "08:00", fim: "17:48", intervalo_min: 60 };
  const [f, setF] = useState({
    tipo: (atual?.tipo ?? "trabalho") as TipoDia,
    turno_id: inicial?.id ?? "",
    inicio: atual?.inicio ?? padrao.inicio,
    fim: atual?.fim ?? padrao.fim,
    intervalo_min: atual?.tipo === "trabalho" ? atual.intervalo_min : padrao.intervalo_min,
    observacao: atual?.observacao ?? "",
  });
  const trabalho = f.tipo === "trabalho";
  return (
    <form
      className="grid grid-cols-3 gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        salvar({
          tipo: f.tipo,
          turno_id: trabalho ? f.turno_id || null : null,
          inicio: trabalho ? f.inicio : null,
          fim: trabalho ? f.fim : null,
          intervalo_min: trabalho ? f.intervalo_min : 0,
          observacao: f.observacao || null,
        });
      }}
    >
      <Campo rotulo="Situação" className="col-span-3">
        <Select value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value as TipoDia })}>
          {TIPOS_DIA.map((t) => <option key={t} value={t}>{ROTULO_DIA[t]}</option>)}
        </Select>
      </Campo>
      {trabalho && (
        <>
          <Campo rotulo="Turno" className="col-span-3">
            <Select value={f.turno_id} onChange={(e) => {
              const t = turnos.find((x) => x.id === e.target.value);
              setF({ ...f, turno_id: e.target.value, ...(t ? horarioDe(ctx, pessoa, t) : {}) });
            }}>
              {turnos.map((t) => <option key={t.id} value={t.id}>{t.nome}</option>)}
            </Select>
          </Campo>
          <Campo rotulo="Entrada"><Input type="time" required value={f.inicio} onChange={(e) => setF({ ...f, inicio: e.target.value })} /></Campo>
          <Campo rotulo="Saída"><Input type="time" required value={f.fim} onChange={(e) => setF({ ...f, fim: e.target.value })} /></Campo>
          <Campo rotulo="Intervalo (min)"><Input type="number" min="0" max="240" value={f.intervalo_min} onChange={(e) => setF({ ...f, intervalo_min: +e.target.value })} /></Campo>
        </>
      )}
      <Campo rotulo="Observação (visível ao funcionário)" className="col-span-3">
        <Input value={f.observacao} maxLength={200} onChange={(e) => setF({ ...f, observacao: e.target.value })} />
      </Campo>
      <div className="col-span-3 flex gap-2">
        <Button type="submit" disabled={ocupado}>{ocupado ? "Salvando…" : "Salvar no rascunho"}</Button>
        {atual && <Button type="button" variant="ghost" disabled={ocupado} onClick={() => salvar(null)}>Limpar dia</Button>}
      </div>
    </form>
  );
}
