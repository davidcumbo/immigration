# AUDIT — Trust, Moderation & Safety (Phase 0)

**Status: PHASE 0 ONLY — no implementation. Awaiting owner approval before Phase 1.**  
**Date:** 2026-12-15 (Europe/Lisbon)  
**Platform tip audited:** `6119153edd96296642f745d9fb8c06beb0c2a5c3` (`origin/main` at audit start)  
**Platform version (tip):** see `PLATFORM_VERSION.md` on that commit  
**Project:** Supabase `aqntoiismiwfjnknjhyk` · Pages `immi7` · Worker `immigration`  
**Companion evidence:** `AUDIT_BACKUP_E_SCHEMA.md` (2026-12-14 live table counts); `docs/ops/public_tables_inventory_2026-12-14.csv`

This document is **read-only evidence**. Phases 1–3 of the Trust/Safety programme must not start until the owner approves this report in writing.

---

## [CRITICAL] findings (read first)

| ID | Finding | Why critical |
|---|---|---|
| **C1** | **DM flood window.** DB backstop allows **150 direct messages / minute / account** (`enforce_write_rate_limit('direct_message_insert', '150', '60')`). There is **no trust level**, no “3 DMs/day for new accounts”, and **no “receiver must reply before second link”** rule. A brand-new account can mass-DM. | Harassment, visa/job scam outreach at scale |
| **C2** | **Specialist “verification” has no identity documents in private R2.** `specialist_verifications` stores text fields (legal name, tax ID, optional registration/website) + optional GPS. **No ID photo, no selfie, no profession proof file.** Staff approve from text + location policies (mostly OFF). | Fake specialist → paid consultation / visa scam |
| **C3** | **AI comment moderation does not enforce.** `immigration-social` classifies comments into `moderation_log` only. A `flagged` / `review_required` verdict **does not hide or delete** the comment (by design in `20260908160000_moderation_log.sql`). There is **no console UI** over `moderation_log`. | Abuse stays live while “monitoring” looks active |
| **C4** | **Anyone with a professional page can create billable services without a verified badge.** `service_save` checks ownership + compliance + account block — **not** `is_verified`. New services start `pending` for human review (good), but L0/unverified creators can still queue paid offerings. | Fake legal / mentoring inventory before badge |
| **C5** | **Private signed URLs last 1 hour, not 5 minutes.** `SIGNED_URL_TTL = 3600` in `worker/index.ts`. Journey/passport-class objects under `private/` are HMAC-gated (good), but a leaked URL remains valid for an hour. | Document leak window |

No evidence in this audit of a currently open path that serves `private/` keys via public `/media/` (tests assert refusal). That class of hole appears **closed**; residual risk is signed-URL TTL and missing specialist document storage.

---

## 1. Current structure map

### 1.1 Frontend (Cloudflare Pages)

| Piece | Location |
|---|---|
| Main web app | `vite.config.ts` → Pages project **`immi7`** (`wrangler.jsonc` name `immi7`) |
| Admin console (separate) | `vite.console.config.ts` → Worker **`himmih-console`** (`wrangler.console.jsonc`) — **not** Pages |
| Native shell | Capacitor / `vite.app.config.ts`; media via `src/lib/platform.ts` |
| Deploy gate | `scripts/pages-deploy.mjs` — HEAD must equal `origin/main` |

### 1.2 Workers

| Worker | Config | Role |
|---|---|---|
| **`immigration`** | `wrangler.worker.jsonc` · `worker/index.ts` | Main API, R2 media, feed aggregator, comments, uploads, account standing, transfer evidence, etc. |
| **`immigration-social`** | `wrangler.social.jsonc` · `worker-social/index.ts` | Queue consumer; **only `moderacao` is real**; other queues are stubs |
| **`immigration-realtime`** | `wrangler.realtime.jsonc` | Chat hub Durable Objects |
| **`immigration-ai` / panfilo / chatbot** | `wrangler.ai.jsonc`, `wrangler.panfilo.jsonc`, `wrangler.chatbot.jsonc` | Panfilo.ai / AI runtime |
| **`himmih-console`** | `wrangler.console.jsonc` | Staff console behind Access |
| **`himmih-soak` / `himmih-backup`** | soak / backup configs | Capacity & (planned) backup — see backup audit |

Main API surface is large (`worker/index.ts` + `worker/*` modules). Comments go through Worker (`handleCommentCreate`); **posts are still inserted from the browser** via `supabase.from('posts')` (`CreatePostModal.tsx`).

### 1.3 Supabase

- **~593** migration files under `supabase/migrations/`.
- **~345** `public` tables (live inventory 2026-12-14).
- Auth: Supabase Auth; staff second factor via `staff_second_factor_ok()` patterns.
- RLS + SECURITY DEFINER RPCs are the dominant authorization model for money/safety paths.
- **Browser direct DB ceiling:** 711 `supabase.from` / `supabase.rpc` calls (`no-direct-database.mdc`) — new reads/writes should go through Worker; this audit does not raise that ceiling.

### 1.4 R2

| Binding | Bucket | Purpose |
|---|---|---|
| `MEDIA` | `immigration-media` | All user media; lifecycle on `stories/` |
| `SEARCH_INDEX` | `immigration-search-index` | Separate bucket so AI Search never indexes private uploads |

Prefixes (from Worker comments / tests):

- **Public** served at `GET /media/<key>` — long cache (`public, max-age=31536000, immutable` browser; CDN ~86400).
- **Private** `private/…` — **refused** on `/media/`; served only at `GET /private/<key>?exp=&sig=` after HMAC verify.
- Token-gated video prefixes (`shorts/`, `stories/video/`, …) refused on bare `/media/`.
- Staff-held evidence: `private/transfer-evidence/<user>/<uuid>.jpg|webp`.
- Journey docs pattern: `private/journey/<user>/…`.
- Talent CV pattern: `private/talent-cv/<user>/…`.

Upload path: browser `uploadToR2` → `POST /api/upload` (`src/lib/storage.ts`) with `prepareUpload` compression; Worker measures bytes (`imageProfile` / shorts delivery profile). Private uploads set `X-Upload-Visibility: private`.

**Variants today:** `worker/imageVariants.ts` writes **`w150` + `w800`** (AVIF/WebP) for a fixed set of buckets (avatars, stories, publicity, accommodation-photos, …) — **not** the brief’s “thumb 400 / feed 1080”. Feed can still reference the original key. BlurHash is client-encoded.

### 1.5 Redis (Upstash)

- Single entry: `worker/cache/redis.ts` (`UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`).
- Used for **feed/cache/read paths** (keys in `worker/cache/keys.ts`, structures in `redisStructures.ts` e.g. `user:interests:{viewer}`, FYP blend when `FEED_REDIS_BLEND=on`), unread counters, Panfilo tokens — **not** for trust level / `can_dm` / shadowban reach.
- Fail-open: if Redis is down, Postgres paths continue.
- Rate limits on hot API paths also use Cloudflare **Rate Limiting bindings** + Durable Object `RATE_LIMITER` (not Redis trust keys).

**Absent Redis keys (brief Phase 1):** `user:{id}:level`, `can_post`, `can_comment`, `can_dm`, `can_create_service`, `dm_sent:{id}:hour`, `content:{id}:reach`, `user:{id}:strikes`.

### 1.6 Existing moderation / restriction pieces (do not confuse with Phase 1 tables)

| Piece | Exists? | Role |
|---|---|---|
| `reports` + `staff_resolve_report` | Yes | Member denúncias → resolve / dismiss / ban |
| `post_moderation` + `moderate_post` | Yes | Staff decision + private note |
| `moderation_log` | Yes | AI verdict audit for comments only |
| Console queues (business/services/menus/accommodations) | Yes | `ModerationQueue` + `moderate_*` |
| Shorts `moderation_status` | Yes | Admin Shorts path |
| Ads `ad_moderation_cases` + guarantee claim flags | Yes | Ads only |
| `compliance_demands` + `ComplianceGate` | Yes | Forced photo/GPS lock |
| `worker_manage_user` (ban / activate / deactivate) | Yes | Account status |
| `trust_levels` / `restrictions` / unified `moderation_queue` / `user_reputation` | **No** | Confirmed missing (also in backup audit §6) |
| Settings › Estado da conta | Partial | Ban/status + rejected post count — **no** levels, strikes, restriction end dates, appeal |

Live row counts (2026-12-14): `moderation_log` ~712 · `reports` ~7 · `post_moderation` ~7 · `community_reports` 0 · `ad_moderation_cases` ~20.

---

## 2. Feature-by-feature audit

For each feature: **where**, **auth**, **holes**, answers to the brief’s cross-cutting questions.

### 2.1 Posts / Stories / Shorts / Comments / Likes

| | |
|---|---|
| **Code** | Posts: `src/components/CreatePostModal.tsx` (~715+ insert via `supabase.from('posts')`). Stories: turismo / story upload routes under Worker + `PublishSlot`. Shorts: `worker/shorts.ts`, feed `worker/shortsFeed.ts`. Comments: `worker/index.ts` `handleCommentCreate` (~2308+) → enqueue `moderacao`. Likes: client + DB (engagement pipeline for Shorts). |
| **Auth** | Posts: RLS + trigger forces `pending` when `post_moderation_enabled` (default **true**, `20260731170000` / `20260731180000`). Comments: Worker JWT + optional compliance gate; DB rate limits. Shorts: delivery profile + moderation_status. |
| **Holes** | (1) Social is **verify-first for posts** when the kill-switch is on — opposite of brief “publish first, moderate after” for low-risk social (product tension, not a bypass). (2) Comments publish immediately; AI log only (**C3**). (3) No shadowban / `reach=0.1`. (4) Post create bypasses Worker (harder to put Redis trust middleware on the write). |
| **Feed** | Home: Worker aggregator `GET /api/home/page` (`src/lib/homeAggregatorClient.ts`, `worker/feed/`) with Redis blend; fallback `/api/feed/page` + direct reads. **Not** a pure Postgres fan-out inbox; pools + cache-aside. Empty degraded page-0 is refused (1.0.148 lock). |

### 2.2 External video embed

| | |
|---|---|
| **Code** | Parse/embed: `src/lib/utils.ts` `getExternalVideoId` / `getExternalVideoEmbedUrl`. Composer: `CreatePostModal.tsx`, `ExternalVideoLinkField.tsx`. Worker also extracts id (`worker/index.ts` ~6254+). |
| **Auth** | Client-side URL parse; store the production external-video URL column (watch URL rebuilt from id in places). Rendering uses embed URL, not raw iframe HTML from user. |
| **Holes** | No Worker check that the video **exists** or that title/description contains “guaranteed visa/job”. No AI validation gate for L1 links. Ads have `GUARANTEE_CLAIM` text scan; **organic posts/services do not**. Stored field is URL/id-derived — aligned with “no raw HTML”, but not full brief validation. |

### 2.3 Events

| | |
|---|---|
| **Code** | Migrations under `*event*`; UI event pages; `20261208120000_event_create_any_user_monetization_guard.sql` — **any authenticated member may create events**. |
| **Auth** | RLS / RPCs; monetization restricted to community leaders. |
| **Holes** | No L2 / “30 days + 10 clean posts” gate. New accounts can create events (spam / scam meetup risk). |

### 2.4 Specialist services & articles

| | |
|---|---|
| **Code** | Services: `service_save` in `20261017130000_services_scheduling_v2.sql` (~3262); UI hub `ContentSection.tsx` → services surfaces. Moderation: `moderate_service`, console `SERVICE_QUEUE`. Articles: blog / hub paths (`/blog`). |
| **Auth** | Owner of `business_profiles` via `hub_owned_business_id()`; compliance + `business_account_blocked`; **no `is_verified` required to save**. Status default `pending` until staff approve. |
| **Holes** | **C4**. No forbidden phrase filter (“visa guarantee”) on service text. Paid consultation booking exists separately (below) but inventory can be staged by unverified pages. |

### 2.5 Become Specialist + Verification + Badge

| | |
|---|---|
| **Code** | `20261006140000_specialist_verification.sql`; client `src/lib/specialistVerification.ts`; console verifications tab. Badge = `business_profiles.is_verified`, written only by verification functions + guard trigger. |
| **Auth** | Submit as owner; review by admin or `worker_has_permission('verifications')`. Policies for requiring registration/website/location exist but default **OFF**. |
| **Documents** | **Text tax ID + optional website/registration + optional GPS.** No private R2 ID/selfie upload on this flow (**C2**). Contrast: bank-transfer selfies **do** use private R2 + staff stream (`worker/transferEvidence.ts`). |
| **Holes** | Fake specialist with plausible tax ID string. No automatic badge loss on 2 strikes (no strike system). Appeal flow not modelled as brief requires. |

### 2.6 HIMMIH Business — jobs / legal / products / accommodation

| | |
|---|---|
| **Jobs** | `talent_jobs` + `business_talent_*`; publishing requires **organization verification** (`verify your organization before publishing jobs` in `business_talent_set_job_status`). Public listing hardened so unverified org jobs do not stay open (`20261107195100_himmih_business_talent_hardening.sql`). Plan gates via `business_plan_require`. |
| **Legal / products** | Specialist/business services & market flows; money paths are Worker/RPC heavy. Ads scan guarantee language; organic legal copy may not. |
| **Accommodation** | `accommodations` pending/active; `moderate_accommodation`; console `ACCOMMODATION_QUEUE`; photos bucket in variant set. |
| **Holes** | No automatic freeze on “2× paid and did not receive”. No domain-email requirement beyond org verification model. Off-platform payment redirect detection not found as an automated queue signal. |

### 2.7 Groups (origin → destination) + Topics

| | |
|---|---|
| **Code** | `group_topics`, feed `feed_group_topics`, event-linked topics `20261206010000_event_group_chat_topics.sql`. Moderation deletes: `20261009260000_group_moderation_deletes.sql` — topic author or admin can delete topic. |
| **Auth** | RLS on members/messages; block lists honored in feeds. |
| **Holes** | Brief wants mute / delete message / kick from topic / close topic / **3 reports → auto-freeze**. Platform mute-in-browser was deliberately removed (`groupPageIntegrity.test.ts`). No auto-freeze on 3 reports found. Topic-owner “score / lose create rights” absent. |

### 2.8 Relationship visibility (Dating / Friendship / Solo travelers)

| | |
|---|---|
| **Code** | `dating_profiles`, `dating_likes`, RPCs `dating_discover` / `dating_matches` (`20261005311000`, `20261205214500` solo). UI `RelationshipsPage.tsx`; opt-in `participating` via `useDatingParticipating` (menu only when participating). |
| **Auth** | Discovery/matches are SECURITY DEFINER RPCs; direct table reads closed in privacy migrations. Blocks/mutes excluded. |
| **Opt-in** | **Yes — not default.** Tests assert launch does not read dating until menu open. |
| **Location** | City / country fields on profile projection — not GPS precision in discovery (good). Solo traveler uses `countries_to_visit`. |
| **DM after match** | UI links matched people to `/messages?type=user&id=…`. **General DMs are not match-gated** — any authenticated user can DM anyone not blocked (**C1** compounds this). External messaging handles: UI stopped collecting/showing them (tests); SQL may still select columns — contact is intended on-platform. |
| **Holes** | No L1 gate. Specialist badge not stripped from dating cards by a dedicated rule (profile may still show professional signals depending on UI). No “DM only after mutual match” server rule. |

### 2.9 Booked consultations + ratings

| | |
|---|---|
| **Code** | Bookings in services scheduling migrations; integrity `20261005310000_bookings_integrity.sql`. Reviews: `20261024140000_verified_specialist_reviews.sql` — review only after confirmed past session; one per customer per specialist; write via `review_submit` / `review_delete`. |
| **Auth** | Strong DB enforcement; compliance gate on related writes. |
| **Holes** | Rating exists but **not mandatory** post-session in the brief’s sense; no automatic “avg &lt; 3 over 5 sessions → review queue”. Payment must stay on platform (product rule); automated off-platform-payment detection not found. |

### 2.10 DMs

| | |
|---|---|
| **Code** | Table `direct_messages`; insert RLS + block check `20260906090000_user_blocks.sql` (~277); Worker social message route also writes; rate trigger `20260903150000_rate_limit_backstop_all_high_risk_tables.sql` — **150/min**. Reports can target messages (`ReportsList` kinds). |
| **Auth** | Sender must be `auth.uid()`; `users_are_blocked` blocks both directions for insert. History remains readable after block (evidence). |
| **Holes** | **C1**. No per-trust hourly caps. No “no second message with link until reply”. No automated off-platform chat-app link → queue. Metadata for investigation exists as rows; no dedicated trust middleware. |

### 2.11 Accommodation postings

| | |
|---|---|
| **Code** | `accommodations` + moderation migration `20260731200000`; console queue; photo uploads via R2 (`accommodation-photos` variants). |
| **Auth** | Insert pending; public select active; staff `moderate_*`. |
| **Holes** | Human review before public (aligned with “money/safety verify first”). Missing automated seller freeze on repeated “paid not received”. |

---

## 3. Cross-cutting answers (brief checklist)

| Question | Answer today |
|---|---|
| Can a new account send 100 DMs? | **Yes, easily within a minute** (limit 150/min). |
| Create legal/service without verification? | **Can create** (pending queue) **without verified badge**; cannot appear public until staff `moderate_service`. Jobs public listing needs org verification. |
| Post a malicious link? | Links in text largely allowed; external video id parsed; **no** organic scam-phrase AI gate; comments AI-logged only. |
| Access another user’s private document via public R2 URL? | **`/media/private/...` → 404** (tested). Need valid `/private/...?exp&sig`. **TTL = 1h** if URL leaks (**C5**). |
| Feed: Postgres or Redis fan-out? | **Hybrid:** Home aggregator + Redis cache/blend + Postgres/RPC fallback — not classic per-follower fan-out tables. |
| DMs rate limit / block / report? | Rate limit yes but **very high**; block yes; report yes. |
| Specialist docs storage / signed URL? | **No ID docs in verification flow.** Other private docs use HMAC URLs (**1h**). |
| Post-consultation rating? | Verified reviews after session — **optional**, not mandatory; no strike/badge automation. |

---

## 4. TOP 10 critical risks (severity)

| # | Risk | Impact | Severity |
|---|---|---|---|
| 1 | Mass DM / harassment & scam outreach from new accounts | Visa scam, romance scam, job fraud DMs | **Critical** |
| 2 | Fake specialist badge / paid consult without real document proof | Visa scam, financial fraud | **Critical** |
| 3 | AI-flagged abuse remains visible; no human queue UI on `moderation_log` | Harassment, scam comments live | **Critical** |
| 4 | Unverified professional pages can stage paid services (pending) | Fake legal inventory, social-engineering | **High** |
| 5 | Private document signed URL 1h TTL + no specialist ID vault | Document leak / insufficient KYC | **High** |
| 6 | Dating/relationship DMs not match-gated at DB layer | Harassment via cold DM | **High** |
| 7 | No shadowban / reach control; only hard reject or full publish | Binary moderation → over-delete or under-moderate | **High** |
| 8 | Events creatable by any new account | Meetup / fee scam events | **Medium-High** |
| 9 | No organic “visa/job guarantee” text ban (Ads only) | Scam copy in services/posts | **Medium-High** |
| 10 | Group/topic abuse without auto-freeze / owner accountability | Coordinated scam topics | **Medium** |

---

## 5. What MUST NOT be touched (already works — preserve)

Do not rewrite these while adding trust levels; **extend** or wrap:

1. **R2 measured upload pipeline** — `prepareUpload` → `/api/upload` → `imageProfile` / shorts delivery profile; private vs public prefix rules; `/media` vs `/private` split and tests (`worker/mediaRoute.test.ts`, `mediaCache.test.ts`).
2. **Block symmetry on DMs** — RLS `users_are_blocked` on insert; history retained for evidence.
3. **Compliance gate** — `compliance_demands` + restrictive RLS + `ComplianceGate` UI.
4. **Staff powers package** — `worker_manage_user`, `staff_resolve_report`, second-factor staff checks, “never act on self/staff” rules (`20261107193000`).
5. **Post moderation privacy** — `post_moderation` off the public feed projection (`sharedPostRow.ts`, migration `20261015190000`).
6. **Verified specialist reviews** — booking-linked `review_submit` integrity.
7. **Talent jobs verification gate** for **public** openings.
8. **Home aggregator empty-degraded lock** (1.0.148) — never treat empty 200 as a ready blank feed.
9. **Ads guarantee-claim / high-risk review** path — reuse patterns; don’t weaken.
10. **Transfer-evidence private selfie** flow — model for how specialist ID docs should work later.
11. **Console moderation queues** for business/services/menus/accommodations — keep; unify later behind new queue table carefully.
12. **Direct-DB call ceiling (711)** and Worker-first rule for new APIs.
13. **Vocabulary / security gates** (`npm run security:check`) — do not carve exceptions for trust work.
14. **Dating opt-in default OFF** and discovery RPC privacy (no bulk off-platform handle scrape).
15. **Redis fail-open cache semantics** — trust checks that must fail closed need explicit design (do not silently allow if Redis is down).

---

## 6. Gap vs proposed Phase 1–3 (summary)

| Brief requirement | Today |
|---|---|
| `trust_levels` 0–4 + points/strikes | **Missing** |
| `moderation_reports` / `moderation_actions` / unified `moderation_queue` / `restrictions` | **Missing** (partial analogues: `reports`, console queues, ban/deactivate) |
| Redis trust / reach / dm_sent keys | **Missing** |
| Worker middleware on **all** routes reading level | **Missing** (many writes still browser→PostgREST) |
| Cron: expire strikes, auto level-up | **Missing** |
| Publish-first social + parallel AI with shadowban | Posts often **pending-first**; comments AI **log-only** |
| L3 legal service → queue not publish | Service **pending** human queue exists; **not** tied to trust level |
| Specialist docs private R2 + 5‑min URL + appeal | **Missing** docs; TTL **1h** |
| `/account-status` with levels, strikes, appeal | Partial Settings status only |
| Feed thumbs 400 / 1080; views INCR Redis flush 5 min | Variants **150/800**; engagement pipeline exists for Shorts counters — not the full brief |

---

## 7. Engineering constraints for later phases (from this repo)

- Prefer **Worker routes + RLS** (two layers); no `service_role` in frontend.
- New browser `supabase.from` / `rpc` **forbidden** without lowering BASELINE via a migration of an old call (`no-direct-database.mdc`).
- Ship **small PRs**, one feature through finish line (`deploy-in-parts-when-large.mdc`); always GitHub tip → production.
- Do **not** erase other sessions’ moderation/security migrations (`no-erase-other-sessions.mdc`).
- Align friction with risk: turning **all** social into pending-first forever fights engagement; trust levels should allow publish-first for low-risk once L1+.

---

## 8. Owner decision needed

Please confirm in writing:

1. Approval of this Phase 0 audit (or list corrections).
2. Priority order for Phase 1 (suggested: **C1 DM caps → C2 specialist docs → C3 enforce/queue AI flags → trust_levels skeleton**).
3. Product call: keep **post_moderation_enabled** default pending-first, or move low-risk posts to publish-first + shadowban once trust levels exist?

**Stop here.** No Phase 1 migrations, Workers, or Redis trust keys until approval.
