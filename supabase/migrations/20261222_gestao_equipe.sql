-- Gestão de Equipe: escalas, banco de horas/dias, solicitações e portal.
-- Aditiva: só cria objetos novos e AMPLIA o check de usuarios.role ('gerente').
-- Nenhum dado existente é alterado. Pode rodar mais de uma vez.
-- Depende de 20261221_seguranca_perfil_usuario.sql.
-- Reversão (apaga só o que este módulo criou) — rodar somente com decisão da dona.

alter table usuarios drop constraint if exists usuarios_role_check;
alter table usuarios add constraint usuarios_role_check check (role in ('dona', 'gerente', 'funcionaria'));

create or replace function is_gestor()
returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from usuarios where id = auth.uid() and ativo and role in ('dona', 'gerente'));
$$;

-- ============================================================================
-- TABELAS
-- ============================================================================

create table if not exists equipe_config (
  id int primary key default 1 check (id = 1),
  dias_funcionamento int[] not null default '{1,2,3,4,5,6}', -- 0 = domingo
  abertura time not null default '08:00',
  fechamento time not null default '20:00',
  descanso_minimo_min int not null default 660 check (descanso_minimo_min >= 0),
  max_dias_consecutivos int not null default 6 check (max_dias_consecutivos between 1 and 31),
  intervalo_minimo_min int not null default 60 check (intervalo_minimo_min >= 0),
  exige_farmaceutico boolean not null default false,
  gerente_pode_aprovar_banco boolean not null default false,
  atualizado_em timestamptz not null default now()
);
insert into equipe_config (id) values (1) on conflict (id) do nothing;

create table if not exists turnos (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  inicio time not null,
  fim time not null,
  intervalo_min int not null default 60 check (intervalo_min >= 0),
  minimo_pessoas int not null default 1 check (minimo_pessoas >= 0),
  minimo_farmaceuticos int not null default 0 check (minimo_farmaceuticos >= 0),
  ativo boolean not null default true,
  ordem int not null default 0
);
insert into turnos (nome, inicio, fim, intervalo_min, minimo_pessoas, ordem) values
  ('Manhã', '08:00', '17:48', 60, 2, 1),
  ('Tarde', '10:12', '20:00', 60, 2, 2)
on conflict (nome) do nothing;

create table if not exists colaboradores (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid unique references usuarios(id) on delete set null,
  nome text not null,
  funcao text not null default 'Atendente',
  farmaceutico boolean not null default false,
  unidade text not null default 'Loja principal',
  cor text not null default '#3A57B3' check (cor ~ '^#[0-9A-Fa-f]{6}$'),
  modelo text not null default '5x2' check (modelo in ('5x2', '6x1', '12x36', 'personalizado')),
  ciclo_trabalho int not null default 5 check (ciclo_trabalho between 1 and 30),
  ciclo_folga int not null default 2 check (ciclo_folga between 0 and 30),
  ciclo_inicio date,
  jornada_diaria_min int not null default 528 check (jornada_diaria_min between 60 and 720),
  carga_semanal_min int not null default 2640 check (carga_semanal_min between 60 and 5040),
  turno_id uuid references turnos(id) on delete set null,
  turno_fixo boolean not null default true,
  folga_preferida int check (folga_preferida between 0 and 6),
  dias_indisponiveis int[] not null default '{}',
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists feriados (
  data date primary key,
  nome text not null,
  loja_abre boolean not null default false
);

create table if not exists afastamentos (
  id uuid primary key default gen_random_uuid(),
  colaborador_id uuid not null references colaboradores(id) on delete restrict,
  tipo text not null check (tipo in ('ferias', 'afastamento')),
  inicio date not null,
  fim date not null,
  observacao text,
  cancelado_em timestamptz,
  criado_em timestamptz not null default now(),
  check (fim >= inicio)
);
create index if not exists idx_afastamentos_colab on afastamentos (colaborador_id, inicio, fim);

-- Rascunho (só gestão) e escala publicada (o que a equipe enxerga). Um registro
-- por pessoa por dia: sobreposição é impossível por construção.
do $$
declare t text;
begin
  foreach t in array array['escala_rascunho', 'escala_alocacoes'] loop
    execute format($f$
      create table if not exists %1$I (
        colaborador_id uuid not null references colaboradores(id) on delete restrict,
        data date not null,
        tipo text not null check (tipo in ('trabalho','folga','folga_compensatoria','ausencia','ausencia_justificada','ferias','afastamento','sem_expediente')),
        turno_id uuid references turnos(id) on delete set null,
        inicio time,
        fim time,
        intervalo_min int not null default 0 check (intervalo_min >= 0),
        observacao text,
        versao int not null default 1,
        primary key (colaborador_id, data),
        check (tipo <> 'trabalho' or (inicio is not null and fim is not null and inicio <> fim))
      )$f$, t);
    execute format('create index if not exists idx_%1$s_data on %1$I (data)', t);
  end loop;
end $$;

create table if not exists escala_publicacoes (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity,
  de date not null,
  ate date not null,
  observacao text,
  alteracoes int not null default 0,
  itens jsonb not null,
  publicado_por uuid references usuarios(id) on delete set null,
  publicado_em timestamptz not null default now()
);

create table if not exists escala_leituras (
  publicacao_id uuid not null references escala_publicacoes(id) on delete cascade,
  colaborador_id uuid not null references colaboradores(id) on delete cascade,
  lida_em timestamptz not null default now(),
  primary key (publicacao_id, colaborador_id)
);

create table if not exists escala_modelos (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  itens jsonb not null,
  criado_em timestamptz not null default now()
);

-- Extrato: horas em MINUTOS, dias em DIAS. Positivo = crédito, negativo = débito.
create table if not exists banco_movimentos (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity,
  colaborador_id uuid not null references colaboradores(id) on delete restrict,
  conta text not null check (conta in ('horas', 'dias')),
  quantidade numeric(9,2) not null check (quantidade <> 0),
  motivo text not null check (length(trim(motivo)) > 0),
  data_movimento date not null default current_date,
  data_referencia date,
  prazo date,
  origem text not null default 'manual' check (origem in ('manual', 'escala', 'solicitacao', 'estorno')),
  status text not null default 'pendente' check (status in ('pendente', 'aprovado', 'recusado')),
  estorno_de uuid unique references banco_movimentos(id),
  chave_idempotencia uuid unique,
  criado_por uuid references usuarios(id) on delete set null,
  decidido_por uuid references usuarios(id) on delete set null,
  decidido_em timestamptz,
  criado_em timestamptz not null default now()
);
create index if not exists idx_banco_colab on banco_movimentos (colaborador_id, numero);

-- O histórico não se apaga nem se reescreve: correção é estorno.
create or replace function banco_imutavel()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Movimentações não podem ser apagadas. Use estorno.' using errcode = '42501';
  end if;
  if old.status <> 'pendente' and (new.status, new.quantidade, new.conta, new.colaborador_id, new.motivo)
       is distinct from (old.status, old.quantidade, old.conta, old.colaborador_id, old.motivo) then
    raise exception 'Movimentação já decidida não pode ser alterada. Use estorno.' using errcode = '42501';
  end if;
  if (new.quantidade, new.conta, new.colaborador_id, new.motivo, new.criado_em)
       is distinct from (old.quantidade, old.conta, old.colaborador_id, old.motivo, old.criado_em) then
    raise exception 'Somente a situação da movimentação pode mudar.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists trg_banco_imutavel on banco_movimentos;
create trigger trg_banco_imutavel before update or delete on banco_movimentos
  for each row execute function banco_imutavel();

create table if not exists solicitacoes (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity,
  colaborador_id uuid not null references colaboradores(id) on delete restrict,
  tipo text not null check (tipo in ('troca','folga_compensatoria','uso_banco_horas','compensacao_horas','alteracao_horario','ferias','justificativa_ausencia','correcao_lancamento')),
  status text not null check (status in ('pendente','aguardando_colega','aguardando_gestor','aprovada','recusada','cancelada')),
  data date not null,
  data_fim date,
  colega_id uuid references colaboradores(id) on delete restrict,
  data_colega date,
  minutos int check (minutos > 0),
  inicio time,
  fim time,
  motivo text,
  resposta text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create unique index if not exists idx_solicitacao_aberta on solicitacoes (colaborador_id, tipo, data)
  where status in ('pendente', 'aguardando_colega', 'aguardando_gestor');
create index if not exists idx_solicitacoes_status on solicitacoes (status, criado_em desc);

create table if not exists solicitacao_historico (
  id bigint generated always as identity primary key,
  solicitacao_id uuid not null references solicitacoes(id) on delete cascade,
  status text not null,
  observacao text,
  usuario_id uuid references usuarios(id) on delete set null,
  criado_em timestamptz not null default now()
);

create table if not exists equipe_notificacoes (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references usuarios(id) on delete cascade,
  titulo text not null,
  link text not null default '/equipe',
  lida_em timestamptz,
  criado_em timestamptz not null default now()
);
create index if not exists idx_equipe_notif on equipe_notificacoes (usuario_id, criado_em desc);

create table if not exists equipe_comunicados (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  texto text not null,
  criado_em timestamptz not null default now()
);

-- ============================================================================
-- FUNÇÕES INTERNAS (não executáveis pelo cliente)
-- ============================================================================

create or replace function meu_colaborador_id()
returns uuid language sql stable security definer set search_path = public as $$
  select c.id from colaboradores c join usuarios u on u.id = c.usuario_id
  where u.id = auth.uid() and u.ativo and c.ativo;
$$;

create or replace function equipe_exigir_gestor()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not is_gestor() then raise exception 'Sem permissão.' using errcode = '42501'; end if;
end $$;

create or replace function equipe_notificar(p_colaborador uuid, p_titulo text, p_link text default '/equipe/meu')
returns void language sql security definer set search_path = public as $$
  insert into equipe_notificacoes (usuario_id, titulo, link)
  select usuario_id, p_titulo, p_link from colaboradores where id = p_colaborador and usuario_id is not null;
$$;

create or replace function equipe_notificar_gestores(p_titulo text, p_link text default '/equipe/solicitacoes')
returns void language sql security definer set search_path = public as $$
  insert into equipe_notificacoes (usuario_id, titulo, link)
  select id, p_titulo, p_link from usuarios where ativo and role in ('dona', 'gerente') and id is distinct from auth.uid();
$$;

create or replace function banco_saldo(p_colaborador uuid, p_conta text)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(quantidade), 0) from banco_movimentos
  where colaborador_id = p_colaborador and conta = p_conta and status = 'aprovado';
$$;

-- Mantém o banco de dias coerente com a escala publicada: folga compensatória
-- baixa 1 dia; se o dia deixar de ser folga compensatória, o débito é estornado.
create or replace function equipe_sincronizar_folga(p_colaborador uuid, p_data date)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_tem boolean;
  v_mov banco_movimentos;
begin
  v_tem := exists(select 1 from escala_alocacoes where colaborador_id = p_colaborador and data = p_data and tipo = 'folga_compensatoria');
  select * into v_mov from banco_movimentos m
   where m.colaborador_id = p_colaborador and m.conta = 'dias' and m.data_referencia = p_data
     and m.origem in ('escala', 'solicitacao') and m.status = 'aprovado'
     and not exists (select 1 from banco_movimentos e where e.estorno_de = m.id);
  if v_tem and v_mov.id is null then
    perform pg_advisory_xact_lock(hashtext('banco:' || p_colaborador::text));
    if banco_saldo(p_colaborador, 'dias') < 1 then
      raise exception 'Sem dia disponível para folga compensatória de % em %.',
        (select nome from colaboradores where id = p_colaborador), to_char(p_data, 'DD/MM/YYYY') using errcode = 'P0001';
    end if;
    insert into banco_movimentos (colaborador_id, conta, quantidade, motivo, data_referencia, origem, status, criado_por, decidido_por, decidido_em)
    values (p_colaborador, 'dias', -1, 'Folga compensatória em ' || to_char(p_data, 'DD/MM/YYYY'), p_data, 'escala', 'aprovado', auth.uid(), auth.uid(), now());
  elsif not v_tem and v_mov.id is not null then
    insert into banco_movimentos (colaborador_id, conta, quantidade, motivo, data_referencia, origem, status, estorno_de, criado_por, decidido_por, decidido_em)
    values (p_colaborador, 'dias', -v_mov.quantidade, 'Estorno: folga compensatória de ' || to_char(p_data, 'DD/MM/YYYY') || ' removida da escala',
            p_data, 'estorno', 'aprovado', v_mov.id, auth.uid(), auth.uid(), now());
  end if;
end $$;

-- Grava um dia já aprovado (férias, troca...) no publicado E no rascunho.
create or replace function equipe_definir_dia(p_colaborador uuid, p_data date, p_tipo text, p_turno uuid, p_inicio time, p_fim time, p_intervalo int, p_obs text)
returns void language plpgsql security definer set search_path = public as $$
declare t text;
begin
  foreach t in array array['escala_alocacoes', 'escala_rascunho'] loop
    execute format($f$
      insert into %I as a (colaborador_id, data, tipo, turno_id, inicio, fim, intervalo_min, observacao)
      values ($1,$2,$3,$4,$5,$6,$7,$8)
      on conflict (colaborador_id, data) do update set tipo = excluded.tipo, turno_id = excluded.turno_id,
        inicio = excluded.inicio, fim = excluded.fim, intervalo_min = excluded.intervalo_min,
        observacao = excluded.observacao, versao = a.versao + 1$f$, t)
    using p_colaborador, p_data, p_tipo, p_turno, p_inicio, p_fim, coalesce(p_intervalo, 0), p_obs;
  end loop;
  perform equipe_sincronizar_folga(p_colaborador, p_data);
end $$;

-- ============================================================================
-- OPERAÇÕES (chamadas pelo CRM; cada uma confere quem está logado)
-- ============================================================================

-- Itens: {colaborador_id, data, versao (null = dia vazio), remover, tipo, turno_id, inicio, fim, intervalo_min, observacao}
create or replace function salvar_rascunho(p_itens jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare i jsonb; v_atual int; n int := 0;
begin
  perform equipe_exigir_gestor();
  perform pg_advisory_xact_lock(hashtext('escala'));
  for i in select * from jsonb_array_elements(p_itens) loop
    select versao into v_atual from escala_rascunho
     where colaborador_id = (i->>'colaborador_id')::uuid and data = (i->>'data')::date;
    if v_atual is distinct from (i->>'versao')::int then
      raise exception 'A escala foi alterada por outra pessoa. Atualize a tela e tente de novo.' using errcode = '40001';
    end if;
    if coalesce((i->>'remover')::boolean, false) then
      delete from escala_rascunho where colaborador_id = (i->>'colaborador_id')::uuid and data = (i->>'data')::date;
    else
      insert into escala_rascunho as a (colaborador_id, data, tipo, turno_id, inicio, fim, intervalo_min, observacao)
      values ((i->>'colaborador_id')::uuid, (i->>'data')::date, i->>'tipo', (i->>'turno_id')::uuid,
              (i->>'inicio')::time, (i->>'fim')::time, coalesce((i->>'intervalo_min')::int, 0), nullif(i->>'observacao', ''))
      on conflict (colaborador_id, data) do update set tipo = excluded.tipo, turno_id = excluded.turno_id,
        inicio = excluded.inicio, fim = excluded.fim, intervalo_min = excluded.intervalo_min,
        observacao = excluded.observacao, versao = a.versao + 1;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- p_assinatura = "<linhas>:<soma das versões>" do rascunho que a pessoa revisou.
create or replace function publicar_escala(p_de date, p_ate date, p_assinatura text, p_observacao text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_itens jsonb; v_mudou int; r record; v_afetados uuid[];
begin
  perform equipe_exigir_gestor();
  if p_ate < p_de or p_ate - p_de > 92 then raise exception 'Período inválido.'; end if;
  perform pg_advisory_xact_lock(hashtext('escala'));
  if p_assinatura is distinct from (select count(*) || ':' || coalesce(sum(versao), 0) from escala_rascunho where data between p_de and p_ate) then
    raise exception 'O rascunho mudou depois da revisão. Revise novamente antes de publicar.' using errcode = '40001';
  end if;

  select array_agg(distinct colaborador_id), count(*) into v_afetados, v_mudou from (
    select coalesce(novo.colaborador_id, velho.colaborador_id) as colaborador_id
    from (select * from escala_rascunho where data between p_de and p_ate) novo
    full join (select * from escala_alocacoes where data between p_de and p_ate) velho using (colaborador_id, data)
    where (novo.tipo, novo.inicio, novo.fim, novo.intervalo_min, novo.turno_id, novo.observacao)
          is distinct from (velho.tipo, velho.inicio, velho.fim, velho.intervalo_min, velho.turno_id, velho.observacao)
  ) d;
  if v_mudou = 0 then raise exception 'Não há alterações para publicar neste período.'; end if;

  create temp table _antes on commit drop as
    select colaborador_id, data from escala_alocacoes where data between p_de and p_ate and tipo = 'folga_compensatoria';
  delete from escala_alocacoes where data between p_de and p_ate;
  insert into escala_alocacoes select * from escala_rascunho where data between p_de and p_ate;

  -- Primeiro os estornos (liberam saldo), depois as novas baixas.
  for r in select colaborador_id, data from _antes loop
    perform equipe_sincronizar_folga(r.colaborador_id, r.data);
  end loop;
  for r in select colaborador_id, data from escala_alocacoes where data between p_de and p_ate and tipo = 'folga_compensatoria' loop
    perform equipe_sincronizar_folga(r.colaborador_id, r.data);
  end loop;
  drop table _antes;

  select coalesce(jsonb_agg(to_jsonb(a) order by a.data, a.colaborador_id), '[]') into v_itens
    from escala_alocacoes a where data between p_de and p_ate;
  insert into escala_publicacoes (de, ate, observacao, alteracoes, itens, publicado_por)
  values (p_de, p_ate, p_observacao, v_mudou, v_itens, auth.uid()) returning id into v_id;

  for r in select unnest(v_afetados) as c loop
    perform equipe_notificar(r.c, 'Escala publicada: ' || to_char(p_de, 'DD/MM') || ' a ' || to_char(p_ate, 'DD/MM'));
  end loop;
  insert into audit_log (usuario_id, acao, entidade, entidade_id, detalhes)
  values (auth.uid(), 'equipe_escala_publicada', 'escala_publicacoes', v_id, jsonb_build_object('de', p_de, 'ate', p_ate, 'alteracoes', v_mudou));
  return v_id;
end $$;

create or replace function descartar_rascunho(p_de date, p_ate date)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform equipe_exigir_gestor();
  perform pg_advisory_xact_lock(hashtext('escala'));
  delete from escala_rascunho where data between p_de and p_ate;
  insert into escala_rascunho select * from escala_alocacoes where data between p_de and p_ate;
end $$;

create or replace function lancar_movimento(p_colaborador uuid, p_conta text, p_quantidade numeric, p_motivo text, p_prazo date, p_chave uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_status text;
begin
  perform equipe_exigir_gestor();
  -- Gerente só aprova se a dona liberou, e nunca o próprio saldo.
  v_status := case when is_dona() or ((select gerente_pode_aprovar_banco from equipe_config) and p_colaborador is distinct from meu_colaborador_id())
                   then 'aprovado' else 'pendente' end;
  insert into banco_movimentos (colaborador_id, conta, quantidade, motivo, prazo, chave_idempotencia, status, criado_por, decidido_por, decidido_em)
  values (p_colaborador, p_conta, p_quantidade, p_motivo, p_prazo, p_chave, v_status, auth.uid(),
          case when v_status = 'aprovado' then auth.uid() end, case when v_status = 'aprovado' then now() end)
  on conflict (chave_idempotencia) do nothing returning id into v_id;
  if v_id is not null then
    if v_status = 'aprovado' then perform equipe_notificar(p_colaborador, 'Nova movimentação no seu banco de ' || p_conta);
    else perform equipe_notificar_gestores('Movimentação de banco aguardando aprovação', '/equipe/banco'); end if;
  end if;
  return v_id;
end $$;

create or replace function decidir_movimento(p_id uuid, p_aprovar boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v banco_movimentos;
begin
  perform equipe_exigir_gestor();
  select * into v from banco_movimentos where id = p_id for update;
  if v.id is null or v.status <> 'pendente' then raise exception 'Movimentação não está pendente.'; end if;
  if not is_dona() and (not (select gerente_pode_aprovar_banco from equipe_config) or v.colaborador_id = meu_colaborador_id()) then
    raise exception 'Sem permissão para aprovar esta movimentação.' using errcode = '42501';
  end if;
  update banco_movimentos set status = case when p_aprovar then 'aprovado' else 'recusado' end,
    decidido_por = auth.uid(), decidido_em = now() where id = p_id;
  perform equipe_notificar(v.colaborador_id, 'Movimentação do banco ' || case when p_aprovar then 'aprovada' else 'recusada' end);
end $$;

create or replace function estornar_movimento(p_id uuid, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
declare v banco_movimentos;
begin
  if not is_dona() then raise exception 'Somente a dona pode estornar.' using errcode = '42501'; end if;
  select * into v from banco_movimentos where id = p_id for update;
  if v.id is null or v.status <> 'aprovado' or v.origem = 'estorno' then raise exception 'Esta movimentação não pode ser estornada.'; end if;
  if exists (select 1 from banco_movimentos where estorno_de = p_id) then raise exception 'Movimentação já estornada.'; end if;
  insert into banco_movimentos (colaborador_id, conta, quantidade, motivo, data_referencia, origem, status, estorno_de, criado_por, decidido_por, decidido_em)
  values (v.colaborador_id, v.conta, -v.quantidade, 'Estorno #' || v.numero || ': ' || p_motivo, v.data_referencia, 'estorno', 'aprovado', v.id, auth.uid(), auth.uid(), now());
  perform equipe_notificar(v.colaborador_id, 'Estorno registrado no seu banco de ' || v.conta);
end $$;

create or replace function solicitacao_mudar(p_id uuid, p_status text, p_obs text)
returns void language plpgsql security definer set search_path = public as $$
begin
  update solicitacoes set status = p_status, resposta = coalesce(p_obs, resposta), atualizado_em = now() where id = p_id;
  insert into solicitacao_historico (solicitacao_id, status, observacao, usuario_id) values (p_id, p_status, p_obs, auth.uid());
end $$;

create or replace function criar_solicitacao(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_eu uuid := meu_colaborador_id();
  v_tipo text := p->>'tipo';
  v_data date := (p->>'data')::date;
  v_colega uuid := (p->>'colega_id')::uuid;
  v_dcolega date := coalesce((p->>'data_colega')::date, (p->>'data')::date);
  v_status text := 'aguardando_gestor';
  v_id uuid;
begin
  if v_eu is null then raise exception 'Seu login não está vinculado a um cadastro de funcionário.' using errcode = '42501'; end if;
  if v_tipo = 'troca' then
    if v_colega is null or v_colega = v_eu
       or not exists (select 1 from colaboradores a, colaboradores b where a.id = v_eu and b.id = v_colega and b.ativo and lower(a.funcao) = lower(b.funcao)) then
      raise exception 'Escolha um colega ativo da mesma função.';
    end if;
    if (select count(*) from escala_alocacoes where colaborador_id in (v_eu, v_colega) and data in (v_data, v_dcolega)
          and tipo in ('trabalho', 'folga', 'folga_compensatoria'))
       <> 2 * (case when v_data = v_dcolega then 1 else 2 end) then
      raise exception 'Troca só é possível em dias publicados com trabalho ou folga para os dois.';
    end if;
    if exists (select 1 from solicitacoes where tipo = 'troca' and status in ('aguardando_colega', 'aguardando_gestor')
                and (colaborador_id in (v_eu, v_colega) or colega_id in (v_eu, v_colega))
                and (data in (v_data, v_dcolega) or data_colega in (v_data, v_dcolega))) then
      raise exception 'Já existe uma troca em andamento para um desses dias.';
    end if;
    v_status := 'aguardando_colega';
  else
    v_colega := null; v_dcolega := null;
  end if;
  if v_tipo = 'uso_banco_horas' and coalesce((p->>'minutos')::int, 0) > banco_saldo(v_eu, 'horas') then
    raise exception 'Saldo de horas insuficiente.';
  end if;
  if v_tipo = 'folga_compensatoria' and banco_saldo(v_eu, 'dias') < 1 then
    raise exception 'Você não tem dia compensatório disponível.';
  end if;
  insert into solicitacoes (colaborador_id, tipo, status, data, data_fim, colega_id, data_colega, minutos, inicio, fim, motivo)
  values (v_eu, v_tipo, v_status, v_data, (p->>'data_fim')::date, v_colega, v_dcolega,
          (p->>'minutos')::int, (p->>'inicio')::time, (p->>'fim')::time, nullif(p->>'motivo', ''))
  returning id into v_id;
  insert into solicitacao_historico (solicitacao_id, status, usuario_id) values (v_id, v_status, auth.uid());
  if v_status = 'aguardando_colega' then perform equipe_notificar(v_colega, 'Um colega pediu para trocar com você');
  else perform equipe_notificar_gestores('Nova solicitação da equipe'); end if;
  return v_id;
end $$;

create or replace function responder_troca(p_id uuid, p_aceita boolean)
returns void language plpgsql security definer set search_path = public as $$
declare s solicitacoes;
begin
  select * into s from solicitacoes where id = p_id for update;
  if s.id is null or s.colega_id is distinct from meu_colaborador_id() or s.status <> 'aguardando_colega' then
    raise exception 'Solicitação indisponível.' using errcode = '42501';
  end if;
  perform solicitacao_mudar(p_id, case when p_aceita then 'aguardando_gestor' else 'recusada' end,
                            case when p_aceita then 'Colega aceitou' else 'Colega recusou' end);
  perform equipe_notificar(s.colaborador_id, case when p_aceita then 'Colega aceitou sua troca; falta o gestor' else 'Colega recusou sua troca' end);
  if p_aceita then perform equipe_notificar_gestores('Troca aguardando aprovação'); end if;
end $$;

create or replace function cancelar_solicitacao(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s solicitacoes;
begin
  select * into s from solicitacoes where id = p_id for update;
  if s.id is null or s.colaborador_id is distinct from meu_colaborador_id()
     or s.status not in ('pendente', 'aguardando_colega', 'aguardando_gestor') then
    raise exception 'Solicitação indisponível.' using errcode = '42501';
  end if;
  perform solicitacao_mudar(p_id, 'cancelada', 'Cancelada por quem pediu');
end $$;

-- p_versoes (só trocas): assinatura "colaborador|data|versao,..." validada pelo servidor.
create or replace function decidir_solicitacao(p_id uuid, p_aprovar boolean, p_obs text, p_versoes text default null)
returns void language plpgsql security definer set search_path = public as $$
declare s solicitacoes; d date; a escala_alocacoes; b escala_alocacoes;
begin
  perform equipe_exigir_gestor();
  perform pg_advisory_xact_lock(hashtext('escala'));
  select * into s from solicitacoes where id = p_id for update;
  if s.id is null or s.status <> 'aguardando_gestor' then raise exception 'Solicitação não está aguardando decisão.'; end if;
  if not is_dona() and meu_colaborador_id() in (s.colaborador_id, s.colega_id) then
    raise exception 'Você não pode decidir a própria solicitação.' using errcode = '42501';
  end if;

  if p_aprovar then
    if s.tipo = 'troca' then
      if p_versoes is distinct from (
        select string_agg(colaborador_id || '|' || data || '|' || versao, ',' order by colaborador_id, data)
          from escala_alocacoes where colaborador_id in (s.colaborador_id, s.colega_id) and data in (s.data, s.data_colega)) then
        raise exception 'A escala mudou desde a validação. Tente aprovar novamente.' using errcode = '40001';
      end if;
      for d in select distinct unnest(array[s.data, s.data_colega]) loop
        select * into a from escala_alocacoes where colaborador_id = s.colaborador_id and data = d;
        select * into b from escala_alocacoes where colaborador_id = s.colega_id and data = d;
        -- Libera primeiro quem deixa de usar folga compensatória.
        perform equipe_definir_dia(s.colaborador_id, d, b.tipo, b.turno_id, b.inicio, b.fim, b.intervalo_min, b.observacao);
        perform equipe_definir_dia(s.colega_id, d, a.tipo, a.turno_id, a.inicio, a.fim, a.intervalo_min, a.observacao);
      end loop;
    elsif s.tipo = 'ferias' then
      if s.data_fim is null or s.data_fim < s.data or s.data_fim - s.data > 60 then raise exception 'Período de férias inválido.'; end if;
      insert into afastamentos (colaborador_id, tipo, inicio, fim, observacao) values (s.colaborador_id, 'ferias', s.data, s.data_fim, 'Solicitação #' || s.numero);
      for d in select generate_series(s.data, s.data_fim, interval '1 day')::date loop
        perform equipe_definir_dia(s.colaborador_id, d, 'ferias', null, null, null, 0, null);
      end loop;
    elsif s.tipo = 'justificativa_ausencia' then
      perform equipe_definir_dia(s.colaborador_id, s.data, 'ausencia_justificada', null, null, null, 0, null);
    elsif s.tipo = 'folga_compensatoria' then
      perform equipe_definir_dia(s.colaborador_id, s.data, 'folga_compensatoria', null, null, null, 0, null);
    elsif s.tipo = 'alteracao_horario' then
      select * into a from escala_alocacoes where colaborador_id = s.colaborador_id and data = s.data;
      if a.tipo is distinct from 'trabalho' or s.inicio is null or s.fim is null then raise exception 'Não há turno publicado nesse dia para alterar.'; end if;
      perform equipe_definir_dia(s.colaborador_id, s.data, 'trabalho', a.turno_id, s.inicio, s.fim, a.intervalo_min, 'Horário excepcional');
    elsif s.tipo = 'uso_banco_horas' then
      perform pg_advisory_xact_lock(hashtext('banco:' || s.colaborador_id::text));
      if s.minutos is null or s.minutos > banco_saldo(s.colaborador_id, 'horas') then raise exception 'Saldo de horas insuficiente.'; end if;
      if not is_dona() and not (select gerente_pode_aprovar_banco from equipe_config) then
        raise exception 'Somente a dona aprova uso do banco de horas.' using errcode = '42501';
      end if;
      insert into banco_movimentos (colaborador_id, conta, quantidade, motivo, data_referencia, origem, status, criado_por, decidido_por, decidido_em)
      values (s.colaborador_id, 'horas', -s.minutos, 'Uso do banco (solicitação #' || s.numero || ')', s.data, 'solicitacao', 'aprovado', auth.uid(), auth.uid(), now());
    end if;
    -- compensacao_horas e correcao_lancamento: o gestor lança/estorna no banco.
  end if;

  perform solicitacao_mudar(p_id, case when p_aprovar then 'aprovada' else 'recusada' end, nullif(p_obs, ''));
  perform equipe_notificar(s.colaborador_id, 'Solicitação #' || s.numero || case when p_aprovar then ' aprovada' else ' recusada' end);
  if s.colega_id is not null then perform equipe_notificar(s.colega_id, 'Troca #' || s.numero || case when p_aprovar then ' aprovada' else ' recusada' end); end if;
end $$;

-- O que um colega pode ver do outro: nome, função e horário publicado. Sem
-- saldos, motivos ou tipo de ausência.
create or replace function equipe_escala_publicada(p_de date, p_ate date)
returns table (colaborador_id uuid, nome text, funcao text, data date, tipo text, inicio time, fim time)
language sql stable security definer set search_path = public as $$
  select c.id, c.nome, c.funcao, a.data,
         case when a.tipo in ('trabalho', 'folga') then a.tipo
              when a.tipo = 'folga_compensatoria' then 'folga' else 'indisponivel' end,
         a.inicio, a.fim
  from escala_alocacoes a join colaboradores c on c.id = a.colaborador_id
  where c.ativo and a.data between p_de and least(p_ate, p_de + 62)
    and (is_gestor() or meu_colaborador_id() is not null);
$$;

create or replace function confirmar_leitura(p_publicacao uuid)
returns void language sql security definer set search_path = public as $$
  insert into escala_leituras (publicacao_id, colaborador_id)
  select p_publicacao, meu_colaborador_id() where meu_colaborador_id() is not null
  on conflict do nothing;
$$;

create or replace function ler_notificacoes()
returns void language sql security definer set search_path = public as $$
  update equipe_notificacoes set lida_em = now() where usuario_id = auth.uid() and lida_em is null;
$$;

-- Auditoria dos cadastros (quem mudou o quê) no audit_log existente.
create or replace function equipe_auditar()
returns trigger language plpgsql security definer set search_path = public as $$
declare v jsonb := to_jsonb(coalesce(new, old));
begin
  insert into audit_log (usuario_id, acao, entidade, entidade_id, detalhes)
  values (auth.uid(), 'equipe_cadastro_alterado', tg_table_name,
          case when (v->>'id') ~ '^[0-9a-f-]{36}$' then (v->>'id')::uuid end,
          jsonb_build_object('operacao', tg_op, 'antes', to_jsonb(old), 'depois', to_jsonb(new)));
  return coalesce(new, old);
end $$;

-- ============================================================================
-- RLS e permissões
-- ============================================================================

do $$
declare t text;
begin
  foreach t in array array['equipe_config','turnos','colaboradores','feriados','afastamentos','escala_rascunho','escala_alocacoes',
      'escala_publicacoes','escala_leituras','escala_modelos','banco_movimentos','solicitacoes','solicitacao_historico',
      'equipe_notificacoes','equipe_comunicados'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon', t);
    execute format('revoke insert, update, delete, truncate on %I from authenticated', t);
    execute format('grant select on %I to authenticated', t);
    execute format('drop policy if exists %1$s_ler on %1$I', t);
  end loop;

  -- Cadastros que a gestão grava direto (auditados).
  foreach t in array array['turnos','colaboradores','feriados','afastamentos','escala_modelos','equipe_comunicados'] loop
    execute format('grant insert, update on %I to authenticated', t);
    execute format('drop policy if exists %1$s_criar on %1$I', t);
    execute format('create policy %1$s_criar on %1$I for insert to authenticated with check (is_gestor())', t);
    execute format('drop policy if exists %1$s_editar on %1$I', t);
    execute format('create policy %1$s_editar on %1$I for update to authenticated using (is_gestor()) with check (is_gestor())', t);
    execute format('drop trigger if exists trg_%1$s_auditar on %1$I', t);
    execute format('create trigger trg_%1$s_auditar after insert or update or delete on %1$I for each row execute function equipe_auditar()', t);
  end loop;
  foreach t in array array['feriados','escala_modelos','equipe_comunicados'] loop
    execute format('grant delete on %I to authenticated', t);
    execute format('drop policy if exists %1$s_excluir on %1$I', t);
    execute format('create policy %1$s_excluir on %1$I for delete to authenticated using (is_gestor())', t);
  end loop;
end $$;

grant update on equipe_config to authenticated;
drop policy if exists equipe_config_editar on equipe_config;
create policy equipe_config_editar on equipe_config for update to authenticated using (is_dona()) with check (is_dona());
drop trigger if exists trg_equipe_config_auditar on equipe_config;
create trigger trg_equipe_config_auditar after update on equipe_config for each row execute function equipe_auditar();

create policy equipe_config_ler on equipe_config for select to authenticated using (is_usuario_ativo());
create policy turnos_ler on turnos for select to authenticated using (is_usuario_ativo());
create policy feriados_ler on feriados for select to authenticated using (is_usuario_ativo());
create policy equipe_comunicados_ler on equipe_comunicados for select to authenticated using (is_usuario_ativo());
create policy colaboradores_ler on colaboradores for select to authenticated using (is_gestor() or id = meu_colaborador_id());
create policy afastamentos_ler on afastamentos for select to authenticated using (is_gestor() or colaborador_id = meu_colaborador_id());
create policy escala_rascunho_ler on escala_rascunho for select to authenticated using (is_gestor());
create policy escala_alocacoes_ler on escala_alocacoes for select to authenticated using (is_gestor() or colaborador_id = meu_colaborador_id());
create policy escala_publicacoes_ler on escala_publicacoes for select to authenticated using (is_gestor());
create policy escala_leituras_ler on escala_leituras for select to authenticated using (is_gestor() or colaborador_id = meu_colaborador_id());
create policy escala_modelos_ler on escala_modelos for select to authenticated using (is_gestor());
create policy banco_movimentos_ler on banco_movimentos for select to authenticated using (is_gestor() or colaborador_id = meu_colaborador_id());
create policy solicitacoes_ler on solicitacoes for select to authenticated
  using (is_gestor() or colaborador_id = meu_colaborador_id() or colega_id = meu_colaborador_id());
create policy solicitacao_historico_ler on solicitacao_historico for select to authenticated
  using (exists (select 1 from solicitacoes s where s.id = solicitacao_id));
create policy equipe_notificacoes_ler on equipe_notificacoes for select to authenticated using (usuario_id = auth.uid() and is_usuario_ativo());

-- Publicações que um funcionário precisa confirmar (sem expor o conteúdo de outros).
create or replace function minhas_publicacoes()
returns table (id uuid, numero bigint, de date, ate date, observacao text, publicado_em timestamptz, lida boolean)
language sql stable security definer set search_path = public as $$
  select p.id, p.numero, p.de, p.ate, p.observacao, p.publicado_em,
         exists(select 1 from escala_leituras l where l.publicacao_id = p.id and l.colaborador_id = meu_colaborador_id())
  from escala_publicacoes p
  where meu_colaborador_id() is not null and p.ate >= current_date - 1
    and p.itens @> jsonb_build_array(jsonb_build_object('colaborador_id', meu_colaborador_id()))
  order by p.publicado_em desc limit 10;
$$;

-- Funções: nada para anônimos; as internas também não para usuários logados.
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (
    'is_gestor','meu_colaborador_id','equipe_exigir_gestor','equipe_notificar','equipe_notificar_gestores','banco_saldo',
    'equipe_sincronizar_folga','equipe_definir_dia','salvar_rascunho','publicar_escala','descartar_rascunho','lancar_movimento',
    'decidir_movimento','estornar_movimento','solicitacao_mudar','criar_solicitacao','responder_troca','cancelar_solicitacao',
    'decidir_solicitacao','equipe_escala_publicada','confirmar_leitura','ler_notificacoes','equipe_auditar','banco_imutavel','minhas_publicacoes')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if split_part(f::text, '(', 1) not in ('equipe_exigir_gestor','equipe_notificar','equipe_notificar_gestores','banco_saldo',
        'equipe_sincronizar_folga','equipe_definir_dia','solicitacao_mudar','equipe_auditar','banco_imutavel') then
      execute format('grant execute on function %s to authenticated, service_role', f);
    end if;
  end loop;
end $$;

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'equipe_notificacoes') then
    alter publication supabase_realtime add table equipe_notificacoes;
  end if;
end $$;
