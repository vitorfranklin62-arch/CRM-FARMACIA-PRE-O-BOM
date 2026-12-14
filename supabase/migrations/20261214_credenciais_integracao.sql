-- ============================================================================
-- Credenciais de integração editáveis pelo painel (uazapi / WhatsApp)
--
-- Antes: URL e token da instância da uazapi só existiam nas variáveis de
-- ambiente do servidor (UAIZAP_BASE_URL / UAIZAP_API_KEY). Trocar de conta ou
-- de servidor exigia mexer no Easypanel e fazer novo deploy.
--
-- Agora: a dona cadastra URL + token em Configurações → Conexão do WhatsApp.
-- O token é gravado CIFRADO (AES-256-GCM, chave só no servidor do CRM) e a
-- tabela não tem nenhuma policy de RLS: só o service role (servidor) lê e
-- grava. As variáveis de ambiente continuam valendo como reserva enquanto
-- nada for salvo pelo painel.
--
-- Só ADICIONA coisas. Pode rodar mais de uma vez sem erro.
-- ============================================================================

create table if not exists integracao_credenciais (
  chave text primary key check (chave in ('uazapi')),
  base_url text not null check (base_url ~ '^https://'),
  token_cifrado text not null,
  -- Últimos 4 caracteres do token, só pra tela mostrar "••••ab12".
  token_final text not null default '',
  atualizado_por uuid references usuarios(id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

comment on table integracao_credenciais is
  'Credenciais de integrações cadastradas pelo painel. Token cifrado no servidor; sem policies (só service role).';

drop trigger if exists trg_integracao_credenciais_atualizado_em on integracao_credenciais;
create trigger trg_integracao_credenciais_atualizado_em before update on integracao_credenciais
  for each row execute function set_atualizado_em();

-- RLS ligado e SEM policies: anon/authenticated não leem nem gravam nada.
alter table integracao_credenciais enable row level security;
revoke all on integracao_credenciais from anon, authenticated;
