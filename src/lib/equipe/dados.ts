import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { selecionarTodos } from "@/lib/supabase/fetch-all";
import type { Alocacao, Config, Contexto } from "./tipos";

/** As tabelas do módulo não estão em `types/database.ts`; os tipos ficam em ./tipos. */
export async function db(): Promise<SupabaseClient> {
  return (await createClient()) as unknown as SupabaseClient;
}

export type Movimento = {
  id: string;
  numero: number;
  colaborador_id: string;
  conta: "horas" | "dias";
  quantidade: number;
  motivo: string;
  data_movimento: string;
  data_referencia: string | null;
  prazo: string | null;
  origem: string;
  status: "pendente" | "aprovado" | "recusado";
  estorno_de: string | null;
  criado_por: string | null;
};

export type Solicitacao = {
  id: string;
  numero: number;
  colaborador_id: string;
  tipo: string;
  status: string;
  data: string;
  data_fim: string | null;
  colega_id: string | null;
  data_colega: string | null;
  minutos: number | null;
  inicio: string | null;
  fim: string | null;
  motivo: string | null;
  resposta: string | null;
  criado_em: string;
};

/** `null` = módulo ainda não instalado no banco (migração pendente). */
export async function carregarContexto(): Promise<Contexto | null> {
  const s = await db();
  const [config, turnos, colaboradores, feriados, afastamentos] = await Promise.all([
    s.from("equipe_config").select("*").eq("id", 1).maybeSingle(),
    s.from("turnos").select("*").order("ordem"),
    s.from("colaboradores").select("*").order("nome"),
    s.from("feriados").select("*").order("data"),
    s.from("afastamentos").select("*").is("cancelado_em", null).order("inicio"),
  ]);
  if (config.error || !config.data) return null;
  const c = config.data as Config;
  return {
    config: { ...c, abertura: c.abertura.slice(0, 5), fechamento: c.fechamento.slice(0, 5) },
    turnos: turnos.data ?? [],
    colaboradores: colaboradores.data ?? [],
    feriados: feriados.data ?? [],
    afastamentos: afastamentos.data ?? [],
  };
}

export async function carregarEscala(tabela: "escala_rascunho" | "escala_alocacoes", de: string, ate: string): Promise<Alocacao[]> {
  const s = await db();
  const { data, error } = await selecionarTodos<Alocacao>((a, b) =>
    s.from(tabela).select("*").gte("data", de).lte("data", ate).order("data").order("colaborador_id").range(a, b),
  );
  if (error) throw new Error("Não foi possível carregar a escala.");
  return data.map((x) => ({ ...x, inicio: x.inicio?.slice(0, 5) ?? null, fim: x.fim?.slice(0, 5) ?? null }));
}

export async function carregarMovimentos(colaboradorId?: string): Promise<Movimento[]> {
  const s = await db();
  const { data, error } = await selecionarTodos<Movimento>((a, b) => {
    let q = s.from("banco_movimentos").select("*").order("numero").range(a, b);
    if (colaboradorId) q = q.eq("colaborador_id", colaboradorId);
    return q;
  });
  if (error) throw new Error("Não foi possível carregar o banco de horas.");
  return data;
}
