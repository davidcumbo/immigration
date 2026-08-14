-- admin_user_messages: 9 policies permissivas, e e a tabela com mais subscricoes
-- Realtime (Realtime reavalia RLS por subscricao por registo WAL — o maior
-- consumidor de CPU medido nesta instancia). Varias sao duplicados literais
-- criados em migrations diferentes com a mesma logica (ex: "AUM insert sender"
-- e "Users can send messages" sao identicas). A policy de admin usava
-- profiles.email hardcoded — trocada para public.is_admin(), que hoje resolve
-- para o mesmo (unico) admin (verificado ao vivo antes desta migration).
-- Resultado: 9 -> 4 policies, uma por comando, mesmo acesso efetivo.

drop policy if exists "Admins can manage all messages" on public.admin_user_messages;
drop policy if exists "AUM delete participants" on public.admin_user_messages;
drop policy if exists "AUM insert sender" on public.admin_user_messages;
drop policy if exists "Users can send messages" on public.admin_user_messages;
drop policy if exists "AUM read sender/receiver" on public.admin_user_messages;
drop policy if exists "Users can read full conversation" on public.admin_user_messages;
drop policy if exists "admin_user_messages_select_worker" on public.admin_user_messages;
drop policy if exists "AUM update participants" on public.admin_user_messages;
drop policy if exists "Users can update read status" on public.admin_user_messages;

create policy "admin_user_messages_select" on public.admin_user_messages
  for select to authenticated
  using (
    (select public.is_admin())
    or sender_id = (select auth.uid())
    or receiver_id = (select auth.uid())
    or worker_has_permission('messages')
  );

create policy "admin_user_messages_insert" on public.admin_user_messages
  for insert to authenticated
  with check (
    (select public.is_admin())
    or sender_id = (select auth.uid())
  );

create policy "admin_user_messages_update" on public.admin_user_messages
  for update to authenticated
  using (
    (select public.is_admin())
    or sender_id = (select auth.uid())
    or receiver_id = (select auth.uid())
  )
  with check (
    (select public.is_admin())
    or sender_id = (select auth.uid())
    or receiver_id = (select auth.uid())
  );

create policy "admin_user_messages_delete" on public.admin_user_messages
  for delete to authenticated
  using (
    (select public.is_admin())
    or sender_id = (select auth.uid())
    or receiver_id = (select auth.uid())
  );
