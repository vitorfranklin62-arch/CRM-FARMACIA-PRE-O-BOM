"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { carregarContexto, carregarEscala, db, type Solicitacao } from "@/lib/equipe/dados";
import { dataValida, intervaloDatas, somarDias, diasEntre } from "@/lib/equipe/datas";
import { problemasNovos, simularTroca, validar } from "@/lib/equipe/validar";
import { TIPOS_DIA, TIPOS_SOLICITACAO, type Alocacao, type TipoSolicitacao } from "@/lib/equipe/tipos";

export type Resultado = { erro?: string; problemas?: string[] };

type ErroBanco = { code?: string; message: string } | null;

/** Mensagens escritas pelas nossas funções são seguras pra mostrar; o resto vira texto genérico. */
function traduzir(error: ErroBanco): Resultado {
  if (!error) {
    revalidatePath("/equipe", "layout");
    return {};
  }
  if (["P0001", "42501", "40001"].includes(error.code ?? "") && !/row-level|permission denied/.test(error.message)) return { erro: error.message };
  if (error.code === "23505") return { erro: "Já existe um registro igual a este." };
  if (error.code === "23514") return { erro: "Algum valor está fora do permitido. Confira os campos." };
  if (error.code === "42501") return { erro: "Você não tem permissão para esta ação." };
  console.error("equipe:", error.code, error.message);
  return { erro: "Não foi possível concluir. Tente novamente." };
}

const data = z.string().refine(dataValida, "Data inválida.");
const uuid = z.string().uuid();
const horario = z.string().regex(/^\d{2}:\d{2}/, "Horário inválido.");
const opcional = <T extends z.ZodType>(s: T) => z.preprocess((v) => (v === "" || v === undefined ? null : v), s.nullable());
const marcado = z.preprocess((v) => v === "on" || v === true, z.boolean());
const inteiro = (min: number, max: number) => z.coerce.number().int().min(min).max(max);

function ler<T extends z.ZodType>(schema: T, valor: unknown): { dados: z.infer<T> } | Resultado & { dados?: undefined } {
  const r = schema.safeParse(valor);
  return r.success ? { dados: r.data } : { erro: r.error.issues[0]?.message ?? "Dados inválidos." };
}

const objeto = (f: FormData, listas: string[] = []) => ({
  ...Object.fromEntries(f.entries()),
  ...Object.fromEntries(listas.map((n) => [n, f.getAll(n).map(Number)])),
});

async function gravar(tabela: string, id: string | null | undefined, linha: Record<string, unknown>) {
  const s = await db();
  const { error } = id ? await s.from(tabela).update(linha).eq("id", id) : await s.from(tabela).insert(linha);
  return traduzir(error);
}

async function rpc(nome: string, args: Record<string, unknown>) {
  const s = await db();
  const { error } = await s.rpc(nome, args);
  return traduzir(error);
}

// ---------------------------------------------------------------- cadastros

const colaboradorSchema = z.object({
  id: opcional(uuid),
  nome: z.string().trim().min(2, "Informe o nome.").max(80),
  usuario_id: opcional(uuid),
  funcao: z.string().trim().min(2, "Informe a função.").max(40),
  farmaceutico: marcado,
  unidade: z.string().trim().min(1).max(60),
  cor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  modelo: z.enum(["5x2", "6x1", "12x36", "personalizado"]),
  ciclo_trabalho: inteiro(1, 30),
  ciclo_folga: inteiro(0, 30),
  ciclo_inicio: opcional(data),
  jornada_horas: z.coerce.number().min(1).max(12),
  carga_horas: z.coerce.number().min(1).max(84),
  turno_id: opcional(uuid),
  turno_fixo: marcado,
  folga_preferida: opcional(z.coerce.number().int().min(0).max(6)),
  dias_indisponiveis: z.array(z.number().int().min(0).max(6)),
  ativo: marcado,
});

export async function salvarColaborador(f: FormData): Promise<Resultado> {
  await requireUser();
  const r = ler(colaboradorSchema, objeto(f, ["dias_indisponiveis"]));
  if (!r.dados) return r;
  const { id, jornada_horas, carga_horas, ...resto } = r.dados;
  return gravar("colaboradores", id, {
    ...resto,
    jornada_diaria_min: Math.round(jornada_horas * 60),
    carga_semanal_min: Math.round(carga_horas * 60),
    atualizado_em: new Date().toISOString(),
  });
}

const turnoSchema = z.object({
  id: opcional(uuid),
  nome: z.string().trim().min(1).max(30),
  inicio: horario,
  fim: horario,
  intervalo_min: inteiro(0, 180),
  minimo_pessoas: inteiro(0, 50),
  minimo_farmaceuticos: inteiro(0, 10),
  ordem: inteiro(0, 99),
  ativo: marcado,
});

export async function salvarTurno(f: FormData): Promise<Resultado> {
  await requireUser();
  const r = ler(turnoSchema, objeto(f));
  if (!r.dados) return r;
  const { id, ...linha } = r.dados;
  return gravar("turnos", id, linha);
}

const configSchema = z.object({
  dias_funcionamento: z.array(z.number().int().min(0).max(6)).min(1, "Marque ao menos um dia."),
  abertura: horario,
  fechamento: horario,
  descanso_horas: z.coerce.number().min(0).max(48),
  max_dias_consecutivos: inteiro(1, 31),
  intervalo_minimo_min: inteiro(0, 180),
  exige_farmaceutico: marcado,
  gerente_pode_aprovar_banco: marcado,
});

export async function salvarConfig(f: FormData): Promise<Resultado> {
  await requireUser();
  const r = ler(configSchema, objeto(f, ["dias_funcionamento"]));
  if (!r.dados) return r;
  const { descanso_horas, ...linha } = r.dados;
  const s = await db();
  // RLS: só a dona altera; .select() revela quando nada foi alterado.
  const { data: ok, error } = await s
    .from("equipe_config")
    .update({ ...linha, descanso_minimo_min: Math.round(descanso_horas * 60), atualizado_em: new Date().toISOString() })
    .eq("id", 1)
    .select("id");
  if (!error && !ok?.length) return { erro: "Somente a dona altera estas regras." };
  return traduzir(error);
}

export async function salvarFeriado(f: FormData): Promise<Resultado> {
  await requireUser();
  const r = ler(z.object({ data, nome: z.string().trim().min(2).max(60), loja_abre: marcado }), objeto(f));
  if (!r.dados) return r;
  return gravar("feriados", null, r.dados);
}

export async function salvarComunicado(f: FormData): Promise<Resultado> {
  await requireUser();
  const r = ler(z.object({ titulo: z.string().trim().min(2).max(80), texto: z.string().trim().min(2).max(2000) }), objeto(f));
  if (!r.dados) return r;
  return gravar("equipe_comunicados", null, r.dados);
}

export async function excluirRegistro(tabela: "feriados" | "equipe_comunicados" | "escala_modelos", id: string): Promise<Resultado> {
  await requireUser();
  const nome = z.enum(["feriados", "equipe_comunicados", "escala_modelos"]).parse(tabela);
  const s = await db();
  const { error } = await s.from(nome).delete().eq(nome === "feriados" ? "data" : "id", id);
  return traduzir(error);
}

export async function salvarAfastamento(f: FormData): Promise<Resultado> {
  await requireUser();
  const r = ler(
    z.object({ colaborador_id: uuid, tipo: z.enum(["ferias", "afastamento"]), inicio: data, fim: data, observacao: opcional(z.string().max(200)) }),
    objeto(f),
  );
  if (!r.dados) return r;
  const { colaborador_id, tipo, inicio, fim } = r.dados;
  if (fim < inicio || diasEntre(inicio, fim) > 365) return { erro: "Período inválido." };
  const gravado = await gravar("afastamentos", null, r.dados);
  if (gravado.erro) return gravado;
  // Os dias entram no rascunho; a equipe só vê depois da publicação.
  const atual = new Map((await carregarEscala("escala_rascunho", inicio, fim)).filter((a) => a.colaborador_id === colaborador_id).map((a) => [a.data, a]));
  return rpc("salvar_rascunho", {
    p_itens: intervaloDatas(inicio, fim).map((d) => ({ colaborador_id, data: d, tipo, versao: atual.get(d)?.versao ?? null })),
  });
}

export async function cancelarAfastamento(id: string): Promise<Resultado> {
  await requireUser();
  return gravar("afastamentos", uuid.parse(id), { cancelado_em: new Date().toISOString() });
}

// ---------------------------------------------------------------- escala

const itemSchema = z.object({
  colaborador_id: uuid,
  data,
  versao: z.number().int().nullable(),
  remover: z.boolean().optional(),
  tipo: z.enum(TIPOS_DIA).optional(),
  turno_id: uuid.nullable().optional(),
  inicio: horario.nullable().optional(),
  fim: horario.nullable().optional(),
  intervalo_min: z.number().int().min(0).max(240).optional(),
  observacao: z.string().max(200).nullable().optional(),
});

export type ItemEscala = z.input<typeof itemSchema>;

export async function salvarDias(itens: ItemEscala[]): Promise<Resultado> {
  await requireUser();
  const r = ler(z.array(itemSchema).min(1, "Nada para alterar.").max(3000), itens);
  if (!r.dados) return r;
  return rpc("salvar_rascunho", { p_itens: r.dados });
}

export async function publicar(de: string, ate: string, assinatura: string, ciente: boolean, observacao: string): Promise<Resultado> {
  await requireUser();
  const r = ler(z.object({ de: data, ate: data }), { de, ate });
  if (!r.dados) return r;
  const ctx = await carregarContexto();
  if (!ctx) return { erro: "Módulo não instalado no banco." };
  const escala = await carregarEscala("escala_rascunho", somarDias(de, -14), somarDias(ate, 7));
  const problemas = validar(ctx, escala, de, ate).map((p) => p.mensagem);
  if (problemas.length && !ciente) return { erro: "Revise os conflitos antes de publicar.", problemas };
  return rpc("publicar_escala", { p_de: de, p_ate: ate, p_assinatura: assinatura, p_observacao: observacao.slice(0, 200) || null });
}

export async function descartar(de: string, ate: string): Promise<Resultado> {
  await requireUser();
  return rpc("descartar_rascunho", { p_de: data.parse(de), p_ate: data.parse(ate) });
}

export async function salvarModelo(nome: string, itens: unknown[]): Promise<Resultado> {
  await requireUser();
  const r = ler(z.object({ nome: z.string().trim().min(2, "Dê um nome ao modelo.").max(60), itens: z.array(z.record(z.string(), z.unknown())).min(1).max(500) }), { nome, itens });
  if (!r.dados) return r;
  return gravar("escala_modelos", null, r.dados);
}

// ---------------------------------------------------------------- banco

export async function lancarMovimento(f: FormData): Promise<Resultado> {
  await requireUser();
  const r = ler(
    z.object({
      colaborador_id: uuid,
      conta: z.enum(["horas", "dias"]),
      sinal: z.enum(["credito", "debito"]),
      horas: opcional(z.coerce.number().int().min(0).max(999)),
      minutos: opcional(z.coerce.number().int().min(0).max(59)),
      dias: opcional(z.coerce.number().min(0.5).max(90)),
      motivo: z.string().trim().min(3, "Informe o motivo.").max(200),
      prazo: opcional(data),
      chave: uuid,
    }),
    objeto(f),
  );
  if (!r.dados) return r;
  const d = r.dados;
  const valor = d.conta === "horas" ? (d.horas ?? 0) * 60 + (d.minutos ?? 0) : (d.dias ?? 0);
  if (!valor) return { erro: "Informe a quantidade." };
  return rpc("lancar_movimento", {
    p_colaborador: d.colaborador_id,
    p_conta: d.conta,
    p_quantidade: d.sinal === "debito" ? -valor : valor,
    p_motivo: d.motivo,
    p_prazo: d.prazo,
    p_chave: d.chave,
  });
}

export async function decidirMovimento(id: string, aprovar: boolean): Promise<Resultado> {
  await requireUser();
  return rpc("decidir_movimento", { p_id: uuid.parse(id), p_aprovar: aprovar });
}

export async function estornarMovimento(id: string, motivo: string): Promise<Resultado> {
  await requireUser();
  if (motivo.trim().length < 3) return { erro: "Informe o motivo do estorno." };
  return rpc("estornar_movimento", { p_id: uuid.parse(id), p_motivo: motivo.trim().slice(0, 200) });
}

// ---------------------------------------------------------------- solicitações

export async function criarSolicitacao(f: FormData): Promise<Resultado> {
  await requireUser();
  const r = ler(
    z.object({
      tipo: z.enum(Object.keys(TIPOS_SOLICITACAO) as [TipoSolicitacao, ...TipoSolicitacao[]]),
      data,
      data_fim: opcional(data),
      colega_id: opcional(uuid),
      data_colega: opcional(data),
      horas: opcional(z.coerce.number().min(0.25).max(200)),
      inicio: opcional(horario),
      fim: opcional(horario),
      motivo: opcional(z.string().max(500)),
    }),
    objeto(f),
  );
  if (!r.dados) return r;
  const { horas, ...p } = r.dados;
  // As regras de cobertura/descanso de uma troca são conferidas na aprovação,
  // com a escala daquele momento (a função do banco só aceita quem pode pedir).
  return rpc("criar_solicitacao", { p: { ...p, minutos: horas ? Math.round(horas * 60) : null } });
}

export async function responderTroca(id: string, aceita: boolean): Promise<Resultado> {
  await requireUser();
  return rpc("responder_troca", { p_id: uuid.parse(id), p_aceita: aceita });
}

export async function cancelarSolicitacao(id: string): Promise<Resultado> {
  await requireUser();
  return rpc("cancelar_solicitacao", { p_id: uuid.parse(id) });
}

function simular(s: Solicitacao, escala: Alocacao[]): Alocacao[] | null {
  if (s.tipo === "troca") return simularTroca(escala, s.colaborador_id, s.colega_id!, s.data, s.data_colega!);
  const dias = s.tipo === "ferias" ? intervaloDatas(s.data, s.data_fim ?? s.data) : [s.data];
  const muda: Partial<Record<string, Partial<Alocacao>>> = {
    ferias: { tipo: "ferias" },
    folga_compensatoria: { tipo: "folga_compensatoria" },
    justificativa_ausencia: { tipo: "ausencia_justificada" },
    alteracao_horario: { inicio: s.inicio?.slice(0, 5), fim: s.fim?.slice(0, 5) },
  };
  const novo = muda[s.tipo];
  if (!novo) return null;
  return escala.map((a) => (a.colaborador_id === s.colaborador_id && dias.includes(a.data) ? { ...a, ...novo } : a));
}

export async function decidirSolicitacao(id: string, aprovar: boolean, observacao: string, ciente = false): Promise<Resultado> {
  await requireUser();
  const banco = await db();
  const { data: linha } = await banco.from("solicitacoes").select("*").eq("id", uuid.parse(id)).maybeSingle();
  const s = linha as Solicitacao | null;
  if (!s) return { erro: "Solicitação não encontrada." };

  let versoes: string | null = null;
  if (aprovar) {
    const ctx = await carregarContexto();
    if (!ctx) return { erro: "Módulo não instalado no banco." };
    const datas = [s.data, s.data_colega ?? s.data, s.data_fim ?? s.data].sort();
    const escala = await carregarEscala("escala_alocacoes", somarDias(datas[0], -14), somarDias(datas[2], 14));
    const depois = simular(s, escala);
    if (depois) {
      const afetadas = s.tipo === "ferias" ? intervaloDatas(s.data, s.data_fim ?? s.data) : [s.data, s.data_colega ?? s.data];
      const problemas = problemasNovos(ctx, escala, depois, afetadas).map((p) => p.mensagem);
      // Troca que quebra regra nunca passa; os demais casos o gestor pode assumir.
      if (problemas.length && s.tipo === "troca") return { erro: "Troca bloqueada pelas regras da escala.", problemas };
      if (problemas.length && !ciente) return { erro: "A aprovação causa estes conflitos.", problemas };
    }
    if (s.tipo === "troca") {
      versoes = escala
        .filter((a) => [s.colaborador_id, s.colega_id].includes(a.colaborador_id) && [s.data, s.data_colega].includes(a.data))
        .sort((a, b) => a.colaborador_id.localeCompare(b.colaborador_id) || a.data.localeCompare(b.data))
        .map((a) => `${a.colaborador_id}|${a.data}|${a.versao}`)
        .join(",");
    }
  }
  return rpc("decidir_solicitacao", { p_id: s.id, p_aprovar: aprovar, p_obs: observacao.slice(0, 300), p_versoes: versoes });
}

export async function confirmarLeitura(id: string): Promise<Resultado> {
  await requireUser();
  return rpc("confirmar_leitura", { p_publicacao: uuid.parse(id) });
}

export async function lerNotificacoes(): Promise<Resultado> {
  await requireUser();
  return rpc("ler_notificacoes", {});
}
