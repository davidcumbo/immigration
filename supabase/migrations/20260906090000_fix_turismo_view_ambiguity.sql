-- Story views were never recorded. Not one, ever.
--
-- THE BUG
-- `increment_turismo_views` takes a parameter named `post_id`, and inserts into
-- `turismo_post_views`, which has a COLUMN named `post_id`. The insert ends with:
--
--     ON CONFLICT (post_id, viewer_id) DO UPDATE SET viewed_at = now()
--
-- plpgsql substitutes variables inside that conflict-inference list, so `post_id` could mean
-- either the parameter or the column, and Postgres refuses to guess:
--
--     ERROR 42702: column reference "post_id" is ambiguous
--
-- The function raises every time it reaches the INSERT — which is every time a viewer who
-- is NOT the author opens a story. PostgREST turned that into a 400, and the client's
-- fire-and-forget `.then(undefined, () => {})` swallowed it silently. The author's own view
-- returns before the INSERT (own views are deliberately not counted), so those calls
-- answered 204 and also wrote nothing. Between the two, `turismo_post_views` stayed empty,
-- `views_count` never moved, and the owner's "who viewed this" sheet had nothing to list.
--
-- Confirmed by reproducing it against the live function as a non-author, and visible in the
-- production edge logs as 400s on increment_turismo_views interleaved with 204s.
--
-- THE FIX, AND WHY NOT THE OBVIOUS ONE
-- The obvious fix is to rename the parameter to `p_post_id`, matching the convention every
-- other function here uses. That would change the RPC's argument name, and PostgREST matches
-- arguments BY NAME — so every browser still running a cached bundle that sends `post_id`
-- would get a 404 instead of a working call. The parameter name is part of the deployed API,
-- so it stays, and the ambiguity is removed instead:
--
--   * `#variable_conflict use_column` makes a bare name resolve to the column, which is what
--     the ON CONFLICT inference needs.
--   * every reference to the PARAMETER goes through a local `v_post_id`, so nothing depends
--     on that directive being read correctly by a future editor.
--
-- Belt and braces on purpose: this failed silently for the entire life of the feature, and a
-- fix that only works while someone remembers a compiler directive is not good enough.

create or replace function public.increment_turismo_views(post_id uuid)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
#variable_conflict use_column
declare
  -- Read the parameter ONCE, explicitly qualified, then never touch it again. Every
  -- statement below uses v_post_id, which cannot collide with any column name.
  v_post_id   uuid := increment_turismo_views.post_id;
  v_viewer_id uuid := auth.uid();
  v_owner_id  uuid;
begin
  if v_post_id is null then
    return;
  end if;

  select tp.user_id into v_owner_id
  from public.turismo_posts tp
  where tp.id = v_post_id;

  if not found then
    return;
  end if;

  -- An author viewing their own story is not a view. Same rule every story product uses,
  -- and the reason a lone tester always sees zero.
  if v_viewer_id is not null and v_viewer_id is distinct from v_owner_id then
    insert into public.turismo_post_views (post_id, viewer_id)
    values (v_post_id, v_viewer_id)
    on conflict (post_id, viewer_id)
    do update set viewed_at = now();
  end if;

  -- Recounted rather than incremented, so the stored number can never drift from the rows
  -- that back it — including on the repeat views the ON CONFLICT above absorbs.
  update public.turismo_posts tp
  set views_count = (
    select count(*)::integer
    from public.turismo_post_views v
    where v.post_id = v_post_id
  )
  where tp.id = v_post_id;
end;
$$;

revoke all on function public.increment_turismo_views(uuid) from public;
revoke all on function public.increment_turismo_views(uuid) from anon;
grant execute on function public.increment_turismo_views(uuid) to authenticated;
