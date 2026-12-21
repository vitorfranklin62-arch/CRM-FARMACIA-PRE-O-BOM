/** Tipos da Gestão de Equipe (espelham a migração 20261222_gestao_equipe.sql). */

export const TIPOS_DIA = ["trabalho", "folga", "folga_compensatoria", "ausencia", "ausencia_justificada", "ferias", "afastamento", "sem_expediente"] as const;
export type TipoDia = (typeof TIPOS_DIA)[number];

export type Modelo = "5x2" | "6x1" | "12x36" | "personalizado";

export type Config = {
  dias_funcionamento: number[];
  abertura: string;
  fechamento: string;
  descanso_minimo_min: number;
  max_dias_consecutivos: number;
  intervalo_minimo_min: number;
  exige_farmaceutico: boolean;
  gerente_pode_aprovar_banco: boolean;
};

export type Turno = {
  id: string;
  nome: string;
  inicio: string;
  fim: string;
  intervalo_min: number;
  minimo_pessoas: number;
  minimo_farmaceuticos: number;
  ativo: boolean;
  ordem: number;
};

export type Colaborador = {
  id: string;
  usuario_id: string | null;
  nome: string;
  funcao: string;
  farmaceutico: boolean;
  unidade: string;
  cor: string;
  modelo: Modelo;
  ciclo_trabalho: number;
  ciclo_folga: number;
  ciclo_inicio: string | null;
  jornada_diaria_min: number;
  carga_semanal_min: number;
  turno_id: string | null;
  turno_fixo: boolean;
  folga_preferida: number | null;
  dias_indisponiveis: number[];
  ativo: boolean;
};

export type Alocacao = {
  colaborador_id: string;
  data: string;
  tipo: TipoDia;
  turno_id: string | null;
  inicio: string | null;
  fim: string | null;
  intervalo_min: number;
  observacao: string | null;
  versao?: number;
};

export type Feriado = { data: string; nome: string; loja_abre: boolean };
export type Afastamento = { id?: string; colaborador_id: string; tipo: "ferias" | "afastamento"; inicio: string; fim: string; cancelado_em?: string | null };

export type Contexto = {
  config: Config;
  turnos: Turno[];
  colaboradores: Colaborador[];
  feriados: Feriado[];
  afastamentos: Afastamento[];
};

export type Problema = {
  gravidade: "erro" | "aviso";
  tipo:
    | "cobertura"
    | "farmaceutico"
    | "descanso"
    | "consecutivos"
    | "carga"
    | "intervalo"
    | "indisponivel"
    | "horario";
  data: string;
  colaborador_id?: string;
  turno_id?: string;
  mensagem: string;
};

export const ROTULO_DIA: Record<TipoDia, string> = {
  trabalho: "Trabalho",
  folga: "Folga",
  folga_compensatoria: "Folga compensatória",
  ausencia: "Ausência",
  ausencia_justificada: "Ausência justificada",
  ferias: "Férias",
  afastamento: "Afastamento",
  sem_expediente: "Sem expediente",
};

export const TIPOS_SOLICITACAO = {
  troca: "Troca de turno ou folga",
  folga_compensatoria: "Folga compensatória",
  uso_banco_horas: "Usar banco de horas",
  compensacao_horas: "Compensar horas pendentes",
  alteracao_horario: "Alteração de horário",
  ferias: "Férias",
  justificativa_ausencia: "Justificar ausência",
  correcao_lancamento: "Corrigir lançamento",
} as const;
export type TipoSolicitacao = keyof typeof TIPOS_SOLICITACAO;

export const ROTULO_STATUS: Record<string, string> = {
  pendente: "Pendente",
  aguardando_colega: "Aguardando colega",
  aguardando_gestor: "Aguardando gestor",
  aprovada: "Aprovada",
  recusada: "Recusada",
  cancelada: "Cancelada",
};
