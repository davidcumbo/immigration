-- DEFESA EM PROFUNDIDADE: o anonimo nunca deve escrever nada.
--
-- Este projeto tem ALTER DEFAULT PRIVILEGES do Supabase a conceder ALL em cada
-- nova tabela de `public` a anon E authenticated. Resultado auditado hoje: 55
-- tabelas davam INSERT/UPDATE/DELETE/TRUNCATE ao anon — incluindo user_roles,
-- profiles e market_wallets. Ate agora a unica coisa a impedir escrita anonima
-- era a correcao das policies RLS: uma unica policy com falha, ou uma tabela
-- futura sem RLS, e um visitante com a chave anon publica (que esta no bundle
-- do frontend, por definicao publica) conseguiria escrever.
--
-- Verificado antes de revogar: TODAS as policies de escrita que incluem o role
-- `public` exigem auth.uid() = <algo>, que e NULL para anon — ou seja, nenhuma
-- funcionalidade depende de escrita anonima. Revogar nao quebra nada.
--
-- TRUNCATE merece nota especial: o RLS NAO se aplica a TRUNCATE. A permissao de
-- tabela era a unica barreira.

do $$
declare t record;
begin
  for t in
    select c.relname
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'
  loop
    execute format(
      'revoke insert, update, delete, truncate, references, trigger on public.%I from anon',
      t.relname
    );
    -- authenticated mantem INSERT/UPDATE/DELETE (a app precisa), mas nao ha
    -- razao nenhuma para lhe dar TRUNCATE/REFERENCES/TRIGGER.
    execute format(
      'revoke truncate, references, trigger on public.%I from authenticated',
      t.relname
    );
  end loop;
end $$;

-- E que as tabelas FUTURAS nao repitam o problema.
alter default privileges in schema public
  revoke insert, update, delete, truncate, references, trigger on tables from anon;
alter default privileges in schema public
  revoke truncate, references, trigger on tables from authenticated;
