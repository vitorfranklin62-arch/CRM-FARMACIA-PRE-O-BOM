import { z } from "zod";

export const loginSchema = z.object({
  email: z.string().trim().email("E-mail inválido").max(255),
  password: z.string().min(6, "Senha deve ter no mínimo 6 caracteres").max(200),
});

const pedidoItemWebhookSchema = z.object({
  produto_id: z.string().uuid().nullable().optional(),
  sku: z.string().trim().max(100).nullable().optional(),
  nome: z.string().trim().max(300).nullable().optional(),
  quantidade: z.number().int().positive(),
  preco_unitario: z.number().nonnegative(),
});

// Campos opcionais aceitam `null` além de ausentes — o agente de IA que
// preenche esses webhooks (via tool-calling no N8N) costuma mandar `null`
// explícito pra "sem valor" (ex.: pedido de retirada na loja sem
// endereco_entrega) em vez de simplesmente omitir a chave.
export const pedidoWebhookSchema = z.object({
  cliente: z.object({
    id: z.string().uuid().nullable().optional(),
    nome: z.string().trim().min(1).max(200),
    telefone: z.string().trim().min(8).max(30),
    origem_chat: z.enum(["whatsapp", "instagram"]).nullable().optional(),
    foto_url: z.string().trim().url("URL inválida").max(2000).nullable().optional(),
  }),
  itens: z.array(pedidoItemWebhookSchema).min(1),
  total: z.number().nonnegative().nullable().optional(),
  endereco_entrega: z.string().trim().max(500).nullable().optional(),
  telefone_confirmacao: z.string().trim().max(30).nullable().optional(),
  pagamento_status: z.enum(["pendente", "confirmado"]).nullable().optional(),
  forma_pagamento: z.string().trim().max(100).nullable().optional(),
  taxa_entrega: z.number().nonnegative().nullable().optional(),
});

export const clienteWebhookSchema = z.object({
  nome: z.string().trim().min(1).max(200),
  telefone: z.string().trim().min(8).max(30),
  origem_chat: z.enum(["whatsapp", "instagram"]).nullable().optional(),
  foto_url: z.string().trim().url("URL inválida").max(2000).nullable().optional(),
});

export const campanhaStatusWebhookSchema = z.object({
  status: z.enum(["rascunho", "agendada", "enviada", "pausada"]),
  motivo_pausa: z.string().trim().max(500).nullable().optional(),
});

const filtroCampanhaSchema = z.object({
  origem_chat: z.enum(["whatsapp", "instagram"]).optional(),
  tag_ids: z.array(z.string().uuid()).max(100).optional(),
  cliente_ids: z.array(z.string().uuid()).max(5000).optional(),
  interagiu_ultimos_dias: z.number().int().min(1).max(3650).optional(),
  inativos_ha_dias: z.number().int().min(1).max(3650).optional(),
});

const midiaCampanhaSchema = z.object({
  midia_path: z.string().regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png)$/),
  midia_mime: z.enum(["image/jpeg", "image/png"]),
  midia_tamanho: z.number().int().min(1).max(5 * 1024 * 1024),
});

/** Campanha: texto, imagem, ou imagem com legenda (o texto vira a legenda). */
export const campanhaCreateSchema = z
  .object({
    id: z.string().uuid(),
    titulo: z.string().trim().min(1).max(200),
    mensagem: z.string().trim().max(2000),
    clientes_alvo: z.enum(["todos", "por_filtro"]),
    filtro_json: filtroCampanhaSchema.nullable().optional(),
    agendada_para: z.string().datetime().nullable().optional(),
    midia: midiaCampanhaSchema.nullable(),
  })
  .refine((c) => c.mensagem.length > 0 || c.midia !== null, { message: "Escreva a mensagem ou adicione uma imagem." })
  .refine((c) => !c.midia || c.midia.midia_path.startsWith(`${c.id}/`), { message: "Imagem de outra campanha." });

/** POST /api/campanhas/teste — envio de UMA mensagem de prova para um número informado pela dona. */
export const campanhaTesteSchema = z
  .object({
    numero: z.string().trim().min(8).max(30),
    nome: z.string().trim().max(60).optional(),
    mensagem: z.string().trim().max(2000),
    midia_path: z.string().regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png)$/).nullable(),
  })
  .refine((t) => t.mensagem.length > 0 || t.midia_path !== null, { message: "Nada para enviar." });

export const templateCreateSchema = z.object({
  titulo: z.string().trim().min(1).max(200),
  conteudo: z.string().trim().min(1).max(2000),
  categoria: z.enum(["confirmacao", "promocao", "duvida", "outro"]).nullable().optional(),
});

export const mensagemCreateSchema = z.object({
  conversa_id: z.string().uuid(),
  conteudo: z.string().trim().min(1).max(4000),
});

/** "Nova conversa" do Chat ao vivo: a equipe puxa assunto com um número, cadastrado ou não. */
export const novaConversaSchema = z.object({
  nome: z.string().trim().min(1, "Informe o nome do contato").max(200),
  telefone: z.string().trim().min(8, "Número incompleto").max(30),
  conteudo: z.string().trim().min(1, "Escreva a mensagem").max(4000),
});

export const mensagemWebhookSchema = z.object({
  cliente: z.object({
    id: z.string().uuid().nullable().optional(),
    // Contato sem nome salvo chega vazio do WhatsApp — a rota usa o telefone como nome.
    nome: z.string().trim().max(200).nullable().optional(),
    telefone: z.string().trim().min(8).max(30),
    origem_chat: z.enum(["whatsapp", "instagram"]).nullable().optional(),
    foto_url: z.string().trim().url("URL inválida").max(2000).nullable().optional(),
  }),
  remetente: z.enum(["ia", "cliente", "funcionaria"]),
  conteudo: z.string().trim().min(1).max(4000),
  conversa_status: z.enum(["aberta", "aguardando_humano", "fechada"]).nullable().optional(),
  // Mídia opcional (foto/áudio/PDF que o cliente mandou pelo WhatsApp). O N8N
  // manda o link temporário de download da uazapi — esta rota baixa e guarda
  // esse arquivo no Storage do CRM, porque o link da uazapi não dura pra sempre.
  tipo: z.enum(["texto", "imagem", "audio", "documento"]).nullable().optional(),
  midia_url_temporaria: z.string().trim().url("URL inválida").max(2000).nullable().optional(),
  midia_nome: z.string().trim().max(300).nullable().optional(),
  midia_mime: z.string().trim().max(150).nullable().optional(),
  // Id da mensagem no WhatsApp (uazapi `messageid`). Opcional, mas quando o N8N
  // manda, o mesmo evento repetido pelo webhook é ignorado (não grava de novo
  // nem muda o estado da conversa).
  mensagem_externa_id: z.string().trim().min(1).max(200).nullable().optional(),
});

export const produtoCreateSchema = z.object({
  nome: z.string().trim().min(1).max(300),
  laboratorio: z.string().trim().max(200).nullable().optional(),
  preco: z.number().nonnegative(),
  estoque: z.number().int().nonnegative(),
  sku: z.string().trim().max(100).nullable().optional(),
});

export const bairroEntregaCreateSchema = z.object({
  bairro: z.string().trim().min(1).max(150),
  valor: z.number().nonnegative(),
  ativo: z.boolean(),
});

export const vitrineItemCreateSchema = z.object({
  titulo: z.string().trim().min(1).max(200),
  descricao: z.string().trim().max(1000).nullable().optional(),
  tag: z.string().trim().max(40).nullable().optional(),
  preco: z.number().nonnegative(),
  imagem_url: z.string().trim().url().max(2000).nullable().optional(),
  video_url: z.string().trim().url().max(2000).nullable().optional(),
  ordem: z.number().int(),
  ativo: z.boolean(),
});

export const clienteCreateSchema = z.object({
  nome: z.string().trim().min(1).max(200),
  telefone: z.string().trim().min(8).max(30),
  origem_chat: z.enum(["whatsapp", "instagram"]).nullable().optional(),
  observacoes: z.string().trim().max(2000).nullable().optional(),
});

export const encomendaCreateSchema = z.object({
  nome: z.string().trim().min(1).max(200),
  telefone: z.string().trim().min(8).max(30),
  produto_nome: z.string().trim().min(1).max(300),
  quantidade: z.number().int().positive().max(9999),
  observacoes: z.string().trim().max(2000).nullable().optional(),
});

export const pedidoStatusSchema = z.object({
  status: z.enum(["novo", "separando", "pronto", "entregue"]),
});

export const encomendaStatusSchema = z.object({
  status: z.enum(["pendente", "chegou", "entregue", "cancelada"]),
});

export const usuarioCreateSchema = z.object({
  email: z.string().trim().email().max(255),
  nome: z.string().trim().min(1).max(200),
  role: z.enum(["dona", "gerente", "funcionaria"]),
  password: z.string().min(8).max(200),
});

export const senhaUpdateSchema = z.object({
  senhaAtual: z.string().min(6).max(200),
  novaSenha: z.string().min(8).max(200),
});

export const consultaFarmaceuticaSchema = z.object({
  pergunta: z.string().trim().min(3, "Escreva a pergunta completa.").max(500),
});

/**
 * Importação de estoque, etapa 2 (gravação em lotes). O navegador manda de
 * volta as linhas que o servidor montou na etapa 1, então aqui a validação
 * serve pra duas coisas: garantir que os números continuam números e, mais
 * importante, deixar passar só as colunas de `produtos` que a importação
 * pode tocar — o zod descarta qualquer outro campo que venha no corpo.
 */
export const importacaoLinhaSchema = z.object({
  id: z.string().uuid().optional(),
  sku: z.string().trim().min(1).max(100).nullable().optional(),
  nome: z.string().trim().min(1).max(300).optional(),
  laboratorio: z.string().trim().max(200).nullable().optional(),
  custo: z.number().nonnegative().optional(),
  estoque: z.number().int().optional(),
  preco: z.number().nonnegative().optional(),
  observacoes: z.string().max(5000).nullable().optional(),
});

export const importarEstoqueLoteSchema = z.object({
  modo: z.enum(["atualizar_por_id", "atualizar_por_sku", "criar"]),
  /**
   * Validadas uma a uma na rota (não aqui): uma linha estranha no meio do
   * arquivo vira erro só dela, sem derrubar o lote inteiro de ~250 boas.
   * Pode vir vazio no lote final, que só fecha a importação (resumo).
   */
  linhas: z.array(z.unknown()).max(1000),
  /** Só no último lote: fecha a importação registrando o resumo na auditoria. */
  resumo: z
    .object({
      arquivo: z.string().trim().min(1).max(300),
      formato: z.enum(["pdf", "xlsx", "fp3"]),
      total: z.number().int().nonnegative(),
      atualizados: z.number().int().nonnegative(),
      criados: z.number().int().nonnegative(),
      erros: z.number().int().nonnegative(),
      ignoradas: z.number().int().nonnegative(),
    })
    .optional(),
});

/**
 * Remoção dos produtos que não estão no arquivo de estoque importado.
 * Só ids: quem decide o que entra nessa lista é a etapa de leitura do
 * arquivo, e a tela ainda pede confirmação antes de mandar o primeiro lote.
 */
export const importarEstoqueRemoverSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(500),
  arquivo: z.string().trim().min(1).max(300),
});

// ---------------------------------------------------------------------------
// Central de Tarefas
// ---------------------------------------------------------------------------
export const TAREFA_STATUS = ["PENDENTE", "EM_ANDAMENTO", "AGUARDANDO_CLIENTE", "AGUARDANDO_APROVACAO", "CONCLUIDA", "CANCELADA"] as const;
export const TAREFA_PRIORIDADES = ["baixa", "media", "alta", "urgente"] as const;
export const TAREFA_CATEGORIAS = [
  "pedido_atrasado",
  "produto_indisponivel",
  "reclamacao",
  "pagamento_pendente",
  "erro_integracao",
  "atendimento",
  "estoque",
  "outro",
] as const;

const uuidOpcional = z.string().uuid().nullable().optional();

export const tarefaCreateSchema = z.object({
  titulo: z.string().trim().min(3, "Título muito curto").max(200),
  descricao: z.string().trim().max(4000).nullable().optional(),
  categoria: z.enum(TAREFA_CATEGORIAS).default("outro"),
  prioridade: z.enum(TAREFA_PRIORIDADES).default("media"),
  responsavel_id: uuidOpcional,
  cliente_id: uuidOpcional,
  pedido_id: uuidOpcional,
  conversa_id: uuidOpcional,
  prazo: z.string().datetime({ offset: true }).nullable().optional(),
  observacoes: z.string().trim().max(4000).nullable().optional(),
});

export const tarefaUpdateSchema = z
  .object({
    status: z.enum(TAREFA_STATUS).optional(),
    prioridade: z.enum(TAREFA_PRIORIDADES).optional(),
    responsavel_id: uuidOpcional,
    prazo: z.string().datetime({ offset: true }).nullable().optional(),
    observacoes: z.string().trim().max(4000).nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Nada para atualizar.");

/** Tarefa aberta pelo N8N/IA (webhook com o token do N8N). */
export const tarefaWebhookSchema = z.object({
  titulo: z.string().trim().min(3).max(200),
  descricao: z.string().trim().max(4000).nullable().optional(),
  categoria: z.enum(TAREFA_CATEGORIAS).default("atendimento"),
  prioridade: z.enum(TAREFA_PRIORIDADES).default("media"),
  // Telefone da CONVERSA (preenchido pelo N8N, nunca pela IA) — é por ele que
  // a tarefa é ligada ao cliente.
  telefone_cliente: z.string().trim().min(8).max(30).nullable().optional(),
  sugestao_ia: z.string().trim().max(2000).nullable().optional(),
  chave_dedup: z.string().trim().max(200).nullable().optional(),
});

// ---------------------------------------------------------------------------
// Ferramentas da IA (Tool Router)
// ---------------------------------------------------------------------------
export const ferramentaIaSchema = z.discriminatedUnion("ferramenta", [
  z.object({
    ferramenta: z.literal("consultar_pedidos"),
    telefone_cliente: z.string().trim().min(8).max(30),
  }),
  z.object({
    ferramenta: z.literal("consultar_produto"),
    telefone_cliente: z.string().trim().min(8).max(30),
    argumentos: z.object({ termo: z.string().trim().min(2).max(120) }),
  }),
  z.object({
    ferramenta: z.literal("registrar_pendencia"),
    telefone_cliente: z.string().trim().min(8).max(30),
    argumentos: z.object({
      tipo: z.enum(["reclamacao", "produto_indisponivel", "problema_pedido", "pagamento", "outro"]),
      resumo: z.string().trim().min(5).max(1500),
      urgente: z.boolean().optional(),
    }),
  }),
]);

// ---------------------------------------------------------------------------
// Painel Operações
// ---------------------------------------------------------------------------
export const recuperacaoManualSchema = z.object({
  simular: z.boolean(),
  confirmar: z.boolean().optional(),
});

export const mensagemAutomaticaUpdateSchema = z.object({
  chave: z.string().trim().min(1).max(60),
  conteudo: z.string().max(1500).optional(),
  ativo: z.boolean().optional(),
});

export const avisosPedidoSchema = z.object({ ativo: z.boolean() });
