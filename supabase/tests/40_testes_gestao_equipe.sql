-- Testes da Gestão de Equipe (banco local descartável). Roda como 'authenticated'
-- para exercitar RLS e grants de verdade.
\set ON_ERROR_STOP 1
grant usage on schema public, auth to authenticated, anon;

insert into usuarios (id, email, nome, role) values
  ('e0000000-0000-0000-0000-000000000001', 'eq-dona@t', 'Dona', 'dona'),
  ('e0000000-0000-0000-0000-000000000002', 'eq-ger@t', 'Gerente', 'gerente'),
  ('e0000000-0000-0000-0000-000000000003', 'eq-ana@t', 'Ana', 'funcionaria'),
  ('e0000000-0000-0000-0000-000000000004', 'eq-bia@t', 'Bia', 'funcionaria');
grant select on usuarios to authenticated;
grant update, delete on usuarios to authenticated;
grant select, insert on audit_log to authenticated;

create or replace function pg_temp.entrar(n int) returns void language sql as
  $$ select set_config('request.jwt.claim.sub', 'e0000000-0000-0000-0000-00000000000' || n, false) $$;
create or replace function pg_temp.ok(cond boolean, nome text) returns void language plpgsql as
  $$ begin if cond is not true then raise exception 'FALHOU: %', nome; end if; raise notice 'ok - %', nome; end $$;
create or replace function pg_temp.falha(cmd text, nome text) returns void language plpgsql as $$
begin
  begin execute cmd; exception when others then raise notice 'ok - %', nome; return; end;
  raise exception 'FALHOU (deveria recusar): %', nome;
end $$;

set role authenticated;

select pg_temp.entrar(3);
select pg_temp.falha($$update usuarios set role = 'dona' where id = auth.uid()$$, 'funcionária não se promove a dona');
select pg_temp.falha($$insert into colaboradores (nome) values ('x')$$, 'funcionária não cadastra funcionário');

select pg_temp.entrar(1);
insert into colaboradores (id, usuario_id, nome) values
  ('c0000000-0000-0000-0000-00000000000a', 'e0000000-0000-0000-0000-000000000003', 'Ana'),
  ('c0000000-0000-0000-0000-00000000000b', 'e0000000-0000-0000-0000-000000000004', 'Bia');

select salvar_rascunho('[
 {"colaborador_id":"c0000000-0000-0000-0000-00000000000a","data":"2030-03-04","versao":null,"tipo":"trabalho","inicio":"08:00","fim":"17:48","intervalo_min":60},
 {"colaborador_id":"c0000000-0000-0000-0000-00000000000b","data":"2030-03-04","versao":null,"tipo":"folga"}]');
select pg_temp.falha($$select salvar_rascunho('[{"colaborador_id":"c0000000-0000-0000-0000-00000000000a","data":"2030-03-04","versao":null,"tipo":"folga"}]')$$,
  'alteração simultânea (versão velha) é recusada');
select pg_temp.falha($$select publicar_escala('2030-03-04','2030-03-10','9:9')$$, 'publicar com rascunho diferente do revisado é recusado');

select pg_temp.entrar(3);
select pg_temp.ok((select count(*) from escala_rascunho) = 0 and (select count(*) from escala_alocacoes) = 0, 'funcionária não vê rascunho');
select pg_temp.falha($$select publicar_escala('2030-03-04','2030-03-10','2:2')$$, 'funcionária não publica');

select pg_temp.entrar(1);
select publicar_escala('2030-03-04','2030-03-10','2:2');
select pg_temp.entrar(3);
select pg_temp.ok((select count(*) from escala_alocacoes) = 1, 'funcionária vê só a própria escala publicada');
select pg_temp.ok((select count(*) from colaboradores) = 1, 'funcionária vê só o próprio cadastro');
select pg_temp.ok((select count(*) from equipe_escala_publicada('2030-03-01','2030-03-30')) = 2, 'visão de colegas traz só horários');
select pg_temp.ok((select count(*) from equipe_notificacoes) = 1, 'funcionária é notificada da publicação');
select pg_temp.falha($$select lancar_movimento('c0000000-0000-0000-0000-00000000000a','horas',120,'x',null,gen_random_uuid())$$, 'funcionária não lança no próprio banco');
select pg_temp.falha($$insert into banco_movimentos (colaborador_id,conta,quantidade,motivo,status) values ('c0000000-0000-0000-0000-00000000000a','horas',60,'x','aprovado')$$, 'inserção direta no banco é bloqueada');
select pg_temp.falha($$select equipe_definir_dia('c0000000-0000-0000-0000-00000000000a','2030-03-04','folga',null,null,null,0,null)$$, 'função interna não é chamável');

-- Banco de horas e dias
select pg_temp.entrar(2);
select lancar_movimento('c0000000-0000-0000-0000-00000000000a','horas',120,'2h extras',null,'99999999-0000-0000-0000-000000000001');
select lancar_movimento('c0000000-0000-0000-0000-00000000000a','horas',120,'2h extras',null,'99999999-0000-0000-0000-000000000001');
select pg_temp.ok((select count(*) = 1 and bool_and(status = 'pendente') from banco_movimentos), 'gerente sem autorização deixa pendente e não duplica');
select pg_temp.falha($$select decidir_movimento(id, true) from banco_movimentos$$, 'gerente sem autorização não aprova');
select pg_temp.entrar(1);
select decidir_movimento(id, true) from banco_movimentos;
select pg_temp.ok((select sum(quantidade) from banco_movimentos where status='aprovado') = 120, 'crédito aprovado soma no saldo');
select estornar_movimento(id, 'lançado errado') from banco_movimentos;
select pg_temp.ok((select sum(quantidade) from banco_movimentos where status='aprovado') = 0, 'estorno zera o saldo sem apagar');
select pg_temp.falha($$select estornar_movimento(id,'de novo') from banco_movimentos where origem='manual'$$, 'estorno duplicado é recusado');

select salvar_rascunho('[{"colaborador_id":"c0000000-0000-0000-0000-00000000000a","data":"2030-03-05","versao":null,"tipo":"folga_compensatoria"}]');
select pg_temp.falha($$select publicar_escala('2030-03-05','2030-03-05','1:1')$$, 'folga compensatória sem saldo não publica');
select lancar_movimento('c0000000-0000-0000-0000-00000000000a','dias',1,'Trabalhou no feriado',null,gen_random_uuid());
select publicar_escala('2030-03-05','2030-03-05','1:1');
select pg_temp.ok((select sum(quantidade) from banco_movimentos where conta='dias') = 0, 'publicar folga compensatória baixa 1 dia');
select salvar_rascunho('[{"colaborador_id":"c0000000-0000-0000-0000-00000000000a","data":"2030-03-05","versao":1,"tipo":"folga"}]');
select publicar_escala('2030-03-05','2030-03-05','1:2');
select pg_temp.ok((select sum(quantidade) from banco_movimentos where conta='dias') = 1, 'remover a folga compensatória devolve o dia');

-- Troca
select pg_temp.entrar(3);
select criar_solicitacao('{"tipo":"troca","data":"2030-03-04","colega_id":"c0000000-0000-0000-0000-00000000000b"}');
select pg_temp.falha($$select criar_solicitacao('{"tipo":"troca","data":"2030-03-04","colega_id":"c0000000-0000-0000-0000-00000000000b"}')$$, 'troca duplicada é recusada');
select pg_temp.falha($$select responder_troca(id, true) from solicitacoes$$, 'quem pediu não responde pelo colega');
select pg_temp.entrar(4);
select responder_troca(id, true) from solicitacoes;
select pg_temp.falha($$select decidir_solicitacao(id, true, null) from solicitacoes$$, 'funcionária não aprova troca');
select pg_temp.entrar(1);
select pg_temp.falha($$select decidir_solicitacao(id, true, null, 'velha') from solicitacoes$$, 'aprovação sobre escala desatualizada é recusada');
select decidir_solicitacao(s.id, true, 'ok',
  (select string_agg(colaborador_id || '|' || data || '|' || versao, ',' order by colaborador_id, data) from escala_alocacoes where data = '2030-03-04'))
  from solicitacoes s;
select pg_temp.ok((select tipo from escala_alocacoes where data='2030-03-04' and colaborador_id='c0000000-0000-0000-0000-00000000000b') = 'trabalho'
  and (select tipo from escala_alocacoes where data='2030-03-04' and colaborador_id='c0000000-0000-0000-0000-00000000000a') = 'folga', 'troca aprovada atualiza a escala');
select pg_temp.ok((select count(*) from solicitacao_historico) = 3, 'histórico registra cada decisão');

-- Recusa e férias
select pg_temp.entrar(3);
select criar_solicitacao('{"tipo":"ferias","data":"2030-04-01","data_fim":"2030-04-03"}');
select pg_temp.entrar(1);
select decidir_solicitacao(id, true, null) from solicitacoes where tipo='ferias';
select pg_temp.ok((select count(*) from escala_alocacoes where tipo='ferias') = 3, 'férias aprovadas entram na escala');
select pg_temp.ok((select count(*) from banco_movimentos where data_referencia between '2030-04-01' and '2030-04-03') = 0, 'férias não geram débito');
select pg_temp.entrar(4);
select criar_solicitacao('{"tipo":"justificativa_ausencia","data":"2030-03-08"}');
select pg_temp.entrar(1);
select decidir_solicitacao(id, false, 'sem atestado') from solicitacoes where tipo='justificativa_ausencia';
select pg_temp.ok((select status from solicitacoes where tipo='justificativa_ausencia') = 'recusada', 'recusa é registrada');
select pg_temp.ok((select count(*) > 0 from audit_log where acao like 'equipe_%'), 'auditoria registrada');

reset role;
select pg_temp.falha($$delete from banco_movimentos$$, 'nem o servidor apaga movimentações');
set role anon;
select pg_temp.falha($$select * from colaboradores$$, 'anônimo não lê a equipe');
reset role;
do $$ begin raise notice 'TODOS OS TESTES SQL PASSARAM'; end $$;
