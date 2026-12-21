import { DIAS_CURTOS, curta, diaSemana, duracao, formatarData, intervaloDatas } from "./datas.ts";
import { saldos } from "./banco.ts";
import { analisar } from "./motor.ts";
import { coberturaDoDia, lojaAbre, minutosPrevistos } from "./validar.ts";
import { ROTULO_DIA, ROTULO_STATUS, type Alocacao, type Contexto } from "./tipos.ts";
import type { Movimento, Solicitacao } from "./dados.ts";

export const RELATORIOS = {
  horas: "Horas planejadas",
  banco: "Banco de horas e dias pendentes/compensatórios",
  ausencias: "Histórico de ausências",
  escalas: "Histórico de escalas publicadas",
  trocas: "Trocas realizadas",
  cobertura: "Cobertura operacional",
  folgas: "Distribuição de folgas",
  pessoal: "Necessidade estimada de pessoal",
} as const;

export type DadosRelatorio = { ctx: Contexto; de: string; ate: string; escala: Alocacao[]; movimentos: Movimento[]; trocas: Solicitacao[] };
export type Filtros = { pessoa: string; turno: string; unidade: string };

export function montarRelatorio(qual: keyof typeof RELATORIOS, d: DadosRelatorio, f: Filtros): (string | number)[][] {
  const { ctx, de, ate } = d;
  const equipe = ctx.colaboradores.filter((c) => (!f.pessoa || c.id === f.pessoa) && (!f.unidade || c.unidade === f.unidade));
  const ids = new Set(equipe.map((c) => c.id));
  const nome = new Map(ctx.colaboradores.map((c) => [c.id, c.nome]));
  const escala = d.escala.filter((a) => ids.has(a.colaborador_id) && a.data >= de && a.data <= ate && (!f.turno || a.turno_id === f.turno));
  const de1 = (id: string) => escala.filter((a) => a.colaborador_id === id);

  switch (qual) {
    case "horas":
      return [["Funcionário", "Dias de trabalho", "Horas previstas"], ...equipe.map((c) => [c.nome, de1(c.id).filter((a) => a.tipo === "trabalho").length, duracao(de1(c.id).reduce((s, a) => s + minutosPrevistos(a), 0))])];
    case "banco": {
      const total = saldos(d.movimentos);
      return [["Funcionário", "Saldo de horas", "Saldo de dias", "Movimentos no período"], ...equipe.map((c) => {
        const s = total.get(c.id) ?? { horas: 0, dias: 0 };
        return [c.nome, duracao(s.horas), s.dias, d.movimentos.filter((m) => m.colaborador_id === c.id && m.data_movimento >= de && m.data_movimento <= ate).length];
      })];
    }
    case "ausencias":
      return [["Data", "Funcionário", "Situação"], ...escala.filter((a) => ["ausencia", "ausencia_justificada", "afastamento", "ferias"].includes(a.tipo)).map((a) => [formatarData(a.data), nome.get(a.colaborador_id)!, ROTULO_DIA[a.tipo]])];
    case "escalas":
      return [["Data", "Funcionário", "Situação", "Entrada", "Saída"], ...escala.map((a) => [formatarData(a.data), nome.get(a.colaborador_id)!, ROTULO_DIA[a.tipo], curta(a.inicio), curta(a.fim)])];
    case "trocas":
      return [["Nº", "Data", "Quem pediu", "Colega", "Situação"], ...d.trocas.filter((t) => ids.has(t.colaborador_id) && t.data >= de && t.data <= ate).map((t) => [t.numero, formatarData(t.data), nome.get(t.colaborador_id)!, nome.get(t.colega_id!) ?? "", ROTULO_STATUS[t.status]])];
    case "cobertura":
      return [["Data", "Turno", "Presentes", "Mínimo", "Situação"], ...intervaloDatas(de, ate).filter((dia) => lojaAbre(ctx, dia) && d.escala.some((a) => a.data === dia)).flatMap((dia) =>
        coberturaDoDia(ctx, d.escala, dia).filter((t) => !f.turno || t.turno_id === f.turno).map((t) => [formatarData(dia), t.nome, t.presentes, t.minimo, t.presentes < t.minimo ? "Insuficiente" : t.presentes === t.minimo ? "No limite" : "Completa"]))];
    case "folgas": {
      const dias = [1, 2, 3, 4, 5, 6, 0];
      return [["Funcionário", ...dias.map((n) => DIAS_CURTOS[n]), "Total"], ...equipe.map((c) => {
        const folgas = de1(c.id).filter((a) => a.tipo === "folga" || a.tipo === "folga_compensatoria");
        return [c.nome, ...dias.map((n) => folgas.filter((a) => diaSemana(a.data) === n).length), folgas.length];
      })];
    }
    case "pessoal": {
      const r = analisar(ctx, de, ate);
      return [["Turno", "Pessoas hoje (preferência)", "Mínimo por dia", "Contratações estimadas"], ...ctx.turnos.filter((t) => t.ativo).map((t) => [t.nome, ctx.colaboradores.filter((c) => c.ativo && c.turno_id === t.id).length, t.minimo_pessoas, r.contratacoes.find((c) => c.turno_id === t.id)?.quantidade ?? 0])];
    }
  }
}
