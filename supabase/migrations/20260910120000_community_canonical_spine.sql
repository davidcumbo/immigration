-- Canonical community spine.
--
-- A HIMMIH Community is a COUNTRY (Portugal is one Community, Angola another).
-- Cities are not communities: they are local/presential chapters inside one.
-- The existing Groups (community_groups) live inside the country-level
-- Community; their membership stays exactly where it is and is NOT copied here.
--
-- Everything that already exists keeps addressing scope as (country_id, city_key)
-- -- community_can(), community_contributions, community_role_assignments,
-- community_member_status. This migration adds the canonical ids ON TOP of that
-- model without changing it, so no existing row, policy or RPC has to move.

create table if not exists public.communities (
  id uuid primary key default gen_random_uuid(),
  country_id uuid not null unique references public.countries(id) on delete restrict,
  status text not null default 'active' check (status in ('active', 'inactive')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.communities is
  'One canonical HIMMIH Community per country. Display name/flag come from countries; never duplicated here.';

create table if not exists public.community_local_chapters (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities(id) on delete restrict,
  city text not null,
  city_key text generated always as (public.community_city_key(city)) stored,
  status text not null default 'active' check (status in ('active', 'inactive', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint community_local_chapters_city_not_blank check (btrim(city) <> '')
);

comment on table public.community_local_chapters is
  'A physical/presential chapter of a Community, identified by city. Membership of a chapter is NOT the membership of the country Community''s Groups.';

-- city_key is generated, so uniqueness is on the normalized form: "Lisboa",
-- "lisboa" and "LISBOA " can never become two chapters of the same community.
create unique index if not exists uq_community_chapter_city
  on public.community_local_chapters (community_id, city_key);

-- Lets dependent rows carry (chapter_id, community_id) and have Postgres itself
-- refuse a chapter belonging to a different community -- an object-level
-- authorization guarantee that no application code can forget.
create unique index if not exists uq_community_chapter_identity
  on public.community_local_chapters (id, community_id);

create index if not exists idx_community_chapter_community
  on public.community_local_chapters (community_id, status);

-- Groups belong inside the country-level Community. This is a pointer only:
-- group rows, their members and their counts are untouched.
alter table public.community_groups
  add column if not exists community_id uuid references public.communities(id) on delete set null;

create index if not exists idx_community_groups_community
  on public.community_groups (community_id);

-- ---------------------------------------------------------------------------
-- Backfill
-- ---------------------------------------------------------------------------

-- One Community per country, so any country referenced anywhere already resolves.
insert into public.communities (country_id)
select c.id from public.countries c
on conflict (country_id) do nothing;

-- Chapters are seeded from the cities the platform is already using: leadership
-- assignments, events, the contribution ledger and the role ledger. Only real
-- cities become chapters -- a null city is the country-level scope, not a chapter.
with seeds as (
  select leadership_country_id as country_id, leadership_city as city
    from public.profiles
   where leadership_country_id is not null and public.community_city_key(leadership_city) is not null
  union
  select country_id, city from public.events
   where country_id is not null and public.community_city_key(city) is not null
  union
  select country_id, city from public.community_contributions
   where public.community_city_key(city) is not null
  union
  select country_id, city from public.community_role_assignments
   where country_id is not null and public.community_city_key(city) is not null
),
-- Collapse case/accent variants to one row per (community, normalized city),
-- keeping an arbitrary but stable display spelling.
deduped as (
  select distinct on (s.country_id, public.community_city_key(s.city))
         s.country_id, s.city
    from seeds s
   order by s.country_id, public.community_city_key(s.city), s.city
)
insert into public.community_local_chapters (community_id, city)
select cm.id, d.city
  from deduped d
  join public.communities cm on cm.country_id = d.country_id
on conflict do nothing;

-- Link existing Groups to their country Community by DESTINATION, not by
-- group.country_code -- that column is the group's own nationality/flag (e.g.
-- 'br' on "Brasileiros em Portugal"), never the country the group operates in.
-- The destination is the platform's existing convention: every seeded group
-- name ends with a destination-country phrase (src/lib/communityGeo.ts,
-- matchDestinationCountry()). This CTE reproduces that exact suffix-matching
-- table in SQL so a group lands in the same Community the frontend already
-- aggregates it under -- e.g. "Brasileiros em Portugal" -> the Portugal
-- Community, matching the user-specified example precisely.
with destination_matchers(seq, matcher, db_name) as (
  values
    (1, 'portugal', 'Portugal'),
    (2, 'franca', 'França'), (2, 'france', 'França'), (2, 'francia', 'França'),
    (3, 'alemanha', 'Alemanha'), (3, 'allemagne', 'Alemanha'), (3, 'alemania', 'Alemanha'),
    (4, 'belgica', 'Bélgica'), (4, 'belgique', 'Bélgica'),
    (5, 'suica', 'Suíça'), (5, 'suisse', 'Suíça'), (5, 'suiza', 'Suíça'),
    (6, 'brasil', 'Brasil'), (6, 'brazil', 'Brasil'),
    (7, 'canada', 'Canadá'),
    (8, 'luxemburgo', 'Luxemburgo'),
    (9, 'reino unido', 'Reino Unido'), (9, 'royaume-uni', 'Reino Unido'), (9, 'uk', 'Reino Unido'),
    (10, 'eua', 'Estados Unidos'), (10, 'usa', 'Estados Unidos'), (10, 'estados unidos', 'Estados Unidos'),
    (11, 'espanha', 'Espanha'), (11, 'espagne', 'Espanha'), (11, 'espana', 'Espanha'),
    (12, 'italia', 'Itália'), (12, 'italie', 'Itália'),
    (13, 'japao', 'Japão'), (13, 'japon', 'Japão'),
    (14, 'polonia', 'Polónia'),
    (15, 'namibia', 'Namíbia'),
    (16, 'turquia', 'Turquia'),
    (17, 'argentina', 'Argentina'),
    (18, 'australia', 'Austrália'),
    (19, 'chile', 'Chile'),
    (20, 'china', 'China'),
    (21, 'dubai', 'Emirados Árabes Unidos'), (21, 'uae', 'Emirados Árabes Unidos'), (21, 'emirados arabes unidos', 'Emirados Árabes Unidos'),
    (22, 'holanda', 'Países Baixos (Holanda)'), (22, 'pays-bas', 'Países Baixos (Holanda)'), (22, 'paises baixos', 'Países Baixos (Holanda)'),
    (23, 'irlanda', 'Irlanda'),
    (24, 'africa do sul', 'África do Sul'), (24, 'afrique du sud', 'África do Sul'), (24, 'south africa', 'África do Sul'),
    (25, 'angola', 'Angola'),
    (26, 'congo-brazzaville', 'Congo-Brazzaville'),
    (27, 'senegal', 'Senegal'),
    (28, 'cote d''ivoire', 'Costa do Marfim'), (28, 'costa do marfim', 'Costa do Marfim'),
    (29, 'mexico', 'México'),
    (30, 'saudi arabia', 'Arábia Saudita'), (30, 'arabia saudita', 'Arábia Saudita'),
    (31, 'singapore', 'Singapura'), (31, 'singapura', 'Singapura'),
    (32, 'suecia', 'Suécia'), (32, 'sweden', 'Suécia'),
    (33, 'noruega', 'Noruega'), (33, 'norway', 'Noruega'),
    (34, 'dinamarca', 'Dinamarca'), (34, 'denmark', 'Dinamarca'),
    (35, 'austria', 'Áustria'),
    (36, 'finlandia', 'Finlândia'), (36, 'finland', 'Finlândia'),
    (37, 'grecia', 'Grécia'), (37, 'greece', 'Grécia'),
    (38, 'republica checa', 'República Checa'), (38, 'czech republic', 'República Checa'), (38, 'chequia', 'República Checa'),
    (39, 'israel', 'Israel'),
    (40, 'qatar', 'Qatar'), (40, 'catar', 'Qatar'),
    (41, 'kuwait', 'Kuwait'),
    (42, 'bahrein', 'Bahrein'), (42, 'bahrain', 'Bahrein'),
    (43, 'oma', 'Omã'), (43, 'oman', 'Omã'),
    (44, 'coreia do sul', 'Coreia do Sul'), (44, 'south korea', 'Coreia do Sul'),
    (45, 'nova zelandia', 'Nova Zelândia'), (45, 'new zealand', 'Nova Zelândia'),
    (46, 'india', 'Índia'),
    (47, 'malasia', 'Malásia'), (47, 'malaysia', 'Malásia'),
    (48, 'tailandia', 'Tailândia'), (48, 'thailand', 'Tailândia'),
    (49, 'indonesia', 'Indonésia'),
    (50, 'vietname', 'Vietname'), (50, 'vietnam', 'Vietname'),
    (51, 'filipinas', 'Filipinas'), (51, 'philippines', 'Filipinas'),
    (52, 'egito', 'Egito'), (52, 'egypt', 'Egito'),
    (53, 'marrocos', 'Marrocos'), (53, 'morocco', 'Marrocos'), (53, 'maroc', 'Marrocos'),
    (54, 'quenia', 'Quénia'), (54, 'kenya', 'Quénia'),
    (55, 'nigeria', 'Nigéria'),
    (56, 'gana', 'Gana'), (56, 'ghana', 'Gana'),
    (57, 'colombia', 'Colômbia'),
    (58, 'peru', 'Peru'),
    (59, 'panama', 'Panamá'),
    (60, 'republica dominicana', 'República Dominicana'), (60, 'dominican republic', 'República Dominicana'),
    (61, 'cabo verde', 'Cabo Verde'), (61, 'cape verde', 'Cabo Verde')
),
normalized_groups as (
  select id, public.community_city_key(name) as norm_name
    from public.community_groups
   where community_id is null
),
-- Reproduce Array.find() semantics: the first (lowest-seq) destination whose
-- matcher is a suffix of the normalized name wins, mirroring matchDestinationCountry().
matched as (
  select distinct on (g.id) g.id, dm.db_name
    from normalized_groups g
    join destination_matchers dm
      on right(g.norm_name, length(dm.matcher)) = dm.matcher
   order by g.id, dm.seq asc
)
update public.community_groups g
   set community_id = cm.id
  from matched mt
  join public.countries c on c.name = mt.db_name
  join public.communities cm on cm.country_id = c.id
 where g.id = mt.id and g.community_id is null;

-- ---------------------------------------------------------------------------
-- Resolution helpers
-- ---------------------------------------------------------------------------

-- Turns the legacy (country_id, city) addressing into canonical ids. Used by the
-- Community Help RPCs so a caller never supplies a community_id directly.
create or replace function public.community_id_for_country(p_country_id uuid)
returns uuid
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
  select id from public.communities where country_id = p_country_id;
$$;

create or replace function public.community_chapter_for_city(p_community_id uuid, p_city text)
returns uuid
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
  select id
    from public.community_local_chapters
   where community_id = p_community_id
     and city_key = public.community_city_key(p_city)
     and status = 'active';
$$;

-- The reverse direction: canonical ids -> the (country_id, city) pair that
-- community_can() and every existing scoped RPC already understand.
create or replace function public.community_scope_of(p_community_id uuid, p_chapter_id uuid)
returns table (country_id uuid, city text, city_key text)
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
  select cm.country_id, ch.city, ch.city_key
    from public.communities cm
    left join public.community_local_chapters ch
      on ch.id = p_chapter_id and ch.community_id = cm.id
   where cm.id = p_community_id;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
--
-- Supabase's ALTER DEFAULT PRIVILEGES grants ALL on new public tables to anon
-- and authenticated, so GRANT SELECT alone would restrict nothing. Writes are
-- revoked outright: these tables are only ever written by migrations or by
-- SECURITY DEFINER functions that authorize the caller first.
-- ---------------------------------------------------------------------------

revoke all on public.communities from anon, authenticated;
revoke all on public.community_local_chapters from anon, authenticated;

grant select on public.communities to authenticated;
grant select on public.community_local_chapters to authenticated;

alter table public.communities enable row level security;
alter table public.community_local_chapters enable row level security;

drop policy if exists communities_select on public.communities;
create policy communities_select on public.communities
  for select to authenticated
  using (true);

drop policy if exists community_local_chapters_select on public.community_local_chapters;
create policy community_local_chapters_select on public.community_local_chapters
  for select to authenticated
  using (true);

-- Reference data with no user-authored text beyond the city label, which still
-- goes through the platform-wide length/control-character guard.
drop trigger if exists enforce_platform_text_safety_trigger on public.community_local_chapters;
create trigger enforce_platform_text_safety_trigger
  before insert or update on public.community_local_chapters
  for each row execute function public.enforce_platform_text_safety('city', '120', 'status', '100');

revoke execute on function public.community_id_for_country(uuid) from anon;
revoke execute on function public.community_chapter_for_city(uuid, text) from anon;
revoke execute on function public.community_scope_of(uuid, uuid) from anon;
grant execute on function public.community_id_for_country(uuid) to authenticated;
grant execute on function public.community_chapter_for_city(uuid, text) to authenticated;
grant execute on function public.community_scope_of(uuid, uuid) to authenticated;
