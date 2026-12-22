-- L0: 5 comments a day, no links, no topic, no new service, no dating.
-- Missing trust row is L0. L1+ is unchanged.

create or replace function public.trust_text_has_link(p_text text)
returns boolean
language sql
immutable
as $$
  select coalesce(p_text, '') ~* '(https?://|www\.)';
$$;

revoke all on function public.trust_text_has_link(text) from public, anon;
grant execute on function public.trust_text_has_link(text) to authenticated, service_role;

create or replace function public.enforce_l0_comment()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := coalesce(auth.uid(), new.author_id);
  v_level integer;
  v_count integer;
begin
  if v_uid is null then
    return new;
  end if;
  v_level := public.trust_level_of(v_uid);
  if v_level > 0 then
    return new;
  end if;
  if public.trust_text_has_link(new.content) then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"New accounts cannot post links.","hint":"trust_l0_link"}',
      detail  = '{"status":403,"headers":{}}';
  end if;
  select count(*)::integer into v_count
    from public.comments c
   where c.author_id = v_uid
     and c.created_at >= date_trunc('day', now());
  if v_count >= 5 then
    raise sqlstate 'PGRST' using
      message = '{"code":"429","message":"New accounts can comment 5 times a day.","hint":"trust_l0_comment_cap"}',
      detail  = '{"status":429,"headers":{}}';
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_l0_comment on public.comments;
create trigger enforce_l0_comment
  before insert on public.comments
  for each row execute function public.enforce_l0_comment();

create or replace function public.enforce_l0_topic()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if public.trust_level_of(coalesce(auth.uid(), new.created_by)) <= 0 then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"New accounts cannot create topics.","hint":"trust_l0_topic"}',
      detail  = '{"status":403,"headers":{}}';
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_l0_topic on public.group_topics;
create trigger enforce_l0_topic
  before insert on public.group_topics
  for each row execute function public.enforce_l0_topic();

create or replace function public.enforce_l0_dating()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return new;
  end if;
  if public.trust_level_of(v_uid) <= 0 then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"New accounts cannot use dating.","hint":"trust_l0_dating"}',
      detail  = '{"status":403,"headers":{}}';
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_l0_dating_like on public.dating_likes;
create trigger enforce_l0_dating_like
  before insert on public.dating_likes
  for each row execute function public.enforce_l0_dating();

drop trigger if exists enforce_l0_dating_profile on public.dating_profiles;
create trigger enforce_l0_dating_profile
  before insert or update of participating on public.dating_profiles
  for each row execute function public.enforce_l0_dating();

-- New services: L0 cannot create. Later badge gate stays separate.
do $patch$
declare
  v_def text;
  v_sig regprocedure := 'public.service_save(jsonb, uuid)'::regprocedure;
  v_needle text := $n$
    if v_business is null then
      perform public.booking_refuse(404, 'business_required', 'Create your professional page first.');
    end if;
$n$;
  v_insert text := $i$
    if v_business is null then
      perform public.booking_refuse(404, 'business_required', 'Create your professional page first.');
    end if;
    if public.trust_level_of(v_uid) <= 0 then
      perform public.booking_refuse(403, 'trust_l0_service', 'New accounts cannot create a service.');
    end if;
$i$;
begin
  v_def := pg_get_functiondef(v_sig);
  if position('trust_l0_service' in v_def) > 0 then
    return;
  end if;
  if position(v_needle in v_def) = 0 then
    raise exception 'service_save: create-branch needle not found';
  end if;
  execute replace(v_def, v_needle, v_insert);
end
$patch$;
