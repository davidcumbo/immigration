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
