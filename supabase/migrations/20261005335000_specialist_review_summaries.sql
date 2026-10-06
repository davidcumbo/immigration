-- =====================================================================================
-- specialist_review_summaries — the rating and review count of the specialists listed
--
-- /specialists used to download EVERY review on the platform (business_id, rating) on every
-- visit and average them in the browser, so its cost grew with the whole platform's reviews
-- at flat traffic — and a specialist with no reviews was shown an invented 4.8. This returns
-- one row per listed specialist that HAS reviews: the average, rounded to one decimal, and the
-- count. A specialist without reviews has no row, and the page shows no rating.
--
-- SECURITY INVOKER: reviews are read under the caller's own RLS (reviews_public_select), as
-- the table read it replaces was. STABLE. Bounded to 500 ids per call; served by
-- idx_reviews_business_id.
--
-- Additive: the page falls back to reading the listed specialists' reviews until it exists.
-- =====================================================================================

create or replace function public.specialist_review_summaries(p_business_ids uuid[])
returns table (business_id uuid, rating numeric, reviews integer)
language sql
stable
security invoker
set search_path = pg_catalog, public
as $function$
  select r.business_id,
         round(avg(r.rating)::numeric, 1) as rating,
         count(*)::integer as reviews
    from public.reviews r
   where r.business_id = any ((coalesce(p_business_ids, '{}'::uuid[]))[1:500])
   group by r.business_id;
$function$;

comment on function public.specialist_review_summaries(uuid[]) is
  'Average rating (1 decimal) and review count for the given specialists (business_profiles ids) that have reviews; see src/lib/specialistsDirectory.ts.';

-- Postgres grants EXECUTE on every new function to PUBLIC, and anon reaches it through that —
-- so both are named explicitly. Signed-in accounts only, like the directory itself.
revoke all on function public.specialist_review_summaries(uuid[]) from public, anon;
grant execute on function public.specialist_review_summaries(uuid[]) to authenticated;
