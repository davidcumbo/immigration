-- accommodations: 9 policies PERMISSIVE -> 4 (uma por comando).
-- O Postgres avalia TODAS as permissivas e faz OR do resultado, por isso o OR
-- explicito abaixo e exatamente equivalente ao conjunto anterior.
-- As duas RESTRICTIVE compliance_gate_* NAO sao tocadas (sao um AND obrigatorio,
-- funde-las num OR permissivo destruiria o bloqueio de compliance).
-- A policy de admin usava profiles.role='admin'; trocada por is_admin() (le user_roles)
-- depois de verificar ao vivo que ambas resolvem para o mesmo unico admin.
-- Consolidado TO public: os helpers (is_admin/worker_has_permission) e as
-- comparacoes de posse retornam false/NULL com auth.uid() NULL, logo o anonimo
-- continua a ver apenas status='active', como antes.

drop policy if exists "accommodations_delete_admin" on public.accommodations;
drop policy if exists "accommodations_delete_owner" on public.accommodations;
drop policy if exists "accommodations_select_active_public" on public.accommodations;
drop policy if exists "accommodations_select_admin" on public.accommodations;
drop policy if exists "accommodations_select_owner" on public.accommodations;
drop policy if exists "accommodations_select_worker_approvals" on public.accommodations;
drop policy if exists "accommodations_update_admin" on public.accommodations;
drop policy if exists "accommodations_update_owner_pending" on public.accommodations;

create policy "accommodations_select" on public.accommodations
  for select to public
  using (
    status = 'active'
    or owner_id = (select auth.uid())
    or (select public.is_admin())
    or (select public.worker_has_permission('approvals'))
  );

-- accommodations_insert_pending ja era a unica permissiva de INSERT; mantida.

create policy "accommodations_update" on public.accommodations
  for update to authenticated
  using (
    (select public.is_admin())
    or (owner_id = (select auth.uid()) and status = 'pending')
  )
  with check (
    (select public.is_admin())
    or (owner_id = (select auth.uid()) and status = 'pending')
  );

create policy "accommodations_delete" on public.accommodations
  for delete to authenticated
  using (
    (select public.is_admin())
    or owner_id = (select auth.uid())
  );
