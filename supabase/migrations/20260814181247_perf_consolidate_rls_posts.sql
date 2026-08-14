-- posts: 7 policies PERMISSIVE -> 4. SELECT tinha 3 (publica + 2 de worker) e
-- DELETE tinha 2 (admin + autor). INSERT/UPDATE ja eram unicas — mantidas.
-- RESTRICTIVE compliance_gate_* intocadas.

drop policy if exists "Admins can delete any post" on public.posts;
drop policy if exists "posts_delete_own" on public.posts;
drop policy if exists "posts_select_public" on public.posts;
drop policy if exists "posts_select_worker_approvals" on public.posts;
drop policy if exists "posts_select_worker_geral" on public.posts;

create policy "posts_select" on public.posts
  for select to public
  using (
    status = 'approved'
    or author_id = (select auth.uid())
    or (select public.is_admin())
    or (select public.worker_has_permission('approvals'))
    or (select public.worker_has_permission('geral'))
    or (select public.worker_has_permission('reports'))
  );

create policy "posts_delete" on public.posts
  for delete to authenticated
  using (
    (select public.is_admin())
    or author_id = (select auth.uid())
  );
