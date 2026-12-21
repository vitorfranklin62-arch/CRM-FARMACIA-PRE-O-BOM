import { duracao } from "./datas.ts";

type Mov = { colaborador_id: string; conta: "horas" | "dias"; quantidade: number; status: string };

export type Saldo = { horas: number; dias: number };

/** Só o que foi aprovado conta. */
export function saldos(movimentos: Mov[]): Map<string, Saldo> {
  const mapa = new Map<string, Saldo>();
  for (const m of movimentos) {
    if (m.status !== "aprovado") continue;
    const s = mapa.get(m.colaborador_id) ?? { horas: 0, dias: 0 };
    s[m.conta] += Number(m.quantidade);
    mapa.set(m.colaborador_id, s);
  }
  return mapa;
}

export const disponivel = (v: number) => Math.max(v, 0);
export const pendente = (v: number) => Math.max(-v, 0);
export const formatarQuantidade = (conta: "horas" | "dias", v: number) =>
  conta === "horas" ? duracao(v) : `${v} ${Math.abs(v) === 1 ? "dia" : "dias"}`;
