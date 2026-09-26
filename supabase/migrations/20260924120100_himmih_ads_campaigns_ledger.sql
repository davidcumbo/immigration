-- HIMMIH Ads — campaigns, creatives, moderation, prepaid ledger, payments.
--
--   ad_accounts ──< ad_campaigns ──< ad_sets ──< ad_units >── ad_creatives >── ad_media_assets
--        │               │
--        │               └── ad_campaign_budgets (reserved / spent per campaign)
--        └── ad_ledger_accounts ──< ad_ledger_entries (append-only, integer cents)
--
-- MONEY RULES
--   * Every amount is BIGINT minor units (cents). No numeric, no float.
--   * ad_ledger_entries is append-only (trigger). A mistake is corrected by a compensating
--     entry, never by an edit.
--   * Balances (ad_ledger_accounts, ad_campaign_budgets) are projections maintained ONLY by
--     ads_ledger_post(), under row locks taken in a fixed order (ledger account, then campaign
--     budget), in the same transaction as the entry. ads_ledger_reconcile() proves they equal
--     the sum of the entries.
--   * Every posting carries an idempotency key with a UNIQUE constraint. Replaying a webhook,
--     a double-clicked submit or a retried event returns the original entry, never a second one.
--   * Prices, balances, reservations and totals are computed here. The client sends intent
--     (a budget it wants, a deposit amount it wants to pay); it never sends a cost or a balance.
--
-- MODERATION RULES
--   DRAFT -> (submit) -> PENDING_PAYMENT (not enough balance) | PENDING_REVIEW (funds reserved)
--   PENDING_REVIEW -> (staff) -> APPROVED | ACTIVE | LIMITED | REJECTED (reserve released)
--   APPROVED -> ACTIVE at start_at;  ACTIVE <-> PAUSED;  -> COMPLETED at end_at (reserve released)
--   Paying never approves anything: the only way out of PENDING_REVIEW is a staff decision.

-- ---------------------------------------------------------------------------
-- 1. Policy screening and destination validation
-- ---------------------------------------------------------------------------

-- Staff-managed destination denylist (phishing, malware, known scam domains).
create table if not exists public.ad_blocked_domains (
  domain text primary key check (domain ~ '^[a-z0-9.-]{3,253}$'),
  reason text not null check (char_length(reason) between 3 and 500),
  added_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.ad_blocked_domains enable row level security;
revoke all on public.ad_blocked_domains from anon, authenticated;
grant select, insert, update, delete on public.ad_blocked_domains to service_role;

/**
 * Returns the lowercase host of an advertiser destination, or NULL when the URL is not an
 * acceptable ad destination. Acceptable means: https only, no credentials, a public DNS name
 * (no IP literals, no localhost/.local/.internal, at least one dot), bounded length.
 * IP literals are refused outright rather than range-checked: an advertiser never needs one,
 * and refusing them removes every private-range/metadata-endpoint/decimal-encoding trick.
 */
create or replace function public.ads_destination_host(p_url text)
returns text language plpgsql immutable
set search_path = pg_catalog
as $$
declare
  v_authority text;
  v_host text;
begin
  if p_url is null or char_length(p_url) > 2048 or p_url ~ '[\s\\<>"`{}|^]' then
    return null;
  end if;
  if p_url !~* '^https://' then
    return null;
  end if;
  v_authority := substring(p_url from '^[Hh][Tt][Tt][Pp][Ss]://([^/?#]*)');
  if v_authority is null or v_authority = '' or position('@' in v_authority) > 0 then
    return null;
  end if;
  -- Port: only the default is allowed.
  if v_authority ~ ':' then
    if v_authority !~ ':443$' then
      return null;
    end if;
    v_authority := regexp_replace(v_authority, ':443$', '');
  end if;
  v_host := lower(rtrim(v_authority, '.'));
  if v_host !~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$' then
    return null;  -- also rejects IPv6 literals ([...]) and anything non-DNS
  end if;
  if v_host ~ '^[0-9.]+$' then
    return null;  -- dotted IPv4 literal
  end if;
  if v_host ~ '(^|\.)(localhost|local|internal|localdomain|home|lan|intranet|corp|test|invalid|example)$'
     or v_host ~ '(^|\.)(metadata\.google\.internal)$' then
    return null;
  end if;
  -- A digits-only final label is never a real TLD; this catches 0x7f.1 style encodings.
  if v_host ~ '\.[0-9]+$' or v_host ~ '(^|\.)0x[0-9a-f]+(\.|$)' then
    return null;
  end if;
  return v_host;
end;
$$;

create or replace function public.ads_domain_blocked(p_host text)
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1 from public.ad_blocked_domains d
    where p_host = d.domain or p_host like '%.' || d.domain
  );
$$;

/**
 * Advertising policy screen over free text (campaign names, headlines, body text).
 *   blocked -> the content is refused outright (fake documents, trafficking, smuggling...).
 *   review  -> allowed to be submitted, but only a senior (ads admin) reviewer may approve.
 * Multilingual (EN/PT/ES/FR) because that is who advertises on HIMMIH. This is a floor, not a
 * classifier: every campaign is still manually reviewed.
 */
create or replace function public.ads_policy_screen(p_text text)
returns jsonb language plpgsql immutable
set search_path = pg_catalog
as $$
declare
  t text := lower(translate(coalesce(p_text, ''),
    'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ',
    'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn'));
  v_blocked text[] := '{}';
  v_review text[] := '{}';
begin
  if t ~ '(fake|forged|counterfeit|falsos?|falsas?|falsificad[oa]s?|faux|fausses?|falsifiee?s?)\s+(passports?|passaportes?|pasaportes?|passeports?|visas?|vistos?|documents?|documentos?|ids?|identity|diplomas?|diplomes?|certificates?|certificados?)'
     or t ~ '(passports?|passaportes?|pasaportes?|passeports?|visas?|vistos?|documentos?|documents?|diplomas?)\s+(falsos?|falsas?|falsificad[oa]s?|faux|fausses?|fake)'
     or t ~ '(buy|comprar|compre|achat|acheter)\s+(a\s+|um\s+|uma\s+|un\s+|une\s+)?(passport|passaporte|pasaporte|passeport|residence\s+permit|green\s+card|work\s+permit)' then
    v_blocked := array_append(v_blocked, 'FAKE_DOCUMENTS');
  end if;
  if t ~ '(illegal(ly)?\s+(border\s+)?cross|cross(ing)?\s+(the\s+)?border\s+(illegal|without\s+(a\s+)?visa)|travessia\s+ilegal|entrar\s+ilegalmente|entrada\s+ilegal|cruzar\s+la\s+frontera|passage\s+clandestin|sem\s+passar\s+pela\s+fronteira)' then
    v_blocked := array_append(v_blocked, 'ILLEGAL_BORDER_CROSSING');
  end if;
  if t ~ '(human\s+trafficking|smuggl(e|ing)\s+(people|migrants|persons)|coyote\s+service|trafico\s+de\s+(pessoas|personas|seres)|passeur)' then
    v_blocked := array_append(v_blocked, 'TRAFFICKING');
  end if;
  if t ~ '(official\s+(government|embassy|consulate|immigration\s+office)\s+(site|agent|partner|representative)|(site|agente|representante)\s+oficial\s+d[oa]\s+(governo|embaixada|consulado|sef|aima)|we\s+are\s+the\s+(embassy|consulate))' then
    v_blocked := array_append(v_blocked, 'GOVERNMENT_IMPERSONATION');
  end if;
  if t ~ '(verify\s+your\s+(account|password|card)|confirme\s+(a\s+sua|sua)\s+(senha|palavra-passe)|enter\s+your\s+(password|pin|cvv))' then
    v_blocked := array_append(v_blocked, 'PHISHING');
  end if;

  if t ~ '(100\s*%|guarantee|garanti|garantiz)' and
     t ~ '(visa|visto|approv|aprova|aprobac|job|emprego|empleo|trabalho|trabajo|residen|citizenship|cidadania|nationalit|nacionalidad|admission|admissao|admision|permit|autorizacao)' then
    v_review := array_append(v_review, 'GUARANTEE_CLAIM');
  end if;
  if t ~ '(no\s+documents?\s+(needed|required)|sem\s+documentos|sin\s+documentos|sans\s+papiers|no\s+visa\s+(needed|required))' then
    v_review := array_append(v_review, 'NO_DOCUMENTS_CLAIM');
  end if;
  if t ~ '(job\s+offer|oferta\s+de\s+emprego|oferta\s+de\s+empleo|offre\s+d.emploi|recruit|recrutamento|reclutamiento|work\s+abroad\s+now)' then
    v_review := array_append(v_review, 'EMPLOYMENT');
  end if;
  if t ~ '(loan|emprestimo|prestamo|pret\s|credit\s+without|credito\s+sem|crypto|bitcoin|investment\s+return|retorno\s+garantido)' then
    v_review := array_append(v_review, 'FINANCIAL_CLAIM');
  end if;

  return jsonb_build_object('blocked', to_jsonb(v_blocked), 'review', to_jsonb(v_review));
end;
$$;

revoke all on function public.ads_destination_host(text) from public, anon;
revoke all on function public.ads_domain_blocked(text) from public, anon, authenticated;
revoke all on function public.ads_policy_screen(text) from public, anon;
grant execute on function public.ads_destination_host(text) to authenticated, service_role;
grant execute on function public.ads_policy_screen(text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Media assets (registered by the Worker only) and creatives
-- ---------------------------------------------------------------------------
-- The Worker validates bytes (magic numbers, declared vs actual type, size, dimensions) and
-- then registers the object with the service role. Clients cannot insert here, so a creative
-- can only reference media that really passed server-side validation for that account.

create table if not exists public.ad_media_assets (
  id uuid primary key default gen_random_uuid(),
  ad_account_id uuid not null references public.ad_accounts(id) on delete cascade,
  media_key text not null unique check (media_key ~ '^ads/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'),
  media_type text not null check (media_type in ('image/jpeg', 'image/png', 'image/webp')),
  width integer not null check (width between 200 and 8000),
  height integer not null check (height between 200 and 8000),
  byte_size bigint not null check (byte_size between 1 and 20971520),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  uploaded_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists ad_media_assets_account_idx on public.ad_media_assets (ad_account_id, created_at desc);

create table if not exists public.ad_creatives (
  id uuid primary key default gen_random_uuid(),
  ad_account_id uuid not null references public.ad_accounts(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  -- Template-based only. There is no column that can hold HTML, script, iframe or a tracking
  -- tag: a creative is media + plain text + an enumerated CTA + one validated https URL.
  format text not null default 'IMAGE' check (format in ('IMAGE', 'VIDEO')),
  media_asset_id uuid references public.ad_media_assets(id) on delete restrict,
  headline text not null check (char_length(btrim(headline)) between 1 and 60),
  primary_text text check (primary_text is null or char_length(primary_text) <= 300),
  cta text not null check (cta in ('LEARN_MORE', 'BOOK_NOW', 'APPLY_NOW', 'CONTACT_US', 'SIGN_UP', 'GET_QUOTE', 'SEND_MESSAGE', 'VIEW_PROFILE')),
  destination_url text not null,
  destination_host text not null,
  review_status text not null default 'PENDING' check (review_status in ('PENDING', 'APPROVED', 'REJECTED')),
  policy_flags jsonb not null default '{"blocked": [], "review": []}'::jsonb,
  review_note text check (review_note is null or char_length(review_note) <= 2000),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ad_creatives_destination_https check (destination_url ~* '^https://')
);
create index if not exists ad_creatives_account_idx on public.ad_creatives (ad_account_id, created_at desc);
create index if not exists ad_creatives_media_idx on public.ad_creatives (media_asset_id);

-- ---------------------------------------------------------------------------
-- 3. Campaign hierarchy
-- ---------------------------------------------------------------------------

create table if not exists public.ad_campaigns (
  id uuid primary key default gen_random_uuid(),
  ad_account_id uuid not null references public.ad_accounts(id) on delete restrict,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  objective text check (objective is null or objective in (
    'REACH', 'TRAFFIC', 'PROFILE_VISITS', 'POST_ENGAGEMENT', 'MESSAGES', 'LEADS', 'VIDEO_VIEWS'
  )),
  status text not null default 'DRAFT' check (status in (
    'DRAFT', 'PENDING_PAYMENT', 'PENDING_REVIEW', 'APPROVED', 'ACTIVE',
    'REJECTED', 'LIMITED', 'PAUSED', 'SUSPENDED', 'COMPLETED'
  )),
  budget_type text check (budget_type is null or budget_type in ('LIFETIME', 'DAILY')),
  budget_cents bigint check (budget_cents is null or budget_cents between 0 and 100000000),
  currency text not null default 'EUR' check (currency ~ '^[A-Z]{3}$'),
  start_at timestamptz,
  end_at timestamptz,
  -- Where the campaign came from. Promote Post (Phase 4) creates campaigns too.
  source text not null default 'ads_manager' check (source in ('ads_manager', 'promote_post')),
  review_note text check (review_note is null or char_length(review_note) <= 2000),
  policy_flags jsonb not null default '{"blocked": [], "review": []}'::jsonb,
  -- Set only while an ACCOUNT suspension froze this campaign, so a restore can put it back
  -- exactly where it was (a pending review must not come back as approved).
  suspended_from_status text,
  -- Optimistic concurrency for autosave from several tabs/devices.
  version integer not null default 1,
  created_by uuid not null references auth.users(id) on delete restrict,
  submitted_at timestamptz,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ad_campaigns_dates check (end_at is null or start_at is null or end_at > start_at)
);
create index if not exists ad_campaigns_account_idx on public.ad_campaigns (ad_account_id, updated_at desc);
create index if not exists ad_campaigns_status_idx on public.ad_campaigns (status, start_at, end_at);

create table if not exists public.ad_sets (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.ad_campaigns(id) on delete cascade,
  ad_account_id uuid not null references public.ad_accounts(id) on delete cascade,
  name text not null default 'Ad set' check (char_length(btrim(name)) between 1 and 120),
  placements text[] not null default '{}',
  billing_event text not null default 'CPM' check (billing_event in ('CPM', 'CPC')),
  bid_cents bigint check (bid_cents is null or bid_cents between 1 and 100000),
  frequency_cap_per_day integer not null default 3 check (frequency_cap_per_day between 1 and 10),
  -- Validated against an allowlist by ads_normalize_targeting(): only contextual keys exist.
  targeting jsonb not null default '{}'::jsonb check (octet_length(targeting::text) <= 8192),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ad_sets_campaign_idx on public.ad_sets (campaign_id);
create index if not exists ad_sets_account_idx on public.ad_sets (ad_account_id);

create table if not exists public.ad_units (
  id uuid primary key default gen_random_uuid(),
  ad_set_id uuid not null references public.ad_sets(id) on delete cascade,
  ad_account_id uuid not null references public.ad_accounts(id) on delete cascade,
  creative_id uuid not null references public.ad_creatives(id) on delete restrict,
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'PAUSED')),
  created_at timestamptz not null default now(),
  unique (ad_set_id, creative_id)
);
create index if not exists ad_units_account_idx on public.ad_units (ad_account_id);
create index if not exists ad_units_creative_idx on public.ad_units (creative_id);

-- Children must live in the same account as their parent. Enforced in the database so a bug
-- in any RPC cannot attach account A's creative to account B's campaign.
create or replace function public.ads_enforce_same_account()
returns trigger language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if tg_table_name = 'ad_sets' then
    if not exists (select 1 from public.ad_campaigns c where c.id = new.campaign_id and c.ad_account_id = new.ad_account_id) then
      raise exception 'ads: ad set account mismatch' using errcode = '42501';
    end if;
  elsif tg_table_name = 'ad_units' then
    if not exists (select 1 from public.ad_sets s where s.id = new.ad_set_id and s.ad_account_id = new.ad_account_id)
       or not exists (select 1 from public.ad_creatives cr where cr.id = new.creative_id and cr.ad_account_id = new.ad_account_id) then
      raise exception 'ads: ad account mismatch' using errcode = '42501';
    end if;
  elsif tg_table_name = 'ad_creatives' then
    if new.media_asset_id is not null and not exists (
      select 1 from public.ad_media_assets m where m.id = new.media_asset_id and m.ad_account_id = new.ad_account_id) then
      raise exception 'ads: media belongs to another account' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.ads_enforce_same_account() from public, anon, authenticated;

drop trigger if exists ad_sets_same_account on public.ad_sets;
create trigger ad_sets_same_account before insert or update on public.ad_sets
  for each row execute function public.ads_enforce_same_account();
drop trigger if exists ad_units_same_account on public.ad_units;
create trigger ad_units_same_account before insert or update on public.ad_units
  for each row execute function public.ads_enforce_same_account();
drop trigger if exists ad_creatives_same_account on public.ad_creatives;
create trigger ad_creatives_same_account before insert or update on public.ad_creatives
  for each row execute function public.ads_enforce_same_account();

-- ---------------------------------------------------------------------------
-- 4. Moderation cases
-- ---------------------------------------------------------------------------

create table if not exists public.ad_moderation_cases (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('CAMPAIGN_REVIEW', 'BILLING_REVIEW')),
  ad_account_id uuid not null references public.ad_accounts(id) on delete cascade,
  campaign_id uuid references public.ad_campaigns(id) on delete cascade,
  status text not null default 'OPEN' check (status in ('OPEN', 'RESOLVED')),
  decision text check (decision is null or decision in ('APPROVED', 'REJECTED', 'LIMITED', 'ACKNOWLEDGED')),
  policy_flags jsonb not null default '{"blocked": [], "review": []}'::jsonb,
  -- Guarantee claims, high-risk verticals: a reviewer may reject, only an ads admin approves.
  requires_senior boolean not null default false,
  resolved_by uuid references auth.users(id) on delete set null,
  resolved_at timestamptz,
  note text check (note is null or char_length(note) <= 2000),
  created_at timestamptz not null default now()
);
create index if not exists ad_moderation_cases_queue_idx on public.ad_moderation_cases (status, kind, created_at);
create index if not exists ad_moderation_cases_campaign_idx on public.ad_moderation_cases (campaign_id);
create unique index if not exists ad_moderation_cases_one_open_review
  on public.ad_moderation_cases (campaign_id) where status = 'OPEN' and kind = 'CAMPAIGN_REVIEW';

-- ---------------------------------------------------------------------------
-- 5. Ledger
-- ---------------------------------------------------------------------------

create table if not exists public.ad_ledger_accounts (
  ad_account_id uuid primary key references public.ad_accounts(id) on delete restrict,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  -- May go negative ONLY through a provider reversal (chargeback/refund of an already spent
  -- deposit). No advertiser action can take it below zero.
  available_cents bigint not null default 0,
  reserved_cents bigint not null default 0 check (reserved_cents >= 0),
  spent_cents bigint not null default 0 check (spent_cents >= 0),
  deposited_cents bigint not null default 0 check (deposited_cents >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.ad_campaign_budgets (
  campaign_id uuid primary key references public.ad_campaigns(id) on delete restrict,
  ad_account_id uuid not null references public.ad_accounts(id) on delete restrict,
  currency text not null,
  total_budget_cents bigint not null default 0 check (total_budget_cents >= 0),
  reserved_cents bigint not null default 0 check (reserved_cents >= 0),
  spent_cents bigint not null default 0 check (spent_cents >= 0),
  updated_at timestamptz not null default now()
);
create index if not exists ad_campaign_budgets_account_idx on public.ad_campaign_budgets (ad_account_id);

create table if not exists public.ad_ledger_entries (
  id bigint generated always as identity primary key,
  transaction_id uuid not null default gen_random_uuid() unique,
  ad_account_id uuid not null references public.ad_accounts(id) on delete restrict,
  campaign_id uuid references public.ad_campaigns(id) on delete restrict,
  entry_type text not null check (entry_type in ('DEPOSIT', 'RESERVE', 'SPEND', 'RELEASE', 'REFUND', 'CREDIT', 'ADJUSTMENT')),
  amount_cents bigint not null check (amount_cents > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  delta_available_cents bigint not null,
  delta_reserved_cents bigint not null,
  delta_spent_cents bigint not null,
  available_after_cents bigint not null,
  reserved_after_cents bigint not null,
  -- External reference: a Stripe session/charge id, a delivery batch id, a staff case id.
  event_id text check (event_id is null or char_length(event_id) <= 200),
  idempotency_key text not null unique check (char_length(idempotency_key) between 8 and 200),
  actor_id uuid references auth.users(id) on delete set null,
  reason text check (reason is null or char_length(reason) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists ad_ledger_entries_account_idx on public.ad_ledger_entries (ad_account_id, id desc);
create index if not exists ad_ledger_entries_campaign_idx on public.ad_ledger_entries (campaign_id, id desc) where campaign_id is not null;

drop trigger if exists ad_ledger_entries_immutable on public.ad_ledger_entries;
create trigger ad_ledger_entries_immutable
  before update or delete on public.ad_ledger_entries
  for each row execute function public.fin_block_mutation();

/**
 * The ONE function that moves money. Internal: no client role can execute it.
 *
 * Locks the ledger account row first and the campaign budget row second — always in that
 * order, so concurrent postings cannot deadlock — then checks idempotency under the lock,
 * applies the deltas, and appends the entry. Under READ COMMITTED a waiter re-reads the
 * committed idempotency row after acquiring the lock, and the UNIQUE constraint on
 * idempotency_key backstops every path regardless.
 *
 * p_allow_negative is used only for provider reversals (a chargeback of money already spent).
 */
create or replace function public.ads_ledger_post(
  p_account_id uuid,
  p_campaign_id uuid,
  p_type text,
  p_amount_cents bigint,
  p_idempotency_key text,
  p_event_id text default null,
  p_reason text default null,
  p_direction integer default 1,
  p_allow_negative boolean default false
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_acct public.ad_ledger_accounts%rowtype;
  v_budget public.ad_campaign_budgets%rowtype;
  v_existing public.ad_ledger_entries%rowtype;
  v_currency text;
  d_avail bigint := 0;
  d_res bigint := 0;
  d_spent bigint := 0;
  v_tx uuid;
begin
  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'ads: amount must be positive' using errcode = '22023';
  end if;
  if p_direction not in (1, -1) then
    raise exception 'ads: invalid direction' using errcode = '22023';
  end if;

  select a.currency into v_currency from public.ad_accounts a where a.id = p_account_id;
  if v_currency is null then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;

  insert into public.ad_ledger_accounts (ad_account_id, currency) values (p_account_id, v_currency)
  on conflict (ad_account_id) do nothing;
  select * into v_acct from public.ad_ledger_accounts where ad_account_id = p_account_id for update;

  select * into v_existing from public.ad_ledger_entries e where e.idempotency_key = p_idempotency_key;
  if v_existing.id is not null then
    if v_existing.ad_account_id <> p_account_id or v_existing.entry_type <> p_type
       or v_existing.amount_cents <> p_amount_cents
       or v_existing.campaign_id is distinct from p_campaign_id then
      raise exception 'ads: idempotency key reused with different parameters' using errcode = '22023';
    end if;
    return jsonb_build_object('transaction_id', v_existing.transaction_id, 'replayed', true,
      'available_cents', v_acct.available_cents, 'reserved_cents', v_acct.reserved_cents);
  end if;

  if p_type in ('RESERVE', 'RELEASE', 'SPEND') then
    if p_campaign_id is null then
      raise exception 'ads: campaign required' using errcode = '22023';
    end if;
    select * into v_budget from public.ad_campaign_budgets b
    where b.campaign_id = p_campaign_id and b.ad_account_id = p_account_id for update;
    if v_budget.campaign_id is null then
      raise exception 'ads: campaign budget not found' using errcode = 'P0002';
    end if;
  end if;

  case p_type
    when 'DEPOSIT' then d_avail := p_amount_cents;
    when 'CREDIT' then d_avail := p_amount_cents;
    when 'RESERVE' then
      if v_acct.available_cents < p_amount_cents then
        raise exception 'ads: insufficient balance' using errcode = '22023';
      end if;
      d_avail := -p_amount_cents; d_res := p_amount_cents;
    when 'RELEASE' then
      if v_budget.reserved_cents < p_amount_cents then
        raise exception 'ads: release exceeds reserved funds' using errcode = '22023';
      end if;
      d_avail := p_amount_cents; d_res := -p_amount_cents;
    when 'SPEND' then
      if v_budget.reserved_cents < p_amount_cents then
        raise exception 'ads: spend exceeds reserved funds' using errcode = '22023';
      end if;
      d_res := -p_amount_cents; d_spent := p_amount_cents;
    when 'REFUND' then
      if not p_allow_negative and v_acct.available_cents < p_amount_cents then
        raise exception 'ads: refund exceeds available balance' using errcode = '22023';
      end if;
      d_avail := -p_amount_cents;
    when 'ADJUSTMENT' then
      d_avail := p_direction * p_amount_cents;
      if d_avail < 0 and not p_allow_negative and v_acct.available_cents < p_amount_cents then
        raise exception 'ads: adjustment exceeds available balance' using errcode = '22023';
      end if;
    else
      raise exception 'ads: invalid ledger entry type' using errcode = '22023';
  end case;

  update public.ad_ledger_accounts
     set available_cents = available_cents + d_avail,
         reserved_cents = reserved_cents + d_res,
         spent_cents = spent_cents + d_spent,
         deposited_cents = deposited_cents + case when p_type = 'DEPOSIT' then p_amount_cents else 0 end,
         updated_at = now()
   where ad_account_id = p_account_id
  returning * into v_acct;

  if v_budget.campaign_id is not null then
    update public.ad_campaign_budgets
       set reserved_cents = reserved_cents + d_res,
           spent_cents = spent_cents + d_spent,
           updated_at = now()
     where campaign_id = p_campaign_id;
  end if;

  insert into public.ad_ledger_entries (
    ad_account_id, campaign_id, entry_type, amount_cents, currency,
    delta_available_cents, delta_reserved_cents, delta_spent_cents,
    available_after_cents, reserved_after_cents,
    event_id, idempotency_key, actor_id, reason
  ) values (
    p_account_id, p_campaign_id, p_type, p_amount_cents, v_currency,
    d_avail, d_res, d_spent, v_acct.available_cents, v_acct.reserved_cents,
    p_event_id, p_idempotency_key, auth.uid(), p_reason
  ) returning transaction_id into v_tx;

  return jsonb_build_object('transaction_id', v_tx, 'replayed', false,
    'available_cents', v_acct.available_cents, 'reserved_cents', v_acct.reserved_cents);
end;
$$;
revoke all on function public.ads_ledger_post(uuid, uuid, text, bigint, text, text, text, integer, boolean) from public, anon, authenticated;

/** Proves each projection equals the sum of its entries. Returns only mismatching rows. */
create or replace function public.ads_ledger_reconcile()
returns table (ad_account_id uuid, campaign_id uuid, field text, projected bigint, from_entries bigint)
language sql stable security definer
set search_path = pg_catalog, public
as $$
  with sums as (
    select e.ad_account_id,
           sum(e.delta_available_cents) as avail,
           sum(e.delta_reserved_cents) as res,
           sum(e.delta_spent_cents) as spent
    from public.ad_ledger_entries e group by e.ad_account_id
  ), csums as (
    select e.campaign_id, sum(e.delta_reserved_cents) as res, sum(e.delta_spent_cents) as spent
    from public.ad_ledger_entries e where e.campaign_id is not null group by e.campaign_id
  )
  select a.ad_account_id, null::uuid, x.field, x.projected, x.actual
  from public.ad_ledger_accounts a
  left join sums s on s.ad_account_id = a.ad_account_id
  cross join lateral (values
    ('available', a.available_cents, coalesce(s.avail, 0)),
    ('reserved', a.reserved_cents, coalesce(s.res, 0)),
    ('spent', a.spent_cents, coalesce(s.spent, 0))
  ) as x(field, projected, actual)
  where x.projected <> x.actual
  union all
  select b.ad_account_id, b.campaign_id, x.field, x.projected, x.actual
  from public.ad_campaign_budgets b
  left join csums c on c.campaign_id = b.campaign_id
  cross join lateral (values
    ('campaign_reserved', b.reserved_cents, coalesce(c.res, 0)),
    ('campaign_spent', b.spent_cents, coalesce(c.spent, 0))
  ) as x(field, projected, actual)
  where x.projected <> x.actual;
$$;
revoke all on function public.ads_ledger_reconcile() from public, anon, authenticated;
grant execute on function public.ads_ledger_reconcile() to service_role;

-- ---------------------------------------------------------------------------
-- 6. Payments (prepaid deposits through the existing Stripe integration)
-- ---------------------------------------------------------------------------

create table if not exists public.ad_payments (
  id uuid primary key default gen_random_uuid(),
  ad_account_id uuid not null references public.ad_accounts(id) on delete restrict,
  provider text not null default 'stripe' check (provider in ('stripe')),
  provider_session_id text unique check (provider_session_id is null or provider_session_id ~ '^cs_[A-Za-z0-9_]{8,200}$'),
  provider_payment_intent text check (provider_payment_intent is null or char_length(provider_payment_intent) <= 200),
  amount_cents bigint not null check (amount_cents > 0),
  refunded_cents bigint not null default 0 check (refunded_cents >= 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  status text not null default 'PENDING' check (status in ('PENDING', 'SUCCEEDED', 'EXPIRED', 'FAILED', 'REFUNDED', 'DISPUTED')),
  ledger_transaction_id uuid,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists ad_payments_account_idx on public.ad_payments (ad_account_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 7. Aggregated metrics (written by the Phase 3 event pipeline; read by dashboards)
-- ---------------------------------------------------------------------------
-- Dashboards read these rollups, never raw events or transactional tables. One row per
-- campaign, day and placement keeps a 90-day account overview to a few hundred rows.

create table if not exists public.ad_daily_metrics (
  campaign_id uuid not null references public.ad_campaigns(id) on delete cascade,
  day date not null,
  placement text not null check (placement ~ '^[A-Z_]{2,40}$'),
  ad_account_id uuid not null references public.ad_accounts(id) on delete cascade,
  impressions bigint not null default 0 check (impressions >= 0),
  viewable_impressions bigint not null default 0 check (viewable_impressions >= 0),
  clicks bigint not null default 0 check (clicks >= 0),
  conversions bigint not null default 0 check (conversions >= 0),
  video_completions bigint not null default 0 check (video_completions >= 0),
  spend_cents bigint not null default 0 check (spend_cents >= 0),
  invalid_events bigint not null default 0 check (invalid_events >= 0),
  updated_at timestamptz not null default now(),
  primary key (campaign_id, day, placement)
);
create index if not exists ad_daily_metrics_account_day_idx on public.ad_daily_metrics (ad_account_id, day desc);

-- ---------------------------------------------------------------------------
-- 8. RLS
-- ---------------------------------------------------------------------------

alter table public.ad_media_assets enable row level security;
alter table public.ad_creatives enable row level security;
alter table public.ad_campaigns enable row level security;
alter table public.ad_sets enable row level security;
alter table public.ad_units enable row level security;
alter table public.ad_moderation_cases enable row level security;
alter table public.ad_ledger_accounts enable row level security;
alter table public.ad_campaign_budgets enable row level security;
alter table public.ad_ledger_entries enable row level security;
alter table public.ad_payments enable row level security;
alter table public.ad_daily_metrics enable row level security;

revoke all on public.ad_media_assets, public.ad_creatives, public.ad_campaigns, public.ad_sets,
              public.ad_units, public.ad_moderation_cases, public.ad_ledger_accounts,
              public.ad_campaign_budgets, public.ad_ledger_entries, public.ad_payments,
              public.ad_daily_metrics
  from anon, authenticated;

grant select on public.ad_media_assets, public.ad_creatives, public.ad_campaigns, public.ad_sets,
               public.ad_units, public.ad_moderation_cases, public.ad_ledger_accounts,
               public.ad_campaign_budgets, public.ad_ledger_entries, public.ad_payments,
               public.ad_daily_metrics
  to authenticated;

grant select, insert, update, delete on public.ad_media_assets, public.ad_creatives, public.ad_campaigns,
               public.ad_sets, public.ad_units, public.ad_moderation_cases, public.ad_ledger_accounts,
               public.ad_campaign_budgets, public.ad_payments, public.ad_daily_metrics
  to service_role;
grant select, insert on public.ad_ledger_entries to service_role;

drop policy if exists ad_media_assets_read on public.ad_media_assets;
create policy ad_media_assets_read on public.ad_media_assets for select to authenticated
  using ((select public.ads_can(ad_account_id, 'campaigns.read')));
drop policy if exists ad_creatives_read on public.ad_creatives;
create policy ad_creatives_read on public.ad_creatives for select to authenticated
  using ((select public.ads_can(ad_account_id, 'campaigns.read')));
drop policy if exists ad_campaigns_read on public.ad_campaigns;
create policy ad_campaigns_read on public.ad_campaigns for select to authenticated
  using ((select public.ads_can(ad_account_id, 'campaigns.read')));
drop policy if exists ad_sets_read on public.ad_sets;
create policy ad_sets_read on public.ad_sets for select to authenticated
  using ((select public.ads_can(ad_account_id, 'campaigns.read')));
drop policy if exists ad_units_read on public.ad_units;
create policy ad_units_read on public.ad_units for select to authenticated
  using ((select public.ads_can(ad_account_id, 'campaigns.read')));
-- Moderation internals (flags, senior requirement, reviewer notes) are staff-only; the
-- advertiser sees the outcome through ad_campaigns.review_note.
drop policy if exists ad_moderation_cases_read on public.ad_moderation_cases;
create policy ad_moderation_cases_read on public.ad_moderation_cases for select to authenticated
  using ((select public.ads_is_staff()));
drop policy if exists ad_ledger_accounts_read on public.ad_ledger_accounts;
create policy ad_ledger_accounts_read on public.ad_ledger_accounts for select to authenticated
  using ((select public.ads_can(ad_account_id, 'billing.read')));
drop policy if exists ad_campaign_budgets_read on public.ad_campaign_budgets;
create policy ad_campaign_budgets_read on public.ad_campaign_budgets for select to authenticated
  using ((select public.ads_can(ad_account_id, 'campaigns.read')));
drop policy if exists ad_ledger_entries_read on public.ad_ledger_entries;
create policy ad_ledger_entries_read on public.ad_ledger_entries for select to authenticated
  using ((select public.ads_can(ad_account_id, 'billing.read')));
drop policy if exists ad_payments_read on public.ad_payments;
create policy ad_payments_read on public.ad_payments for select to authenticated
  using ((select public.ads_can(ad_account_id, 'billing.read')));
drop policy if exists ad_daily_metrics_read on public.ad_daily_metrics;
create policy ad_daily_metrics_read on public.ad_daily_metrics for select to authenticated
  using ((select public.ads_can(ad_account_id, 'reports.read')));

-- ---------------------------------------------------------------------------
-- 9. Creative RPCs
-- ---------------------------------------------------------------------------

/** Service role only: called by the Worker after it has validated and stored the bytes. */
create or replace function public.ads_register_media_asset(
  p_account_id uuid, p_user_id uuid, p_media_key text, p_media_type text,
  p_width integer, p_height integer, p_byte_size bigint, p_sha256 text
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid;
begin
  if not exists (select 1 from public.ad_account_members m
                 where m.ad_account_id = p_account_id and m.user_id = p_user_id
                   and public.ads_role_allows(m.role, 'creatives.write')) then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  if p_media_key not like 'ads/' || p_account_id::text || '/%' then
    raise exception 'ads: media key outside the account prefix' using errcode = '42501';
  end if;
  insert into public.ad_media_assets (ad_account_id, media_key, media_type, width, height, byte_size, sha256, uploaded_by)
  values (p_account_id, p_media_key, p_media_type, p_width, p_height, p_byte_size, p_sha256, p_user_id)
  returning id into v_id;
  return jsonb_build_object('id', v_id);
end;
$$;
revoke all on function public.ads_register_media_asset(uuid, uuid, text, text, integer, integer, bigint, text) from public, anon, authenticated;
grant execute on function public.ads_register_media_asset(uuid, uuid, text, text, integer, integer, bigint, text) to service_role;

create or replace function public.ads_save_creative(
  p_account_id uuid,
  p_creative_id uuid,
  p_name text,
  p_media_asset_id uuid,
  p_headline text,
  p_primary_text text,
  p_cta text,
  p_destination_url text
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_host text := public.ads_destination_host(btrim(coalesce(p_destination_url, '')));
  v_flags jsonb;
  v_id uuid;
  v_status text;
begin
  perform public.ads_require(p_account_id, 'creatives.write');

  if v_host is null then
    raise exception 'ads: the destination must be a public https:// address' using errcode = '22023';
  end if;
  if public.ads_domain_blocked(v_host) then
    raise exception 'ads: this destination is not allowed on HIMMIH' using errcode = '22023';
  end if;
  if p_media_asset_id is null or not exists (
    select 1 from public.ad_media_assets m where m.id = p_media_asset_id and m.ad_account_id = p_account_id) then
    raise exception 'ads: upload an image for this ad' using errcode = '22023';
  end if;

  v_flags := public.ads_policy_screen(concat_ws(' ', p_name, p_headline, p_primary_text));
  if jsonb_array_length(v_flags -> 'blocked') > 0 then
    perform public.ads_audit('creative.blocked', p_account_id, 'ad_creative', p_creative_id, jsonb_build_object('flags', v_flags));
    raise exception 'ads: this content breaks HIMMIH advertising policy (%)',
      (select string_agg(x, ', ') from jsonb_array_elements_text(v_flags -> 'blocked') x) using errcode = '22023';
  end if;

  if p_creative_id is null then
    if (select count(*) from public.ad_creatives c where c.ad_account_id = p_account_id) >= 500 then
      raise exception 'ads: this account has reached its creative limit' using errcode = '54000';
    end if;
    insert into public.ad_creatives (ad_account_id, name, media_asset_id, headline, primary_text, cta,
                                     destination_url, destination_host, policy_flags, created_by)
    values (p_account_id, btrim(p_name), p_media_asset_id, btrim(p_headline), nullif(btrim(coalesce(p_primary_text, '')), ''),
            p_cta, btrim(p_destination_url), v_host, v_flags, auth.uid())
    returning id into v_id;
    perform public.ads_audit('creative.created', p_account_id, 'ad_creative', v_id, jsonb_build_object('flags', v_flags));
  else
    -- A creative attached to a campaign that is under review or live is frozen: editing it
    -- would change an approved ad without review.
    if exists (select 1 from public.ad_units u join public.ad_sets s on s.id = u.ad_set_id
               join public.ad_campaigns c on c.id = s.campaign_id
               where u.creative_id = p_creative_id
                 and c.status in ('PENDING_REVIEW', 'APPROVED', 'ACTIVE', 'LIMITED', 'PAUSED', 'SUSPENDED')) then
      raise exception 'ads: this creative is used by a campaign under review or running; duplicate it to make changes' using errcode = '22023';
    end if;
    update public.ad_creatives
       set name = btrim(p_name), media_asset_id = p_media_asset_id, headline = btrim(p_headline),
           primary_text = nullif(btrim(coalesce(p_primary_text, '')), ''), cta = p_cta,
           destination_url = btrim(p_destination_url), destination_host = v_host,
           policy_flags = v_flags, review_status = 'PENDING', review_note = null, updated_at = now()
     where id = p_creative_id and ad_account_id = p_account_id
    returning id, review_status into v_id, v_status;
    if v_id is null then
      raise exception 'ads: not found' using errcode = 'P0002';
    end if;
    perform public.ads_audit('creative.updated', p_account_id, 'ad_creative', v_id, jsonb_build_object('flags', v_flags));
  end if;

  return jsonb_build_object('id', v_id, 'policy_flags', v_flags);
exception
  when check_violation then
    raise exception 'ads: check the name, headline (60), text (300) and call to action' using errcode = '22023';
end;
$$;
revoke all on function public.ads_save_creative(uuid, uuid, text, uuid, text, text, text, text) from public, anon;
grant execute on function public.ads_save_creative(uuid, uuid, text, uuid, text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 10. Campaign RPCs
-- ---------------------------------------------------------------------------

/**
 * Normalizes ad set targeting against the allowlist. Unknown keys are refused, which is what
 * makes sensitive targeting impossible rather than merely discouraged: there is no key for
 * religion, health, ethnicity, orientation, politics, union membership, biometrics or any
 * immigration-distress signal, so none can be stored.
 */
create or replace function public.ads_normalize_targeting(p_targeting jsonb)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_key text;
  v_out jsonb := '{}'::jsonb;
  v_arr jsonb;
  v_item text;
  v_items text[];
begin
  if p_targeting is null or p_targeting = 'null'::jsonb then
    return '{}'::jsonb;
  end if;
  if jsonb_typeof(p_targeting) <> 'object' then
    raise exception 'ads: invalid targeting' using errcode = '22023';
  end if;
  for v_key in select jsonb_object_keys(p_targeting) loop
    if v_key not in ('destination_countries', 'current_countries', 'languages', 'contexts') then
      raise exception 'ads: unsupported targeting option' using errcode = '22023';
    end if;
    v_arr := p_targeting -> v_key;
    if jsonb_typeof(v_arr) <> 'array' or jsonb_array_length(v_arr) > 50 then
      raise exception 'ads: invalid targeting list' using errcode = '22023';
    end if;
    v_items := '{}';
    for v_item in select jsonb_array_elements_text(v_arr) loop
      if v_key in ('destination_countries', 'current_countries') and v_item !~ '^[A-Z]{2}$' then
        raise exception 'ads: invalid country in targeting' using errcode = '22023';
      elsif v_key = 'languages' and v_item !~ '^[a-z]{2}$' then
        raise exception 'ads: invalid language in targeting' using errcode = '22023';
      elsif v_key = 'contexts' and not exists (
        select 1 from public.ad_context_categories c where c.code = v_item and c.active) then
        raise exception 'ads: unknown context category' using errcode = '22023';
      end if;
      if not (v_item = any (v_items)) then
        v_items := v_items || v_item;
      end if;
    end loop;
    if cardinality(v_items) > 0 then
      v_out := v_out || jsonb_build_object(v_key, to_jsonb(v_items));
    end if;
  end loop;
  return v_out;
end;
$$;
revoke all on function public.ads_normalize_targeting(jsonb) from public, anon, authenticated;

create or replace function public.ads_objective_allowed(p_tier text, p_objective text)
returns boolean language sql immutable
set search_path = pg_catalog
as $$
  select case
    when p_objective is null then true
    when p_tier in ('business', 'enterprise') then true
    else p_objective in ('REACH', 'TRAFFIC', 'PROFILE_VISITS', 'POST_ENGAGEMENT')
  end;
$$;

/** Total the campaign may spend over its life, in cents. NULL when it cannot be computed yet. */
create or replace function public.ads_campaign_total_cents(p_budget_type text, p_budget_cents bigint, p_start timestamptz, p_end timestamptz)
returns bigint language sql immutable
set search_path = pg_catalog
as $$
  select case
    when p_budget_cents is null or p_budget_type is null then null
    when p_budget_type = 'LIFETIME' then p_budget_cents
    when p_start is null or p_end is null or p_end <= p_start then null
    else p_budget_cents * ceil(extract(epoch from (p_end - p_start)) / 86400.0)::bigint
  end;
$$;

/**
 * Autosave. Creates or updates a DRAFT campaign with one ad set and its ads.
 * p_draft = { name, objective, budget_type, budget_cents, start_at, end_at,
 *             ad_set: { placements[], billing_event, bid_cents, frequency_cap_per_day, targeting{} },
 *             creative_ids: [uuid] }
 * Partial drafts are fine; completeness is enforced at submit.
 */
create or replace function public.ads_save_campaign(
  p_account_id uuid,
  p_campaign_id uuid,
  p_expected_version integer,
  p_draft jsonb
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_tier text;
  v_campaign public.ad_campaigns%rowtype;
  v_set jsonb := coalesce(p_draft -> 'ad_set', '{}'::jsonb);
  v_name text := btrim(coalesce(p_draft ->> 'name', ''));
  v_objective text := nullif(p_draft ->> 'objective', '');
  v_budget_type text := nullif(p_draft ->> 'budget_type', '');
  v_budget bigint;
  v_start timestamptz;
  v_end timestamptz;
  v_placements text[];
  v_billing text := coalesce(nullif(v_set ->> 'billing_event', ''), 'CPM');
  v_bid bigint;
  v_freq integer;
  v_targeting jsonb;
  v_creatives uuid[];
  v_set_id uuid;
  v_created boolean := false;
begin
  perform public.ads_require(p_account_id, 'campaigns.write');
  select a.tier into v_tier from public.ad_accounts a where a.id = p_account_id;

  if jsonb_typeof(p_draft) is distinct from 'object' or octet_length(p_draft::text) > 32768 then
    raise exception 'ads: invalid campaign draft' using errcode = '22023';
  end if;
  if v_name = '' then v_name := 'Untitled campaign'; end if;
  if char_length(v_name) > 120 then
    raise exception 'ads: campaign name is too long' using errcode = '22023';
  end if;
  if v_objective is not null and v_objective not in ('REACH', 'TRAFFIC', 'PROFILE_VISITS', 'POST_ENGAGEMENT', 'MESSAGES', 'LEADS', 'VIDEO_VIEWS') then
    raise exception 'ads: invalid objective' using errcode = '22023';
  end if;
  if not public.ads_objective_allowed(v_tier, v_objective) then
    raise exception 'ads: this objective needs a verified business advertiser account' using errcode = '42501';
  end if;
  if v_budget_type is not null and v_budget_type not in ('LIFETIME', 'DAILY') then
    raise exception 'ads: invalid budget type' using errcode = '22023';
  end if;

  begin
    v_budget := nullif(p_draft ->> 'budget_cents', '')::bigint;
    v_start := nullif(p_draft ->> 'start_at', '')::timestamptz;
    v_end := nullif(p_draft ->> 'end_at', '')::timestamptz;
    v_bid := nullif(v_set ->> 'bid_cents', '')::bigint;
    v_freq := coalesce(nullif(v_set ->> 'frequency_cap_per_day', '')::integer, 3);
  exception when others then
    raise exception 'ads: invalid number or date in campaign draft' using errcode = '22023';
  end;
  if v_budget is not null and (v_budget < 0 or v_budget > 100000000) then
    raise exception 'ads: budget out of range' using errcode = '22023';
  end if;
  if v_start is not null and v_end is not null and v_end <= v_start then
    raise exception 'ads: the end date must be after the start date' using errcode = '22023';
  end if;
  if v_billing not in ('CPM', 'CPC') then
    raise exception 'ads: invalid billing event' using errcode = '22023';
  end if;
  if v_bid is not null and (v_bid < 1 or v_bid > 100000) then
    raise exception 'ads: bid out of range' using errcode = '22023';
  end if;
  if v_freq < 1 or v_freq > 10 then
    raise exception 'ads: frequency cap must be between 1 and 10 per day' using errcode = '22023';
  end if;

  if jsonb_typeof(v_set -> 'placements') = 'array' then
    select coalesce(array_agg(distinct x), '{}') into v_placements from jsonb_array_elements_text(v_set -> 'placements') x;
  else
    v_placements := '{}';
  end if;
  if exists (select 1 from unnest(v_placements) p
             where not exists (select 1 from public.ad_placements ap where ap.code = p and ap.bookable)) then
    raise exception 'ads: one of the selected placements is not available' using errcode = '22023';
  end if;

  v_targeting := public.ads_normalize_targeting(v_set -> 'targeting');

  if jsonb_typeof(p_draft -> 'creative_ids') = 'array' then
    if jsonb_array_length(p_draft -> 'creative_ids') > 5 then
      raise exception 'ads: up to 5 ads per campaign' using errcode = '22023';
    end if;
    begin
      select coalesce(array_agg(distinct x::uuid), '{}') into v_creatives from jsonb_array_elements_text(p_draft -> 'creative_ids') x;
    exception when others then
      raise exception 'ads: invalid creative id' using errcode = '22023';
    end;
    if exists (select 1 from unnest(v_creatives) c
               where not exists (select 1 from public.ad_creatives cr where cr.id = c and cr.ad_account_id = p_account_id)) then
      raise exception 'ads: not found' using errcode = 'P0002';
    end if;
  else
    v_creatives := '{}';
  end if;

  if p_campaign_id is null then
    if (select count(*) from public.ad_campaigns c where c.ad_account_id = p_account_id and c.status = 'DRAFT') >= 200 then
      raise exception 'ads: too many draft campaigns' using errcode = '54000';
    end if;
    insert into public.ad_campaigns (ad_account_id, name, objective, budget_type, budget_cents, start_at, end_at, created_by)
    values (p_account_id, v_name, v_objective, v_budget_type, v_budget, v_start, v_end, auth.uid())
    returning * into v_campaign;
    v_created := true;
  else
    select * into v_campaign from public.ad_campaigns c
    where c.id = p_campaign_id and c.ad_account_id = p_account_id for update;
    if v_campaign.id is null then
      raise exception 'ads: not found' using errcode = 'P0002';
    end if;
    if v_campaign.status not in ('DRAFT', 'PENDING_PAYMENT', 'REJECTED') then
      raise exception 'ads: a submitted campaign cannot be edited; withdraw it or duplicate it' using errcode = '22023';
    end if;
    if p_expected_version is not null and p_expected_version <> v_campaign.version then
      raise exception 'ads: this campaign was changed in another window; reload to continue' using errcode = '40001';
    end if;
    update public.ad_campaigns
       set name = v_name, objective = v_objective, budget_type = v_budget_type, budget_cents = v_budget,
           start_at = v_start, end_at = v_end, status = 'DRAFT', review_note = case when status = 'REJECTED' then review_note else null end,
           version = version + 1, updated_at = now()
     where id = v_campaign.id
    returning * into v_campaign;
  end if;

  select s.id into v_set_id from public.ad_sets s where s.campaign_id = v_campaign.id order by s.created_at limit 1;
  if v_set_id is null then
    insert into public.ad_sets (campaign_id, ad_account_id, placements, billing_event, bid_cents, frequency_cap_per_day, targeting)
    values (v_campaign.id, p_account_id, v_placements, v_billing, v_bid, v_freq, v_targeting)
    returning id into v_set_id;
  else
    update public.ad_sets
       set placements = v_placements, billing_event = v_billing, bid_cents = v_bid,
           frequency_cap_per_day = v_freq, targeting = v_targeting, updated_at = now()
     where id = v_set_id;
  end if;

  delete from public.ad_units u where u.ad_set_id = v_set_id and not (u.creative_id = any (v_creatives));
  insert into public.ad_units (ad_set_id, ad_account_id, creative_id)
  select v_set_id, p_account_id, c from unnest(v_creatives) c
  on conflict (ad_set_id, creative_id) do nothing;

  if v_created then
    perform public.ads_audit('campaign.created', p_account_id, 'ad_campaign', v_campaign.id, '{}'::jsonb);
  end if;

  return jsonb_build_object('id', v_campaign.id, 'version', v_campaign.version, 'status', v_campaign.status);
end;
$$;
revoke all on function public.ads_save_campaign(uuid, uuid, integer, jsonb) from public, anon;
grant execute on function public.ads_save_campaign(uuid, uuid, integer, jsonb) to authenticated;

/**
 * Submits a campaign: validates completeness and policy, then reserves the full budget from the
 * prepaid balance. Enough balance -> PENDING_REVIEW. Not enough -> PENDING_PAYMENT with the
 * shortfall; the advertiser deposits and submits again. Nothing here can approve anything.
 */
create or replace function public.ads_submit_campaign(p_account_id uuid, p_campaign_id uuid, p_expected_version integer)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_account public.ad_accounts%rowtype;
  v_c public.ad_campaigns%rowtype;
  v_set public.ad_sets%rowtype;
  v_total bigint;
  v_days bigint;
  v_needed bigint;
  v_reserved bigint;
  v_available bigint;
  v_text text;
  v_flags jsonb;
  v_live integer;
  v_cap integer;
  v_high_risk boolean;
  v_floor bigint;
begin
  perform public.ads_require(p_account_id, 'campaigns.write');
  select * into v_account from public.ad_accounts a where a.id = p_account_id;
  if v_account.verification_level in ('RESTRICTED', 'SUSPENDED') then
    raise exception 'ads: this advertiser account cannot submit campaigns right now' using errcode = '42501';
  end if;

  select * into v_c from public.ad_campaigns c where c.id = p_campaign_id and c.ad_account_id = p_account_id for update;
  if v_c.id is null then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  if v_c.status not in ('DRAFT', 'PENDING_PAYMENT') then
    raise exception 'ads: this campaign has already been submitted' using errcode = '22023';
  end if;
  if p_expected_version is not null and p_expected_version <> v_c.version then
    raise exception 'ads: this campaign was changed in another window; reload to continue' using errcode = '40001';
  end if;

  -- Completeness
  if v_c.objective is null or v_c.budget_type is null or coalesce(v_c.budget_cents, 0) <= 0
     or v_c.start_at is null or v_c.end_at is null then
    raise exception 'ads: choose an objective, budget and schedule before submitting' using errcode = '22023';
  end if;
  if not public.ads_objective_allowed(v_account.tier, v_c.objective) then
    raise exception 'ads: this objective needs a verified business advertiser account' using errcode = '42501';
  end if;
  if v_c.start_at < now() - interval '1 hour' then
    raise exception 'ads: the start date is in the past' using errcode = '22023';
  end if;
  if v_c.end_at > v_c.start_at + interval '365 days' then
    raise exception 'ads: campaigns can run for at most 365 days' using errcode = '22023';
  end if;

  select * into v_set from public.ad_sets s where s.campaign_id = v_c.id order by s.created_at limit 1;
  if v_set.id is null or cardinality(v_set.placements) = 0 then
    raise exception 'ads: choose at least one placement' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_set.placements) p
             where not exists (select 1 from public.ad_placements ap where ap.code = p and ap.bookable)) then
    raise exception 'ads: one of the selected placements is no longer available' using errcode = '22023';
  end if;
  v_floor := case v_set.billing_event
               when 'CPC' then public.ads_setting_int('billing.cpc_floor_cents', 10)
               else public.ads_setting_int('billing.cpm_floor_cents', 150) end;
  if v_set.bid_cents is null or v_set.bid_cents < v_floor then
    raise exception 'ads: the maximum bid is below the minimum of % cents', v_floor using errcode = '22023';
  end if;
  if not exists (select 1 from public.ad_units u where u.ad_set_id = v_set.id) then
    raise exception 'ads: add at least one ad' using errcode = '22023';
  end if;
  if exists (select 1 from public.ad_units u join public.ad_creatives cr on cr.id = u.creative_id
             where u.ad_set_id = v_set.id and cr.review_status = 'REJECTED') then
    raise exception 'ads: remove rejected ads before submitting' using errcode = '22023';
  end if;
  -- Every creative must be renderable in every chosen placement.
  if exists (select 1 from public.ad_units u join public.ad_creatives cr on cr.id = u.creative_id
             cross join unnest(v_set.placements) p
             join public.ad_placements ap on ap.code = p
             where u.ad_set_id = v_set.id and not (cr.format = any (ap.formats))) then
    raise exception 'ads: an ad format does not fit one of the selected placements' using errcode = '22023';
  end if;

  v_total := public.ads_campaign_total_cents(v_c.budget_type, v_c.budget_cents, v_c.start_at, v_c.end_at);
  v_days := greatest(1, ceil(extract(epoch from (v_c.end_at - v_c.start_at)) / 86400.0)::bigint);
  if v_total is null or v_total <= 0 then
    raise exception 'ads: invalid budget' using errcode = '22023';
  end if;
  if v_total / v_days < public.ads_setting_int('billing.min_daily_budget_cents', 500) then
    raise exception 'ads: the budget is below the daily minimum' using errcode = '22023';
  end if;
  if v_total > 100000000 then
    raise exception 'ads: the total budget is too large' using errcode = '22023';
  end if;

  v_cap := case v_account.tier when 'enterprise' then 500 when 'business' then 50 else 3 end;
  select count(*) into v_live from public.ad_campaigns c
  where c.ad_account_id = p_account_id and c.status in ('PENDING_REVIEW', 'APPROVED', 'ACTIVE', 'PAUSED', 'LIMITED');
  if v_live >= v_cap then
    raise exception 'ads: this account has reached its limit of % running campaigns', v_cap using errcode = '54000';
  end if;

  -- Policy screen across everything the audience will read.
  select concat_ws(' ', v_c.name, string_agg(concat_ws(' ', cr.headline, cr.primary_text, cr.name), ' '))
    into v_text
  from public.ad_units u join public.ad_creatives cr on cr.id = u.creative_id
  where u.ad_set_id = v_set.id;
  v_flags := public.ads_policy_screen(v_text);
  if exists (select 1 from public.ad_units u join public.ad_creatives cr on cr.id = u.creative_id
             where u.ad_set_id = v_set.id and public.ads_domain_blocked(cr.destination_host)) then
    v_flags := jsonb_set(v_flags, '{blocked}', (v_flags -> 'blocked') || '["BLOCKED_DESTINATION"]'::jsonb);
  end if;
  if jsonb_array_length(v_flags -> 'blocked') > 0 then
    perform public.ads_audit('campaign.blocked', p_account_id, 'ad_campaign', v_c.id, jsonb_build_object('flags', v_flags));
    raise exception 'ads: this campaign breaks HIMMIH advertising policy (%)',
      (select string_agg(x, ', ') from jsonb_array_elements_text(v_flags -> 'blocked') x) using errcode = '22023';
  end if;

  v_high_risk := public.ads_type_is_high_risk(v_account.advertiser_type)
    or exists (select 1 from jsonb_array_elements_text(coalesce(v_set.targeting -> 'contexts', '[]'::jsonb)) x
               join public.ad_context_categories cc on cc.code = x where cc.high_risk);

  -- Money: reserve the full planned total. The budget row is created on first submit.
  insert into public.ad_campaign_budgets (campaign_id, ad_account_id, currency, total_budget_cents)
  values (v_c.id, p_account_id, v_c.currency, v_total)
  on conflict (campaign_id) do update set total_budget_cents = excluded.total_budget_cents, updated_at = now();

  select b.reserved_cents into v_reserved from public.ad_campaign_budgets b where b.campaign_id = v_c.id;
  v_needed := v_total - coalesce(v_reserved, 0);

  insert into public.ad_ledger_accounts (ad_account_id, currency) values (p_account_id, v_account.currency)
  on conflict (ad_account_id) do nothing;
  select l.available_cents into v_available from public.ad_ledger_accounts l where l.ad_account_id = p_account_id for update;

  if v_needed > 0 and v_available < v_needed then
    update public.ad_campaigns set status = 'PENDING_PAYMENT', policy_flags = v_flags, updated_at = now(), version = version + 1
    where id = v_c.id;
    perform public.ads_audit('campaign.pending_payment', p_account_id, 'ad_campaign', v_c.id,
      jsonb_build_object('total_cents', v_total, 'shortfall_cents', v_needed - v_available));
    return jsonb_build_object('status', 'PENDING_PAYMENT', 'total_cents', v_total,
      'shortfall_cents', v_needed - greatest(v_available, 0));
  end if;

  if v_needed > 0 then
    perform public.ads_ledger_post(p_account_id, v_c.id, 'RESERVE', v_needed,
      'reserve:submit:' || v_c.id::text || ':' || v_c.version::text, null, 'Campaign submitted');
  elsif v_needed < 0 then
    perform public.ads_ledger_post(p_account_id, v_c.id, 'RELEASE', -v_needed,
      'release:submit:' || v_c.id::text || ':' || v_c.version::text, null, 'Budget lowered before review');
  end if;

  update public.ad_campaigns
     set status = 'PENDING_REVIEW', policy_flags = v_flags, submitted_at = now(), review_note = null,
         updated_at = now(), version = version + 1
   where id = v_c.id;

  update public.ad_creatives cr set review_status = 'PENDING'
  from public.ad_units u where u.ad_set_id = v_set.id and u.creative_id = cr.id and cr.review_status <> 'APPROVED';

  insert into public.ad_moderation_cases (kind, ad_account_id, campaign_id, policy_flags, requires_senior)
  values ('CAMPAIGN_REVIEW', p_account_id, v_c.id, v_flags,
          jsonb_array_length(v_flags -> 'review') > 0 or v_high_risk)
  on conflict (campaign_id) where status = 'OPEN' and kind = 'CAMPAIGN_REVIEW' do nothing;

  perform public.ads_audit('campaign.submitted', p_account_id, 'ad_campaign', v_c.id,
    jsonb_build_object('total_cents', v_total, 'reserved_cents', greatest(v_needed, 0), 'flags', v_flags));

  return jsonb_build_object('status', 'PENDING_REVIEW', 'total_cents', v_total, 'shortfall_cents', 0);
end;
$$;
revoke all on function public.ads_submit_campaign(uuid, uuid, integer) from public, anon;
grant execute on function public.ads_submit_campaign(uuid, uuid, integer) to authenticated;

/** Releases everything still reserved for a campaign. Internal. */
create or replace function public.ads_release_remaining(p_campaign_id uuid, p_key text, p_reason text)
returns bigint language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_account uuid;
  v_reserved bigint;
begin
  select b.ad_account_id, b.reserved_cents into v_account, v_reserved
  from public.ad_campaign_budgets b where b.campaign_id = p_campaign_id;
  if v_account is null or coalesce(v_reserved, 0) <= 0 then
    return 0;
  end if;
  -- Lock order: ledger account, then budget (inside ads_ledger_post). Re-read under the lock.
  perform 1 from public.ad_ledger_accounts l where l.ad_account_id = v_account for update;
  select b.reserved_cents into v_reserved from public.ad_campaign_budgets b where b.campaign_id = p_campaign_id for update;
  if v_reserved <= 0 then
    return 0;
  end if;
  perform public.ads_ledger_post(v_account, p_campaign_id, 'RELEASE', v_reserved, p_key, null, p_reason);
  return v_reserved;
end;
$$;
revoke all on function public.ads_release_remaining(uuid, text, text) from public, anon, authenticated;

/** Takes a campaign back out of review (or out of pending payment) and returns its reserve. */
create or replace function public.ads_withdraw_campaign(p_account_id uuid, p_campaign_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_c public.ad_campaigns%rowtype;
  v_released bigint;
begin
  perform public.ads_require(p_account_id, 'campaigns.write');
  select * into v_c from public.ad_campaigns c where c.id = p_campaign_id and c.ad_account_id = p_account_id for update;
  if v_c.id is null then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  if v_c.status not in ('PENDING_REVIEW', 'PENDING_PAYMENT') then
    raise exception 'ads: only a campaign waiting for payment or review can be withdrawn' using errcode = '22023';
  end if;
  v_released := public.ads_release_remaining(v_c.id, 'release:withdraw:' || v_c.id::text || ':' || v_c.version::text, 'Withdrawn by advertiser');
  update public.ad_campaigns set status = 'DRAFT', version = version + 1, updated_at = now() where id = v_c.id;
  update public.ad_moderation_cases set status = 'RESOLVED', decision = 'ACKNOWLEDGED', resolved_at = now(), note = 'Withdrawn by advertiser'
  where campaign_id = v_c.id and status = 'OPEN' and kind = 'CAMPAIGN_REVIEW';
  perform public.ads_audit('campaign.withdrawn', p_account_id, 'ad_campaign', v_c.id, jsonb_build_object('released_cents', v_released));
  return jsonb_build_object('status', 'DRAFT', 'released_cents', v_released);
end;
$$;
revoke all on function public.ads_withdraw_campaign(uuid, uuid) from public, anon;
grant execute on function public.ads_withdraw_campaign(uuid, uuid) to authenticated;

create or replace function public.ads_set_campaign_paused(p_account_id uuid, p_campaign_id uuid, p_paused boolean)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_c public.ad_campaigns%rowtype;
  v_next text;
begin
  perform public.ads_require(p_account_id, 'campaigns.write');
  select * into v_c from public.ad_campaigns c where c.id = p_campaign_id and c.ad_account_id = p_account_id for update;
  if v_c.id is null then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  if p_paused then
    if v_c.status not in ('ACTIVE', 'APPROVED', 'LIMITED') then
      raise exception 'ads: only a running or approved campaign can be paused' using errcode = '22023';
    end if;
    v_next := 'PAUSED';
  else
    if v_c.status <> 'PAUSED' then
      raise exception 'ads: this campaign is not paused' using errcode = '22023';
    end if;
    if v_c.end_at <= now() then
      raise exception 'ads: this campaign has ended' using errcode = '22023';
    end if;
    v_next := case when v_c.start_at <= now() then 'ACTIVE' else 'APPROVED' end;
  end if;
  update public.ad_campaigns set status = v_next, version = version + 1, updated_at = now() where id = v_c.id;
  perform public.ads_audit(case when p_paused then 'campaign.paused' else 'campaign.resumed' end,
    p_account_id, 'ad_campaign', v_c.id, jsonb_build_object('from', v_c.status, 'to', v_next));
  return jsonb_build_object('status', v_next);
end;
$$;
revoke all on function public.ads_set_campaign_paused(uuid, uuid, boolean) from public, anon;
grant execute on function public.ads_set_campaign_paused(uuid, uuid, boolean) to authenticated;

/** Ends a running campaign now and returns the unspent reserve to the available balance. */
create or replace function public.ads_end_campaign(p_account_id uuid, p_campaign_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_c public.ad_campaigns%rowtype;
  v_released bigint;
begin
  perform public.ads_require(p_account_id, 'campaigns.write');
  select * into v_c from public.ad_campaigns c where c.id = p_campaign_id and c.ad_account_id = p_account_id for update;
  if v_c.id is null then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  if v_c.status not in ('APPROVED', 'ACTIVE', 'PAUSED', 'LIMITED') then
    raise exception 'ads: only an approved campaign can be ended' using errcode = '22023';
  end if;
  v_released := public.ads_release_remaining(v_c.id, 'release:end:' || v_c.id::text, 'Ended by advertiser');
  update public.ad_campaigns set status = 'COMPLETED', version = version + 1, updated_at = now() where id = v_c.id;
  perform public.ads_audit('campaign.ended', p_account_id, 'ad_campaign', v_c.id, jsonb_build_object('released_cents', v_released));
  return jsonb_build_object('status', 'COMPLETED', 'released_cents', v_released);
end;
$$;
revoke all on function public.ads_end_campaign(uuid, uuid) from public, anon;
grant execute on function public.ads_end_campaign(uuid, uuid) to authenticated;

/**
 * Changes the budget of an approved/running campaign. Raising it reserves the difference
 * (refused if the balance cannot cover it); lowering it releases the difference, but never
 * below what has already been spent.
 */
create or replace function public.ads_change_campaign_budget(
  p_account_id uuid, p_campaign_id uuid, p_budget_cents bigint, p_expected_version integer
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_c public.ad_campaigns%rowtype;
  v_b public.ad_campaign_budgets%rowtype;
  v_new_total bigint;
  v_delta bigint;
  v_days bigint;
begin
  perform public.ads_require(p_account_id, 'campaigns.write');
  select * into v_c from public.ad_campaigns c where c.id = p_campaign_id and c.ad_account_id = p_account_id for update;
  if v_c.id is null then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  if v_c.status not in ('APPROVED', 'ACTIVE', 'PAUSED', 'LIMITED') then
    raise exception 'ads: change the budget in the draft instead' using errcode = '22023';
  end if;
  if p_expected_version is not null and p_expected_version <> v_c.version then
    raise exception 'ads: this campaign was changed in another window; reload to continue' using errcode = '40001';
  end if;
  if p_budget_cents is null or p_budget_cents <= 0 or p_budget_cents > 100000000 then
    raise exception 'ads: budget out of range' using errcode = '22023';
  end if;
  v_new_total := public.ads_campaign_total_cents(v_c.budget_type, p_budget_cents, v_c.start_at, v_c.end_at);
  v_days := greatest(1, ceil(extract(epoch from (v_c.end_at - v_c.start_at)) / 86400.0)::bigint);
  if v_new_total / v_days < public.ads_setting_int('billing.min_daily_budget_cents', 500) then
    raise exception 'ads: the budget is below the daily minimum' using errcode = '22023';
  end if;

  perform 1 from public.ad_ledger_accounts l where l.ad_account_id = p_account_id for update;
  select * into v_b from public.ad_campaign_budgets b where b.campaign_id = v_c.id for update;
  if v_new_total < v_b.spent_cents then
    raise exception 'ads: the budget cannot be lower than what has already been spent' using errcode = '22023';
  end if;
  v_delta := v_new_total - v_b.total_budget_cents;

  if v_delta > 0 then
    begin
      perform public.ads_ledger_post(p_account_id, v_c.id, 'RESERVE', v_delta,
        'reserve:budget:' || v_c.id::text || ':' || v_c.version::text, null, 'Budget increased');
    exception when sqlstate '22023' then
      raise exception 'ads: add funds to raise this budget' using errcode = '22023';
    end;
  elsif v_delta < 0 then
    perform public.ads_ledger_post(p_account_id, v_c.id, 'RELEASE', least(-v_delta, v_b.reserved_cents),
      'release:budget:' || v_c.id::text || ':' || v_c.version::text, null, 'Budget decreased');
  end if;

  update public.ad_campaign_budgets set total_budget_cents = v_new_total, updated_at = now() where campaign_id = v_c.id;
  update public.ad_campaigns set budget_cents = p_budget_cents, version = version + 1, updated_at = now() where id = v_c.id;
  perform public.ads_audit('campaign.budget_changed', p_account_id, 'ad_campaign', v_c.id,
    jsonb_build_object('from_total_cents', v_b.total_budget_cents, 'to_total_cents', v_new_total));
  return jsonb_build_object('total_cents', v_new_total);
end;
$$;
revoke all on function public.ads_change_campaign_budget(uuid, uuid, bigint, integer) from public, anon;
grant execute on function public.ads_change_campaign_budget(uuid, uuid, bigint, integer) to authenticated;

/**
 * Records delivered spend against a campaign reserve. SERVICE ROLE ONLY — the Phase 3 event
 * pipeline calls it with BATCHED, already-deduplicated billable totals (one call per campaign
 * per aggregation window, keyed by the batch id), never once per impression.
 *
 * Spend is clamped to what is still reserved, so concurrent batches can never overspend a
 * budget: the reserve row lock serializes them and the last one is charged only the remainder.
 */
create or replace function public.ads_record_spend(p_campaign_id uuid, p_amount_cents bigint, p_batch_id text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_account uuid;
  v_reserved bigint;
  v_charge bigint;
begin
  if p_amount_cents is null or p_amount_cents <= 0 or p_batch_id is null or char_length(p_batch_id) not between 8 and 150 then
    raise exception 'ads: invalid spend batch' using errcode = '22023';
  end if;
  select b.ad_account_id into v_account from public.ad_campaign_budgets b where b.campaign_id = p_campaign_id;
  if v_account is null then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  perform 1 from public.ad_ledger_accounts l where l.ad_account_id = v_account for update;

  -- Replay of the same batch returns the original charge.
  if exists (select 1 from public.ad_ledger_entries e where e.idempotency_key = 'spend:' || p_batch_id) then
    return (select jsonb_build_object('charged_cents', e.amount_cents, 'replayed', true)
            from public.ad_ledger_entries e where e.idempotency_key = 'spend:' || p_batch_id);
  end if;

  select b.reserved_cents into v_reserved from public.ad_campaign_budgets b where b.campaign_id = p_campaign_id for update;
  v_charge := least(p_amount_cents, v_reserved);
  if v_charge > 0 then
    perform public.ads_ledger_post(v_account, p_campaign_id, 'SPEND', v_charge, 'spend:' || p_batch_id, p_batch_id, 'Delivered');
  end if;
  if v_reserved - v_charge <= 0 then
    update public.ad_campaigns set status = 'COMPLETED', updated_at = now(), version = version + 1
    where id = p_campaign_id and status in ('ACTIVE', 'LIMITED', 'PAUSED', 'APPROVED');
  end if;
  return jsonb_build_object('charged_cents', v_charge, 'exhausted', v_reserved - v_charge <= 0, 'replayed', false);
end;
$$;
revoke all on function public.ads_record_spend(uuid, bigint, text) from public, anon, authenticated;
grant execute on function public.ads_record_spend(uuid, bigint, text) to service_role;

-- ---------------------------------------------------------------------------
-- 11. Deposit RPCs
-- ---------------------------------------------------------------------------

/**
 * Starts a deposit. The advertiser chooses HOW MUCH to prepay (bounded by settings); nothing
 * else about money comes from the client. Returns the row the Worker turns into a Stripe
 * Checkout Session.
 */
create or replace function public.ads_begin_deposit(p_account_id uuid, p_amount_cents bigint)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_account public.ad_accounts%rowtype;
  v_min bigint := public.ads_setting_int('billing.min_deposit_cents', 2000);
  v_max bigint := public.ads_setting_int('billing.max_deposit_cents', 1000000);
  v_id uuid;
begin
  perform public.ads_require(p_account_id, 'billing.write');
  select * into v_account from public.ad_accounts a where a.id = p_account_id;
  if p_amount_cents is null or p_amount_cents < v_min or p_amount_cents > v_max then
    raise exception 'ads: deposits must be between % and % cents', v_min, v_max using errcode = '22023';
  end if;
  if (select count(*) from public.ad_payments p
      where p.ad_account_id = p_account_id and p.status = 'PENDING' and p.created_at > now() - interval '1 hour') >= 5 then
    raise exception 'ads: too many unfinished payments; complete or wait for one to expire' using errcode = '54000';
  end if;
  insert into public.ad_payments (ad_account_id, amount_cents, currency, created_by)
  values (p_account_id, p_amount_cents, v_account.currency, auth.uid())
  returning id into v_id;
  perform public.ads_audit('payment.started', p_account_id, 'ad_payment', v_id, jsonb_build_object('amount_cents', p_amount_cents));
  return jsonb_build_object('payment_id', v_id, 'amount_cents', p_amount_cents, 'currency', v_account.currency,
    'account_name', v_account.name);
end;
$$;
revoke all on function public.ads_begin_deposit(uuid, bigint) from public, anon;
grant execute on function public.ads_begin_deposit(uuid, bigint) to authenticated;

create or replace function public.ads_attach_payment_session(p_payment_id uuid, p_session_id text)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  update public.ad_payments set provider_session_id = p_session_id
  where id = p_payment_id and status = 'PENDING' and provider_session_id is null;
end;
$$;
revoke all on function public.ads_attach_payment_session(uuid, text) from public, anon, authenticated;
grant execute on function public.ads_attach_payment_session(uuid, text) to service_role;

/**
 * Called from the signature-verified Stripe webhook. Idempotent: the payment row is locked,
 * a second delivery sees SUCCEEDED and returns, and the ledger key 'deposit:<session>' makes a
 * duplicate credit impossible even if two deliveries race.
 * The amount and currency Stripe actually collected must equal what was started.
 */
create or replace function public.ads_complete_deposit(
  p_payment_id uuid, p_session_id text, p_amount_cents bigint, p_currency text, p_payment_intent text
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_p public.ad_payments%rowtype;
  v_post jsonb;
begin
  select * into v_p from public.ad_payments where id = p_payment_id for update;
  if v_p.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unknown_payment');
  end if;
  if v_p.status = 'SUCCEEDED' then
    return jsonb_build_object('ok', true, 'replayed', true);
  end if;
  if v_p.status <> 'PENDING' and v_p.status <> 'EXPIRED' then
    return jsonb_build_object('ok', false, 'reason', 'not_pending');
  end if;
  if (v_p.provider_session_id is not null and v_p.provider_session_id <> p_session_id)
     or v_p.amount_cents <> p_amount_cents or v_p.currency <> upper(p_currency) then
    insert into public.ad_moderation_cases (kind, ad_account_id, note)
    values ('BILLING_REVIEW', v_p.ad_account_id, 'Stripe amount/currency/session mismatch for payment ' || v_p.id::text);
    return jsonb_build_object('ok', false, 'reason', 'mismatch');
  end if;

  v_post := public.ads_ledger_post(v_p.ad_account_id, null, 'DEPOSIT', v_p.amount_cents,
    'deposit:' || p_session_id, p_session_id, 'Card deposit');
  update public.ad_payments
     set status = 'SUCCEEDED', provider_session_id = p_session_id, provider_payment_intent = p_payment_intent,
         completed_at = now(), ledger_transaction_id = (v_post ->> 'transaction_id')::uuid
   where id = v_p.id;
  perform public.ads_audit('payment.succeeded', v_p.ad_account_id, 'ad_payment', v_p.id,
    jsonb_build_object('amount_cents', v_p.amount_cents), 'system');
  return jsonb_build_object('ok', true, 'replayed', false);
end;
$$;
revoke all on function public.ads_complete_deposit(uuid, text, bigint, text, text) from public, anon, authenticated;
grant execute on function public.ads_complete_deposit(uuid, text, bigint, text, text) to service_role;

create or replace function public.ads_expire_deposit(p_session_id text)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  update public.ad_payments set status = 'EXPIRED', completed_at = now()
  where provider_session_id = p_session_id and status = 'PENDING';
end;
$$;
revoke all on function public.ads_expire_deposit(text) from public, anon, authenticated;
grant execute on function public.ads_expire_deposit(text) to service_role;

/**
 * Provider-side reversal (refund issued in Stripe, or a dispute). p_total_reversed_cents is
 * Stripe's CUMULATIVE figure, so only the increase since the last call is posted: redelivered
 * or out-of-order events cannot double-debit. The balance may go negative here (the money may
 * already be spent); running campaigns are paused and staff get a billing case.
 */
create or replace function public.ads_record_payment_reversal(
  p_payment_intent text, p_total_reversed_cents bigint, p_kind text, p_provider_ref text
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_p public.ad_payments%rowtype;
  v_delta bigint;
begin
  if p_kind not in ('refund', 'dispute') then
    raise exception 'ads: invalid reversal kind' using errcode = '22023';
  end if;
  select * into v_p from public.ad_payments where provider_payment_intent = p_payment_intent for update;
  if v_p.id is null then
    return jsonb_build_object('ok', false, 'reason', 'unknown_payment');
  end if;
  v_delta := least(p_total_reversed_cents, v_p.amount_cents) - v_p.refunded_cents;
  if v_delta <= 0 then
    return jsonb_build_object('ok', true, 'replayed', true);
  end if;

  perform public.ads_ledger_post(v_p.ad_account_id, null, 'REFUND', v_delta,
    'reversal:' || v_p.id::text || ':' || (v_p.refunded_cents + v_delta)::text, p_provider_ref,
    'Provider ' || p_kind, 1, true);
  update public.ad_payments
     set refunded_cents = refunded_cents + v_delta,
         status = case when p_kind = 'dispute' then 'DISPUTED' else 'REFUNDED' end
   where id = v_p.id;

  if (select l.available_cents from public.ad_ledger_accounts l where l.ad_account_id = v_p.ad_account_id) < 0 then
    update public.ad_campaigns set status = 'PAUSED', version = version + 1, updated_at = now()
    where ad_account_id = v_p.ad_account_id and status in ('ACTIVE', 'APPROVED', 'LIMITED');
  end if;
  insert into public.ad_moderation_cases (kind, ad_account_id, note)
  values ('BILLING_REVIEW', v_p.ad_account_id, 'Provider ' || p_kind || ' of ' || v_delta::text || ' cents on payment ' || v_p.id::text);
  perform public.ads_audit('payment.reversed', v_p.ad_account_id, 'ad_payment', v_p.id,
    jsonb_build_object('kind', p_kind, 'amount_cents', v_delta), 'system');
  return jsonb_build_object('ok', true, 'replayed', false, 'reversed_cents', v_delta);
end;
$$;
revoke all on function public.ads_record_payment_reversal(text, bigint, text, text) from public, anon, authenticated;
grant execute on function public.ads_record_payment_reversal(text, bigint, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 12. Lifecycle tick (pg_cron, every 5 minutes)
-- ---------------------------------------------------------------------------

create or replace function public.ads_lifecycle_tick()
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_row record;
  v_started integer := 0;
  v_completed integer := 0;
begin
  update public.ad_campaigns c set status = 'ACTIVE', updated_at = now(), version = version + 1
  from public.ad_accounts a
  where a.id = c.ad_account_id and c.status = 'APPROVED'
    and c.start_at <= now() and c.end_at > now()
    and a.verification_level not in ('SUSPENDED', 'RESTRICTED');
  get diagnostics v_started = row_count;

  for v_row in
    select c.id, c.ad_account_id from public.ad_campaigns c
    where c.status in ('APPROVED', 'ACTIVE', 'PAUSED', 'LIMITED') and c.end_at <= now()
    order by c.end_at limit 500
  loop
    perform public.ads_release_remaining(v_row.id, 'release:end:' || v_row.id::text, 'Campaign ended');
    update public.ad_campaigns set status = 'COMPLETED', updated_at = now(), version = version + 1 where id = v_row.id;
    v_completed := v_completed + 1;
  end loop;

  delete from public.ads_sso_grants where expires_at < now() - interval '1 day';
  update public.ad_account_invitations set status = 'expired' where status = 'pending' and expires_at <= now();
  update public.ad_payments set status = 'EXPIRED', completed_at = now()
  where status = 'PENDING' and created_at < now() - interval '2 days';

  return jsonb_build_object('started', v_started, 'completed', v_completed);
end;
$$;
revoke all on function public.ads_lifecycle_tick() from public, anon, authenticated;
grant execute on function public.ads_lifecycle_tick() to service_role;

do $cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('ads-lifecycle-tick', '*/5 * * * *', 'select public.ads_lifecycle_tick();');
  end if;
end;
$cron$;

NOTIFY pgrst, 'reload schema';
