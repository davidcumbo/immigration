-- bookings: 8 policies PERMISSIVE -> 4. SELECT tinha 4 e UPDATE tinha 2.
--
-- ATENCAO ao termo legado: duas policies comparavam `auth.uid() = business_id`,
-- ou seja um id de UTILIZADOR contra um id de NEGOCIO. Isso so faz sentido para
-- as linhas antigas em que business_profiles.id era o proprio uid do dono (o
-- padrao antigo, ainda visivel em business_profiles_insert_own: id = auth.uid()).
-- O termo e mantido no OR — remove-lo mudaria acessos existentes. A forma
-- correta (business_id IN (select id from business_profiles where owner_id=uid))
-- tambem e mantida, exatamente como estava.

drop policy if exists "Admins can view all bookings" on public.bookings;
drop policy if exists "bookings_select_business_owner" on public.bookings;
drop policy if exists "bookings_select_user_or_business" on public.bookings;
drop policy if exists "bookings_select_worker_geral" on public.bookings;
drop policy if exists "bookings_update_allowed" on public.bookings;
drop policy if exists "bookings_update_business_owner" on public.bookings;

create policy "bookings_select" on public.bookings
  for select to public
  using (
    user_id = (select auth.uid())
    or business_id = (select auth.uid())          -- termo legado, ver nota acima
    or business_id in (
      select bp.id from public.business_profiles bp
      where bp.owner_id = (select auth.uid())
    )
    or (select public.is_admin())
    or (select public.worker_has_permission('geral'))
  );

create policy "bookings_update" on public.bookings
  for update to public
  using (
    user_id = (select auth.uid())
    or business_id = (select auth.uid())
    or business_id in (
      select bp.id from public.business_profiles bp
      where bp.owner_id = (select auth.uid())
    )
  )
  with check (
    user_id = (select auth.uid())
    or business_id = (select auth.uid())
    or business_id in (
      select bp.id from public.business_profiles bp
      where bp.owner_id = (select auth.uid())
    )
  );
