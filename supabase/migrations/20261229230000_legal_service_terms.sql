-- A legal bookable service names what it includes and what the client must bring.
-- Never edit 20261017130000 or 20261222210000.

alter table public.services
  add column if not exists includes text[] not null default '{}',
  add column if not exists requirements text[] not null default '{}';

create or replace function public.service_text_list(p_value jsonb)
returns text[]
language plpgsql
immutable
set search_path = pg_catalog
as $$
declare
  v_item jsonb;
  v_text text;
  v_out text[] := '{}';
begin
  if jsonb_typeof(p_value) is distinct from 'array' or jsonb_array_length(p_value) > 20 then
    return null;
  end if;
  for v_item in select value from jsonb_array_elements(p_value)
  loop
    if jsonb_typeof(v_item) is distinct from 'string' then
      return null;
    end if;
    v_text := btrim(v_item #>> '{}');
    if v_text = '' or char_length(v_text) > 120 or v_text ~ '[[:cntrl:]]' then
      return null;
    end if;
    v_out := v_out || v_text;
  end loop;
  return v_out;
end;
$$;

revoke all on function public.service_text_list(jsonb) from public, anon, authenticated;

do $json$
begin
  if to_regprocedure('public.service_public_json(public.services,boolean,text)') is null then
    return;
  end if;
  execute $fn$
    create or replace function public.service_public_json(p_service public.services, p_video_open boolean, p_reason text)
    returns jsonb
    language sql
    immutable
    as $body$
      select pg_catalog.jsonb_build_object(
        'id', (p_service).id,
        'title', (p_service).title,
        'description', (p_service).description,
        'includes', to_jsonb(coalesce((p_service).includes, '{}'::text[])),
        'requirements', to_jsonb(coalesce((p_service).requirements, '{}'::text[])),
        'session_minutes', (p_service).session_minutes,
        'turnaround_value', (p_service).turnaround_value,
        'turnaround_unit', (p_service).turnaround_unit,
        'price', (p_service).price,
        'currency', (p_service).currency,
        'confirmation', (p_service).confirmation,
        'video_mode', case when p_video_open then (p_service).video_mode else 'off' end,
        'status', (p_service).status,
        'paused', (p_service).paused,
        'bookable', p_reason is null
                    and public.service_is_listed((p_service).status, (p_service).paused, (p_service).archived_at)
                    and ((p_service).video_mode <> 'only' or p_video_open))
    $body$
  $fn$;
end
$json$;

do $save$
declare
  v_def text;
  v_sig regprocedure := 'public.service_save(jsonb, uuid)'::regprocedure;
begin
  if v_sig is null then
    return;
  end if;
  v_def := pg_get_functiondef(v_sig);
  if position('''includes''' in v_def) > 0 then
    return;
  end if;
  -- The trust test shim keeps a stub service_save. Production's body carries these needles.
  if position($n$'currency', 'confirmation', 'video_mode', 'paused')$n$ in v_def) = 0
     or position($n$insert into public.services (business_id, title, description, session_minutes, turnaround_value, turnaround_unit,
                                 price, currency, confirmation, video_mode, paused)$n$ in v_def) = 0 then
    return;
  end if;
  if position($n$perform public.community_rate_limit('service.save', 30, 3600);$n$ in v_def) = 0 then
    raise exception 'service_save: legal-terms needle not found';
  end if;

  v_def := replace(
    v_def,
    $n$'currency', 'confirmation', 'video_mode', 'paused')$n$,
    $n$'currency', 'confirmation', 'video_mode', 'paused', 'includes', 'requirements')$n$
  );
  v_def := replace(
    v_def,
    $n$perform public.community_rate_limit('service.save', 30, 3600);$n$,
    $n$if p_payload ? 'includes' then
    v_service.includes := public.service_text_list(p_payload -> 'includes');
    if v_service.includes is null then
      perform public.booking_refuse(422, 'service_field_invalid', 'List what the service includes.', 'includes');
    end if;
  end if;
  if p_payload ? 'requirements' then
    v_service.requirements := public.service_text_list(p_payload -> 'requirements');
    if v_service.requirements is null then
      perform public.booking_refuse(422, 'service_field_invalid', 'List what the client must bring.', 'requirements');
    end if;
  end if;

  perform public.community_rate_limit('service.save', 30, 3600);$n$
  );
  v_def := replace(
    v_def,
    $n$insert into public.services (business_id, title, description, session_minutes, turnaround_value, turnaround_unit,
                                 price, currency, confirmation, video_mode, paused)
    values (v_service.business_id, v_service.title, v_service.description, v_service.session_minutes,
            v_service.turnaround_value, v_service.turnaround_unit, v_service.price, v_service.currency,
            v_service.confirmation, v_service.video_mode, v_service.paused)$n$,
    $n$insert into public.services (business_id, title, description, includes, requirements, session_minutes, turnaround_value, turnaround_unit,
                                 price, currency, confirmation, video_mode, paused)
    values (v_service.business_id, v_service.title, v_service.description,
            coalesce(v_service.includes, '{}'::text[]), coalesce(v_service.requirements, '{}'::text[]),
            v_service.session_minutes,
            v_service.turnaround_value, v_service.turnaround_unit, v_service.price, v_service.currency,
            v_service.confirmation, v_service.video_mode, v_service.paused)$n$
  );
  v_def := replace(
    v_def,
    $n$       set title = v_service.title, description = v_service.description,
           session_minutes = v_service.session_minutes, turnaround_value = v_service.turnaround_value,$n$,
    $n$       set title = v_service.title, description = v_service.description,
           includes = coalesce(v_service.includes, '{}'::text[]),
           requirements = coalesce(v_service.requirements, '{}'::text[]),
           session_minutes = v_service.session_minutes, turnaround_value = v_service.turnaround_value,$n$
  );
  execute v_def;
end
$save$;

create or replace function public.trust_legal_service_terms()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_legal boolean;
begin
  select exists (
    select 1
      from public.business_profiles b
     where b.id = new.business_id
       and (
         lower(coalesce(b.category, '')) = 'legal'
         or 'legal' = any (coalesce(b.categories, '{}'::text[]))
       )
  ) into v_legal;

  if v_legal then
    if new.price is null or new.price <= 0 then
      raise exception 'A legal service needs a price.' using errcode = '22023';
    end if;
    if new.session_minutes is null then
      raise exception 'A legal service needs a duration.' using errcode = '22023';
    end if;
    if new.includes is null or cardinality(new.includes) < 1 then
      raise exception 'A legal service needs what is included.' using errcode = '22023';
    end if;
    if new.requirements is null or cardinality(new.requirements) < 1 then
      raise exception 'A legal service needs what is excluded.' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.trust_legal_service_terms() from public, anon, authenticated;

drop trigger if exists trust_legal_service_terms on public.services;
create trigger trust_legal_service_terms
  before insert or update on public.services
  for each row execute function public.trust_legal_service_terms();
