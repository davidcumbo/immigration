-- get_poll_results independently rounded each option's percentage (round(..., 1)),
-- the same bug the client-side mapPollRow had (fixed alongside this in pollDraft.ts's
-- allocatePercentages): three options tied at 1/3 each round to 33.3/33.3/33.3, summing
-- to 99.9 instead of 100. Re-created here using the same largest-remainder method —
-- floor every share, then hand the leftover whole points (100 minus the sum of the
-- floors) to the options with the largest remainders — so the creator's results view
-- and the feed/story view are both guaranteed to sum to exactly 100.

create or replace function public.get_poll_results(p_poll_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_creator uuid;
  v_total integer;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select creator_id into v_creator from public.polls where id = p_poll_id;
  if v_creator is null then
    raise exception 'Poll not found' using errcode = 'P0002';
  end if;
  if v_creator <> v_uid and not (select public.is_admin()) then
    raise exception 'Only the poll creator can view results' using errcode = '42501';
  end if;

  select coalesce(sum(votes_count), 0) into v_total from public.poll_options where poll_id = p_poll_id;

  return (
    with shares as (
      select o.id, o.position, o.label, o.votes_count,
             case when v_total = 0 then 0 else floor(o.votes_count * 100.0 / v_total) end as floor_pct,
             case when v_total = 0 then 0
                  else (o.votes_count * 100.0 / v_total) - floor(o.votes_count * 100.0 / v_total) end as remainder
      from public.poll_options o where o.poll_id = p_poll_id
    ),
    allocated as (
      select *,
             row_number() over (order by remainder desc, id) as rn,
             (100 - coalesce(sum(floor_pct) over (), 0))::int as leftover
      from shares
    )
    select jsonb_build_object(
      'question', p.question,
      'allowMultiple', p.allow_multiple,
      'expiresAt', p.expires_at,
      'deleteAt', p.delete_at,
      'closed', now() > p.expires_at,
      'totalVotes', v_total,
      'options', (
        select jsonb_agg(jsonb_build_object(
          'id', a.id, 'position', a.position, 'label', a.label,
          'votesCount', a.votes_count,
          'percentage', case when v_total = 0 then 0
                         else (a.floor_pct + case when a.rn <= a.leftover then 1 else 0 end)::int end,
          'voters', (
            select coalesce(jsonb_agg(jsonb_build_object(
                     'id', pr.id, 'fullName', pr.full_name, 'avatarUrl', pr.avatar_url,
                     'votedAt', v.created_at
                   ) order by v.created_at desc), '[]'::jsonb)
            from public.poll_votes v
            join public.profiles pr on pr.id = v.voter_id
            where v.option_id = a.id
          )
        ) order by a.position)
        from allocated a
      )
    )
    from public.polls p where p.id = p_poll_id
  );
end;
$function$;

revoke all on function public.get_poll_results(uuid) from public, anon;
grant execute on function public.get_poll_results(uuid) to authenticated;

notify pgrst, 'reload schema';
