-- Extends the worker permission model from 4 fixed keys (users/approvals/
-- ai_credits/leadership) to one key per admin tab, so the owner can grant a
-- worker exactly the tabs they need instead of an all-or-nothing admin
-- account. `workers.permissions` is an unconstrained jsonb array (no CHECK
-- constraint — verified against the live schema), so new permission strings
-- need no table/column change, only new RLS grants per tab's underlying data
-- and the frontend's tab list.
--
-- Scope: READ access only. Granting a tab lets a worker SEE its data; the
-- write actions on those tabs (editing a scholarship, resolving a report,
-- banning a user from the reports queue, deactivating a business) stay
-- exactly as admin-gated as they already were. Widening those too is a
-- separate, larger decision the owner didn't ask for here.
--
-- Not covered: 'financial' (governed by the separate financial_role system —
-- adding it here would create two competing ways to grant the same access)
-- and 'home' (the worker's own landing tab, not something to grant).
--
-- New permission keys, one per admin tab: geral, businesses, activations,
-- deactivated, publicity, scholarships, blog, messages, reports, panfiloai,
-- badreviews.

-- geral (Analytics): needs full-table counts, not just what's already public.
create policy business_profiles_select_worker_admin_tabs on public.business_profiles
  for select to authenticated
  using (
    public.worker_has_permission('geral')
    or public.worker_has_permission('businesses')
    or public.worker_has_permission('deactivated')
  );

create policy posts_select_worker_geral on public.posts
  for select to authenticated
  using (public.worker_has_permission('geral') or public.worker_has_permission('reports'));

create policy services_select_worker_geral on public.services
  for select to authenticated
  using (public.worker_has_permission('geral'));

create policy bookings_select_worker_geral on public.bookings
  for select to authenticated
  using (public.worker_has_permission('geral'));

-- activations: activation_requests is currently is_admin()-only for the full queue.
create policy activation_requests_select_worker on public.activation_requests
  for select to authenticated
  using (public.worker_has_permission('activations'));

-- blog: blog_posts hides unpublished drafts from everyone but admins.
create policy blog_posts_select_worker on public.blog_posts
  for select to authenticated
  using (public.worker_has_permission('blog'));

-- messages (the admin support inbox, admin_user_messages — distinct from the
-- community `messages` table below): granting this permission is explicitly
-- "this worker can read and handle the shared admin support conversations",
-- the same trust level as granting 'approvals' for the moderation queue.
create policy admin_user_messages_select_worker on public.admin_user_messages
  for select to authenticated
  using (public.worker_has_permission('messages'));

-- reports: the moderation-report queue plus the content it references.
create policy reports_select_worker on public.reports
  for select to authenticated
  using (public.worker_has_permission('reports'));

create policy messages_select_worker_reports on public.messages
  for select to authenticated
  using (public.worker_has_permission('reports'));

create policy geo_pins_select_worker_reports on public.geo_pins
  for select to authenticated
  using (public.worker_has_permission('reports'));

-- panfiloai: journey_ai_instructions/usage are is_admin()-only beyond active instructions.
create policy journey_ai_instructions_select_worker on public.journey_ai_instructions
  for select to authenticated
  using (public.worker_has_permission('panfiloai'));

create policy journey_ai_instruction_usage_select_worker on public.journey_ai_instruction_usage
  for select to authenticated
  using (public.worker_has_permission('panfiloai'));

-- badreviews: admin_business_review_stats is an RPC, not a plain table read —
-- widen its internal gate the same way every other admin-only RPC bridged
-- into the worker model was widened.
create or replace function public.admin_business_review_stats(p_max_avg numeric default 3.0, p_bad_rating smallint default 2)
returns table(business_id uuid, business_name text, logo_url text, status text, owner_id uuid, owner_name text, avg_rating numeric, reviews_count bigint, bad_reviews_count bigint, last_bad_comment text, last_bad_at timestamp with time zone)
language plpgsql
stable security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  if auth.uid() is null or not (public.is_admin() or public.worker_has_permission('badreviews')) then
    raise exception 'Apenas um administrador pode ver esta análise.' using errcode = '42501';
  end if;

  return query
  select
    b.id,
    coalesce(b.business_name, b.name),
    b.logo_url,
    b.status,
    b.owner_id,
    p.full_name,
    round(avg(r.rating)::numeric, 2),
    count(*)::bigint,
    count(*) filter (where r.rating <= p_bad_rating)::bigint,
    (select r2.comment
       from public.reviews r2
      where r2.business_id = b.id
        and r2.rating <= p_bad_rating
        and r2.comment is not null
        and btrim(r2.comment) <> ''
      order by r2.created_at desc
      limit 1),
    (select max(r3.created_at)
       from public.reviews r3
      where r3.business_id = b.id and r3.rating <= p_bad_rating)
  from public.reviews r
  join public.business_profiles b on b.id = r.business_id
  left join public.profiles p on p.id = b.owner_id
  group by b.id, b.business_name, b.name, b.logo_url, b.status, b.owner_id, p.full_name
  having avg(r.rating) < p_max_avg
      or count(*) filter (where r.rating <= p_bad_rating) > 0
  order by avg(r.rating) asc, count(*) filter (where r.rating <= p_bad_rating) desc;
end;
$function$;
