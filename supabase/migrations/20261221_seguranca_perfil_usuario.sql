-- Fecha escalonamento de privilégio: a policy usuarios_update permite que a
-- pessoa atualize a PRÓPRIA linha, sem restringir colunas — uma funcionária
-- conseguia se promover a 'dona' (ou se reativar) chamando a API direto.
-- Aditiva: não altera nem apaga dados. Pode rodar mais de uma vez.
-- Para reverter: drop trigger trg_usuarios_proteger_perfil on usuarios;

create or replace function proteger_perfil_usuario()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- auth.uid() nulo = servidor (service role) ou SQL editor: segue permitido.
  if auth.uid() is not null and not is_dona() and (
       new.id is distinct from old.id
    or new.role is distinct from old.role
    or new.ativo is distinct from old.ativo
    or new.email is distinct from old.email
  ) then
    raise exception 'Somente a dona pode alterar perfil, e-mail ou situação de um usuário.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function proteger_perfil_usuario() from public, anon, authenticated;

drop trigger if exists trg_usuarios_proteger_perfil on usuarios;
create trigger trg_usuarios_proteger_perfil
  before update on usuarios
  for each row execute function proteger_perfil_usuario();
