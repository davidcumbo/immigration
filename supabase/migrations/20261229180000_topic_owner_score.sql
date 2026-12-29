-- A topic owner whose topic freezes after reports loses the right to create topics.
-- Never edit 20261222170000 or 20261222180000.

create or replace function public.enforce_l0_topic()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := coalesce(auth.uid(), new.created_by);
begin
  if public.trust_level_of(v_uid) <= 0 then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"New accounts cannot create topics.","hint":"trust_l0_topic"}',
      detail  = '{"status":403,"headers":{}}';
  end if;
  if v_uid is not null and public.trust_feature_restricted('topic', v_uid) then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"This account cannot create topics.","hint":"trust_topic_owner"}',
      detail  = '{"status":403,"headers":{}}';
  end if;
  return new;
end;
$$;

create or replace function public.freeze_topic_after_reports()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_topic uuid;
  v_owner uuid;
  v_reporters integer;
  v_frozen boolean := false;
begin
  if new.message_id is null then
    return new;
  end if;
  select m.topic_id into v_topic from public.messages m where m.id = new.message_id;
  if v_topic is null then
    return new;
  end if;

  select count(distinct r.reporter_id)::integer into v_reporters
    from public.reports r
    join public.messages m on m.id = r.message_id
   where m.topic_id = v_topic
     and r.reporter_id is not null;

  if v_reporters >= 3 then
    update public.group_topics
       set frozen_at = coalesce(frozen_at, now())
     where id = v_topic
       and frozen_at is null
     returning true into v_frozen;

    select t.created_by into v_owner from public.group_topics t where t.id = v_topic;
    if v_owner is not null and public.topic_is_frozen(v_topic) then
      insert into public.restrictions (user_id, feature, until, reason)
      values (v_owner, 'topic', now() + interval '100 years', 'A topic this account owned was frozen after reports.')
      on conflict (user_id, feature) do update
        set until = excluded.until,
            reason = excluded.reason;
    end if;
  end if;
  return new;
end;
$$;
