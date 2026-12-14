-- ============================================================================
-- Endurecimento de segurança das funções (avisos do Security Advisor, 14/12/2026)
--
-- 1. search_path fixo nas funções que não tinham (lint 0011): impede que um
--    objeto com o mesmo nome em outro schema seja usado no lugar do certo.
--    Nenhuma delas usa funções de extensão — conferido antes.
-- 2. Funções SECURITY DEFINER que não devem ser chamadas pela API
--    (/rest/v1/rpc/...) perdem o EXECUTE de anon/authenticated (lints 0028/0029):
--    - as de GATILHO: o Postgres não confere EXECUTE quando o gatilho dispara,
--      então os gatilhos continuam funcionando normalmente;
--    - auth_role(): só é usada por dentro de is_dona(), que roda como dona do
--      banco e continua conseguindo chamá-la.
--
-- Mantidas de propósito: is_dona() e is_usuario_ativo() são usadas pelas
-- policies de RLS de quase todas as tabelas; sem EXECUTE, as consultas
-- falhariam. Elas só respondem sim/não sobre o próprio usuário logado.
--
-- Não altera dados. Pode rodar mais de uma vez.
-- ============================================================================

alter function public.ator_atual() set search_path = public, pg_temp;
alter function public.buscar_produtos(text) set search_path = public, pg_temp;
alter function public.calcular_taxa_entrega(text) set search_path = public, pg_temp;
alter function public.deve_ia_responder(text) set search_path = public, pg_temp;
alter function public.estado_ia(text, timestamptz, boolean) set search_path = public, pg_temp;
alter function public.filtrar_clientes_campanha(jsonb) set search_path = public, pg_temp;
alter function public.ia_motivo_sem_prazo(text) set search_path = public, pg_temp;
alter function public.normalizar_estado_ia_conversa() set search_path = public, pg_temp;
alter function public.set_atualizado_em() set search_path = public, pg_temp;
alter function public.set_atualizado_em_conversas() set search_path = public, pg_temp;
alter function public.tarefas_antes_de_gravar() set search_path = public, pg_temp;
alter function public.variantes_telefone_br(text) set search_path = public, pg_temp;

revoke execute on function public.atualizar_resumo_conversa() from public, anon, authenticated;
revoke execute on function public.campanhas_congelar_conteudo() from public, anon, authenticated;
revoke execute on function public.pedidos_resolver_tarefas() from public, anon, authenticated;
revoke execute on function public.registrar_evento_bloqueio_cliente() from public, anon, authenticated;
revoke execute on function public.registrar_evento_ia_conversa() from public, anon, authenticated;
revoke execute on function public.registrar_historico_tarefa() from public, anon, authenticated;
revoke execute on function public.auth_role() from public, anon, authenticated;
