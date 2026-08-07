-- Eventos (community in-person events): creation by admins/leaders/coordinators,
-- registration with a one-time QR code, check-in, and a "Vistos Comunitários"
-- counter on the participant's profile. No payments/wallet in this version.

alter table public.profiles add column if not exists community_visas integer not null default 0;

create table public.events (
  id uuid primary key default gen_random_uuid(),
  organizer_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (btrim(title) <> ''),
  category text not null check (category in (
    'networking','newcomer_integration','workshop','training','career','immigration_docs',
    'housing','family','community_coffee','community_dinner','cultural_party','culture_tradition',
    'sports','hiking','excursion','tourism','volunteering','music','conference','entrepreneurship',
    'women','men','kids_family','general_meetup','other'
  )),
  description text,
  country_id uuid not null references public.countries(id),
  city text not null check (btrim(city) <> ''),
  venue_name text,
  address text,
  event_date date not null,
  start_time time not null,
  end_time time,
  max_participants integer check (max_participants is null or max_participants > 0),
  participant_count integer not null default 0,
  created_at timestamptz not null default now()
);

create index idx_events_organizer_id on public.events (organizer_id);
create index idx_events_country_id on public.events (country_id);
create index idx_events_event_date on public.events (event_date);

create table public.event_participants (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'inscrito' check (status in ('inscrito','presente','cancelou','nao_compareceu')),
  qr_code text not null default encode(extensions.gen_random_bytes(16), 'hex'),
  registered_at timestamptz not null default now(),
  checkin_at timestamptz,
  checkin_by uuid references public.profiles(id) on delete set null,
  unique (event_id, user_id)
);

create index idx_event_participants_event_id on public.event_participants (event_id);
create index idx_event_participants_user_id on public.event_participants (user_id);
create index idx_event_participants_checkin_by on public.event_participants (checkin_by);

alter table public.events enable row level security;
alter table public.event_participants enable row level security;
revoke all on public.events from anon;
revoke all on public.event_participants from anon;

create policy events_select on public.events
  for select to authenticated
  using (true);

create policy events_insert on public.events
  for insert to authenticated
  with check (
    organizer_id = (select auth.uid())
    and (
      (select role from public.profiles where id = (select auth.uid())) = 'admin'
      or (select platform_role from public.profiles where id = (select auth.uid())) in ('leader','coordinator')
    )
  );

create policy event_participants_select on public.event_participants
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (select 1 from public.events e where e.id = event_id and e.organizer_id = (select auth.uid()))
    or (select public.is_admin())
    or exists (
      select 1 from public.events e
      join public.profiles p on p.id = (select auth.uid())
      where e.id = event_id
        and p.platform_role in ('leader','coordinator')
        and p.leadership_country_id = e.country_id
    )
  );

-- Keeps events.participant_count in sync without exposing the full guest list
-- via a broad SELECT policy just so listing cards can show a headcount.
create or replace function public.sync_event_participant_count()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    update public.events set participant_count = participant_count + 1 where id = new.event_id;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.status = 'cancelou' and old.status <> 'cancelou' then
      update public.events set participant_count = participant_count - 1 where id = new.event_id;
    elsif old.status = 'cancelou' and new.status <> 'cancelou' then
      update public.events set participant_count = participant_count + 1 where id = new.event_id;
    end if;
    return new;
  end if;

  return new;
end;
$$;

create trigger trg_event_participants_count
  after insert or update on public.event_participants
  for each row execute function public.sync_event_participant_count();

-- +1 Visto Comunitário on a successful check-in.
create or replace function public.increment_community_visa()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'presente' and old.status is distinct from 'presente' then
    update public.profiles set community_visas = community_visas + 1 where id = new.user_id;
  end if;
  return new;
end;
$$;

create trigger trg_event_checkin_visa
  after update on public.event_participants
  for each row execute function public.increment_community_visa();

-- Notify members currently located in the event's country. In-app only
-- (email_status='skip') — no email template exists for this notification kind.
create or replace function public.notify_new_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_country_name text;
begin
  select name into v_country_name from public.countries where id = new.country_id;

  insert into public.notifications (
    user_id, type, title, content, status, email_status, link_path, scheduled_for, is_read, dedupe_key
  )
  select
    p.id, 'event_published', 'Novo Evento em ' || coalesce(v_country_name, new.city),
    new.title || ' — ' || to_char(new.event_date, 'DD/MM/YYYY') || ' em ' || new.city,
    'pending', 'skip', '/eventos/' || new.id::text, now(), false,
    'event_published_' || new.id::text || '_' || p.id::text
  from public.profiles p
  where v_country_name is not null
    and p.country = v_country_name
    and p.id <> new.organizer_id
  on conflict (dedupe_key) do nothing;

  return new;
end;
$$;

create trigger trg_notify_new_event
  after insert on public.events
  for each row execute function public.notify_new_event();

-- Registration: locks the event row to check capacity atomically, allows
-- re-registering after a prior cancellation, returns the QR payload pieces.
create or replace function public.register_for_event(p_event_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_max integer;
  v_count integer;
  v_registration_id uuid;
  v_code text;
begin
  select max_participants, participant_count into v_max, v_count
  from public.events where id = p_event_id for update;

  if not found then
    raise exception 'Evento não encontrado' using errcode = 'P0002';
  end if;

  if exists (
    select 1 from public.event_participants
    where event_id = p_event_id and user_id = (select auth.uid()) and status <> 'cancelou'
  ) then
    raise exception 'Já está inscrito neste evento' using errcode = '23505';
  end if;

  if v_max is not null and v_count >= v_max then
    raise exception 'Este evento já atingiu o número máximo de participantes' using errcode = 'P0001';
  end if;

  insert into public.event_participants (event_id, user_id)
  values (p_event_id, (select auth.uid()))
  on conflict (event_id, user_id) do update set
    status = 'inscrito',
    qr_code = encode(extensions.gen_random_bytes(16), 'hex'),
    registered_at = now(),
    checkin_at = null,
    checkin_by = null
  returning id, qr_code into v_registration_id, v_code;

  return jsonb_build_object('registration_id', v_registration_id, 'code', v_code);
end;
$$;

-- Unified check-in: p_code present = QR scan (validated against the stored
-- secret), p_code null = manual check-in from the participant list. Same
-- permission scope both ways: admin, the event's organizer, or a
-- leader/coordinator whose leadership_country_id matches the event's country.
create or replace function public.checkin_participant(p_registration_id uuid, p_code text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.event_participants%rowtype;
  v_organizer_id uuid;
  v_country_id uuid;
  v_caller_role text;
  v_caller_platform_role text;
  v_caller_leadership_country uuid;
begin
  select ep.* into v_row from public.event_participants ep where ep.id = p_registration_id for update;
  if not found then
    raise exception 'Inscrição não encontrada' using errcode = 'P0002';
  end if;

  select organizer_id, country_id into v_organizer_id, v_country_id
  from public.events where id = v_row.event_id;

  select role, platform_role, leadership_country_id
  into v_caller_role, v_caller_platform_role, v_caller_leadership_country
  from public.profiles where id = (select auth.uid());

  if not (
    v_caller_role = 'admin'
    or (select auth.uid()) = v_organizer_id
    or (v_caller_platform_role in ('leader', 'coordinator') and v_caller_leadership_country = v_country_id)
  ) then
    raise exception 'Sem permissão para fazer check-in neste evento' using errcode = '42501';
  end if;

  if p_code is not null and p_code <> v_row.qr_code then
    raise exception 'Código QR inválido' using errcode = '22023';
  end if;

  if v_row.status = 'presente' then
    raise exception 'Este código já foi utilizado' using errcode = 'P0001';
  end if;

  if v_row.status = 'cancelou' then
    raise exception 'Esta inscrição foi cancelada' using errcode = 'P0001';
  end if;

  update public.event_participants
  set status = 'presente', checkin_at = now(), checkin_by = (select auth.uid())
  where id = p_registration_id;

  return jsonb_build_object('ok', true);
end;
$$;

-- Same permission scope as check-in; only reachable from 'inscrito'.
create or replace function public.mark_no_show(p_registration_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.event_participants%rowtype;
  v_organizer_id uuid;
  v_country_id uuid;
  v_caller_role text;
  v_caller_platform_role text;
  v_caller_leadership_country uuid;
begin
  select ep.* into v_row from public.event_participants ep where ep.id = p_registration_id for update;
  if not found then
    raise exception 'Inscrição não encontrada' using errcode = 'P0002';
  end if;

  select organizer_id, country_id into v_organizer_id, v_country_id
  from public.events where id = v_row.event_id;

  select role, platform_role, leadership_country_id
  into v_caller_role, v_caller_platform_role, v_caller_leadership_country
  from public.profiles where id = (select auth.uid());

  if not (
    v_caller_role = 'admin'
    or (select auth.uid()) = v_organizer_id
    or (v_caller_platform_role in ('leader', 'coordinator') and v_caller_leadership_country = v_country_id)
  ) then
    raise exception 'Sem permissão para gerir este evento' using errcode = '42501';
  end if;

  if v_row.status <> 'inscrito' then
    raise exception 'Só é possível marcar como não compareceu quem estava inscrito' using errcode = 'P0001';
  end if;

  update public.event_participants set status = 'nao_compareceu' where id = p_registration_id;

  return jsonb_build_object('ok', true);
end;
$$;

-- Self-service cancellation; only the registrant, only from 'inscrito'.
create or replace function public.cancel_my_registration(p_registration_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_updated integer;
begin
  update public.event_participants
  set status = 'cancelou'
  where id = p_registration_id and user_id = (select auth.uid()) and status = 'inscrito';

  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    raise exception 'Inscrição não encontrada ou já não pode ser cancelada' using errcode = 'P0002';
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.register_for_event(uuid) from public, anon;
revoke all on function public.checkin_participant(uuid, text) from public, anon;
revoke all on function public.mark_no_show(uuid) from public, anon;
revoke all on function public.cancel_my_registration(uuid) from public, anon;
grant execute on function public.register_for_event(uuid) to authenticated;
grant execute on function public.checkin_participant(uuid, text) to authenticated;
grant execute on function public.mark_no_show(uuid) to authenticated;
grant execute on function public.cancel_my_registration(uuid) to authenticated;
