import { diaSemana, diasEntre, formatarData, inicioSemana, intervaloDatas, minutos, somarDias, duracao } from "./datas.ts";
import type { Alocacao, Colaborador, Contexto, Problema } from "./tipos.ts";

export const chave = (colaboradorId: string, data: string) => `${colaboradorId}|${data}`;
export const indexar = (alocacoes: Alocacao[]) => new Map(alocacoes.map((a) => [chave(a.colaborador_id, a.data), a]));

/** Minutos trabalhados previstos num dia de trabalho (turno que cruza a meia-noite incluído). */
export function minutosPrevistos(a: Alocacao): number {
  if (a.tipo !== "trabalho" || !a.inicio || !a.fim) return 0;
  const bruto = (minutos(a.fim) - minutos(a.inicio) + 1440) % 1440;
  return Math.max(0, bruto - a.intervalo_min);
}

export function lojaAbre(ctx: Contexto, data: string): boolean {
  const feriado = ctx.feriados.find((f) => f.data === data);
  if (feriado) return feriado.loja_abre;
  return ctx.config.dias_funcionamento.includes(diaSemana(data));
}

export function afastamentoEm(ctx: Contexto, colaboradorId: string, data: string) {
  return ctx.afastamentos.find((f) => !f.cancelado_em && f.colaborador_id === colaboradorId && f.inicio <= data && data <= f.fim);
}

export type Cobertura = { turno_id: string; nome: string; presentes: number; farmaceuticos: number; minimo: number; minimoFarmaceuticos: number };

export function coberturaDoDia(ctx: Contexto, alocacoes: Alocacao[], data: string): Cobertura[] {
  const porId = new Map(ctx.colaboradores.map((c) => [c.id, c]));
  const doDia = alocacoes.filter((a) => a.data === data && a.tipo === "trabalho");
  return ctx.turnos
    .filter((t) => t.ativo)
    .map((t) => {
      const no = doDia.filter((a) => a.turno_id === t.id);
      return {
        turno_id: t.id,
        nome: t.nome,
        presentes: no.length,
        farmaceuticos: no.filter((a) => porId.get(a.colaborador_id)?.farmaceutico).length,
        minimo: t.minimo_pessoas,
        minimoFarmaceuticos: ctx.config.exige_farmaceutico ? Math.max(1, t.minimo_farmaceuticos) : t.minimo_farmaceuticos,
      };
    });
}

export type Semaforo = "completa" | "limite" | "insuficiente" | "fechada";

export function semaforo(ctx: Contexto, alocacoes: Alocacao[], data: string): Semaforo {
  if (!lojaAbre(ctx, data)) return "fechada";
  const c = coberturaDoDia(ctx, alocacoes, data);
  if (c.some((t) => t.presentes < t.minimo || t.farmaceuticos < t.minimoFarmaceuticos)) return "insuficiente";
  return c.some((t) => t.minimo > 0 && t.presentes === t.minimo) ? "limite" : "completa";
}

/**
 * Confere as regras no período [de, ate]. `alocacoes` deve trazer também os dias
 * vizinhos (uma semana pra cada lado) pra descanso, sequência e carga semanal.
 */
export function validar(ctx: Contexto, alocacoes: Alocacao[], de: string, ate: string): Problema[] {
  const problemas: Problema[] = [];
  const mapa = indexar(alocacoes);
  const dias = intervaloDatas(de, ate);

  for (const data of dias) {
    if (!lojaAbre(ctx, data)) continue;
    for (const t of coberturaDoDia(ctx, alocacoes, data)) {
      if (t.presentes < t.minimo) {
        problemas.push({ gravidade: "erro", tipo: "cobertura", data, turno_id: t.turno_id, mensagem: `${formatarData(data)} · ${t.nome}: ${t.presentes} de ${t.minimo} pessoas.` });
      }
      if (t.farmaceuticos < t.minimoFarmaceuticos) {
        problemas.push({ gravidade: "erro", tipo: "farmaceutico", data, turno_id: t.turno_id, mensagem: `${formatarData(data)} · ${t.nome}: sem cobertura farmacêutica.` });
      }
    }
  }

  for (const c of ctx.colaboradores.filter((x) => x.ativo)) {
    const erro = (tipo: Problema["tipo"], data: string, mensagem: string, gravidade: Problema["gravidade"] = "erro") =>
      problemas.push({ gravidade, tipo, data, colaborador_id: c.id, mensagem: `${c.nome} · ${formatarData(data)}: ${mensagem}` });
    const trabalha = (d: string) => mapa.get(chave(c.id, d))?.tipo === "trabalho";

    for (const data of dias) {
      const a = mapa.get(chave(c.id, data));
      if (!a || a.tipo !== "trabalho" || !a.inicio || !a.fim) continue;

      if (afastamentoEm(ctx, c.id, data)) erro("indisponivel", data, "escalado durante férias ou afastamento.");
      if (c.dias_indisponiveis.includes(diaSemana(data))) erro("indisponivel", data, "escalado em dia em que não tem disponibilidade.");
      if (minutosPrevistos(a) > 360 && a.intervalo_min < ctx.config.intervalo_minimo_min) {
        erro("intervalo", data, `intervalo de ${a.intervalo_min} min é menor que o mínimo configurado.`);
      }
      if (minutos(a.inicio) < minutos(ctx.config.abertura) || (minutos(a.fim) > minutos(ctx.config.fechamento) && minutos(a.fim) > minutos(a.inicio))) {
        erro("horario", data, "horário fora do funcionamento da loja.", "aviso");
      }

      // Descanso entre o fim de ontem e o começo de hoje.
      const ontem = mapa.get(chave(c.id, somarDias(data, -1)));
      if (ontem?.tipo === "trabalho" && ontem.inicio && ontem.fim) {
        const viraDia = minutos(ontem.fim) < minutos(ontem.inicio);
        const descanso = minutos(a.inicio) + (viraDia ? 0 : 1440) - minutos(ontem.fim);
        if (descanso < ctx.config.descanso_minimo_min) erro("descanso", data, `só ${duracao(descanso)} de descanso entre jornadas.`);
      }

      let seguidos = 1;
      while (seguidos <= 31 && trabalha(somarDias(data, -seguidos))) seguidos++;
      if (seguidos === ctx.config.max_dias_consecutivos + 1) erro("consecutivos", data, `${seguidos}º dia seguido de trabalho.`);
    }

    // 12x36 alterna semanas mais longas e mais curtas: a carga semanal não se aplica.
    if (c.modelo === "12x36") continue;
    for (const semana of Array.from(new Set(dias.map(inicioSemana)))) {
      const total = intervaloDatas(semana, somarDias(semana, 6)).reduce((s, d) => {
        const a = mapa.get(chave(c.id, d));
        return s + (a ? minutosPrevistos(a) : 0);
      }, 0);
      if (total > c.carga_semanal_min) {
        erro("carga", semana, `semana com ${duracao(total)}, acima das ${duracao(c.carga_semanal_min)} do contrato.`);
      }
    }
  }
  return problemas;
}

const idProblema = (p: Problema) => `${p.tipo}|${p.data}|${p.colaborador_id ?? ""}|${p.turno_id ?? ""}|${p.mensagem}`;

/** Só os problemas que `depois` tem e `antes` não tinha — o que a mudança causou. */
export function problemasNovos(ctx: Contexto, antes: Alocacao[], depois: Alocacao[], datas: string[]): Problema[] {
  const de = [...datas].sort()[0];
  const ate = somarDias([...datas].sort().at(-1)!, 1);
  const velhos = new Set(validar(ctx, antes, de, ate).map(idProblema));
  return validar(ctx, depois, de, ate).filter((p) => !velhos.has(idProblema(p)) && p.gravidade === "erro");
}

/** Escala resultante de uma troca: nas duas datas, um assume o dia do outro. */
export function simularTroca(alocacoes: Alocacao[], a: string, b: string, data: string, dataColega: string): Alocacao[] {
  const datas = new Set([data, dataColega]);
  return alocacoes.map((x) => {
    if (!datas.has(x.data) || (x.colaborador_id !== a && x.colaborador_id !== b)) return x;
    return { ...x, colaborador_id: x.colaborador_id === a ? b : a };
  });
}

export type Candidato = { colaborador: Colaborador; minutosNaSemana: number; alocacao: Alocacao };

/** Quem está de folga e pode cobrir o turno sem quebrar nenhuma regra (carga excedida vai como aviso de banco). */
export function sugerirCobertura(ctx: Contexto, alocacoes: Alocacao[], data: string, turnoId: string, montar: (c: Colaborador) => Alocacao): Candidato[] {
  const mapa = indexar(alocacoes);
  const semana = intervaloDatas(inicioSemana(data), somarDias(inicioSemana(data), 6));
  const turno = ctx.turnos.find((t) => t.id === turnoId);
  if (!turno) return [];
  return ctx.colaboradores
    .filter((c) => c.ativo && !afastamentoEm(ctx, c.id, data))
    .filter((c) => {
      const tipo = mapa.get(chave(c.id, data))?.tipo;
      return tipo === undefined || tipo === "folga";
    })
    .flatMap((c) => {
      const alocacao = montar(c);
      const depois = [...alocacoes.filter((x) => !(x.colaborador_id === c.id && x.data === data)), alocacao];
      const novos = problemasNovos(ctx, alocacoes, depois, [data]).filter((p) => p.colaborador_id === c.id && p.tipo !== "carga");
      if (novos.length) return [];
      const minutosNaSemana = semana.reduce((s, d) => s + (mapa.has(chave(c.id, d)) ? minutosPrevistos(mapa.get(chave(c.id, d))!) : 0), 0);
      return [{ colaborador: c, minutosNaSemana, alocacao }];
    })
    .sort((x, y) => x.minutosNaSemana - y.minutosNaSemana);
}

export const diasNoPeriodo = (de: string, ate: string) => diasEntre(de, ate) + 1;
