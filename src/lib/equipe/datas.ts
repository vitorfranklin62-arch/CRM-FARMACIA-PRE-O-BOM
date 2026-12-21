/** Datas sempre como 'AAAA-MM-DD'; contas em UTC pra não sofrer com fuso/horário de verão. */

export const FUSO = "America/Sao_Paulo";
export const DIAS_CURTOS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

export function hoje(agora = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: FUSO }).format(agora);
}

const ms = (d: string) => Date.parse(d + "T00:00:00Z");

export function somarDias(d: string, n: number): string {
  return new Date(ms(d) + n * 86_400_000).toISOString().slice(0, 10);
}

export const diasEntre = (a: string, b: string) => Math.round((ms(b) - ms(a)) / 86_400_000);
export const diaSemana = (d: string) => new Date(ms(d)).getUTCDay();
export const inicioSemana = (d: string) => somarDias(d, -((diaSemana(d) + 6) % 7)); // segunda
export const inicioMes = (d: string) => d.slice(0, 8) + "01";
export const fimMes = (d: string) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7), 0)).toISOString().slice(0, 10);

export function intervaloDatas(de: string, ate: string): string[] {
  const lista: string[] = [];
  for (let d = de; d <= ate; d = somarDias(d, 1)) lista.push(d);
  return lista;
}

export const formatarData = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
export const formatarDataLonga = (d: string) => `${DIAS_CURTOS[diaSemana(d)]}, ${formatarData(d)}`;
export const dataValida = (d: unknown): d is string =>
  typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(ms(d)) && somarDias(d, 0) === d;

export const minutos = (h: string) => +h.slice(0, 2) * 60 + +h.slice(3, 5);
export const hora = (min: number) => {
  const m = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};
export const curta = (h: string | null) => (h ? h.slice(0, 5) : "");

/** 90 -> "1h30"; -60 -> "-1h". */
export function duracao(min: number): string {
  const a = Math.abs(Math.round(min));
  const resto = a % 60;
  return `${min < 0 ? "-" : ""}${Math.floor(a / 60)}h${resto ? String(resto).padStart(2, "0") : ""}`;
}
