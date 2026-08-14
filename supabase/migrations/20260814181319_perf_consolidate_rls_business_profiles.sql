-- business_profiles: 9 policies PERMISSIVE -> 3 (nao tem RESTRICTIVE).
-- SELECT tinha 4, UPDATE 3, INSERT 2.
--
-- Tal como em bookings, coexistem os dois modelos historicos de posse:
-- `id = auth.uid()` (antigo: o negocio partilhava o id do dono) e
-- `owner_id = auth.uid()` (atual). Ambos preservados no OR.
--
-- SEGURANCA: manter is_admin() no USING/CHECK do UPDATE nao permite auto-promocao
-- porque o trigger enforce_business_moderation continua a impedir que nao-admins
-- ponham status='active'/is_verified=true. Essa protecao esta no trigger, nao aqui.
-- `business_admin_can_select`/`business_admin_update_status` chamavam is_admin()
-- sem o wrap em (select ...); o wrap transforma-o num InitPlan avaliado uma vez
-- por consulta em vez de uma vez por linha.

drop policy if exists "business_profiles_insert_own" on public.business_profiles;
drop policy if exists "business_profiles_insert_owner" on public.business_profiles;
drop policy if exists "business_admin_can_select" on public.business_profiles;
drop policy if exists "business_profiles_select_worker_admin_tabs" on public.business_profiles;
drop policy if exists "business_profiles_select_worker_approvals" on public.business_profiles;
drop policy if exists "business_select_public" on public.business_profiles;
drop policy if exists "Owners can update their own business profile" on public.business_profiles;
drop policy if exists "business_admin_update_status" on public.business_profiles;
drop policy if exists "business_update_owner" on public.business_profiles;

create policy "business_profiles_select" on public.business_profiles
  for select to public
  using (
    status = 'active'
    or owner_id = (select auth.uid())
    or (select public.is_admin())
    or (select public.worker_has_permission('geral'))
    or (select public.worker_has_permission('businesses'))
    or (select public.worker_has_permission('deactivated'))
    or (select public.worker_has_permission('approvals'))
  );

create policy "business_profiles_insert" on public.business_profiles
  for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    or id = (select auth.uid())
  );

create policy "business_profiles_update" on public.business_profiles
  for update to public
  using (
    owner_id = (select auth.uid())
    or id = (select auth.uid())
    or (select public.is_admin())
  )
  with check (
    owner_id = (select auth.uid())
    or id = (select auth.uid())
    or (select public.is_admin())
  );
