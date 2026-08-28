-- Feed ads: the sponsored card that sits between posts in the home feed.
--
-- Served through /api/public/ads, which is edge-cached, so this has to be readable by a
-- caller with NO session — and `anon` holds zero table grants since the 2026-08-27
-- lockdown. A SECURITY DEFINER RPC with a fixed projection is the only way through, and
-- it is the same shape the other public surface RPCs use (migration 20260827130000).
--
-- The projection is deliberately narrower than the table: `status`, `expires_at`,
-- `duration_days`, `placement` and `target_group_id` are filter inputs, not payload, and
-- nothing here can widen what an anonymous caller receives.
--
-- Targeting is NOT applied here. The response is cached once at the edge for every
-- visitor, so it must be identical for all of them; continent/country filtering happens on
-- the client against the session profile, exactly as the profile cover carousel does.

create or replace function public.public_feed_ads()
returns table (
  id uuid,
  type text,
  title text,
  content text,
  image_url text,
  link_url text,
  code_ref text,
  cta_label text,
  target_continent text,
  target_country text,
  created_at timestamptz
)
language sql
security definer
stable
set search_path = public
as $$
  select a.id, a.type, a.title, a.content, a.image_url,
         a.link_url, a.code_ref, a.cta_label,
         a.target_continent, a.target_country, a.created_at
  from public.advertisements a
  where a.placement = 'feed'
    and a.status = 'active'
    and a.expires_at > now()
  order by a.created_at desc
  limit 20;
$$;

-- REVOKE from the PUBLIC pseudo-role first. A function is EXECUTable by PUBLIC by default,
-- so granting to `anon` without this leaves the grant looking explicit while the real
-- permission comes from PUBLIC — and a later REVOKE from anon would then silently not bite.
revoke all on function public.public_feed_ads() from public;
grant execute on function public.public_feed_ads() to anon, authenticated, service_role;
