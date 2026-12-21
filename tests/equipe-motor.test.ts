import { test } from "node:test";
import assert from "node:assert/strict";
import { analisar, gerarEscala, horarioDe } from "../src/lib/equipe/motor.ts";
import { coberturaDoDia, minutosPrevistos, semaforo, simularTroca, problemasNovos, sugerirCobertura, validar } from "../src/lib/equipe/validar.ts";
import { diaSemana, hoje, intervaloDatas, somarDias } from "../src/lib/equipe/datas.ts";
import type { Colaborador, Contexto, Turno } from "../src/lib/equipe/tipos.ts";

const turno = (id: string, inicio: string, fim: string, min: number): Turno => ({ id, nome: id, inicio, fim, intervalo_min: 60, minimo_pessoas: min, minimo_farmaceuticos: 0, ativo: true, ordem: id === "manha" ? 1 : 2 });
const pessoa = (id: string, turno_id: string, extra: Partial<Colaborador> = {}): Colaborador => ({
  id, usuario_id: null, nome: id, funcao: "Atendente", farmaceutico: false, unidade: "Loja", cor: "#000000", modelo: "5x2",
  ciclo_trabalho: 5, ciclo_folga: 2, ciclo_inicio: null, jornada_diaria_min: 528, carga_semanal_min: 2640, turno_id,
  turno_fixo: true, folga_preferida: null, dias_indisponiveis: [], ativo: true, ...extra,
});
function cenario(min = 2, equipe?: Colaborador[]): Contexto {
  return {
    config: { dias_funcionamento: [1, 2, 3, 4, 5, 6], abertura: "08:00", fechamento: "20:00", descanso_minimo_min: 660, max_dias_consecutivos: 6, intervalo_minimo_min: 60, exige_farmaceutico: false, gerente_pode_aprovar_banco: false },
    turnos: [turno("manha", "08:00", "17:48", min), turno("tarde", "10:12", "20:00", min)],
    colaboradores: equipe ?? ["a", "b", "c"].map((n) => pessoa(n, "manha")).concat(["d", "e", "f"].map((n) => pessoa(n, "tarde"))),
    feriados: [], afastamentos: [],
  };
}
const DE = "2030-03-04"; // segunda
const ATE = "2030-03-31";

test("5x2 com 6 pessoas cobre o mínimo de 2 por turno, sem passar do contrato", () => {
  const ctx = cenario();
  const { alocacoes, problemas } = gerarEscala(ctx, DE, ATE);
  assert.deepEqual(problemas, []);
  assert.equal(alocacoes.length, 6 * 28);
  for (const c of ctx.colaboradores) {
    for (let s = 0; s < 4; s++) {
      const semana = alocacoes.filter((a) => a.colaborador_id === c.id && a.data >= somarDias(DE, s * 7) && a.data <= somarDias(DE, s * 7 + 6));
      assert.equal(semana.filter((a) => a.tipo === "trabalho").length, 5);
      assert.equal(semana.reduce((t, a) => t + minutosPrevistos(a), 0), 2640);
    }
  }
  assert.ok(alocacoes.filter((a) => diaSemana(a.data) === 0).every((a) => a.tipo === "sem_expediente"));
});

test("folgas da semana se distribuem entre os dias", () => {
  const { alocacoes } = gerarEscala(cenario(), DE, ATE);
  const porDia = new Map<number, number>();
  for (const a of alocacoes.filter((x) => x.colaborador_id === "a" && x.tipo === "folga")) porDia.set(diaSemana(a.data), (porDia.get(diaSemana(a.data)) ?? 0) + 1);
  assert.ok(Math.max(...Array.from(porDia.values())) <= 2);
});

test("escala inviável é apontada, com contratações e sem inventar turno", () => {
  const r = analisar(cenario(3), DE, somarDias(DE, 6));
  assert.equal(r.viavel, false);
  assert.ok(r.problemas.some((p) => p.tipo === "cobertura"));
  assert.ok(r.problemas.every((p) => p.tipo === "cobertura"), "não pode criar outra irregularidade");
  assert.equal(r.contratacoes.reduce((s, c) => s + c.quantidade, 0), 2);
  assert.ok(r.alternativas.length >= 2);
});

test("é determinístico", () => {
  assert.deepEqual(gerarEscala(cenario(), DE, ATE).alocacoes, gerarEscala(cenario(), DE, ATE).alocacoes);
});

test("férias, indisponibilidade e feriado fechado são respeitados", () => {
  const ctx = cenario(1);
  ctx.afastamentos = [{ colaborador_id: "a", tipo: "ferias", inicio: DE, fim: somarDias(DE, 6) }];
  ctx.colaboradores[1].dias_indisponiveis = [6];
  ctx.feriados = [{ data: "2030-03-06", nome: "x", loja_abre: false }];
  const { alocacoes, problemas } = gerarEscala(ctx, DE, somarDias(DE, 6));
  assert.ok(alocacoes.filter((a) => a.colaborador_id === "a").every((a) => a.tipo === "ferias"));
  assert.notEqual(alocacoes.find((a) => a.colaborador_id === "b" && a.data === "2030-03-09")!.tipo, "trabalho");
  assert.ok(alocacoes.filter((a) => a.data === "2030-03-06" && a.colaborador_id !== "a").every((a) => a.tipo === "sem_expediente"));
  assert.ok(!problemas.some((p) => p.tipo === "indisponivel"));
});

test("12x36 alterna dias e 6x1 trabalha seis", () => {
  const equipe = [pessoa("a", "manha", { modelo: "12x36", jornada_diaria_min: 660, ciclo_inicio: DE }), pessoa("b", "tarde", { modelo: "6x1", jornada_diaria_min: 440 })];
  const { alocacoes } = gerarEscala(cenario(0, equipe), DE, somarDias(DE, 5));
  assert.deepEqual(alocacoes.filter((a) => a.colaborador_id === "a").map((a) => a.tipo === "trabalho"), [true, false, true, false, true, false]);
  assert.equal(alocacoes.filter((a) => a.colaborador_id === "b" && a.tipo === "trabalho").length, 6);
});

test("horário individual: quem fecha ancora no fechamento", () => {
  const ctx = cenario();
  assert.deepEqual(horarioDe(ctx, pessoa("x", "tarde", { jornada_diaria_min: 440 }), ctx.turnos[1]), { inicio: "11:40", fim: "20:00", intervalo_min: 60 });
});

test("descanso curto, carga excedida e semáforo", () => {
  const ctx = cenario(1, [pessoa("a", "manha"), pessoa("b", "tarde")]);
  const t = (id: string, data: string, inicio: string, fim: string) => ({ colaborador_id: id, data, tipo: "trabalho" as const, turno_id: id === "a" ? "manha" : "tarde", inicio, fim, intervalo_min: 60, observacao: null });
  const escala = [t("a", DE, "14:00", "23:00"), t("a", somarDias(DE, 1), "06:00", "15:00"), t("b", DE, "10:12", "20:00")];
  assert.ok(validar(ctx, escala, DE, somarDias(DE, 1)).some((p) => p.tipo === "descanso"));
  assert.equal(semaforo(ctx, escala, DE), "limite");
  assert.equal(semaforo(ctx, escala, somarDias(DE, 1)), "insuficiente");
  const cheia = intervaloDatas(DE, somarDias(DE, 5)).map((d) => t("b", d, "10:12", "20:00"));
  assert.ok(validar(ctx, cheia, DE, somarDias(DE, 5)).some((p) => p.tipo === "carga"));
});

test("troca que descobre turno é detectada e a sugestão só traz quem pode", () => {
  const ctx = cenario();
  const { alocacoes } = gerarEscala(ctx, DE, somarDias(DE, 6));
  const trabalhaD = new Set(alocacoes.filter((a) => a.colaborador_id === "d" && a.tipo === "trabalho").map((a) => a.data));
  const folga = alocacoes.find((a) => a.colaborador_id === "a" && a.tipo === "folga" && trabalhaD.has(a.data))!;
  // "d" é a única pessoa farmacêutica do turno da tarde.
  ctx.colaboradores[3].farmaceutico = true;
  ctx.turnos[1].minimo_farmaceuticos = 1;
  const depois = simularTroca(alocacoes, "a", "d", folga.data, folga.data);
  assert.ok(problemasNovos(ctx, alocacoes, depois, [folga.data]).some((p) => p.tipo === "farmaceutico"));
  assert.equal(coberturaDoDia(ctx, alocacoes, folga.data).length, 2);

  const sugestoes = sugerirCobertura(ctx, alocacoes, folga.data, "manha", (c) => ({ colaborador_id: c.id, data: folga.data, tipo: "trabalho", turno_id: "manha", observacao: null, ...horarioDe(ctx, c, ctx.turnos[0]) }));
  assert.ok(sugestoes.some((s) => s.colaborador.id === "a"));
  assert.ok(sugestoes.every((s) => alocacoes.find((a) => a.colaborador_id === s.colaborador.id && a.data === folga.data)?.tipo === "folga"));
});

test("data de hoje segue o fuso de São Paulo", () => {
  assert.equal(hoje(new Date("2030-03-05T01:30:00Z")), "2030-03-04");
});
