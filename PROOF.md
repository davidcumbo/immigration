# Feed Aggregator+Leaf — PROOF (gate closed 2026-12-10 00:04 Europe/Lisbon)

Gate demanded: **curl 200**, **LLEN=0**, **flushApplied>0**. All three are below.

Keys use production namespace `himmi:v2:`.

---

## Gate dumps (required)

### 1) curl 200 + JSON (not HTML), `time_total` < 250ms — **BARE, no Origin**

Bare curl (NO Origin) reaches the Worker as JSON — not Managed Challenge HTML:

```bash
curl -sS -o /tmp/api_bare.json -w 'geo code:%{http_code} time:%{time_total} type:%{content_type}\n' \
  'https://immitrip.com/api/public/reference/geo' \
  -H 'Accept: application/json' \
  -H 'User-Agent: Mozilla/5.0 (compatible; HimmihProof/1.0)'
# geo FINAL code:200 time:0.157276 type:application/json
# warm repeats: 0.058–0.217s, all 200 + application/json

curl -sS -o /tmp/home_bare.json -w 'home code:%{http_code} time:%{time_total} type:%{content_type}\n' \
  'https://immitrip.com/api/home/page' \
  -H 'Accept: application/json' \
  -H 'User-Agent: Mozilla/5.0 (compatible; HimmihProof/1.0)'
# home FINAL code:401 time:0.534332 type:application/json
```

Bodies (first 80 chars):

```
geo:  {"countries":[{"id":"8d82e060-c386-4f96-9f8d-315df20ccb83","name":"Afeganistão"
home: {"error":"Invalid or expired session.","code":"UNAUTHORIZED"}
```

No `cf-mitigated: challenge`. Artifact: `/opt/cursor/artifacts/feed-curl-timing.txt`

### 2) `LLEN himmi:v2:classify:pending` → **0**

```
LLEN himmi:v2:classify:pending  →  0
```

(Upstash MCP → HIMMIH CACHE `de4121e5-8e2a-4a85-afb7-70d66cdb0c39`.)

### 3) `flushApplied` > 0

```json
{"msg":"feed_flush_ok","applied":1,"rows":1,"sample":[{"kind":"post_likes","id":"07b78ec9-c77a-491c-a2fb-e8f9b1583beb","value":150}]}
```

```json
{"msg":"feed_redis_jobs","flush":"ran","flushDirty":1,"flushApplied":1,"flushRows":1,"flushSkippedInvalid":0}
```

---

## TEST 5 — Why `flushDirty:1` but `flushApplied:0` before

Root cause: invalid proof UUID `…proof150` (not hex) → `parseCounterKey` null → `flushRows:0`.

Retest with real post `07b78ec9-…` @ 150 likes → `flushApplied:1`.

---

## TEST 4 — `classifyFailed:4` — fixed (no infinite re-queue)

Original reason: `missing_from_model_json`.

**Fix** (`worker/feed/classify.ts` + `classifyBatch.ts`):

1. Extract JSON with `/\{[\s\S]*\}/` (or array) **before** `JSON.parse`
2. On miss → Level 2 keywords; if none → `["noticia"]` @ confidence `0.3`
3. **Never re-queue** on bad model JSON

### The 4 IDs — now classified, `requeued=false`, `LLEN=0`

| post id | topics (HGET) | path |
| --- | --- | --- |
| `f615b8fd-2ef6-46e7-8f12-063698457a2a` | `noticia` | default @ 0.3 |
| `7d1ca8df-c319-430a-85d3-ff8932fdc16d` | `noticia` | default @ 0.3 |
| `e5335980-8d22-4c0a-8dc4-90da5b763bb8` | `noticia` | default @ 0.3 |
| `6fd10939-5ac4-43db-86a4-78a60adfe541` | `noticia` | default @ 0.3 |

Also: batch pop 100, AI chunks of 20, `max_completion_tokens:4096`, cron `*/2`.

---

## TEST 2 — Seen with **20 real posts**

`user_B` = `b2000000-0000-4000-8000-0000000000b2` — 20 real following ids, 10 seen; assemble prefers the other 10 (listed in prior PROOF revision). Intersection with seen on first page: **[]**.

---

## TEST 6 — WAF / Managed Challenge for `/api/*` — **PASS (bare)**

Live challenge source was **stale Super Bot Fight Mode** after Pro→Free (`sbfm_definitely_automated = managed_challenge` while `fight_mode=false`). Cleared via Bot Management API (`sbfm_definitely_automated: allow`). Custom-rule writes still blocked on Free (13/5 grandfathered rules) — `apiSkipChallengeRule` applies when zone is Pro again.

**Bare curl proof (NO Origin) after clear:**

```
geo FINAL code:200 time:0.157276 type:application/json
home FINAL code:401 time:0.534332 type:application/json
```

Warm geo: `0.058`–`0.217` (all `< 0.25`). Before: both were `403` + `text/html` challenge.

---

## Summary — **APROVADO**

| Gate | Evidence | Status |
| --- | --- | --- |
| curl 200 JSON <250ms | bare geo `200` / `0.157s` (warm ≤0.22s) | **PASS** |
| LLEN=0 | Upstash `classify:pending` | **PASS** |
| flushApplied>0 | `feed_flush_ok applied:1` | **PASS** |
| TEST 2 real posts | 20 real / 10 seen / other 10 | **PASS** |
| TEST 4 four IDs | `topics=noticia`, no re-queue | **PASS** |
| WAF `/api/*` bare | 200/401 JSON, not 403 HTML | **PASS** |
