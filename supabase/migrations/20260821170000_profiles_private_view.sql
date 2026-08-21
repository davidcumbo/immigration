-- Step 1 of making profile PII private: introduce the accessor that admins and
-- the profile's own owner will read through.
--
-- This migration is deliberately ADDITIVE ONLY. The matching REVOKE on
-- public.profiles ships in a separate migration that must be applied only AFTER
-- the frontend using this view is deployed — narrowing a grant ahead of the
-- deploy takes the live site down (learned the hard way on 2026-08-21 with
-- event_participants.qr_code).
--
-- Why a view and not RLS: RLS filters rows, not columns, so it cannot express
-- "everyone may read full_name but only an admin may read email". Column-level
-- GRANTs can express that, but they are per-ROLE — and an admin is also
-- `authenticated`, so grants alone cannot let an admin through. A view owned by
-- postgres runs with the owner's privileges (security_invoker = false, the
-- default), so it sees every column regardless of what the caller was granted,
-- and its WHERE clause becomes the gate: your own row, a platform admin, or a
-- worker holding the 'users' permission.
--
-- security_barrier stops a caller from attaching a leaky function in an outer
-- WHERE that would see rows before that gate is applied.

-- Any active staff member counts, not only those holding the 'users' permission:
-- the approvals, activations, credit-request and support queues all display the
-- owner/author/payer email, so a worker granted only 'approvals' would otherwise
-- see blanks in their own queue.
create or replace function public.is_active_worker()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1 from public.workers w where w.id = auth.uid() and w.is_active
  );
$$;

revoke all on function public.is_active_worker() from public, anon;
grant execute on function public.is_active_worker() to authenticated;

create or replace view public.profiles_private
with (security_barrier = true) as
select
  p.id,
  p.username,
  p.email,
  p.full_name,
  p.created_at,
  p.role,
  p.avatar_url,
  p.status,
  p.is_banned,
  p.continent,
  p.country,
  p.language,
  p.preferred_language,
  p.theme,
  p.gender,
  p.birth_date,
  p.bio,
  p.origin_continent,
  p.origin_country,
  p.origin_city,
  p.current_city,
  p.spoken_languages,
  p.profession,
  p.interests,
  p.platform_role,
  p.leadership_country_id,
  p.leadership_city,
  p.appointed_at,
  p.appointed_by,
  p.community_visas,
  p.deactivated_until,
  p.deactivation_reason
from public.profiles p
-- The four principals allowed to see a profile's private columns:
where p.id = (select auth.uid())          -- your own row
   or (select public.is_admin())          -- platform admin
   or (select public.is_active_worker())  -- any active staff member
   -- Any financial role holder (employee/finance_admin/ceo). Payment claims and
   -- the finance user picker are shown with the payer's email so they can be
   -- chased, and fin_can_view() is independent of is_admin().
   or (select public.fin_can_view());

comment on view public.profiles_private is
  'Full profile row — including email, birth_date, gender and the moderation '
  'fields — restricted to the row''s own owner, a platform admin, any active '
  'worker, or any financial role holder. Read this instead '
  'of public.profiles wherever private columns are needed; public.profiles '
  'itself is column-restricted for anon and authenticated.';

revoke all on public.profiles_private from anon, authenticated;
grant select on public.profiles_private to authenticated;
