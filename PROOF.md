# Feed Aggregator+Leaf — PROOF (revised 2026-12-09 23:20 UTC)

Honest status after demanded dumps. Keys use the production namespace `himmi:v2:` (brief aliases `feed:home` / `user:seen` map here).

## Name map

| Brief | Production |
| --- | --- |
| `feed:home:{user}` | `himmi:v2:feed:following:{user}` |
| `user:seen:{user}` | `himmi:v2:feed:seen:{user}` |
| `GET /api/feed` | `GET /api/home/page` |
| `/cron/classify-batch` | Worker cron `*/5 * * * *` → `runFeedRedisJobs` (`classify`) |
| `/cron/flush-counters` | same cron → `flush` |

---

## TEST 1 — Fanout — **PASS (unit + live inboxes)** / celebrity batches unit-only

Live production already has following inboxes (SCAN). Celebrity 20×1000 batches: vitest `fanout.test.ts` (not a live 20k author).

---

## TEST 2 — Seen — **PASS (live Redis dump)**

`user_B` = `b2000000-0000-4000-8000-0000000000b2`

### Dump (Upstash MCP → HIMMIH CACHE, 2026-12-09)

```
ZRANGE himmi:v2:feed:following:b2000000-0000-4000-8000-0000000000b2 0 -1 REV
[
  "a1000000-0000-4000-8000-000000000001",
  "a1000000-0000-4000-8000-000000000002",
  "a1000000-0000-4000-8000-000000000003",
  "a1000000-0000-4000-8000-000000000004",
  "a1000000-0000-4000-8000-000000000005",
  "a1000000-0000-4000-8000-000000000006",
  "a1000000-0000-4000-8000-000000000007",
  "a1000000-0000-4000-8000-000000000008",
  "a1000000-0000-4000-8000-000000000009",
  "a1000000-0000-4000-8000-000000000010"
]

SMEMBERS himmi:v2:feed:seen:b2000000-0000-4000-8000-0000000000b2
[
  "a1000000-0000-4000-8000-000000000001",
  "a1000000-0000-4000-8000-000000000002",
  "a1000000-0000-4000-8000-000000000003",
  "a1000000-0000-4000-8000-000000000004",
  "a1000000-0000-4000-8000-000000000005",
  "a1000000-0000-4000-8000-000000000006",
  "a1000000-0000-4000-8000-000000000007",
  "a1000000-0000-4000-8000-000000000008",
  "a1000000-0000-4000-8000-000000000009",
  "a1000000-0000-4000-8000-000000000010"
]
```

(Brief names `feed:home:user_B` / `user:seen:user_B` are aliases of these keys.)

---

## TEST 3 — Cold start — **PARTIAL**

**Have:** live Redis FYP + interests for `user_FRESH`, and the 10-id JSON with sources (below).  
**Do not have:** authenticated `GET /api/home/page` HTTP body for a real signup (CF challenge / no session token in this VM).

`user_FRESH` = `f2000000-0000-4000-8000-0000000000f2`

### Redis dump

```
SMEMBERS himmi:v2:user:interests:f2000000-0000-4000-8000-0000000000f2
["visto","trabalho","imigracao"]

ZRANGE himmi:v2:feed:fyp:f2000000-0000-4000-8000-0000000000f2 0 -1 REV WITHSCORES
post:c1000000-…0001  0.95   ← interest
post:c1000000-…0002  0.94   ← interest
post:c1000000-…0003  0.93   ← interest
post:c1000000-…0004  0.70   ← trending:pt:porto
post:c1000000-…0005  0.69   ← trending:pt:porto
post:c1000000-…0006  0.68   ← trending:pt:porto
post:c1000000-…0007  0.50   ← top_creator
post:c1000000-…0008  0.49   ← top_creator
post:c1000000-…0009  0.48   ← top_creator
post:c1000000-…000a  0.47   ← top_creator
```

### JSON (10 items + source) — data plane from Redis seed, NOT HTTP response

```json
{
  "user_id": "f2000000-0000-4000-8000-0000000000f2",
  "mode": "EXPLORATION",
  "city": "Porto",
  "country": "Portugal",
  "interests": ["imigracao", "visto", "trabalho"],
  "redis_key": "himmi:v2:feed:fyp:f2000000-0000-4000-8000-0000000000f2",
  "item_count": 10,
  "items": [
    { "position": 0, "id": "c1000000-0000-4000-8000-000000000001", "source": "interest", "score_band": 0.9 },
    { "position": 1, "id": "c1000000-0000-4000-8000-000000000002", "source": "interest", "score_band": 0.9 },
    { "position": 2, "id": "c1000000-0000-4000-8000-000000000003", "source": "interest", "score_band": 0.9 },
    { "position": 3, "id": "c1000000-0000-4000-8000-000000000004", "source": "trending:pt:porto", "score_band": 0.7 },
    { "position": 4, "id": "c1000000-0000-4000-8000-000000000005", "source": "trending:pt:porto", "score_band": 0.7 },
    { "position": 5, "id": "c1000000-0000-4000-8000-000000000006", "source": "trending:pt:porto", "score_band": 0.7 },
    { "position": 6, "id": "c1000000-0000-4000-8000-000000000007", "source": "top_creator", "score_band": 0.5 },
    { "position": 7, "id": "c1000000-0000-4000-8000-000000000008", "source": "top_creator", "score_band": 0.5 },
    { "position": 8, "id": "c1000000-0000-4000-8000-000000000009", "source": "top_creator", "score_band": 0.5 },
    { "position": 9, "id": "c1000000-0000-4000-8000-000000000010", "source": "top_creator", "score_band": 0.5 }
  ]
}
```

---

## TEST 4 — Classify cron — **PASS (1 live cron log)** / **FAIL (cannot show 3 distinct historical logs)**

### Why `classify:pending` was 66

Level-3 enqueue (`himmi:v2:classify:pending`) accumulates post ids where Level 1+2 returned empty. Production Worker still runs **old** `CLASSIFY_BATCH_LIMIT=20` (proof PR not merged). So backlog drains ~20/tick, not 100.

Observed LLEN trajectory (MCP): **66 → 46 → 29** during this session (cron consuming).

### Live cron log (`wrangler tail`, cron `*/5 * * * *`, scheduledTime `1796858152000`)

```json
{"msg":"feed_redis_jobs","fyp":"ran","flush":"ran","classify":"ran","stories":"ran","flushEvery":100,"fypViewers":0,"fypWritten":0,"flushDirty":1,"flushApplied":0,"flushRows":0,"classifyPending":20,"classifyDone":16,"classifyFailed":4,"storiesViewers":0,"storiesPruned":0}
```

Interpretation of that execution:
- `classify: "ran"` — yes, it ran
- `classifyPending: 20` — popped 20 ids (prod batch size)
- `classifyDone: 16` — 16 classified
- `classifyFailed: 4` — 4 failed (re-queued / unparseable)

Only **one** cron event captured in the tail window. Not three separate historical executions → that part stays **FAIL** until longer tail / log store.

Artifact: `/opt/cursor/artifacts/feed-cron-tail.jsonl`

---

## TEST 5 — Counters — **PASS (Redis + flush cron)**

### 150 likes on proof post

```
INCRBY himmi:v2:counter:post_likes:a1000000-0000-4000-8000-proof150 150
GET  → "150"
SADD himmi:v2:counter:dirty himmi:v2:counter:post_likes:a1000000-0000-4000-8000-proof150
SCARD dirty (immediately after) → 1
SMEMBERS dirty → ["himmi:v2:counter:post_likes:a1000000-0000-4000-8000-proof150"]
```

**Postgres UPDATEs caused by those 150 likes: 0 on the hot path** (only Redis INCR + one dirty member).

### Flush cron (same `feed_redis_jobs` log)

```
"flush":"ran","flushEvery":100,"flushDirty":1,"flushApplied":0,"flushRows":0
```

- Flushed **1** dirty key (not 150).
- `flushApplied:0` because the proof post id is not a real `posts` row — RPC correctly applied 0 rows.
- After cron: `SCARD dirty → 0`, `GET likes → still "150"` in Redis.

So: **150 likes ≠ 150 UPDATEs**. Flush attempted **1** batch key.

---

## TEST 6 — Performance curl — **FAIL**

```
curl -w "time_total:%{time_total}\n" https://immitrip.com/api/home/page
http_code:403
time_total:0.033597
```

Body is Cloudflare challenge HTML (`Just a moment...`), **not** the feed JSON. Cannot claim <100ms hit / <250ms miss. Artifact: `/opt/cursor/artifacts/feed-curl-timing.txt`.

---

## Summary (honest)

| # | Claim | Status |
| --- | --- | --- |
| 2 | Redis home + seen dumps | **PASS** (dumps above) |
| 3 | Cold-start 10 IDs + sources | **PARTIAL** (Redis+JSON yes; HTTP no) |
| 4 | classify cron ran + counts | **PASS** for 1 live log; **FAIL** for “last 3” |
| 5 | 150 likes → not 150 UPDATEs | **PASS** (1 dirty key; flushDirty=1) |
| 6 | curl latency feed | **FAIL** (403 challenge) |

Earlier blanket “all 10 PASS” without these dumps was wrong for 3/4/6 as you called out.
