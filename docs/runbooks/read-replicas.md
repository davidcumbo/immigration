# Runbook — Read Replicas + API load balancer

Goal: split HIMMIH's read load off the Primary Postgres (LARGE, `eu-west-1`) so 100k
concurrent sessions do not pin every GET on one instance.

## Topology

```
Browser / Worker
 └─ SUPABASE_URL = https://aqntoiismiwfjnknjhyk-all.supabase.co   ← API load balancer
     ├─ Data API GET  (table select, RPC with get:true)  → nearest Read Replica (or Primary)
     ├─ Data API non-GET (POST/PATCH/DELETE, RPC POST)   → Primary
     └─ Auth / Realtime / Storage                        → Primary (LB forwards; no geo yet)

Worker Hyperdrive (env.HYPERDRIVE) → tunnel → Primary only
  (edge writes: engagement fold, fan-out, pool refresh — never a replica)
```

Vanity custom domain `https://himmih.supabase.co` does **not** go through the load balancer
(Supabase docs). Do not point production `SUPABASE_URL` / `VITE_SUPABASE_URL` at the vanity
host while replicas are the capacity plan.

## Current inventory

| Piece | Value |
| --- | --- |
| Primary | `aqntoiismiwfjnknjhyk`, region `eu-west-1`, compute LARGE |
| Load balancer | `https://aqntoiismiwfjnknjhyk-all.supabase.co` |
| Replica script | `node scripts/supabase-read-replicas.mjs` |
| Worker var | `wrangler.worker.jsonc` → `SUPABASE_URL` = LB host |
| Read RPCs | `REPLICA_SAFE_READ_RPCS` auto-GET in `worker/supabaseRpc.ts`; shared-read DO + pool PostgREST also GET |

## Prerequisites

1. Compute ≥ Small (HIMMIH is on LARGE).
2. **PITR enabled** (`pitr_7`+). Without it, `POST …/read-replicas/setup` can answer **204** and still never create a customer Read Replica. `setup --yes` enables `pitr_7` first (~$100/mo).
3. Physical backups present (`walg_enabled` — already true).

## Commands

```sh
# what the Management API sees
node scripts/supabase-read-replicas.mjs status

# plan / create (PITR 7d + replica at Primary compute size)
node scripts/supabase-read-replicas.mjs setup --region eu-central-1
node scripts/supabase-read-replicas.mjs setup --region eu-central-1 --yes

# remove (redirect clients off -all BEFORE removing the last replica)
node scripts/supabase-read-replicas.mjs remove --id <database_identifier> --yes
```

Token: `SUPABASE_ACCESS_TOKEN` or gitignored `.mcp.json` (never printed). Needs
`infra_read_replicas_write`.

## Client / Vite

Set `VITE_SUPABASE_URL=https://aqntoiismiwfjnknjhyk-all.supabase.co` for production builds.
Browser `.from().select()` is already GET (hits replicas). Browser `.rpc()` stays POST unless
the call site passes `{ get: true }` — prefer Worker-fronted reads for hot paths.

## Replication lag

Replicas are asynchronous. Do not read-your-writes through a replica for money paths,
upload completion, or anything that must see a row just written on Primary. Those stay POST
(Primary) or go through Hyperdrive.

## Rollback

1. Point `SUPABASE_URL` and `VITE_SUPABASE_URL` back to `https://himmih.supabase.co` (or the
   project primary URL).
2. Deploy the Worker.
3. `node scripts/supabase-read-replicas.mjs remove --id … --yes` for each replica.
4. Confirm the `-all` host stops answering once the last replica is gone.

## Capacity note

A Read Replica on LARGE roughly doubles read headroom for GET traffic; it does **not** help
write/Auth pressure. Keep Redis caches and the Home session overlay — replicas amplify those
cuts, they do not replace them.
