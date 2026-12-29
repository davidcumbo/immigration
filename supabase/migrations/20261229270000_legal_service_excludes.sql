-- A legal bookable service names what it excludes.
-- Never edit 20261229230000.

alter table public.services
  add column if not exists excludes text[] not null default '{}';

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
        'excludes', to_jsonb(coalesce((p_service).excludes, '{}'::text[])),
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
  if position('''excludes''' in v_def) > 0 then
    return;
  end if;
  if position($n$'includes', 'requirements')$n$ in v_def) = 0 then
    return;
  end if;

  v_def := replace(
    v_def,
    $n$'includes', 'requirements')$n$,
    $n$'includes', 'requirements', 'excludes')$n$
  );
  v_def := replace(
    v_def,
    $n$  if p_payload ? 'requirements' then
    v_service.requirements := public.service_text_list(p_payload -> 'requirements');
    if v_service.requirements is null then
      perform public.booking_refuse(422, 'service_field_invalid', 'List what the client must bring.', 'requirements');
    end if;
  end if;$n$,
    $n$  if p_payload ? 'requirements' then
    v_service.requirements := public.service_text_list(p_payload -> 'requirements');
    if v_service.requirements is null then
      perform public.booking_refuse(422, 'service_field_invalid', 'List what the client must bring.', 'requirements');
    end if;
  end if;
  if p_payload ? 'excludes' then
    v_service.excludes := public.service_text_list(p_payload -> 'excludes');
    if v_service.excludes is null then
      perform public.booking_refuse(422, 'service_field_invalid', 'List what the service excludes.', 'excludes');
    end if;
  end if;$n$
  );
  v_def := replace(
    v_def,
    $n$insert into public.services (business_id, title, description, includes, requirements, session_minutes, turnaround_value, turnaround_unit,
                                 price, currency, confirmation, video_mode, paused)
    values (v_service.business_id, v_service.title, v_service.description,
            coalesce(v_service.includes, '{}'::text[]), coalesce(v_service.requirements, '{}'::text[]),
            v_service.session_minutes,$n$,
    $n$insert into public.services (business_id, title, description, includes, requirements, excludes, session_minutes, turnaround_value, turnaround_unit,
                                 price, currency, confirmation, video_mode, paused)
    values (v_service.business_id, v_service.title, v_service.description,
            coalesce(v_service.includes, '{}'::text[]), coalesce(v_service.requirements, '{}'::text[]),
            coalesce(v_service.excludes, '{}'::text[]),
            v_service.session_minutes,$n$
  );
  v_def := replace(
    v_def,
    $n$           requirements = coalesce(v_service.requirements, '{}'::text[]),$n$,
    $n$           requirements = coalesce(v_service.requirements, '{}'::text[]),
           excludes = coalesce(v_service.excludes, '{}'::text[]),$n$
  );
  if position('''excludes''' in v_def) = 0 then
    raise exception 'service_save: excludes needle not found';
  end if;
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
      raise exception 'A legal service needs what the client must bring.' using errcode = '22023';
    end if;
    if new.excludes is null or cardinality(new.excludes) < 1 then
      raise exception 'A legal service needs what is excluded.' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.trust_legal_service_terms() from public, anon, authenticated;
