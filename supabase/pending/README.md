# Reviewed migrations waiting for a code deploy

These files passed review but must not be applied before the code they depend on is in production.
They live outside `supabase/migrations/` so no tool applies them by accident. Move a file back into
`supabase/migrations/` (keeping its version, which must still be higher than the latest one recorded
in production) in the same change that ships its code, then rehearse and apply it as usual.

- `20261107190600_shorts_rpcs_worker_only.sql` — closes the unsigned Shorts completion functions.
  Needs the Worker to call `shorts_complete_upload_signed` / `shorts_attach_media_signed`
  (worker/index.ts, HMAC like worker/ai/refundSignature.ts). It refuses to run until one upload has
  gone through the signed path.
- `20261107191100_second_factor_member_tables.sql` — the restrictive "second factor when enrolled"
  policy on 49 member tables. Needs the client's second-factor gate to run before the profile and
  deactivation screens (src/App.tsx) and the Worker to answer `MFA_REQUIRED` on member routes.

## Fase 1 — Panfilo agent (PR: feat/fase1-agente-real, draft, Dec 2026)

Apply in January 2027, in this order, after the Fase 1 runtime is deployed.
Nothing here is applied by the Fase 1 PR itself.

- `20261228090000_panfilo_regulatory_embeddings_hnsw.sql` — HNSW index (cosine)
  on `panfilo_regulatory_embeddings.embedding` + the `panfilo_match_regulatory_sections`
  RPC. The new `VectorRegulationSearch` adapter calls the RPC; without it the
  adapter falls back to lexical search and says so. After applying, run the
  backfill below — until then the corpus has vectors for no section.
- `20261228100000_panfilo_chat_sessions.sql` — `panfilo_chat_sessions`: chat
  sessions as an entity (title, status, rolling summary), Social + Business
  surfaces separated by the `surface` column. RLS: tenant members read,
  own rows write.
- `20261228110000_panfilo_long_term_memory.sql` — `panfilo_user_memories`
  (facts / preferences / summaries, 1536-dim embeddings, HNSW index, match
  RPC) + `panfilo_session_summaries` (periodic per-session summaries).
  Memory RLS is strictly own-rows.
- `20261228120000_leads.sql` — generic `leads` table + `lead_events` audit:
  capture → qualify → send to a partner with consent, for immigration leads
  AND business/ads leads (organisation, advertiser account, campaign,
  partner type). A row can only reach `sent_to_partner` when `consent_given`
  is true (CHECK constraint). Role enforcement (who may mark a lead sent)
  still needs a SECURITY DEFINER RPC in January — tenant-membership RLS
  cannot tell a client from a consultant (same gap as `panfilo_approvals`).
  Until that RPC exists, only the Worker / service role should move leads
  to `sent_to_partner`.
- `backfill-regulatory-embeddings.py` — stdlib-only script that embeds every
  regulatory section without an embedding and upserts it. Idempotent; safe
  to re-run. Needs `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
  `EMBEDDINGS_URL`, `EMBEDDINGS_TOKEN`, `EMBEDDINGS_MODEL` (1536-dim).
  Run with `--dry-run` first. Note the script pages sections with
  `limit=1000`; for a corpus above that, run it repeatedly until it
  reports 0 missing.

January checklist for these four: (1) deploy the Fase 1 runtime; (2) apply
the migrations in order and confirm the RPCs answer; (3) run the backfill
until 0 missing; (4) set `EMBEDDINGS_URL` / `EMBEDDINGS_TOKEN` and
`GOVERNMENT_SEARCH_ADAPTER=live` in the runtime secrets; (5) set the Azure
Document Intelligence endpoint + key; (6) verify `/healthz` reports
`langgraph_postgres` (not `langgraph_memory_degraded`) and the RAG answers
cite section excerpts with `retrieval: "vector"`.
## Fase 0 (2026-12-28) — Panfilo role RLS + second factor

Two prepared migrations, from the 2026-12-28 security audits (C-1, C-6). Neither is applied yet.
They change who can read and write Panfilo cases, and they cover HIMMIH Business tenants too
(Davi, 2026-12-28: Panfilo runs on business.immitrip.com as well as on the Social).

- `20261228120000_panfilo_role_rls.sql` — role-scoped RLS for the Panfilo tables
  (`panfilo_approvals`, `panfilo_cases`, `panfilo_documents`, `panfilo_case_checklist_items`,
  `panfilo_tasks`, plus tenants/members/ai_runs/audit_logs): the five MVP `FOR ALL` policies go
  away, `authenticated` keeps SELECT only and only where a policy allows it, and all writes go
  through SECURITY DEFINER RPCs. New tenant roles `advertiser` and `partner` (business tenants
  only — the tenant IS the company). HITL guards: nobody decides their own approval request,
  and on a business tenant the decider must be external to the owning organization. Also adds
  the missing Ads campaign write path with a status guard (a campaign written through PostgREST
  can never become APPROVED or ACTIVE) and the buyer/seller read policy on `market_purchases`.
- `20261228120001_panfilo_second_factor.sql` — the restrictive `second_factor_when_enrolled`
  policy on the 9 Panfilo tables above. Same pattern as `20261107191100`. Business/Ads tables
  are deliberately excluded (their sessions are magic-link aal1 by construction).

### Apply order (January)

1. Ship the Fase 0 PR first (code in production: frontend writes via RPC/Worker, the Panfilo
   Worker reserves AI turns, the edge no longer rewrites refusals).
2. Rehearse `20261228120000` inside `BEGIN … ROLLBACK` on a staging copy, then apply it.
3. Run `node supabase/tests/panfilo_cases_authorization.mjs` (updated: seed `requested_by = b`,
   plus the self-decide check) and `node supabase/tests/panfilo_role_rls_fase0.mjs` (new:
   client isolation, no direct writes, consultant decides, Business advertiser isolation,
   external-decider rule, Ads campaign guard, market purchases read).
4. Run the existing Business and Ads live suites (`run_business_db_tests.sh`,
   `run_ads_db_tests.sh`) — the RLS migration touches their tables' grants/policies.
5. Rehearse `20261228120001` inside `BEGIN … ROLLBACK`, then apply it.
6. Re-run the two Panfilo suites plus `run_second_factor_db_tests.sh`.

### Before applying `20261228120000` — greps that must come back empty

The frontend and the Worker must no longer write Panfilo rows directly, or the migration
breaks the case flow on purpose (that is the point — but break it by deployment, not by
surprise):

```
rg "from\('panfilo_(cases|documents|case_checklist_items|tasks|approvals)'\)" src worker
rg "\.insert\(|\.upsert\(|\.update\(|\.delete\(\)" src/lib/panfiloCases.ts
```

Known direct writers to move first: `src/lib/panfiloCases.ts` (`seedChecklistFromTemplate`
upsert on checklist items, `uploadCaseDocument` insert on documents) and
`worker/panfilo/runtimeTurn.ts` (`businessCaseId` POST on `panfilo_cases`). Each needs an
RPC or a Worker endpoint before this migration lands.

### Before applying — list the current Business policies

This migration only ADDS policies on Business tables; it never drops one it did not read.
Policies are OR-ed, so a leftover permissive policy would silently defeat the new Ads
status guard. Run this before applying and drop any conflicting policy explicitly:

```sql
select tablename, policyname, cmd, permissive, roles, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename in ('ad_campaigns', 'ad_sets', 'ad_units', 'ad_creatives',
                    'ad_media_assets', 'market_purchases', 'market_items',
                    'organization_relocation_cases', 'talent_jobs')
order by tablename, policyname;
```

The migration itself also RAISES NOTICE with the policies present on the Ads/market tables
at apply time — read the apply log.

### Rollback for `20261228120000`

Re-create the five MVP `FOR ALL` policies and drop the new ones, in one transaction:

```sql
begin;
drop policy if exists panfilo_cases_select on public.panfilo_cases;
drop policy if exists panfilo_documents_select on public.panfilo_documents;
drop policy if exists panfilo_checklist_select on public.panfilo_case_checklist_items;
drop policy if exists panfilo_tasks_select on public.panfilo_tasks;
drop policy if exists panfilo_approvals_select on public.panfilo_approvals;
drop policy if exists panfilo_ai_runs_select on public.panfilo_ai_runs;
drop policy if exists panfilo_audit_select on public.panfilo_audit_logs;
create policy panfilo_cases_all on public.panfilo_cases
  for all using (panfilo_is_tenant_member(tenant_id))
  with check (panfilo_is_tenant_member(tenant_id));
create policy panfilo_documents_all on public.panfilo_documents
  for all using (panfilo_is_tenant_member(tenant_id))
  with check (panfilo_is_tenant_member(tenant_id));
create policy panfilo_checklist_all on public.panfilo_case_checklist_items
  for all using (panfilo_is_tenant_member(tenant_id))
  with check (panfilo_is_tenant_member(tenant_id));
create policy panfilo_tasks_all on public.panfilo_tasks
  for all using (panfilo_is_tenant_member(tenant_id))
  with check (panfilo_is_tenant_member(tenant_id));
create policy panfilo_approvals_all on public.panfilo_approvals
  for all using (panfilo_is_tenant_member(tenant_id))
  with check (panfilo_is_tenant_member(tenant_id));
create policy panfilo_ai_runs_select on public.panfilo_ai_runs
  for select using (panfilo_is_tenant_member(tenant_id));
create policy panfilo_audit_select on public.panfilo_audit_logs
  for select using (panfilo_is_tenant_member(tenant_id));
commit;
```

The HITL guards (`cannot_decide_own_request`, `business_decider_must_be_external`), the
`advertiser`/`partner` roles and the Ads write policies are safe to keep after a rollback —
they only narrow access.

Rollback for `20261228120001` is in that file's header (drop the nine policies).

### Open items for January

- The org → marketplace-seller link is not verified in code (`market_items.seller_id` points
  at `profiles`, not at organizations), so no org-scoped policy was added for `market_items`.
  Seller writes through PostgREST stay revoked by design; sales go through RPC/service-role.
- The public jobs board stays RPC-only (`talent_list_open_jobs`); no public SELECT was added.
- The Ads campaign guard is checked by policy definition in
  `supabase/tests/panfilo_role_rls_fase0.mjs` (check 8); live behaviour of the guard (an
  advertiser editing a real campaign) belongs to the ads suite, which owns the
  `business_profiles` seed.
- An external decider for a business case still needs to exist as a tenant member with a
  staff role (consultant/lawyer) who is not in the owning organization; confirm the
  onboarding flow creates one, or business approvals stall.

