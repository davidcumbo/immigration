-- CORRECAO de uma regressao introduzida pela consolidacao anterior.
--
-- `anon` NAO tem EXECUTE em worker_has_permission (so `authenticated` tem). Ao
-- fundir os predicados de worker numa unica policy TO public, o visitante
-- deslogado passava a avaliar essa funcao e recebia
-- "permission denied for function worker_has_permission" — ou seja, o site
-- publico (feed, alojamentos, servicos, negocios) rebentava para quem nao
-- tivesse sessao. Apanhado por teste comportamental com `set local role anon`.
--
-- Correcao: manter o predicado publico numa policy TO public e mover os
-- predicados de staff para uma policy TO authenticated. Continuam a ser 2
-- policies em vez das 4 originais, e o anonimo volta a avaliar exatamente o
-- que avaliava antes. Deliberadamente NAO se concede EXECUTE ao anon: alargar
-- o alcance de uma funcao SECURITY DEFINER so para simplificar uma policy
-- seria a troca errada.
-- (is_admin() PODE ser executada por anon, por isso pode ficar na policy publica.)

-- ---------- accommodations ----------
drop policy if exists "accommodations_select" on public.accommodations;

create policy "accommodations_select_public" on public.accommodations
  for select to public
  using (status = 'active');

create policy "accommodations_select_member" on public.accommodations
  for select to authenticated
  using (
    owner_id = (select auth.uid())
    or (select public.is_admin())
    or (select public.worker_has_permission('approvals'))
  );

-- ---------- posts ----------
drop policy if exists "posts_select" on public.posts;

create policy "posts_select_public" on public.posts
  for select to public
  using (
    status = 'approved'
    or author_id = (select auth.uid())
    or (select public.is_admin())
  );

create policy "posts_select_staff" on public.posts
  for select to authenticated
  using (
    (select public.worker_has_permission('approvals'))
    or (select public.worker_has_permission('geral'))
    or (select public.worker_has_permission('reports'))
  );

-- ---------- services ----------
drop policy if exists "services_select" on public.services;

create policy "services_select_public" on public.services
  for select to public
  using (
    status = 'active'
    or exists (
      select 1 from public.business_profiles bp
      where bp.id = services.business_id
        and bp.owner_id = (select auth.uid())
    )
    or (select public.is_admin())
  );

create policy "services_select_staff" on public.services
  for select to authenticated
  using (
    (select public.worker_has_permission('approvals'))
    or (select public.worker_has_permission('geral'))
  );

-- ---------- business_profiles ----------
drop policy if exists "business_profiles_select" on public.business_profiles;

create policy "business_profiles_select_public" on public.business_profiles
  for select to public
  using (
    status = 'active'
    or owner_id = (select auth.uid())
    or (select public.is_admin())
  );

create policy "business_profiles_select_staff" on public.business_profiles
  for select to authenticated
  using (
    (select public.worker_has_permission('geral'))
    or (select public.worker_has_permission('businesses'))
    or (select public.worker_has_permission('deactivated'))
    or (select public.worker_has_permission('approvals'))
  );

-- ---------- bookings ----------
drop policy if exists "bookings_select" on public.bookings;

create policy "bookings_select_public" on public.bookings
  for select to public
  using (
    user_id = (select auth.uid())
    or business_id = (select auth.uid())   -- termo legado (business_profiles.id == uid do dono)
  );

create policy "bookings_select_member" on public.bookings
  for select to authenticated
  using (
    business_id in (
      select bp.id from public.business_profiles bp
      where bp.owner_id = (select auth.uid())
    )
    or (select public.is_admin())
    or (select public.worker_has_permission('geral'))
  );
