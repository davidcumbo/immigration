#!/usr/bin/env node
/**
 * The profile's places as recommendation signals, against the LIVE database — and changing
 * nothing: every case runs inside begin/rollback, impersonating real members the way PostgREST
 * does (migrations 20261009240000, 20261009242000, 20261009245000, 20261009250000).
 *
 *   node supabase/tests/rec_profile_signals.mjs
 *
 * What it holds the engine to (owner, 2026-10-09: the profile's fields as "sistema secundário de
 * recomendação de grupos e usuários, mesmo conteúdos"; "Ponha também país de Destino"; groups
 * linked to ISO origin and destination "de forma perfeita"; "NADA PODE PESAR NA PLATAFORMA"):
 *   PEOPLE  — one candidate is put through every configuration of places, and its score must move
 *             by EXACTLY the live knob of each signal (same origin, same city, diaspora, same
 *             destination, lives in the destination), with the matching reason code.
 *   GROUPS  — for an Angolan living in Portugal and going to Canada, "Angolanos em Canadá" and
 *             "Angolanos em Portugal" lead the rail as diaspora, a group of another nationality in
 *             Canada is in_destination, another Angolan group is same_origin.
 *   CONTENT — the destination is a floor (shared.profile_destination) on the viewer's interest in
 *             that country.
 *   PRIVACY — the places never reach the client view of the profile (rec_my_profile); the
 *             destination's name cannot be written by a member; it is on all read paths.
 *   ORDER   — both rails are a total order: the same request returns the same JSON.
 *
 * Gender is never a signal, and nothing here reads journey_profiles (a private dossier).
 *
 * Credentials: SUPABASE_ACCESS_TOKEN from the environment, or the repo's gitignored .mcp.json.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || 'aqntoiismiwfjnknjhyk';

function accessToken() {
  if (process.env.SUPABASE_ACCESS_TOKEN) return process.env.SUPABASE_ACCESS_TOKEN;
  try {
    return JSON.parse(readFileSync(`${REPO}/.mcp.json`, 'utf8')).mcpServers.supabase.env.SUPABASE_ACCESS_TOKEN;
  } catch {
    console.error('No SUPABASE_ACCESS_TOKEN in the environment and no .mcp.json to read it from.');
    process.exit(2);
  }
}
const token = accessToken();

async function query(sql) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: sql }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 3000)}`);
  return JSON.parse(text);
}

// ── Actors: a viewer A and a candidate B with nothing between them that outranks geography ────
const [actors] = await query(`
with a as (
  select p.id from public.profiles p
   where not exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role = 'admin')
     and coalesce(p.status, 'active') = 'active' and not coalesce(p.is_banned, false)
     and (p.deactivated_until is null or p.deactivated_until < now())
   order by p.id limit 1
)
select (select id from a) as a,
  (select p.id from public.profiles p, a
    where p.id <> a.id and coalesce(p.status, 'active') = 'active' and not coalesce(p.is_banned, false)
      and (p.deactivated_until is null or p.deactivated_until < now())
      and not exists (select 1 from public.user_follows f where f.follower_id = a.id and f.followed_id = p.id)
      and not public.users_are_blocked(a.id, p.id)
      and not (p.id = any (public.rec_excluded_user_ids(a.id)))
      and not exists (select 1 from public.group_members m1 join public.group_members m2 on m2.group_id = m1.group_id
                       where m1.user_id = a.id and m2.user_id = p.id)
      and not exists (select 1 from public.user_follows f1 join public.user_follows f2 on f2.followed_id = p.id
                       and f2.follower_id = f1.followed_id where f1.follower_id = a.id)
      and not exists (select 1 from public.recommendation_exposures x where x.user_id = a.id and x.entity_id = p.id)
      and not exists (select 1 from public.user_negative_feedback n where n.user_id = a.id and n.key = p.id::text)
    order by p.id limit 1) as b;`);
if (!actors?.a || !actors?.b) {
  console.error('Need a non-admin viewer and an unrelated candidate to run these tests.');
  process.exit(2);
}
const A = actors.a;
const B = actors.b;
const actAs = (uid) => `select set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', true);`;
const asNobody = `select set_config('request.jwt.claims', '', true);`;

// B through each configuration; nothing else about B changes, so score differences are exactly
// the geography terms. A: an Angolan in Lisbon (2267057), going to Canada.
const CONFIGS = [
  ['origin_only', `origin_country_code = 'AO', country_code = 'JP', current_city_id = null, destination_country_code = null`, 'same_origin'],
  ['city_only', `origin_country_code = 'JP', country_code = 'PT', current_city_id = 2267057, destination_country_code = null`, 'same_city'],
  ['diaspora_here', `origin_country_code = 'AO', country_code = 'PT', current_city_id = 2267057, destination_country_code = null`, 'diaspora_here'],
  ['same_destination', `origin_country_code = 'JP', country_code = 'JP', current_city_id = null, destination_country_code = 'CA'`, 'same_destination'],
  ['diaspora_there', `origin_country_code = 'AO', country_code = 'CA', current_city_id = null, destination_country_code = null`, 'diaspora_there'],
  ['in_destination', `origin_country_code = 'JP', country_code = 'CA', current_city_id = null, destination_country_code = null`, 'in_destination'],
];

const sql = `begin;
update public.recommendation_settings
   set recommendations_enabled = true, learning_enabled = true, rollout_percent = 100
 where id;
update public.user_content_preferences set personalized_recommendations = true where user_id = '${A}';
create temp table results(check_name text, outcome text, detail text) on commit drop;
grant all on results to authenticated;
create temp table b_scores(config text, score numeric, reason text) on commit drop;

-- ── the destination on the profile ──
update public.profiles set destination_country_code = 'CA' where id = '${A}';
insert into results select 'destination code writes the reference name',
  case when (select destination_country from public.profiles where id = '${A}')
            = (select c.name from public.countries c join public.path_country_codes pc on pc.country_id = c.id where pc.iso2 = 'CA')
       then 'PASS' else 'FAIL' end, (select destination_country from public.profiles where id = '${A}');
do $t$ begin
  begin
    update public.profiles set destination_country_code = 'ZZ' where id = '${A}';
    insert into results values ('an unknown destination code is refused', 'FAIL', 'accepted');
  exception when check_violation then
    insert into results values ('an unknown destination code is refused', 'PASS', null);
  end;
end $t$;
${actAs(A)}
set local role authenticated;
update public.profiles set destination_country = 'Japão' where id = '${A}';
insert into results select 'a member writing the destination name cannot change it',
  case when (select destination_country_code = 'CA' and destination_country is distinct from 'Japão' from public.profiles where id = '${A}')
       then 'PASS' else 'FAIL' end, null;
insert into results select 'profiles_private carries the destination and the codes (as the member)',
  case when (select destination_country_code = 'CA' and destination_country is not null from public.profiles_private where id = '${A}')
       then 'PASS' else 'FAIL' end, null;
insert into results select 'get_cached_profile_view (SECURITY INVOKER) returns destination_country',
  case when public.get_cached_profile_view('${A}')->'profile'->>'destination_country' is not null then 'PASS' else 'FAIL' end, null;
reset role;
${actAs(B)}
insert into results select 'get_profile_by_id returns destination_country',
  case when public.get_profile_by_id('${A}')->>'destination_country' is not null then 'PASS' else 'FAIL' end, null;
${asNobody}

-- ── the viewer ──
update public.profiles set origin_country_code = 'AO', country_code = 'PT', current_city_id = 2267057, destination_country_code = 'CA' where id = '${A}';
insert into results select 'the destination is a floor on the viewer''s interest in that country',
  case when coalesce((public.rec_viewer_profile('${A}')->'country'->>(select country_id::text from public.path_country_codes where iso2 = 'CA'))::numeric, 0)
            >= coalesce((select (weights->'shared'->>'profile_destination')::numeric from public.recommendation_settings), 0.8)
       then 'PASS' else 'FAIL' end, (public.rec_viewer_profile('${A}')->'country')::text;
${actAs(A)}
insert into results select 'rec_my_profile (the client''s view) does not expose the places',
  case when public.rec_my_profile()::text !~ '(viewerOriginCode|viewerCityId|viewerDestination|viewerCountryCode)' then 'PASS' else 'FAIL' end, null;
${asNobody}

-- ── people: B through every configuration ──
${CONFIGS.map(([name, set]) => `
update public.profiles set ${set} where id = '${B}';
${actAs(A)}
insert into b_scores select '${name}', (i->>'score')::numeric, i->>'reason'
  from jsonb_array_elements(public.rec_surface_people(50, 0)->'items') i where i->>'id' = '${B}';
insert into b_scores select '${name}', null, 'ABSENT' where not exists (select 1 from b_scores where config = '${name}');
${asNobody}`).join('\n')}

-- ── groups ──
${actAs(A)}
create temp table groups_out on commit drop as
  select g.name, i->>'reason' as reason, (i->>'score')::numeric as score, n as pos
    from jsonb_array_elements(public.rec_surface_communities(50, 0)->'items') with ordinality as x(i, n)
    join public.community_groups g on g.id = (i->>'id')::uuid;
insert into results select 'groups rail is a total order (same request, same JSON)',
  case when public.rec_surface_communities(50, 0) = public.rec_surface_communities(50, 0) then 'PASS' else 'FAIL' end, null;
insert into results select 'people rail is a total order (same request, same JSON)',
  case when public.rec_surface_people(50, 0) = public.rec_surface_people(50, 0) then 'PASS' else 'FAIL' end, null;
${asNobody}

select 'result' as kind, check_name as a, outcome as b, coalesce(detail, '') as c, null::numeric as d from results
union all select 'b', config, reason, '', score from b_scores
union all select 'group', name, reason, pos::text, score from groups_out
 where name in ('Angolanos em Portugal', 'Angolanos em Canadá', 'Angolanos em Brasil', 'Brasileiros em Canadá')
union all select 'aff', 'country', (public.rec_viewer_profile('${A}')->'country')::text,
  (select string_agg(iso2 || '=' || country_id, ' ') from public.path_country_codes where iso2 in ('CA', 'PT', 'JP')), null
union all select 'knobs', 'people', (select (weights->'people')::text from public.recommendation_settings), '', null;
rollback;`;

const rows = await query(sql);
let failures = 0;
const report = (ok, name, detail = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  [${detail}]` : ''}`);
};
for (const r of rows.filter((x) => x.kind === 'result')) report(r.b === 'PASS', r.a, r.c.slice(0, 120));

// People: the reason codes, and the score arithmetic with the LIVE knobs.
const knobs = JSON.parse(rows.find((r) => r.kind === 'knobs').b);
const k = (name, fallback) => Number(knobs[name] ?? fallback);
const W = { origin: k('w_same_origin', 1.5), city: k('w_same_city', 2.0), diaspora: k('w_diaspora', 2.0), dest: k('w_shared_destination', 2.5), countryTerm: k('w_same_destination', 2.5) };
const aff = rows.find((r) => r.kind === 'aff');
const affinity = JSON.parse(aff.b);
const ids = Object.fromEntries(aff.c.split(' ').map((pair) => pair.split('=')));
const af = (iso) => Number(affinity[ids[iso]] ?? 0);
const score = Object.fromEntries(rows.filter((r) => r.kind === 'b').map((r) => [r.a, { score: r.d == null ? null : Number(r.d), reason: r.b }]));
for (const [name, , reason] of CONFIGS) report(score[name]?.reason === reason, `people: ${name} → ${reason}`, `got ${score[name]?.reason}`);
const base = score.origin_only.score - W.origin;
const expected = {
  city_only: base + W.city + W.countryTerm * (af('PT') - af('JP')),
  diaspora_here: base + W.origin + W.city + W.diaspora + W.countryTerm * (af('PT') - af('JP')),
  same_destination: base + W.dest,
  diaspora_there: base + W.origin + W.diaspora + W.countryTerm * (af('CA') - af('JP')),
  in_destination: base + W.countryTerm * (af('CA') - af('JP')),
};
for (const [name, value] of Object.entries(expected)) {
  const got = score[name]?.score;
  report(got != null && Math.abs(got - value) < 0.002, `people: ${name} scores exactly its knobs`, `expected ${value.toFixed(4)}, got ${got}`);
}

// Groups.
const groups = Object.fromEntries(rows.filter((r) => r.kind === 'group').map((r) => [r.a, { reason: r.b, pos: Number(r.c), score: Number(r.d) }]));
report(groups['Angolanos em Canadá']?.reason === 'diaspora_there', 'groups: Angolanos em Canadá is diaspora_there', JSON.stringify(groups['Angolanos em Canadá']));
report(groups['Angolanos em Portugal']?.reason === 'diaspora_here', 'groups: Angolanos em Portugal is diaspora_here', JSON.stringify(groups['Angolanos em Portugal']));
report(groups['Brasileiros em Canadá']?.reason === 'in_destination', 'groups: Brasileiros em Canadá is in_destination', JSON.stringify(groups['Brasileiros em Canadá']));
report(groups['Angolanos em Brasil']?.reason === 'same_origin', 'groups: Angolanos em Brasil is same_origin', JSON.stringify(groups['Angolanos em Brasil']));
report(groups['Angolanos em Canadá']?.pos <= 2 && groups['Angolanos em Portugal']?.pos <= 2, 'groups: the two diaspora groups lead the rail');

console.log(failures === 0 ? '\nALL PROFILE SIGNAL TESTS PASSED (nothing was written: rolled back)' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
