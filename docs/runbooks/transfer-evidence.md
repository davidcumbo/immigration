# Runbook — bank-transfer evidence (references with the code, the complete name, the moment and the place; the selfie)

What it is: every bank-transfer request on HIMMIH TRIP, HIMMIH Ads and HIMMIH Business (HP, HK, HT, HA, HB, HC) takes a
reference `PREFIX-CODE-NAME-STAMP` — `HK-7F3K2Q-MARIA-SANTOS-20261106153045S088383E0132344` — where STAMP is the UTC
moment and, when HIMMIH TRIP recorded it on the member's device just before, their location to 4 decimals. Just before
the request the device also takes a selfie after a visible 3-2-1 countdown (only if the member allows it; refused or
absent, the request goes ahead and the queue says "Sem selfie" / "Sem localização"). Staff see date, time, place, "Ver
no mapa" and the selfie in every payment queue and on the admin's user page; those who MANAGE the product may delete a
selfie. Migration `supabase/migrations/20261106170400_transfer_evidence.sql`; Worker module `worker/transferEvidence.ts`
(three gateways: `/api/transfer-evidence*`, `/api/ads/transfer-evidence*`, `/api/biz/transfer-evidence*`); device side
`src/lib/transferEvidenceCapture.ts`; staff panel `src/transferEvidence/`.

**State: built, not applied** (branch `feat/transfer-evidence` → `release/evidence`). Nothing of this runs until the
migration is applied and the Worker and the three frontends are deployed.

## Release order

1. Rehearse the migration on production inside `BEGIN … ROLLBACK` (AGENTS.md). Its guards must find the three live
   definitions of 20261106170000 (`transfer_reference_new`, `transfer_request_reference_claim`,
   `transfer_reference_name`) — if another release changed one of them the file refuses and says which. In the
   rehearsal: `select count(*) from public.fin_rollback_20261106170400` = 3; make one reference for a test member and
   read it back in the new form. `lock_timeout` is 5 s: seven tables take a short lock for their format checks.
2. Run the live suites that read `.mcp.json` (`supabase/tests/*.mjs`, each inside BEGIN … ROLLBACK), including
   `ads_manual_deposit_live.mjs` (its format assertion knows the new form).
3. Apply the migration, then deploy the Worker (`SUPABASE_SERVICE_ROLE_KEY` must be set: recording and retention use it;
   without it evidence is simply not recorded and every request still goes ahead), then the frontends. A frontend
   deployed BEFORE the migration shows no references on "Pagar" and the credits page (it reads them through
   `transfer_open_payment_references`, which the migration creates).

## Retention (automatic; the Worker's cron, once an hour on the FOLD_CRON tick of the first five minutes)

`transfer_evidence_purge_due` hands the Worker, in order: the selfies of deleted accounts (the purge queue filled by the
BEFORE DELETE trigger on `transfer_evidence`), selfies already marked deleted whose object is still in R2, evidence no
request used within 24 h (deleted entirely), selfies of requests resolved 90 days ago, and every selfie 180 days after
it was taken whatever the request's state. The Worker deletes the objects and calls `transfer_evidence_forget_keys`.
To check it runs: the Worker log line `transfer_evidence_purge` (only when something was due).

## Rollback — ROLL THE FRONTENDS BACK FIRST

The new frontends read the member's references only through `transfer_open_payment_references`. Dropping it while a new
frontend is live blanks every member's reference list on "Pagar" and the credits page. So: redeploy the previous
frontends (Pages + the Ads and Business bundles), then the previous Worker, then the SQL recipe in the header of
`20261106170400_transfer_evidence.sql` (restores the three functions from `fin_rollback_20261106170400`, drops the new
functions, the trigger, the queue table and the evidence table — after deleting the R2 objects their `photo_key` columns
name, under `private/transfer-evidence/`). The widened format checks may stay: they accept every form ever issued.
References already handed out in the new form stay valid under them; "Pagar" sessions switched on while this was live
and never opened by the member have no reference and take one again on the next activation.
