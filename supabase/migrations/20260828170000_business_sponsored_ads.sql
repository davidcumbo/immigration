-- Business-submitted sponsored ads, priced by the administration.
--
-- Until now every row in `advertisements` was written by an admin. Business pages can now
-- submit their own, which changes three things: ads need an owner, they need a price, and
-- they need to sit in a queue until an admin sponsors them.
--
--   business page  ->  picks an ad_plan, fills the SAME form the admin uses
--                  ->  row lands as status='pending' (forced by trigger, not by the client)
--                  ->  admin approves  ->  status='active', expires_at computed from the plan
--
-- Payment is deliberately NOT modelled here. The current process is: admin approves, and the
-- money is settled outside the platform. `ad_plans.price_cents` is the quoted price, not a
-- payment record — when online payment arrives it gets its own table rather than overloading
-- this one with a half-meaning.

-- ── 1. Pricing plans, owned by the administration ────────────────────────────────────────

create table if not exists public.ad_plans (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  placement text not null check (placement = any (array['cover'::text, 'feed'::text, 'shorts'::text])),
  duration_days integer not null check (duration_days between 1 and 365),
  price_cents integer not null check (price_cents >= 0),
  currency text not null default 'EUR',
  -- Shorts-only: how long the overlay sits over a playing Short. Mirrors the bounds of
  -- advertisements_display_seconds_check so a plan cannot encode an impossible ad.
  display_seconds integer check (display_seconds is null or (display_seconds between 3 and 60)),
  is_active boolean not null default true,
  sort_order integer not null default 100,
  created_at timestamptz not null default now()
);

alter table public.ad_plans enable row level security;

-- This project's ALTER DEFAULT PRIVILEGES grants ALL on new public tables to anon AND
-- authenticated, so a bare GRANT SELECT would restrict nothing. Revoke first, then grant.
revoke all on table public.ad_plans from anon, authenticated;
grant select on table public.ad_plans to authenticated;
grant select, insert, update, delete on table public.ad_plans to service_role;

drop policy if exists ad_plans_select_authenticated on public.ad_plans;
create policy ad_plans_select_authenticated on public.ad_plans
  for select to authenticated using (true);

drop policy if exists ad_plans_write_admin on public.ad_plans;
create policy ad_plans_write_admin on public.ad_plans
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- ── 2. Ownership, pricing and review columns on advertisements ───────────────────────────

alter table public.advertisements
  add column if not exists business_page_id uuid references public.business_profiles(id) on delete cascade,
  add column if not exists plan_id uuid references public.ad_plans(id),
  add column if not exists submitted_by uuid references auth.users(id) on delete set null,
  add column if not exists review_note text,
  add column if not exists reviewed_at timestamptz;

-- COLUMN-LEVEL GRANTS ARE LOAD-BEARING on this table: `authenticated` holds per-column
-- privileges, not table-wide ones, so a column added without an explicit grant is invisible
-- and breaks the `select('*')` the profile cover already runs. See 20260828120000.
grant select (business_page_id, plan_id, submitted_by, review_note, reviewed_at)
  on public.advertisements to authenticated;
grant insert (business_page_id, plan_id, submitted_by)
  on public.advertisements to authenticated;
grant update (business_page_id, plan_id, submitted_by, review_note, reviewed_at)
  on public.advertisements to authenticated;
grant select, insert, update (business_page_id, plan_id, submitted_by, review_note, reviewed_at)
  on public.advertisements to service_role;

-- Every existing row is admin-authored and live; 'active' is the only value in the table
-- today, so this constraint cannot fail on existing data.
alter table public.advertisements drop constraint if exists advertisements_status_check;
alter table public.advertisements
  add constraint advertisements_status_check
  check (status = any (array['active'::text, 'pending'::text, 'rejected'::text]));

create index if not exists advertisements_business_page_idx
  on public.advertisements (business_page_id, created_at desc)
  where business_page_id is not null;

create index if not exists advertisements_pending_idx
  on public.advertisements (created_at desc)
  where status = 'pending';

-- ── 3. A business page may submit, but never self-approve ────────────────────────────────

/**
 * Forces every business submission into the review queue.
 *
 * The WITH CHECK on the INSERT policy below already pins status='pending', but a policy only
 * guards the statement it is attached to. This trigger is what makes the rule hold for the
 * UPDATE path too: without it, an owner who could update their own row could flip
 * status='active' and expires_at themselves, which is the whole point of the queue.
 *
 * Admin writes pass through untouched.
 */
create or replace function public.enforce_ad_submission_review()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select public.is_admin()) then
    return new;
  end if;

  -- Non-admin: only ever a pending submission on a page they own, never live, never priced
  -- into the future by the client.
  new.status := 'pending';
  new.expires_at := null;
  new.reviewed_at := null;
  new.review_note := null;
  new.submitted_by := auth.uid();

  if new.business_page_id is null then
    raise exception 'A business page is required to submit an advertisement.';
  end if;

  if not exists (
    select 1 from public.business_profiles b
    where b.id = new.business_page_id and b.owner_id = auth.uid()
  ) then
    raise exception 'You can only submit advertisements for your own business page.';
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_ad_submission_review_trg on public.advertisements;
create trigger enforce_ad_submission_review_trg
  before insert or update on public.advertisements
  for each row execute function public.enforce_ad_submission_review();

-- ── 4. RLS: submissions are private until they go live ───────────────────────────────────

/**
 * `advertisements_select_all` was USING (true) — fine while every row was an admin-authored
 * live campaign, but a leak the moment businesses submit: any authenticated user could read
 * a competitor's pending campaign copy, pricing plan and target market before it ran.
 *
 * Every existing reader filters status='active' already (the profile cover, the Shorts
 * overlay, the ad detail page, the related rail), so narrowing this breaks none of them.
 */
drop policy if exists advertisements_select_all on public.advertisements;
create policy advertisements_select_all on public.advertisements
  for select to authenticated
  using (
    status = 'active'
    or (select public.is_admin())
    or exists (
      select 1 from public.business_profiles b
      where b.id = advertisements.business_page_id and b.owner_id = (select auth.uid())
    )
  );

drop policy if exists advertisements_insert_business on public.advertisements;
create policy advertisements_insert_business on public.advertisements
  for insert to authenticated
  with check (
    (select public.is_admin())
    or (
      status = 'pending'
      and business_page_id is not null
      and exists (
        select 1 from public.business_profiles b
        where b.id = business_page_id and b.owner_id = (select auth.uid())
      )
    )
  );

-- The old admin-only INSERT policy is now redundant: the policy above already admits admins,
-- and leaving both means two policies OR'd together for the same statement.
drop policy if exists advertisements_insert_admin on public.advertisements;

-- ── 5. Approval, priced from the plan rather than from the client ────────────────────────

/**
 * Approving is what turns a submission into a live campaign, and the expiry has to come from
 * the plan the business actually chose — not from whatever the admin's browser computed.
 * Doing it here keeps the status flip and the expiry atomic and makes the duration
 * unforgeable from the client.
 */
create or replace function public.review_advertisement(
  p_ad_id uuid,
  p_approve boolean,
  p_note text default null
)
returns public.advertisements
language plpgsql
security definer
set search_path = public
as $$
declare
  v_days integer;
  v_row public.advertisements;
begin
  if not (select public.is_admin()) then
    raise exception 'Only an administrator can review advertisements.';
  end if;

  if not p_approve then
    update public.advertisements
       set status = 'rejected', review_note = p_note, reviewed_at = now()
     where id = p_ad_id
    returning * into v_row;
    return v_row;
  end if;

  -- Plan duration wins; fall back to whatever the row already carried for an admin-authored
  -- ad that was never attached to a plan.
  select coalesce(p.duration_days, a.duration_days, 30)
    into v_days
    from public.advertisements a
    left join public.ad_plans p on p.id = a.plan_id
   where a.id = p_ad_id;

  if v_days is null then
    raise exception 'Advertisement not found.';
  end if;

  update public.advertisements
     set status = 'active',
         duration_days = v_days,
         expires_at = now() + make_interval(days => v_days),
         review_note = p_note,
         reviewed_at = now()
   where id = p_ad_id
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.review_advertisement(uuid, boolean, text) from public;
grant execute on function public.review_advertisement(uuid, boolean, text) to authenticated;
