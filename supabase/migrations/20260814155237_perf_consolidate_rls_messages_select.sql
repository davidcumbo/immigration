-- messages: 3 policies permissivas para SELECT. messages_select_group_members
-- e um subconjunto estrito de messages_select_authenticated (mesma condicao de
-- grupo, sem o OR user_id) — drop nao muda nenhum acesso. O caminho do worker
-- fica dobrado na mesma policy. As RESTRICTIVE compliance_gate_* nao sao tocadas.
drop policy if exists "messages_select_group_members" on public.messages;
drop policy if exists "messages_select_worker_reports" on public.messages;
drop policy if exists "messages_select_authenticated" on public.messages;

create policy "messages_select_authenticated" on public.messages
  for select to authenticated
  using (
    user_id = current_user_id()
    or exists (
      select 1 from group_members gm
      where gm.user_id = (select auth.uid())
        and gm.group_id = messages.group_id
    )
    or worker_has_permission('reports')
  );
