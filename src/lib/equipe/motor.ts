/**
 * Gerador determinístico de escalas. Nunca passa do contrato: se a equipe não
 * cobre o mínimo, o resultado sai com o buraco e o problema apontado — nada de
 * turno inventado.
 */
import { diaSemana, diasEntre, hora, inicioSemana, intervaloDatas, minutos, somarDias } from "./datas.ts";
import { afastamentoEm, chave, lojaAbre, validar } from "./validar.ts";
import type { Alocacao, Colaborador, Contexto, Problema, Turno } from "./tipos.ts";

/** Horário individual: quem fecha a loja é ancorado no fim do turno; os demais, no começo. */
export function horarioDe(ctx: Contexto, c: Colaborador, t: Turno): { inicio: string; fim: string; intervalo_min: number } {
  const jornada = c.modelo === "12x36" ? Math.min(c.jornada_diaria_min, 720) : c.jornada_diaria_min;
  const intervalo = jornada > 360 ? t.intervalo_min : Math.min(t.intervalo_min, 15);
  const fecha = minutos(t.fim) >= minutos(ctx.config.fechamento) && minutos(t.inicio) > minutos(ctx.config.abertura);
  return fecha
    ? { inicio: hora(minutos(t.fim) - jornada - intervalo), fim: t.fim.slice(0, 5), intervalo_min: intervalo }
    : { inicio: t.inicio.slice(0, 5), fim: hora(minutos(t.inicio) + jornada + intervalo), intervalo_min: intervalo };
}

function diasPorSemana(c: Colaborador): number {
  const porModelo = c.modelo === "6x1" ? 6 : 5;
  return Math.min(porModelo, Math.max(1, Math.floor(c.carga_semanal_min / c.jornada_diaria_min)));
}

/** 12x36 e ciclos personalizados seguem o calendário corrido a partir da data-base. */
function ciclico(c: Colaborador): [number, number] | null {
  if (c.modelo === "12x36") return [1, 1];
  if (c.modelo === "personalizado") return [c.ciclo_trabalho, c.ciclo_folga];
  return null;
}

export type Geracao = { alocacoes: Alocacao[]; problemas: Problema[] };

/**
 * @param existentes escala já gravada em volta do período (usada pra sequência de
 *   dias e descanso). Férias/afastamentos/ausências já lançados são preservados.
 */
export function gerarEscala(ctx: Contexto, de: string, ate: string, existentes: Alocacao[] = []): Geracao {
  const equipe = ctx.colaboradores.filter((c) => c.ativo).sort((a, b) => a.nome.localeCompare(b.nome) || a.id.localeCompare(b.id));
  const turnos = ctx.turnos.filter((t) => t.ativo).sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome));
  const mapa = new Map<string, Alocacao>();
  const preservar = new Set(["folga_compensatoria", "ausencia", "ausencia_justificada", "ferias", "afastamento"]);
  for (const a of existentes) {
    if (a.data < de || a.data > ate || preservar.has(a.tipo)) mapa.set(chave(a.colaborador_id, a.data), a);
  }
  if (!turnos.length || !equipe.length) return { alocacoes: [], problemas: [] };

  // Turno base: o preferido; quem não tem vai pro turno com menos gente por vaga.
  const carga = new Map(turnos.map((t) => [t.id, equipe.filter((c) => c.turno_id === t.id).length]));
  const base = new Map<string, Turno>();
  for (const c of equipe) {
    let t = turnos.find((x) => x.id === c.turno_id);
    if (!t) {
      t = [...turnos].sort((a, b) => carga.get(a.id)! / Math.max(1, a.minimo_pessoas) - carga.get(b.id)! / Math.max(1, b.minimo_pessoas))[0];
      carga.set(t.id, carga.get(t.id)! + 1);
    }
    base.set(c.id, t);
  }

  const folgasPorDiaSemana = new Map<string, number>(); // equilíbrio entre semanas
  const primeiraSemana = inicioSemana(de);

  for (let semana = primeiraSemana; semana <= ate; semana = somarDias(semana, 7)) {
    const indice = diasEntre("2024-01-01", semana) / 7; // âncora fixa: alternância estável entre gerações
    const dias = intervaloDatas(semana, somarDias(semana, 6));
    const turnoDaSemana = (c: Colaborador) => {
      const t = base.get(c.id)!;
      if (c.turno_fixo || turnos.length < 2) return t;
      return turnos[(((turnos.indexOf(t) + indice) % turnos.length) + turnos.length) % turnos.length];
    };
    const podeTrabalhar = (c: Colaborador, d: string) =>
      lojaAbre(ctx, d) && !afastamentoEm(ctx, c.id, d) && !c.dias_indisponiveis.includes(diaSemana(d)) && !mapa.has(chave(c.id, d));

    // Todos começam disponíveis; depois tiramos as folgas de um em um.
    const trabalha = new Map<string, Set<string>>();
    for (const c of equipe) {
      const ciclo = ciclico(c);
      const disponiveis = dias.filter((d) => d >= de && d <= ate && podeTrabalhar(c, d));
      if (ciclo) {
        const [t, f] = ciclo;
        const ancora = c.ciclo_inicio ?? primeiraSemana;
        trabalha.set(c.id, new Set(disponiveis.filter((d) => (((diasEntre(ancora, d) % (t + f)) + t + f) % (t + f)) < t)));
      } else {
        trabalha.set(c.id, new Set(disponiveis));
      }
    }

    const presentes = (d: string, t: Turno, soFarmaceuticos = false) =>
      equipe.filter((c) => turnoDaSemana(c).id === t.id && trabalha.get(c.id)!.has(d) && (!soFarmaceuticos || c.farmaceutico)).length;

    const excedente = (c: Colaborador) => {
      const jaNaSemana = dias.filter((d) => (d < de || d > ate) && mapa.get(chave(c.id, d))?.tipo === "trabalho").length;
      return ciclico(c) ? 0 : trabalha.get(c.id)!.size + jaNaSemana - diasPorSemana(c);
    };

    // Uma folga por vez, em rodízio, pra ninguém escolher todos os melhores dias.
    let tirou = true;
    while (tirou) {
      tirou = false;
      const fila = [...equipe].sort((a, b) => excedente(b) - excedente(a));
      const giro = fila.length ? ((indice % fila.length) + fila.length) % fila.length : 0;
      for (const c of [...fila.slice(giro), ...fila.slice(0, giro)]) {
        if (excedente(c) <= 0) continue;
        const t = turnoDaSemana(c);
        const meus = trabalha.get(c.id)!;
        const nota = (d: string) => {
          const sobra = presentes(d, t) - 1 - t.minimo_pessoas;
          const semFarmaceutico = c.farmaceutico && presentes(d, t, true) - 1 < Math.max(ctx.config.exige_farmaceutico ? 1 : 0, t.minimo_farmaceuticos);
          let seguidos = 0;
          for (let x = somarDias(d, -1); seguidos < 31 && (mapa.get(chave(c.id, x))?.tipo === "trabalho" || (x >= semana && meus.has(x))); x = somarDias(x, -1)) seguidos++;
          return (
            (sobra < 0 ? -1000 + sobra * 100 : sobra * 10) +
            (semFarmaceutico ? -500 : 0) +
            (c.folga_preferida === diaSemana(d) ? 25 : 0) -
            (folgasPorDiaSemana.get(`${c.id}|${diaSemana(d)}`) ?? 0) * 4 +
            Math.min(seguidos, 7)
          );
        };
        const escolhido = Array.from(meus).sort((a, b) => nota(b) - nota(a) || a.localeCompare(b))[0];
        if (!escolhido) continue;
        meus.delete(escolhido);
        const k = `${c.id}|${diaSemana(escolhido)}`;
        folgasPorDiaSemana.set(k, (folgasPorDiaSemana.get(k) ?? 0) + 1);
        tirou = true;
      }
    }

    for (const c of equipe) {
      const t = turnoDaSemana(c);
      for (const d of dias) {
        if (d < de || d > ate || mapa.has(chave(c.id, d))) continue;
        const afastado = afastamentoEm(ctx, c.id, d);
        const vazio = { colaborador_id: c.id, data: d, turno_id: null, inicio: null, fim: null, intervalo_min: 0, observacao: null };
        if (afastado) mapa.set(chave(c.id, d), { ...vazio, tipo: afastado.tipo });
        else if (trabalha.get(c.id)!.has(d)) mapa.set(chave(c.id, d), { ...vazio, tipo: "trabalho", turno_id: t.id, ...horarioDe(ctx, c, t) });
        else mapa.set(chave(c.id, d), { ...vazio, tipo: lojaAbre(ctx, d) ? "folga" : "sem_expediente" });
      }
    }
  }

  const todas = Array.from(mapa.values());
  return {
    alocacoes: todas.filter((a) => a.data >= de && a.data <= ate),
    problemas: validar(ctx, todas, de, ate),
  };
}

export type Viabilidade = {
  viavel: boolean;
  problemas: Problema[];
  /** Pessoas a mais, por turno, pra cobrir o mínimo com o mesmo modelo. */
  contratacoes: { turno_id: string; nome: string; quantidade: number }[];
  alternativas: string[];
};

const faltas = (p: Problema[]) => p.filter((x) => x.tipo === "cobertura" || x.tipo === "farmaceutico");

/** Testa o período e, se faltar gente, simula contratações uma a uma com o próprio gerador. */
export function analisar(ctx: Contexto, de: string, ate: string, existentes: Alocacao[] = []): Viabilidade {
  const inicial = gerarEscala(ctx, de, ate, existentes);
  let atual = inicial;
  const virtuais: Colaborador[] = [];
  const porTurno = new Map<string, number>();

  while (faltas(atual.problemas).length && virtuais.length < 20) {
    const piores = new Map<string, number>();
    for (const p of faltas(atual.problemas)) piores.set(p.turno_id!, (piores.get(p.turno_id!) ?? 0) + 1);
    const turnoId = Array.from(piores).sort((a, b) => b[1] - a[1])[0][0];
    const precisaFarmaceutico = atual.problemas.some((p) => p.tipo === "farmaceutico" && p.turno_id === turnoId);
    virtuais.push({
      id: `virtual-${virtuais.length}`, usuario_id: null, nome: `zz Contratação ${virtuais.length + 1}`, funcao: "Atendente",
      farmaceutico: precisaFarmaceutico, unidade: "", cor: "#000000", modelo: "5x2", ciclo_trabalho: 5, ciclo_folga: 2,
      ciclo_inicio: null, jornada_diaria_min: 528, carga_semanal_min: 2640, turno_id: turnoId, turno_fixo: true,
      folga_preferida: null, dias_indisponiveis: [], ativo: true,
    });
    porTurno.set(turnoId, (porTurno.get(turnoId) ?? 0) + 1);
    atual = gerarEscala({ ...ctx, colaboradores: [...ctx.colaboradores, ...virtuais] }, de, ate, existentes);
  }

  const contratacoes = Array.from(porTurno).map(([turno_id, quantidade]) => ({ turno_id, quantidade, nome: ctx.turnos.find((t) => t.id === turno_id)?.nome ?? "" }));
  const viavel = faltas(inicial.problemas).length === 0;
  const alternativas: string[] = [];
  if (!viavel) {
    alternativas.push(
      faltas(atual.problemas).length
        ? "Mesmo com 20 contratações o mínimo não é atendido: revise turnos, dias de funcionamento e exigências."
        : `Contratar ${contratacoes.map((c) => `${c.quantidade} para ${c.nome}`).join(" e ")} (jornada 5x2).`,
    );
    for (const t of ctx.turnos.filter((x) => porTurno.has(x.id) && x.minimo_pessoas > 1)) {
      alternativas.push(`Reduzir o mínimo do turno ${t.nome} de ${t.minimo_pessoas} para ${t.minimo_pessoas - 1}, se a operação permitir.`);
    }
    alternativas.push("Redistribuir a equipe entre os turnos. O sistema não altera contratos nem turnos por conta própria.");
  }
  return { viavel, problemas: inicial.problemas, contratacoes, alternativas };
}
