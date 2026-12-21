import type { MotivoIa } from "@/lib/ia/estado";

export type UsuarioRole = "dona" | "gerente" | "funcionaria";
export type OrigemChat = "whatsapp" | "instagram";
export type PedidoStatus = "novo" | "separando" | "pronto" | "entregue";
export type EncomendaStatus = "pendente" | "chegou" | "entregue" | "cancelada";
export type PagamentoStatus = "pendente" | "confirmado";
export type ConversaStatus = "aberta" | "aguardando_humano" | "fechada";
/** Classificação do atendimento escolhida pela equipe — não controla a IA (isso é ConversaStatus). */
export type ConversaClassificacao = "aberta" | "aguardando_cliente" | "resolvida";
export type Remetente = "ia" | "cliente" | "funcionaria";
export type TemplateCategoria = "confirmacao" | "promocao" | "duvida" | "outro";
export type ClientesAlvo = "todos" | "por_filtro";
export type CampanhaStatus = "rascunho" | "agendada" | "enviada" | "pausada";
export type ConfiguracaoTipo = "string" | "number" | "boolean" | "json";
export type TagCor = "blue" | "green" | "yellow" | "gray" | "red" | "purple";
export type { EstadoIa, MotivoIa } from "@/lib/ia/estado";

export type Usuario = {
  id: string;
  email: string;
  nome: string;
  role: UsuarioRole;
  ativo: boolean;
  criado_em: string;
  atualizado_em: string;
}

export type Cliente = {
  id: string;
  nome: string;
  telefone: string;
  origem_chat: OrigemChat | null;
  observacoes: string | null;
  foto_url: string | null;
  ultima_interacao: string | null;
  /** true = a IA nunca responde automaticamente este número, em nenhuma conversa (bloqueio manual pelo CRM). */
  ia_bloqueada: boolean;
  ia_bloqueada_em: string | null;
  /** false = pediu pra sair das campanhas (SAIR). O disparo filtra por isto. */
  aceita_campanhas: boolean;
  optout_em: string | null;
  criado_em: string;
}

export type Tag = {
  id: string;
  nome: string;
  cor: TagCor;
  criado_em: string;
}

export type ClienteTag = {
  cliente_id: string;
  tag_id: string;
  criado_em: string;
}

export type Produto = {
  id: string;
  nome: string;
  laboratorio: string | null;
  preco: number;
  custo: number | null;
  estoque: number;
  sku: string | null;
  observacoes: string | null;
  criado_em: string;
  atualizado_em: string;
}

export type Pedido = {
  id: string;
  cliente_id: string;
  status: PedidoStatus;
  total: number | null;
  pagamento_status: PagamentoStatus;
  forma_pagamento: string | null;
  taxa_entrega: number | null;
  endereco_entrega: string | null;
  telefone_confirmacao: string | null;
  criado_em: string;
  atualizado_em: string;
}

export type Encomenda = {
  id: string;
  cliente_id: string;
  produto_nome: string;
  quantidade: number;
  observacoes: string | null;
  status: EncomendaStatus;
  avisado_em: string | null;
  criado_por: string | null;
  criado_em: string;
  atualizado_em: string;
}

export type BairroEntrega = {
  id: string;
  bairro: string;
  valor: number;
  ativo: boolean;
  criado_em: string;
  atualizado_em: string;
}

export type VitrineItem = {
  id: string;
  titulo: string;
  descricao: string | null;
  tag: string | null;
  preco: number;
  imagem_url: string | null;
  video_url: string | null;
  ordem: number;
  ativo: boolean;
  criado_em: string;
  atualizado_em: string;
}

export type ItemPedido = {
  id: string;
  pedido_id: string;
  produto_id: string;
  quantidade: number;
  preco_unitario: number;
  criado_em: string;
}

export type Conversa = {
  id: string;
  cliente_id: string;
  pedido_id: string | null;
  status: ConversaStatus;
  classificacao: ConversaClassificacao;
  /** Mensagens do cliente ainda não abertas no painel (mantido por trigger no banco). */
  nao_lidas: number;
  /**
   * Resumo da última mensagem (prévia da lista do Chat ao vivo), mantido por
   * trigger. Opcional: só existe depois da migração 20261024_chat_previa_ultima_mensagem.sql.
   */
  ultima_mensagem?: string | null;
  ultima_mensagem_em?: string | null;
  ultima_mensagem_remetente?: Remetente | null;
  ultima_mensagem_tipo?: TipoMensagem | null;
  /**
   * Estado da IA (migração 20261105_ia_estado_e_recuperacao_22h.sql). Com
   * status "aguardando_humano": ia_pausada_ate = fim da pausa (null = trava
   * sem prazo). Ver src/lib/ia/estado.ts.
   */
  ia_pausada_ate?: string | null;
  ia_motivo?: MotivoIa | null;
  ia_motivo_em?: string | null;
  ia_ator?: string | null;
  ia_evento_id?: string | null;
  criado_em: string;
  atualizado_em: string;
}

export type TipoMensagem = "texto" | "imagem" | "audio" | "documento";

export type Mensagem = {
  id: string;
  conversa_id: string;
  remetente: Remetente;
  usuario_id: string | null;
  conteudo: string;
  tipo: TipoMensagem;
  midia_path: string | null;
  midia_nome: string | null;
  midia_mime: string | null;
  /** Id da mensagem no WhatsApp (único) — evita gravar o mesmo evento duas vezes. */
  externo_id?: string | null;
  criado_em: string;
}

export type TemplateMensagem = {
  id: string;
  titulo: string;
  conteudo: string;
  categoria: TemplateCategoria | null;
  criado_em: string;
  atualizado_em: string;
}

/** Filtro de público de uma campanha (campanhas.filtro_json). Tudo opcional; os campos se combinam com "E". */
export type FiltroCampanha = {
  origem_chat?: OrigemChat;
  tag_ids?: string[];
  cliente_ids?: string[];
  interagiu_ultimos_dias?: number;
  inativos_ha_dias?: number;
}

export type Campanha = {
  id: string;
  titulo: string;
  mensagem: string;
  clientes_alvo: ClientesAlvo;
  filtro_json: Record<string, unknown> | null;
  agendada_para: string | null;
  status: CampanhaStatus;
  enviada_em: string | null;
  motivo_pausa: string | null;
  /** Imagem da campanha no bucket privado "campanha-midia". null = campanha só de texto. */
  midia_path: string | null;
  midia_mime: "image/jpeg" | "image/png" | null;
  midia_tamanho: number | null;
  criado_em: string;
  criado_por: string;
}

export type CampanhaEnvioStatus = "agendado" | "enviado" | "falhou" | "sem_whatsapp" | "invalido" | "cancelado";

export type CampanhaEnvio = {
  id: string;
  campanha_id: string;
  cliente_id: string | null;
  telefone: string;
  status: CampanhaEnvioStatus;
  erro: string | null;
  /** Com status "agendado", quando entrou no lote; depois, a hora real do envio. */
  enviado_em: string;
  lote_id: string | null;
  /** ID da mensagem no WhatsApp — é por ele que chegam os recibos de entrega/leitura. */
  message_id: string | null;
  entregue_em: string | null;
  lido_em: string | null;
}

export type CampanhaLoteStatus = "criando" | "agendado" | "enviando" | "pausado" | "concluido" | "cancelado" | "falhou";

/** Um lote = uma campanha criada na uazapi (POST /sender/advanced). */
export type CampanhaLote = {
  id: string;
  campanha_id: string;
  folder_id: string | null;
  status: CampanhaLoteStatus;
  total: number;
  agendado_para: string | null;
  /** true quando quem pausou foi a janela de horário — só esses voltam sozinhos. */
  pausado_pela_janela: boolean;
  /** Última retomada — o disjuntor só conta falhas depois dela. */
  retomado_em: string | null;
  erro: string | null;
  criado_em: string;
  atualizado_em: string;
  concluido_em: string | null;
}

export type VendaLog = {
  id: string;
  pedido_id: string;
  valor_total: number;
  data_venda: string;
  criado_em: string;
}

export type Configuracao = {
  id: string;
  chave: string;
  valor: string | null;
  tipo: ConfiguracaoTipo | null;
  atualizado_em: string;
}

export type LoginTentativa = {
  id: string;
  email: string;
  sucesso: boolean;
  ip: string | null;
  criado_em: string;
}

export type AuditAcao =
  | "pedido_status_atualizado"
  | "encomenda_criada"
  | "encomenda_status_atualizado"
  | "cliente_criado"
  | "cliente_observacao_atualizada"
  | "template_criado"
  | "template_atualizado"
  | "template_excluido"
  | "campanha_criada"
  | "campanha_atualizada"
  | "campanha_excluida"
  | "configuracoes_atualizadas"
  | "usuario_criado"
  | "usuario_status_alterado"
  | "usuario_removido"
  | "senha_alterada"
  | "produto_criado"
  | "produto_atualizado"
  | "produto_excluido"
  | "campanha_disparada"
  | "campanha_pausada"
  | "campanha_teste_enviado"
  | "estoque_importado"
  | "produtos_duplicados_removidos"
  | "produtos_fora_do_arquivo_removidos"
  | "bairro_entrega_criado"
  | "bairro_entrega_atualizado"
  | "bairro_entrega_excluido"
  | "conversas_duplicadas_mescladas"
  | "clientes_duplicados_mesclados"
  | "vitrine_item_criado"
  | "vitrine_item_atualizado"
  | "vitrine_item_excluido"
  | "equipe_escala_publicada"
  | "equipe_cadastro_alterado"
  | "tarefa_criada"
  | "tarefa_atualizada"
  | "ia_recuperacao_executada"
  | "ia_ferramenta_executada"
  | "mensagens_automaticas_atualizadas"
  | "notificacoes_pedido_alteradas";

export type AuditLog = {
  id: string;
  usuario_id: string | null;
  acao: AuditAcao;
  entidade: string;
  entidade_id: string | null;
  detalhes: Record<string, unknown> | null;
  criado_em: string;
}

export type ConsultaFarmaceutica = {
  id: string;
  usuario_id: string | null;
  pergunta: string;
  resposta: string | null;
  criado_em: string;
}

export type ConversaEventoIa = {
  id: string;
  conversa_id: string;
  estado_anterior: string | null;
  estado_novo: string;
  status_anterior: string | null;
  status_novo: string | null;
  motivo: string | null;
  ator: string | null;
  evento_id: string | null;
  pausada_ate: string | null;
  criado_em: string;
}

export type RotinaExecucao = {
  id: string;
  rotina: string;
  origem: "agendada" | "manual";
  data_referencia: string;
  status: "executando" | "concluida" | "falhou";
  ator: string | null;
  resultado: Record<string, unknown> | null;
  erro: string | null;
  iniciada_em: string;
  finalizada_em: string | null;
}

export type TarefaStatus =
  | "PENDENTE"
  | "EM_ANDAMENTO"
  | "AGUARDANDO_CLIENTE"
  | "AGUARDANDO_APROVACAO"
  | "CONCLUIDA"
  | "CANCELADA";
export type TarefaPrioridade = "baixa" | "media" | "alta" | "urgente";
export type TarefaCategoria =
  | "pedido_atrasado"
  | "produto_indisponivel"
  | "reclamacao"
  | "pagamento_pendente"
  | "erro_integracao"
  | "atendimento"
  | "estoque"
  | "outro";
export type TarefaOrigem = "ia" | "automacao" | "manual" | "sistema";

export type Tarefa = {
  id: string;
  numero: number;
  titulo: string;
  descricao: string | null;
  categoria: TarefaCategoria;
  prioridade: TarefaPrioridade;
  status: TarefaStatus;
  responsavel_id: string | null;
  cliente_id: string | null;
  pedido_id: string | null;
  conversa_id: string | null;
  origem: TarefaOrigem;
  prazo: string | null;
  observacoes: string | null;
  sugestao_ia: string | null;
  chave_dedup: string | null;
  contexto: Record<string, unknown> | null;
  criado_por: string | null;
  concluida_em: string | null;
  criado_em: string;
  atualizado_em: string;
}

export type TarefaHistorico = {
  id: string;
  tarefa_id: string;
  acao: string;
  de: string | null;
  para: string | null;
  ator: string | null;
  detalhes: Record<string, unknown> | null;
  criado_em: string;
}

export type MensagemAutomatica = {
  chave: string;
  titulo: string;
  descricao: string | null;
  conteudo: string;
  ativo: boolean;
  atualizado_por: string | null;
  criado_em: string;
  atualizado_em: string;
}

export type PedidoNotificacao = {
  id: string;
  pedido_id: string | null;
  encomenda_id: string | null;
  evento: string;
  status: "reservada" | "enviada" | "falhou" | "ignorada";
  mensagem_id: string | null;
  motivo: string | null;
  criado_em: string;
  atualizado_em: string;
}

/** Credenciais de integração cadastradas pelo painel (token sempre cifrado). Só o servidor lê. */
export type IntegracaoCredencial = {
  chave: "uazapi";
  base_url: string;
  token_cifrado: string;
  token_final: string;
  atualizado_por: string | null;
  criado_em: string;
  atualizado_em: string;
};

type Relationship = {
  foreignKeyName: string;
  columns: string[];
  isOneToOne?: boolean;
  referencedRelation: string;
  referencedColumns: string[];
};

type TableDef<Row, Relationships extends Relationship[] = [], Insert = Partial<Row>, Update = Partial<Row>> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: Relationships;
};

export interface Database {
  public: {
    Tables: {
      usuarios: TableDef<Usuario>;
      clientes: TableDef<Cliente>;
      produtos: TableDef<Produto>;
      pedidos: TableDef<
        Pedido,
        [
          {
            foreignKeyName: "pedidos_cliente_id_fkey";
            columns: ["cliente_id"];
            isOneToOne: false;
            referencedRelation: "clientes";
            referencedColumns: ["id"];
          },
        ]
      >;
      itens_pedido: TableDef<
        ItemPedido,
        [
          {
            foreignKeyName: "itens_pedido_pedido_id_fkey";
            columns: ["pedido_id"];
            isOneToOne: false;
            referencedRelation: "pedidos";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "itens_pedido_produto_id_fkey";
            columns: ["produto_id"];
            isOneToOne: false;
            referencedRelation: "produtos";
            referencedColumns: ["id"];
          },
        ]
      >;
      encomendas: TableDef<
        Encomenda,
        [
          {
            foreignKeyName: "encomendas_cliente_id_fkey";
            columns: ["cliente_id"];
            isOneToOne: false;
            referencedRelation: "clientes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "encomendas_criado_por_fkey";
            columns: ["criado_por"];
            isOneToOne: false;
            referencedRelation: "usuarios";
            referencedColumns: ["id"];
          },
        ]
      >;
      conversas: TableDef<
        Conversa,
        [
          {
            foreignKeyName: "conversas_cliente_id_fkey";
            columns: ["cliente_id"];
            isOneToOne: false;
            referencedRelation: "clientes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "conversas_pedido_id_fkey";
            columns: ["pedido_id"];
            isOneToOne: false;
            referencedRelation: "pedidos";
            referencedColumns: ["id"];
          },
        ]
      >;
      mensagens: TableDef<
        Mensagem,
        [
          {
            foreignKeyName: "mensagens_conversa_id_fkey";
            columns: ["conversa_id"];
            isOneToOne: false;
            referencedRelation: "conversas";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "mensagens_usuario_id_fkey";
            columns: ["usuario_id"];
            isOneToOne: false;
            referencedRelation: "usuarios";
            referencedColumns: ["id"];
          },
        ]
      >;
      templates_mensagem: TableDef<TemplateMensagem>;
      campanhas: TableDef<
        Campanha,
        [
          {
            foreignKeyName: "campanhas_criado_por_fkey";
            columns: ["criado_por"];
            isOneToOne: false;
            referencedRelation: "usuarios";
            referencedColumns: ["id"];
          },
        ]
      >;
      campanha_envios: TableDef<CampanhaEnvio>;
      campanha_lotes: TableDef<CampanhaLote>;
      vendas_log: TableDef<VendaLog>;
      bairros_entrega: TableDef<BairroEntrega>;
      vitrine_itens: TableDef<VitrineItem>;
      tags: TableDef<Tag>;
      cliente_tags: TableDef<
        ClienteTag,
        [
          {
            foreignKeyName: "cliente_tags_cliente_id_fkey";
            columns: ["cliente_id"];
            isOneToOne: false;
            referencedRelation: "clientes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "cliente_tags_tag_id_fkey";
            columns: ["tag_id"];
            isOneToOne: false;
            referencedRelation: "tags";
            referencedColumns: ["id"];
          },
        ]
      >;
      configuracoes: TableDef<Configuracao>;
      conversa_eventos_ia: TableDef<ConversaEventoIa>;
      rotinas_execucoes: TableDef<RotinaExecucao>;
      tarefas: TableDef<
        Tarefa,
        [
          {
            foreignKeyName: "tarefas_cliente_id_fkey";
            columns: ["cliente_id"];
            isOneToOne: false;
            referencedRelation: "clientes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tarefas_pedido_id_fkey";
            columns: ["pedido_id"];
            isOneToOne: false;
            referencedRelation: "pedidos";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tarefas_responsavel_id_fkey";
            columns: ["responsavel_id"];
            isOneToOne: false;
            referencedRelation: "usuarios";
            referencedColumns: ["id"];
          },
        ]
      >;
      tarefa_historico: TableDef<TarefaHistorico>;
      mensagens_automaticas: TableDef<MensagemAutomatica>;
      pedido_notificacoes: TableDef<PedidoNotificacao>;
      integracao_credenciais: TableDef<IntegracaoCredencial>;
      login_tentativas: TableDef<LoginTentativa>;
      audit_log: TableDef<
        AuditLog,
        [
          {
            foreignKeyName: "audit_log_usuario_id_fkey";
            columns: ["usuario_id"];
            isOneToOne: false;
            referencedRelation: "usuarios";
            referencedColumns: ["id"];
          },
        ]
      >;
      consultas_farmaceuticas: TableDef<
        ConsultaFarmaceutica,
        [
          {
            foreignKeyName: "consultas_farmaceuticas_usuario_id_fkey";
            columns: ["usuario_id"];
            isOneToOne: false;
            referencedRelation: "usuarios";
            referencedColumns: ["id"];
          },
        ]
      >;
    };
    Views: Record<never, never>;
    Functions: {
      deve_ia_responder: { Args: { telefone_busca: string }; Returns: boolean };
      buscar_produtos: { Args: { termo: string }; Returns: Produto[] };
      recuperar_atendimentos_ia: {
        Args: { p_origem?: "agendada" | "manual"; p_simular?: boolean; p_ator?: string };
        Returns: Record<string, unknown>;
      };
      painel_operacoes_ia: { Args: Record<string, never>; Returns: Record<string, unknown> };
      abrir_tarefa: { Args: { p: Record<string, unknown> }; Returns: { id: string; numero: number; criada: boolean } };
      filtrar_clientes_campanha: {
        Args: { filtro: FiltroCampanha | null };
        Returns: { id: string; nome: string; telefone: string; origem_chat: string | null }[];
      };
    };
    Enums: Record<never, never>;
    CompositeTypes: Record<never, never>;
  };
}
