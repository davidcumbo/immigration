# HIMMIH platform version

| Field | Value |
|---|---|
| **Version** | **1.0.495** |
| **Name** | **An event waits for a post restriction to lift** |
| **Declared** | 2026-12-29
| **Source of truth** | GitHub (`davidcumbo/immigration`) |

## 1.0.495 — An event waits for a post restriction to lift

- An event insert checks a post restriction on the organizer
- Level 2 is still required to create an event
- An account that may publish can still create an event

## 1.0.494 — A menu service waits for a service restriction to lift

- A menu service insert checks a service restriction on the page owner
- A restricted account cannot create that menu service
- An account that may offer a service can still create one

## 1.0.493 — A service waits for a service restriction to lift

- A service insert checks a service restriction on the page owner
- A restricted account cannot create that service
- An account that may offer a service can still create one

## 1.0.492 — Dating waits for a dating restriction to lift

- A dating like checks a dating restriction
- Joining dating checks the same restriction
- An account that may date can still like and participate

## 1.0.491 — A business profile image waits for publish standing

- A business profile image upload checks publish standing
- A new or restricted account cannot store that image
- An avatar still uploads for a new account

## 1.0.490 — A group message waits for comment standing

- A group message insert checks comment standing in the database
- A restricted account cannot write that message even if it skips the Worker
- An account that may comment can still write one

## 1.0.489 — A comment waits for comment standing

- A comment insert checks comment standing in the database
- A restricted account cannot write a comment even if it skips the Worker
- An account that may comment can still write one

## 1.0.488 — A direct-message reaction waits for messaging standing

- A direct-message reaction insert checks messaging standing in the database
- A restricted account cannot write that reaction even if it skips the Worker
- An account that may message can still react

## 1.0.487 — A group-message reaction waits for comment standing

- A group-message reaction goes through the Worker and checks comment standing
- A restricted account cannot insert a group reaction
- A new account can still react when comments are open

## 1.0.486 — Publicity media waits for publish standing

- A publicity upload checks publish standing
- A new or restricted account cannot store publicity media
- An avatar still uploads for a new account

## 1.0.485 — A publicity screen waits for publish standing

- A publicity screen upload checks publish standing
- A new or restricted account cannot insert a publicity screen

## 1.0.484 — A voice note waits for comment standing

- A voice note upload checks comment standing
- A new account that may comment can still send a voice note

## 1.0.483 — A chat photo waits for standing

- A direct-message photo checks messaging standing
- A group photo checks comment standing

## 1.0.482 — An accommodation photo waits for level 2

- An accommodation photo upload checks that the account is level 2
- A lower account cannot store the photo even if the listing insert is skipped

## 1.0.481 — A story image waits for standing

- A story image upload checks standing first
- An avatar upload stays available to a new account

## 1.0.480 — An upload part waits for standing

- A story or Short upload part checks standing first
- A new or restricted account cannot keep sending video bytes

## 1.0.479 — A direct-message reaction obeys standing

- A restricted account cannot react to a direct message
- A missing standing read refuses the reaction

## 1.0.478 — A repost and a video check wait for standing

- A new account cannot repost a post or a Short
- The same account cannot start an external video check
- Removing a repost stays available

## 1.0.477 — Finishing a story or Short waits for standing

- Completing a story or Short upload checks standing first
- A poster for either one is refused the same way
- A new or restricted account cannot finish the publish path

## 1.0.476 — A story upload waits for standing

- A new account cannot start a story video upload
- A restricted account cannot start that upload
- Storage stays closed until standing allows the publish

## 1.0.475 — Audio posts and group messages obey standing

- An audio post is refused when the account cannot publish
- A group message is refused when comments are restricted
- A missing standing read refuses both writes

## 1.0.474 — A specialist article waits for review

- A new specialist article stays unpublished
- The same article opens a review row for staff
- The author still sees the article while it waits

## 1.0.473 — The trust board names a legal service review

- A queued legal service says it stays in review until staff decide it
- The decision itself stays in the service approvals

## 1.0.472 — A legal service waits in the review queue

- A new legal bookable service stays unpublished
- The same service opens a review row for staff

## 1.0.471 — A topic owner can close the topic

- The person who created a topic can close it and open it again
- A closed topic stays readable, and nobody writes in it

## 1.0.470 — A legal service lists what it excludes

- A legal bookable service names what it does not cover
- The public card shows what is included and what is excluded

## 1.0.469 — A post with a link goes through review

- A post that carries a link is queued and classified
- A certain flag limits the post, and the author still sees it

## 1.0.468 — Topic owner can mute a member in the topic

- The person who created a topic can mute a member in that topic until the mute is lifted
- A muted member can still read the topic

## 1.0.467 — Topic owner can remove a member from the topic

- The person who created a topic can remove a member from that topic
- The member stays in the group and no longer sees that topic

## 1.0.466 — Legal services name what they include

- A legal bookable service lists what it includes and what the client must bring

## 1.0.465 — Topic owner can delete a message

- The person who created a topic can delete a message in that topic

## 1.0.464 — New accounts cannot send links

- A level 0 direct message with a link is refused

## 1.0.463 — Feed video preview

- A video post in the feed keeps its still and may play a muted preview of at most 10 seconds
- The full player still opens only on click

## 1.0.462 — Chat-app payment redirects go to review

- A message, booking note, or service text that asks for payment in a chat app still saves and opens a queue row
- Dating discovery still carries no specialist badge

## 1.0.461 — Consultation rating before the next booking

- A finished consultation must be rated before that customer books another
- Five recent ratings of one specialist that average below 3 open a review queue row

## 1.0.460 — Topic owner loses create rights after a freeze

- When three members report a topic and it freezes, its owner cannot create another topic

## 1.0.459 — New-account chat links go to review

- A level 0 message with a chat-app link still delivers and opens a moderation queue row

## 1.0.458 — Trusted members create events and listings

- An event, an accommodation, and a product listing start at level 2

## 1.0.457 — New accounts cannot publish yet

- A level 0 account cannot publish a post, a story, or a Short
- Level 1 and above keep the existing publish path

## 1.0.456 — Account status page

- `/account-status` shows the trust level, strikes, each feature lock with its reason and end, and the one appeal
- Settings, Help, and About open that page

## 1.0.455 — Appeal form after one appeal

- Settings account status hides the appeal form after the one appeal is used

## 1.0.454 — External video insert check

- A video post is stored only after the Worker confirmed the video and recorded that check with its signature
- A member token alone cannot record the check
- The composer says when the check could not be saved

## 1.0.453 — Trust cache keys in use

- The standing cache also mirrors `can_create_service`
- A DM send is counted in `dm_sent`; a full window is refused, and a cache miss falls through to the existing caps
- Feed, Home, story comments, profile, and Shorts drop an item whose cached reach is below 1, except for its author
- A Home colo-cache hit reapplies that reach filter before the page is served
- A flagged comment writes that reach from the social Worker
- A mirrored deny refuses a comment, a message, or a story publish; a miss falls through to the standing snapshot

## 1.0.452 — Staff trust board

- Staff can record a strike, decide an appeal, limit the reach of a post, story, or Short, and reopen a frozen topic
- Accepting an appeal lifts the account's active feature restrictions
- The staff console is a separate deploy from Pages

## 1.0.451 — Feed thumbs and feed images

- Uploads also store a 400px thumb and a 1080px feed image

## 1.0.450 — Business listing gates

- An open job needs a tax ID and a member email on the website domain
- A legal service needs trust level 3, a price, and a session length, and may not promise a guaranteed visa or job
- Two distinct paid-not-received reports freeze the seller

## 1.0.449 — Service badge and private specialist documents

- A new service requires the verified specialist badge
- Badge documents stay in private storage and open only through a short signed URL

## 1.0.448 — Topic freeze and external video check

- Three distinct reports freeze a group topic until staff clear it
- An external video post must name a real video and may not promise a guaranteed visa or job

## 1.0.447 — Dating match DM and second-link hold

- A dating like does not open a DM until the match is mutual
- A second link in a DM waits until the other person replies

## 1.0.446 — Post, story, and Short shadowban

- A limited post, story, or Short stays visible to its author and drops out of shared lists
- Shared story reads stay ready-only; the author lookup runs after those caches

## 1.0.445 — Comment AI enforcement and comment shadowban

- A flagged comment stays visible to its author and drops out of everyone else's thread
- The shared story thread reads published stories (`ready`) and omits comments with reach below 1

## 1.0.444 — New-account gates, badge strikes, and one appeal

- Level 0 cannot create a service, open a job, or post a link
- Two strikes withdraw the verified badge for 30 days
- Settings › Estado da conta accepts one appeal

## 1.0.443 — Private signed URLs expire in 5 minutes

- `SIGNED_URL_TTL` 3600 → 300 for `/private/…?exp&sig` (passport/journey docs)
- Closes trust/safety audit C5 (1-hour leak window)

## 1.0.442 — Trust Redis cache + level-up cron

- DM gates read `trust_my_snapshot` through a 60s cache (`himmi:v2:user:level|can_dm|strikes`); miss or Redis down falls back to Postgres and L0 if that read fails
- Worker cron `TRUST_JOBS` (born off) calls `trust_jobs_tick`: expire restrictions, clear strikes after 90 days, promote L0→L1 (confirmed email + photo) and L1→L2 (30 days + 10 approved posts)
- Signup does not store a phone, so L1 does not require one

## 1.0.441 — Trust levels + DM caps (Phase 1)

- `trust_levels`, `restrictions`, `moderation_reports` / `actions` / `queue` spine
- L0 DMs capped at 3/day (DB trigger + Worker); L1+ hourly caps; `TRUST_RESTRICTED` / `TRUST_DM_CAP`
- Settings › Estado da conta shows trust level, strikes and feature locks
- Closes audit C1 (DM flood window)

## 1.0.440 — Travel Dashboard restored

- `/my-journey` opens the Painel de Viagem overview again: PageHeader, profile card, Panfilo, process and tools
- Muse chat-first shell (sidebar, conversation history, bottom Chat / Ideas / Goals / Library) is off this page
- Site Navbar and BottomNav stay on the dashboard, as before the Muse shell

## 1.0.439 — Comment pages load while scrolling

- Durable load-more sentinel in the comment sheet scrollport (like Notifications)
- Fixes 400+ threads stuck after page-0: IntersectionObserver now attaches before the first page lands

## 1.0.438 — Chat voice strip matches comments

- Group chat recording/preview stays on the same plain `VoiceNoteComposer` 38px pill as comments
- Topic skin no longer forces `color: inherit` onto the shared strip (accent check + send stay correct)

## 1.0.437 — Voice preview stays plain pill

- After finish, preview keeps the same 38px capsule as recording (play + time + trash + send)
- No `VoiceNotePlayer` card chrome (coloured play/mute/scrub) in the composer

## 1.0.436 — Voice finish uses check mark

- Finish-recording control in `VoiceNoteComposer` shows a check (✓), not a stop square

## 1.0.435 — Comment sheet scrolls on body portal

- `CommentSection` always `createPortal`s to `document.body` so Shorts snap/`overflow-hidden` cannot trap vertical pans
- List scrollport uses `overscroll-contain` + touch pan-y; ShortCard drops the in-card absolute wrapper

## 1.0.434 — Voice record strip matches comment input pill

- `VoiceNoteComposer` recording/preview bar uses the same **38px** height and full capsule as `ui-input`
- Trash / eliminate is hidden while recording (still available after stop, in preview)

## 1.0.433 — Comment compose without viewer avatar

- Removes the signed-in viewer avatar beside **Write a comment…**
- Restores author avatars on comment list rows (1.0.432 had removed the wrong ones)

## 1.0.432 — Comments: mic like group chat + centred emojis

- Comment compose / reply: mic stays hidden until empty send reveals it under the send button (`audioReady`), same pattern as group-chat message input
- Idle `VoiceNoteComposer` mic removed from the comment foot and reply row
- Quick-reaction emoji row centred above the compose field
- (List avatars restored in 1.0.433 — compose viewer avatar was the intended removal)

## 1.0.431 — Feed comment field keeps card tuck

- `.group-content-comment` (Write a comment… under a feed / Conteúdo post) is excluded from the input pill lock
- Restores the tucked-under-card height and bottom-only radius (not the search capsule)

## 1.0.430 — Unified input pill (search lupa)

- Every single-line form field (HIMMIH, Business, Ads, Auth, console) matches the search page's filled lupa: **38px** tall, **full capsule** (`src/components/ui/inputPill.css`)
- Shared lock imported by social `surface.css`, Business and Ads; textareas keep the same curve
- Topics (`.topic-input`) and Messages (`.imsg-field` / `.imsg-search`) use the same capsule
- Only Panfilo.ai composer (`.pf-composer-field`) stays untouched

## 1.0.429 — Encrypted backup Worker + restore test

- Dedicated `himmih-backup` Worker + private R2 `immitrip-backups-private` (AES-256-GCM, SHA-256, admin signed downloads)
- Daily/weekly/retention crons; `ops_backup_runs` + console **Backups** tab; restore-test marks failures `untrusted`
- Docs: `BACKUP_RESTORE.md`, Fase 0 audit; **no** fake-backup DROP / schema domain moves yet

## 1.0.428 — Muse-style Painel de Viagem shell

- `/my-journey` opens chat-first with collapsible sidebar (Nova conversa, history, Explorar) and bottom nav (Chat, Documents, Ideas, Goals, Library)
- Conversation history via Durable Object archive/new/activate — previous threads kept; no Supabase schema change
- Explore shortcuts keep existing routes (turismo, accommodations, jobs, specialists, services, events, groups, community, education, market, reservations)
- Attach documents opens the existing Documents tab (Paperclip; Panfilo composer still has no media "+")

## 1.0.427 — Primary Supabase HTTP endpoint

- Server-side Supabase Data API requests use the project primary endpoint while Read Replicas are paused
- GET remains for reads and POST/PATCH/DELETE for writes; the existing Hyperdrive/pooler configuration is unchanged
- No frontend database-call migration

## 1.0.426 — Panfilo additive specialists (R0/R1)

- Eight internal specialist packs under `trip_agent` / `business_agent` (Migration, Travel, Solo, Group, Safety, Document, Job, Integration)
- Worker + apps/ai focus/tool preference via `PANFILO_SPECIALISTS` (`all` in production; `off` kill-switch keeps pre-R0 identity)
- No new browser DB calls; HITL/confirmation cards unchanged; CV Worker path unchanged
- Docs: `docs/panfilo-specialists.md`

Owner rule (2026-11-14): **`PANFILO_RUNTIME` never turns off again.** Fix the queue → apps/ai → case SSE path if it fails; do not flip the flag. Admin → Panfilo.ai shows live runtime status.

## 1.0.425 — Open-stable — remaining thrash surfaces

- Turismo / Companions / Stories admin / Saved / Messages inbox: durable load-more observers
- Messages + topic chat: follow live appends only near the end (open still pins hard)
- Search genre sentinel durable; empty-genre walk latched once per settle
- Shorts: one `scrollTop` authority (no dual `scrollIntoView`); Comments IO without `loadingMore` rebinds
- Profile story strip: ask latch until length grows; directory `keepPreviousData` only while searching
- Journey discovery page scroll seats once on the flag; Business Panfilo follows near-end only
- Notifications / Messages / Shorts browse: no loading-flip observer remounts; console lists keepPreviousData only within the same status tab
- Topic highlight seats once (instant); route restore chase capped at 12 frames / 2 stable height frames
- `platformOpenStableLock.test.ts` refuses length-rebinding IO, splash churn, and entity keepPreviousData flashes
- Topic chat + Dashboard support: pin-on-open ref before near-bottom follow (open never stuck at top)

## 1.0.424 — Shorts, Search, route scroll — open-stable

- Shorts: one scroll authority (`scrollTop`); stable active-card observer across appends
- Search: clear previous hits before a new query paints
- RouteScrollRestoration: seat when height plateaus (no fixed 12-frame chase)
- Stories publicity viewer: snap once on slide change, not on every ref commit

## 1.0.423 — Feed — stable open (rails freeze + splash latch)

- Cap how long first-page discovery slots stay undecided (600ms); late rails land below
- Load-more IntersectionObserver no longer rebinds on every `activeLoadMore` identity
- One quiet continue after a fetch ends if the sentinel is still on screen
- Boot splash holds until that rails window freezes, then fades once (no item-churn re-hide)

## 1.0.422 — Panfilo — vacancy UUID off the CV-for-job bubble

- «Criar CV para esta vaga» shows the job title only — never `(/jobs/{uuid})` in the chat
- Job id travels as turn `jobId`; Worker attaches the path for tools and stores the clean bubble

## 1.0.421 — Open-stable lists — Profile, Messages, Notifications, Comments, Org

- Profile / Organization: no `keepPreviousData` flash of the previous member/org
- Messages / Notifications / Comments: IntersectionObservers no longer rebind on every item count (chained loads / list thrash)
- Notifications & comments: one quiet continue when the sentinel stays on screen after a page

## 1.0.420 — Topic chat — stable single-paint open

- Open paints one newest window of 8; removed cascading 3+2+2+2+2 prepend bursts that shook the column
- Cover measure uses ResizeObserver (no perpetual rAF while the topic is open)
- Scroll-up pagination listener no longer rebinds on every `messages.length`
- Clears prior topic bubbles before the newest window paints; re-pins after layout

## 1.0.419 — Business — Abrir esta Vaga on closed jobs

- CLOSED jobs can reopen: `business_talent_reopen_job` sets a new `closes_at` (or none) and opens
- Job page: **Abrir esta Vaga** dialog (date + confirm); edit stays available when closed
- Close confirm no longer says the job cannot be reopened

## 1.0.418 — Messages — open chat at newest (bottom)

- Opening a DM always lands on the last message; mid-thread scroll restore is gone
- Pin uses the message column `scrollTop = scrollHeight` (instant), with a second paint for late layout

## 1.0.417 — Talent jobs — expired closes_at / empty board

- Root cause: OPEN jobs with past `closes_at` stayed OPEN in Business but vanished from `/jobs`
- Production cleared expired `closes_at` on five OPEN jobs so the board lists again
- `talent_close_expired_jobs` + DB_JOBS tick closes future expiries; idle empty copy no longer says “search”

## 1.0.416 — Panfilo CV — no invented card apology

- Bare CV asks (FR «Je veux créer mon CV» included) never force card_missing; first turn asks one gap
- Strip invented “carte de confirmation / cartão / confirmation card” apologies; empty → gap question
- Empty `save_talent_profile` tells the model to ask, not apologize about a missing card
- Panel card_missing copy localized (fr/es) for real writes only

## 1.0.415 — Light inbox — first 10, rest on scroll

- Messages inbox resolves only the first 10 contacts up front; more hydrate on scroll
- Notifications page size 30 → 10 (existing scroll path)
- DM/group threads page lightly; group message work stays for open viewers only

## 1.0.414 — Panfilo CV: no card_missing on criar CV

- Bare «criar CV» / CV protocol asks stay on the panel path without forcing a write card
- Card force remains for real write tools; remintProposal CV carve-out only
- Fixes empty `card_missing` stage on CV starts

## 1.0.413 — Topic conversation heat

- Active group topics stay viral via recent-message heat (24h) on tip `feed_group_topics` (keeps event-chat exclusions)
- Client/Worker normalize `recent_message_count`; constants in `groupTopicViral.ts`
- Migration `20261209220000_feed_group_topics_conversation_viral.sql`

## 1.0.412 — Chat read clears badge + visualized mark

- Opening a DM clears the messages badge with an absolute SET only (no follow-up GET that could relight a stale "1")
- A message arriving on an open thread is marked read and the badge is re-SET from the inbox list
- Own bubbles show delivered (one tick) and visualized (double tick, accent) beside the clock when the peer reads; Broadcast UPDATE on `is_read`
- Notification rows show the same visualized ticks beside the time once the tray has marked them read
- Foreground tabs re-check `index.html` about once a minute; Service Worker update polls on visibility so a publish reaches the open phone
- Hub accounts keep the private Broadcast open so visualized ticks still arrive live


## 1.0.411 — Event feed: glass + Canvas covers

- Readable glass type on event feed cards
- Canvas location covers when stock/network art fails (via `eventFeedCover`)
- Covers always go through `mediaSrc` (platformUrls gate)

## 1.0.410 — Panfilo CV: fill the real form

- CV asks bypass the tool-less trip agent and stay on the Worker panel path (`save_talent_profile`)
- Protocol: ask gaps → write the real Professional Profile form via confirmation cards; never dump a blank Europass/Google skeleton
- Strip blank templates + Carregando panels from answers (discovery@22 / panel@25)
- Rebuilt and pinned `immigration-ai` image `sha256:ab325e72…`

## 1.0.409 — Unread badges live + red raised

- Notification Broadcast still patches the digit immediately; on channel `SUBSCRIBED` and ~1.5s after announce, force-refresh GET `/api/session/unread-count` so a missed socket still lights the bell without leave/re-enter
- Visible poll of the precomputed edge counter ~12s (was 60s); tab focus/reconnect force-sync; optimistic hold ~45s
- Feed/Navbar unread digit uses `--color-error` (white figures) and sits higher above the control (`-top-2`)
- Dropped caller `top-*` / `w-2 h-2` overrides that pulled the chip onto the icon

## 1.0.408 — Safari media residual: sharp pixels + tool sizing

- Story sharp layers use `StorySharpMedia` pixel boxes (iOS Safari still collapses inset object-contain in the story cube)
- `ShortMediaReflect` `cn(…, z-[1])` only; chat revealed width-first contain; market hero min-height on frame
- Landing cinema `object-fit:cover`; transfer lightbox + dashboard `dc-preview` video contain; event QR `h-auto`
- Mentoring screen-share (`TrackVideo`) width-first contain (not inset fill + object-contain)
- Feed `ReflectivePhoto` + Shorts `PublishBar` thumb: width-first contain (not fill+contain)
- Legacy `.imsg-bubble img`: width/height auto + contain (not max-only + cover)
- Image cropper preview: pixel cover box via ResizeObserver (not dual-% only)
- Ads `AdPreview` video: width-first contain (not in-flow fill+contain)
- Publicity author preview: StorySharp + wash (viewer parity, not cover crop)
- Topic chat photo lightbox: width-first contain (not dual-% fill+contain)

## 1.0.407 — Panfilo CV: no profile-loading narration

- CV protocol forbids inventing «Carregando…» / talent-user profile status panels; tools stay silent; answer goes straight to the next useful step (discovery@20 / panel@23 + trip agent)

## 1.0.406 — Settings: Professional Profile in account

- Definições › A sua conta includes **Perfil Profissional** (worker CV) → `/jobs/profile`

## 1.0.405 — Bump unread on notification insert

- AFTER INSERT on `notifications` posts `kind: unread_bump` to the Worker (same Vault webhook as push)
- Worker enqueues `himmih-unread-counters` +1 for notifications so the bell digit appears for comments/likes
- Fixes empty badge when a comment created a row but GET unread-count stayed 0
- Client holds an optimistic digit ~25s so a poll cannot wipe "1" before the queue catches up; opening Notificações still SETs 0 immediately

## 1.0.404 — Story corners + Safari media fit

- Story viewer card uses `rounded-[var(--ui-radius)]` — same four-corner curve as the feed post / `.ui-card`
- Safari: story/Short/chat/market/dashboard media use one-axis or inset contain — no dual-axis max% + translate squash
- Safari: Shorts width-first contain; poster stays absolute; Ads Shorts preview fit class only (no `utils` / `cn`)
- Safari: chat LQIP definite fill; journey document preview `w-full h-auto`; Shorts ad still uses `shortFitMediaClass`
- Safari: Stories publicity viewer + topic photo overlay use inset `object-contain`
- Lock test forbids reintroducing the dual-axis squash class string (Tailwind + CSS)

## 1.0.403 — Talent Guardadas in page header

- Saved jobs control moves from the Talent tab row to the PageHeader top-right (bookmark)
- Tab row keeps Vagas · Candidaturas · Perfil Profissional

## 1.0.402 — Panfilo CV ask short — protocol on server

- «Criar com IA» / «Criar CV para esta vaga» only send a short human ask in the chat
- Tool names, Europass, replace-vs-accumulate live in `panfiloCvProtocol` (discovery@19 / panel@22 + trip agent system prompt)

## 1.0.401 — Panfilo launch message never dropped

- Hand-over text (CV / Destinos / Home) is queued on `activePanfiloChat.pendingLaunchMessage` and cleared **only** after KeepAlive's live `send` accepts it (or the same words are already in the thread)
- KeepAlive drains that queue after turn load; MyJourney keeps a React backup that skips if the same words already landed and clears the durable queue on success so both paths never double-send

## 1.0.400 — Panfilo launch auto-send retries when KeepAlive goes live

- Pending hand-over prompt effect depends on `discoveryTurn.send` and retries after KeepAlive replaces the IDLE no-op facade
- KeepAlive still publishes over the previous facade (clear only on unmount)

## 1.0.399 — Profile vs job CV launch intents

- «Criar com IA» on Perfil Profissional sends a profile-only Panfilo request (`/jobs/profile`, goal/destination, no vacancy)
- «Criar CV para esta vaga» stays the job-detail hand-over that names the vacancy path

## 1.0.398 — Panfilo CV launch auto-sends again

- KeepAlive no longer swaps the turn facade to IDLE between updates (that made `send` return false and dropped "Criar com IA" / "Criar CV para esta vaga")
- Pending launch prompt stays queued until `send` succeeds; hand-over words are not dropped on `loadFailed`

## 1.0.397 — Panfilo chat opens without ErrorBoundary loop

- `PanfiloJourneyKeepAlive` no longer puts the whole `discoveryTurn` object in effect deps (that re-fired `load()` / tore down the facade on every `setView` → Maximum update depth → «Algo correu mal.»)
- `setView` skips notify when patched fields are unchanged; `useAssistantTurn` memoizes its return
- Regression: `panfiloKeepAliveLoop.test.ts`

## 1.0.396 — Panfilo knows international CV models (Europass, US, JP, …)

- International models for workers, emigrants and students: Europass, American, Canadian, Brazilian, British, French, German, Iberian, Russian, Chinese, Japanese, Korean, Indian, Australian, Gulf, African, Nordic, Swiss, Italian, student, academic
- `list_cv_types` / `suggest_cv_type` return the model + conventions (photo, length, privacy) and map to a HIMMIH visual style (panel@21 / discovery@18)

## 1.0.395 — Panfilo suggests CV type for the job

- Catalogue of content approaches (chronological, functional, combination, academic, executive) + all offered visual styles
- Tools `list_cv_types` / `suggest_cv_type` — Panfilo proposes the type for a vacancy, then applies `template_id` after the member agrees (panel@20 / discovery@17)

## 1.0.394 — New CV replaces differing Professional Profile content

- Creating / adapting a CV with Panfilo uses `save_talent_profile` mode `new_cv` by default
- Fields and list sections sent fully replace the previous ones (old different items are removed, not accumulated)
- Launch messages and panel@19 / discovery@16 tell Panfilo to substitute, not stack

## 1.0.393 — Panfilo CV tailored to a job vacancy

- Job detail "Criar CV para esta vaga" opens Panfilo.ai naming that HIMMIH Talent job
- New tool get_open_job loads requirements; Panfilo crosses them with the member’s profile and asks only what is still missing (panel@18)
- Keeps 1.0.392: CV from /jobs/profile or from chat via get_talent_profile / save_talent_profile

## 1.0.392 — Panfilo Criar com IA for Professional Profile

- "Criar com IA" on /jobs/profile opens Panfilo.ai with an auto-sent CV request
- New tools get_talent_profile / save_talent_profile write the same structured CV as the editor (confirmation table + link back)
- Prefill from account profile; contacts stay member-typed; scales on existing per-user AI Durable Object + tool rate limits
- CV can also start entirely from the Panfilo chat (panel@17 / discovery@14) — no need to open /jobs/profile first

## 1.0.391 — Unread counters only — session pulse off badges

- Precomputed unread totals via Cloudflare Queue `himmih-unread-counters` (bump on send, set on read)
- Client badges: GET `/api/session/unread-count` only — Auth no longer starts session pulse
- Compliance: dedicated `complianceFlag` (`limit(1)` poll); next session: `session_next_session` via `nextSessionLive`
- Feed / Navbar / Messages show digits (99+)

## 1.0.390 — Story delete vanishes strip instantly

- Deleting a story cache-writes it out of `turismo-stories-strip` / ranking / active authors immediately
- Session tombstone blocks late Home seeds from resurrecting it (same pattern as publishStoryStrip)

## 1.0.389 — Story mirror: live wash matches editor

- Photo stories without on-photo text keep natural aspect (`prepareImageForUpload`) — no baked 9:16 reflective JPEG
- Editor and viewer both apply live `ReflectiveMediaWash` on the same pixels
- Softer letterbox mirror; canvas export scales blur so text-baked stories stay soft on phone

## 1.0.387 — Read-replica status sees Frankfurt pooler

- `supabase-read-replicas status` lists READ_REPLICA rows from the pooler API with region hints
- Ports the missing ops fix from #383

## 1.0.386 — Shorts width-first mid-stage contain

- Short playback contain is width-first and vertically centred (sides flush; short clips keep real height + wash)
- Ports the missing fit from #426 without touching formatShortCount

## 1.0.385 — Drop obsolete R2 entitlement reminder

- Remove always-apply agent rule that nagged to enable Cloudflare R2 (owner activated storage path)

## 1.0.384 — Story editor+viewer share one mirror

- Editor, viewer and publish export use one reflective-mirror system (`ReflectiveMediaWash` / `paintStoryReflectiveWash`)
- Letterbox = vertical edge mirrors; pillarbox = frosted cover; editor video drops the legacy CSS wash
- Viewer chrome scrims are top/bottom only so they do not darken the shared wash

## 1.0.383 — Story people suggestion: one card

- Story people suggestion slide shows exactly one person (not a 2×2 board)
- Feed, search and Shorts suggestion rails unchanged

## 1.0.382 — Story viewer frame matches reference

- Phone story card is full-bleed (side inset 0) with 6px radius; top = safe-area; bottom stage ~101px holds reply/react outside the card
- Measured against the owner’s reference (375×812 @3×): card top/sides/radius/actions within ~2px

## 1.0.381 — Story viewer rounded card frame

- Phone story viewer is a rounded card on a black stage (top clears status bar, thin side insets, reply/react row outside below the card)
- Letterbox vertical mirror stays inside the card; header and captions stay over the wash

## 1.0.380 — Story letterbox vertical mirror

- Story leftover bands above/below the photo are a vertical mirror of the near edge (blurred), not a cover wash
- Vertical mirroring only when the contained image leaves top and bottom space; side gutters keep the frosted cover fill
- Story viewer chrome and card delimitations unchanged

## 1.0.379 — Create circles thick + and sequence invite

- Every accent create circle draws a thick + (same weight as Home create)
- Turismo / profile story strips end with a create-sequence invite card

## 1.0.378 — Open lupa: Back + Close/Search only

- Open PageHeader / ExpandingSearchBar / group-topic find: only Back and Close (X)
- X becomes Search when text is typed; other bar chrome (sell/home/cart/filters) hides
- Filled field nearly touches those two controls (`gap: 4px`)

## 1.0.377 — HIMMIH BUY search on front page

- Product search lupa lives on `/market` (PageHeader.search), not inside a category
- Typing a query shows cross-category results on the front page
- Organization shop bar: cart replaced by the same platform lupa (filters stay)

## 1.0.376 — Page headers sticky at profile level

- Every `.ui-bar` sticks with the same `top` as the profile toolbar (safe-area on phone; under the site navbar from 768px)
- Navbar hide-on-scroll-down is Feed/Home only — all other page headers stay put while scrolling
- My Journey / Professional hub use `overflow-x: clip` so sticky is not killed; Panfilo case portal gets `PageHeader`

## 1.0.375 — Open lupa search spans the bar

- Filled SearchField (lupa expand) stretches from the left control to the right control
- Header sides shrink while search is open; group-topic find uses the same `:has(.ui-search-filled)` rule

## 1.0.374 — Group-topic search lupa everywhere

- Every platform search control matches the group-topic header lupa (expand into filled field)
- Exceptions: Busca (`/search`) and Feed keep their own entry points
- PageFilterBar is filters-only; directories use `PageHeader.search` / `ExpandingSearchBar`

## 1.0.373 — Events page meetup cards

- `/eventos` uses photo meetup cards (date overlay, category mark, going + spots left)
- “Em breve” horizontal rail for the nearest upcoming events; completed stay in a stack
- Create control is a header pill (leaders/admins); empty host CTA when the rail has nothing

## 1.0.372 — Hidden CHAT DE EVENTO shell

- One hidden platform group `CHAT DE EVENTO` (`system_key=event_chat`) — never listed in Comunidade / Meus Grupos
- Each event gets a **topic** inside that shell (name = event title); topics cascade-delete with the event
- Meetup chats appear only in the Messages inbox; leaving a topic always returns to `/messages`
- Migrates legacy per-event groups onto the shell; event-topic RLS keeps shared membership from opening other meetups

## 1.0.370 — Event meetup group chat

- Event detail matches the meetup card: hosted by, You’re in, Invite, Group Chat, spots bar, About
- Group Chat reuses **group topics** (one shell group per event; theme name = event title)
- Confirmed participants (`inscrito` / `presente`) + organizer join; chat lives in Messages inbox
- Deleted with the event (`community_groups.event_id` cascade); excluded from Home topic discovery
- Soft-fails `EVENT_CHAT_OFF` until migration `20261206010000_event_group_chat_topics` is applied

## 1.0.369 — Event feed photo card

- Feed events use the Visitas “Para si” photo-card shell (full-bleed cover, rounded rail)
- Over-image divisions: left date column + three-way bottom actions (“Eu vou” / comments / share)
- Participant social proof: face stack when the payload carries avatars, plus going count
- RSVP stays on the event page (no new browser database write)

## 1.0.368 — Boot splash processing dots

- Removes the passport page-fan from the standalone/native boot splash
- Processing wait (`data-boot-waiting`) shows **four thick bouncing dots** under the logo (Panfilo.ai for Business rhythm, vertical hop)
- Pure CSS in `index.html` — no passport canvas script or PNG

## 1.0.367 — Boot splash wine passport fan

- Standalone/native boot splash keeps a continuous passport page-fan (“esfolhar”) under the logo for the whole Home processing wait (`data-boot-waiting`)
- One open book only — wine/burgundy covers, cream fan from the owner reference geometry, black matte (no studio sky)
- Canvas riffle in `public/boot-splash-passport-fan.js` over `boot-splash-passport-open.png`

## 1.0.366 — Relationships contact + solo min 5

- Preferências no longer collects external messaging or social handles
- After a match, contact is only the platform chat (no external chips)
- Saving dating prefs clears any leftover external contact values on the row
- Solo traveler visit-country floor drops from 10 to **5** (UI + `dating_profiles_solo_guard`)
- “Editar no Perfil” from Dados do perfil opens `/profile/edit` (account fields), not Settings

## 1.0.365 — Solo traveler relationships

- Preferências › O que busca?: new **Solo traveler** option
- Requires **Interessado em** (mulher/homem) and at least **10 countries** to visit
- Discover (when you are Solo traveler) shows other Solo travelers of that gender who share a country
- Mutual like with a shared visit country writes an in-app **dating_solo_match** notification; contacts stay on the existing match path

## 1.0.364 — Mobile list-row pills icon-only

- On a phone, action pills in a `.ui-list-row` that carry an icon show **only the symbol** (even if marked keep-label) so labels like "Entrar no Grupo" cannot wrap into a tall distorted pill
- Comunidade / country community join-open controls drop keep-label and keep an `aria-label` + `ui-pill-label` for desktop and assistive tech
- HIMMIH Business / Ads: on a phone, every icon+label `.biz-btn` / `.ads-btn` is icon-only (card or PageHeader); text-only buttons keep their words; opt out with `biz-btn--keep-label` / `ads-btn--keep-label`
- Feed create / retry pills are unchanged

## 1.0.363 — Destinos desktop free globe

- Last pull on computer: cover leaves completely so the globe sits **free in the centre** (never under a card)
- Up arrow on that last pull restores the cover all the way to the top
- Desktop Destinos pull/globe stays **inside the country page container** (responsive column) — never fullscreen behind the sidebar

## 1.0.362 — Destinos pin declutter

- Map and globe flag pins: stricter area-by-zoom, wider collision, hard cap, front-hemisphere only, and only inside the visible map above the sheet — no stacks or ghost flags
- Off pins use `visibility: hidden` (opacity alone left faint ghosts); base-map place labels stay off under Destinos pins
- Desktop: down arrow to the right of the cover runs the same pull as on the phone; from the second step an up arrow returns the cover
- Desktop pull stays on the **country page** (same layout and measures) — never swaps to a separate fullscreen interface

## 1.0.361 — Destinos vivid satellite

- Map and globe use pure **satellite** (not hybrid streets)
- Satellite rasters get higher saturation/contrast + retina pixel ratio for a sharper, more colourful look
- Swipe up until the cover returns to the top restores the **same** country profile (capa + facts + tabs) — never a second truncated page

## 1.0.360 — Destinos outline on map + auto-centre

- Active country is delimited **only on the map** (blue fill/outline) — no blue ring on the flag pin
- Opening the globe (and swapping country) **auto-scrolls** so that country sits in the centre of the visible map above the sheet
- Second pull (mini) zooms out to the **space globe** (sphere + atmosphere + stars); sheet and camera use soft professional easing

## 1.0.359 — Destinos globe mini + clean map

- Flag pins show only countries **in view**, preferring **larger** ones at low zoom; zooming in reveals smaller ones; screen spacing avoids stacks
- Second pull-down settles at a **mini** strip (handle + top of capa) so the satellite map stays dominant
- **White POI pins never appear** on the platform: interactive hybrid strips POI layers; static covers/heroes use pure **satellite** imagery

## 1.0.358 — Destinos peek facts over capa

- In the lowered (peek) sheet only: the quick-facts card **overlaps the bottom of the cover** so the photo keeps showing behind it (mockup)
- Back control sits on that seam; brand lifts above the overlapping card — full sheet and the normal country page are unchanged

## 1.0.357 — Destinos pull stays peek

- After pull-to-open, the country card **stays lowered (peek)** with the globe visible above — it no longer jumps back to full/top on release
- Sheet drag settles by absolute position so a lowered release remains peek

## 1.0.356 — Destinos pull whole profile

- Pull down **anywhere** on the country profile (at scroll top) moves the **whole card** and reveals the globe underneath — not a black void, not capa-only
- Top corners of the capa/card **curve** as the pull grows
- Capa top scrim lightened so the photo is not heavily darkened under the status bar

## 1.0.355 — Destinos globe capa to top

- Country capa is edge-to-edge to the top of the screen (under the status bar); back + save/share sit on the photo
- “Criar uma nova viagem” stays in the **footer** dock (mockup), not on the capa
- Pull-down globe: the whole country profile **card** translates (`translateY`); drag snaps full ↔ peek
- Tapping another country on the globe keeps the sheet open and swaps the profile smoothly; the viewed country is outlined in platform blue (`#1d9bf0`)

## 1.0.354 — Destinos capital thumbs 1280

- Wikimedia Commons capital heroes: drop rejected `1600px` thumbs (HTTP 400) for `1280px` on `upload.wikimedia.org`
- Runtime normalizer keeps future Commons URLs on a width Wikimedia serves

## 1.0.353 — Destinos globe pull-down

- Pull down on a Destinos country hero opens a satellite **globe** (MapLibre + MapTiler hybrid) with flag pins at capitals
- Country profile becomes a bottom sheet over the globe (handle, save/share, create-trip dock)
- Capital hero stills stay country-true (Commons → MapTiler static → curated local)

## 1.0.352 — Capital covers + Destinos save

- Destinos country hero prefers a high-quality capital photograph (Commons URL per ISO); MapTiler / curated local only as fallback — never another country’s city
- CSP `img-src` names `upload.wikimedia.org` / `thumb.wikimedia.org`
- Guardar on the country hero uses Guardados (`saved_items` country type + “Guardar em” sheet)
- Pull down on the hero reveals the country map underneath

## 1.0.351 — Places covers via MapTiler

- “Para si” prefers a MapTiler hybrid still at the place’s coordinates (`VITE_MAPTILER_KEY`, same publishable key Pins used)
- CSP `img-src` names `api.maptiler.com` again; local `/covers/places-*.webp` stays the fallback when the key or coords are missing
- Social-proof visitor faces stay on the photo with the place name; no drop shadow around the card
- Country Destinos hero: full-bleed capital still, centred flag + name + slogan, save/share; quick facts, tabs and sections unchanged
- Capital cover is country-true: MapTiler at GeoNames capital coords, or a curated local still — never a hashed photo of another city

## 1.0.350 — Places “Para si” photo rail

- Locais no Feed: carrossel “Para si” com foto a encher o cartão, bandeira, etiqueta, nome do país, “N locais”, botão para ver outros
- Capas locais estáveis por país; Maps Static fica pronto para ligar quando houver chave + CSP
- A foto só carrega quando o cartão chega perto do centro (deslizar processa o resto)

## 1.0.349 — Header platform name prior face

- Header and boot splash "HIMMIH TRIP" use the prior system bold face again (not Grand Hotel)
- Manrope / Sora / Grand Hotel elsewhere unchanged

## 1.0.348 — Profile sequence fill + avatar gap

- Profile sequence loads every live thumb up to the ceiling (12) on open — no more “4 fitted, rest never arrived”
- Filmstrip still auto-asks when a partial page is wired with `hasMore`
- Avatar sits lower under the sequence again (`gap: 40px`) for clear distance from the filmstrip

## 1.0.347 — Boot splash until two Home posts

- Standalone / native splash shows a flipping passport under the logo and stays until the first two Home posts are painted (or the feed settles empty/error / non-home route)
- Avoids landing on a waiting skeleton after cold start

## 1.0.346 — Lock every card from sideways pan

- Create Post / Post Edit: portal to `body`, `useScrollLock`, `overflow-x` clipped; sticky bar bleed matches padding so the cover cannot slide off-centre
- Platform-wide: every `.ui-card` and `.ui-liquid-dialog` is `touch-action: pan-y` with x overscroll refused; fixed overlays that hold them pan-y only; intentional x-rails opt back in

## 1.0.345 — Profile story sequence smaller

- Profile story sequence thumbs smaller again (≈72px / 80px desktop) so more of the strip fits under the toolbar

## 1.0.344 — Platform typography + accent blue

- Body Manrope (`--font-body` / `--font-sans`); display Sora (`--font-display`); wordmark Grand Hotel (`--font-wordmark`)
- Role weights/sizes for titles, body, labels, badges, buttons, tabs; micro scale 10px; html antialiased
- Social / Business / Ads share the same faces (loaded via `loadPlatformFonts`)
- Accent blue locked: primary `#1D9BF0`, hover/pressed `#1A8CD8`, soft badges `accent` at 15% (`--theme-accent-soft` / `bg-accent/15`)

## 1.0.343 — Locais faces + separate Exploradores slots

- Locais para visitar feed card shows visitor avatars again in the empty lower space (companions first, then peers — from `proof_avatars`)
- Exploradores virais and Locais para visitar are separate discovery kinds — the mix places each on its own, never glued together

## 1.0.342 — Visitas feed card cleanup

- Exploradores virais: drop hint line and rank number before the avatar
- Locais para visitar: place name in focus; circular country flag + smaller country name under it; no viral eyebrows; no divider between country and place

## 1.0.341 — Panfilo Visitas NOTE_RAN_ONLY gate

- Security gate allows `get_profile_visits` in `NOTE_RAN_ONLY` (required for Pages deploy of 1.0.340)

## 1.0.340 — Panfilo Visitas tool

- Panfilo.ai `get_profile_visits`: member's places, countries and visit times for orientation (Worker tool; `forModel` drops coordinates)
- Panel tool rules: read Visitas before advising destinations/routes; never invent a visit

## 1.0.339 — Visitas country flags under Back

- Profile left stack under Back shows **circular flags of visited countries** (not other members' avatars)
- Uses `country_key` from the visits summary — no second proof-faces request

## 1.0.338 — Profile Visitas proof RPC definer

- `profile_visits_summary` / `profile_visits_proof` are `SECURITY DEFINER` (authenticated could not read ban/status columns; anon could not call `users_are_blocked`) — left-side faces under Back were empty even when visits existed

## 1.0.337 — Profile Visitas proof faces

- Profile header: small vertical social-proof avatars under Back (one face per visited country); `+` before action tabs; count only after `+`
- Visitas count removed from the metrics row — only the number sits under the last face (after `+`)
- Faces re-fetch only when `country_key` changes (a new country in Visitas) — not on every place check-in
- Worker `/api/profile/visits/proof` + summary `country_key` on the count route

## 1.0.336 — Feed Visitas design

- Home Feed **Exploradores virais** leaderboard (`feed_viral_explorers`, `/api/feed/viral-explorers`) before the first places card
- **Locais para visitar** card matches mock: section title, viral eyebrow, large country, nested places with green pin + network visits + proof faces
- Each place has **Ver no Google Maps** (coordinates when available, otherwise place + country search)
- Clean-account ranking only (same dampeners as people Visitas virality)

## 1.0.335 — Profile Visitas list layout

- Profile Visitas tab: country row as `bandeira + nome · N locais`, places under it with green pin, place name and `D/MM/YYYY` date (mock layout)

## 1.0.334 — Current country via GPS

- Profile edit **País atual**: tap opens GPS (no country list to pick); Worker reverse-geocode maps onto the platform country list
- Origin country stays a manual continent/country choice
- When current ≠ origin, the same Visitas check-in path records the place automatically
- `POST /api/profile/location/resolve` (geocode only; Visitas write stays on check-in)
- Country page hero quick fact: **Visitantes** (count) replaces calling code; tap opens Turismo tab

## 1.0.333 — Profile Visitas check-in

- Profile metric + tab **Visitas**: places grouped by country (link to País)
- Owner **Estou aqui**: device GPS → Worker reverse-geocode → `profile_visits` (≈800 m / name dedupe)
- Browser talks only to Worker routes; migration `20261205110000_profile_visits.sql`
- Home Feed card **Locais para visitar em {país}**: companions / group peers / destination ranking with social-proof avatars (`feed_places_to_visit`, `/api/feed/places-to-visit`)
- Country page **Turismo** tab (`?tab=turismo`): visitors who checked in; Visitas country rows open that tab (`country_profile_visitors`)
- People rail virality: more Visitas → higher distribution (`w_visits`), only for clean accounts (no ban/restriction signals, no bad specialist ratings)
- Country heat: countries with more Visitas rise in “Locais para visitar” suggestions (`feed_places_to_visit` viral term)

## 1.0.332 — Suggestion notify cron on

- Worker `SUGGESTION_NOTIFY=on` after `20261205080000_suggestion_notifications.sql` is live.
- Calls `suggestion_notify_tick` at most once per UTC hour (existing cron slot).

## 1.0.331 contents

- Worker cron can emit daily people/community suggestion notices (SUGGESTION_NOTIFY, born off until migration applied); tray icons for those types


- Notifications for post likes, post comments, and new group topics; companion rows offer Acompanhar de volta


- Notification rows clamp at four lines with in-place Expandir / Recolher; mark-as-read only covers the loaded page


- Meus Grupos search is a header lupa opposite Back; tap expands a filled field like the group-topic chat bar

## 1.0.327 contents

- HIMMIH Pins (geo map / AR / social map) is removed end-to-end: routes, menu, UI, clients, MapLibre, and database tables (`geo_pins`, reactions, comments, `pin_map_avatars`) plus related RPCs
- Profile topic pin and page scroll-lock behaviour are unchanged

## 1.0.326 contents

- Meus Grupos shows a flat list of joined groups — no destination-country section headers or national leader cards on that page

## 1.0.325 contents

- Floating footer pill no longer ends with the member's profile avatar
- Profile stays reachable from the feed mode bar and the top Navbar

## 1.0.324 contents

- Notification rows no longer show a mobile chevron
- Long notification title/body clamps to two lines with ellipsis

## 1.0.323 contents

- Turismo interactive experience journeys (teias / jornadas de experiência) are removed from the product: UI, routes, Worker paths, search, and database tables
- Turismo Histórias and Painel de Viagem / My Journey stay

## 1.0.322 contents

- Feed suggestion rails for people and communities use the full card surface again instead of the mini avatar-only tiles
- Turismo story viewer now interleaves people, community and topic suggestion slides in the same story-style presentation between author groups

## 1.0.321 contents

- Feed suggestion rails for people and communities use the full card surface again instead of the mini avatar-only tiles
- Search can keep the compact mini rail presentation without changing the feed card shape

## 1.0.320 contents

- Ad CTA surfaces now open the real destination directly (message inbox or advertiser site)
- Feed story rows now complete the author sequence from the profile stories Worker route, so all unexpired photos appear instead of the first page fragment only

## 1.0.319 contents

- Ad CTA surfaces now open the real destination directly (message inbox or advertiser site)
- Sponsored cards, explore tiles, Shorts and Stories no longer send the reader through the ad detail page before the CTA

## 1.0.318 contents

- Story reflective wash uses the same oversized cover + heavy blur as the end card backdrop
- Soft blur edges no longer leave a black rim inside the story card delimitations

## 1.0.317 contents

- People, community and topic suggestion rails each follow their own cooldown again
- Removed the visit XOR focus that blanked Shorts (no topic placements), Search and Feed when the locked kind was empty
## 1.0.316 contents

- Shorts no longer use cover zoom: contain, top-aligned, real height for shorter clips
- Media stage reaches the top of the screen and stops above the comment field

## 1.0.315 contents

- Live-story ring appears only for accounts with an active story
- Ring stays colourful until every live story of that author was opened on this device
- Profile avatar uses the member’s full live story list for that rule

## 1.0.314 contents

- Shorts video fills the canvas edge-to-edge (cover) — no side gutters
- Comment field is a dark translucent pill flush at the bottom over the video

## 1.0.313 contents

- Shorts suggestion Acompanhar top follows the card curve (opaque face + feed tuck), matching the feed comment band
- Shorts suggestion avatars carry the colourful live-story ring

## 1.0.312 contents

- Story reflective wash still fills the card edge to edge, but is pinned under the avatar, name, captions and actions (never painted over them)

## 1.0.311 contents

- Shorts people suggestion Acompanhar uses the same tucked accent band as the feed suggestion tile

## 1.0.310 contents

- Live-story indicator is a thin static coloured rim with a clear gap around the avatar (never a spinning disc over the face)
- Shorts suggestion tiles keep the face visible inside that contour

## 1.0.309 contents

- Story viewer: user row, captions and action buttons float over the reflective wash (no black strip below)
- Profile story sequence: desktop hover side arrows to slide the filmstrip with the cursor

## 1.0.308 contents

- Desktop story editor closes as soon as Publish is pressed (paint continues in the tray)
- After writing a caption, tapping the photo center or the bottom-left avatar brings the sequence back

## 1.0.307 contents

- Profile story sequence no longer clips side thumbs at the cover edge — filmstrip bleeds into the page gutters

## 1.0.306 contents

- Verification seal sits above the avatar face (full circle, not cut by the photo rim)

## 1.0.305 contents

- Opening a profile skips the platform route spring; calm opacity fade only (no bounce)
- Profile tab switches also fade without a spring

## 1.0.304 contents

- Profile story sequence thumbs have no live-story contour — plain rounded images only

## 1.0.303 contents

- Profile story sequence uses the same horizontal delimitation as the cover (`main` / poster); thumbs scroll inside, nothing paints past those edges

## 1.0.302 contents

- Profile sequence thumbs sit closer together

## 1.0.301 contents

- Profile story sequence fetches the first 4 thumbs on open; more pages load as the filmstrip (or open viewer) approaches the end
- Sequence row sits higher, flush under the profile toolbar

## 1.0.300 contents

- Live-story conic ring is clipped to each sequence thumb (independent contour, no shared wash behind the row)

## 1.0.299 contents

- Profile story sequence opens StoryLightbox with the full tray (same viewer as the Home feed sequence)

## 1.0.298 contents

- Profile story sequence sits tight under the toolbar (Mensagem may overlap)
- Sequence tiles slightly smaller, with the same live-story conic ring as the avatar

## 1.0.297 contents

- Autocomplete drops a duplicate name (profile + specialist page for the same person)
- Search field shows a clickable lupa at the end once the user has typed

## 1.0.296 contents

- Home / Search community suggestion tiles match people: mini avatar + name only (no members, reason or Aderir)
- Shorts glass community tiles keep Aderir

## 1.0.295 contents

- Search / Home suggestion rails cycle people → communities → themes — never two kinds in the same visit
- Theme card **Aceder** is plain type like the group name (no pill, border or fill)

## 1.0.294 contents

- Profile story sequence works even when RPC `profile_stories_page` is not applied yet (Worker falls back to a PostgREST read of live ready turismo posts)
- Blocked viewers still get an empty sequence

## 1.0.293 contents

- Home / Search people suggestion tiles are mini: avatar + name only (no reason, proof or Acompanhar)
- People and community suggestion rails never show in the same visit — they alternate
- Shorts glass suggestion tiles keep the taller portrait + Acompanhar

## 1.0.292 contents

- Search shows **temas relacionados** (group topics + matching communities) and recommended people/community rails (Worker `/api/rec/suggest`)
- More related genres and rails appear while scrolling without a processing ring — quiet skeleton or silent sentinel only
- `rec_recommend` left the browser (BASELINE 710); suggestions share the Worker queue with Home / Shorts

## 1.0.291 contents

- Shorts videos fit inside the canvas (`contain`, no upscale)
- Leftover bands use a frosted reflection of the video (not a black letterbox)
- Ads Shorts preview uses the shared reflective wash (shell isolation OK)

## 1.0.290 contents

- Profile header shows the member's live story sequence above the avatar (feed 3:4 cards, slightly smaller, no borders)
- Worker `GET /api/profile/stories` + RPC `profile_stories_page`
- Taps open via the shared story host

## 1.0.289 contents

- Group cover shows live turismo stories of group members as a light horizontal queue under the banner
- Worker `GET /api/groups/stories` + RPC `group_stories_page` (one story per member, capped; no new browser DB call)
- Deferred load; taps open via the shared story host
## 1.0.290 contents

- Profile header shows the member's live story sequence above the avatar (feed 3:4 cards, slightly smaller, no borders)
- Worker `GET /api/profile/stories` + RPC `profile_stories_page`
- Taps open via the shared story host

## 1.0.288 contents

- When a member has a live story, their Avatar shows an ultra-colourful ring everywhere on the platform (Worker `/api/stories/active-authors`)
- Ring mutes after every live story was opened on this device; one shared cache for all faces
- Publish updates the active-authors set so the poster's own ring appears at once
## 1.0.289 contents

- Group cover shows live turismo stories of group members as a light horizontal queue under the banner
- Worker `GET /api/groups/stories` + RPC `group_stories_page` (one story per member, capped; no new browser DB call)
- Deferred load; taps open via the shared story host
## 1.0.291 contents

- Shorts videos fit inside the canvas (`contain`, no upscale)
- Leftover bands use a frosted reflection of the video (not a black letterbox)
- Ads Shorts preview uses the shared reflective wash (shell isolation OK)
## 1.0.287 contents

- Search shows **temas relacionados** (group topics + matching communities) and recommended people/community rails (Worker `/api/rec/suggest`)
- More related genres and rails appear while scrolling without a processing ring — quiet skeleton or silent sentinel only
- `rec_recommend` left the browser (BASELINE 710); suggestions share the Worker queue with Home / Shorts

## 1.0.286 contents

- Story multi-photo filmstrip sits higher above the caption / publish foot
- Collapse control tucks the thumbs; focusing the caption hides the strip until blur
- Expand chip shows "{current} de {total}" while collapsed
- Leftover bands **inside** the 9:16 story card are a frosted reflection of the photo/video (editor, viewer, painted export) — not a black letterbox

## 1.0.284 contents

- Shorts people/community suggestion tiles use a compact avatar (~56px) that stays inside the glass card
- Stacked layout (avatar → copy → CTA) with no feed-style tuck, so “Acompanhar” / “Aderir” no longer cover the reason line
- Glass cards clip overflow and keep breathing room in the 2×2 interstitial between Shorts

## 1.0.283 contents

- Story pick accepts up to **8 photos at once** as a sequence (filmstrip in the editor; each publishes as its own story)
- Mixed photo+video picks refused; a single video still works; over-8 picks keep the first eight with a clear notice
- Publish order makes the first pick the newest so the tray opens the sequence from the start
- Author photos fit **inside** the 9:16 card (`contain`, no crop, no enlarge past natural size) in the editor, the paint path and the viewer

## 1.0.282 contents

- Story editor shows security rule violations before publish (photo size/dimensions/type, caption/overlay control characters)
- Client pick ceiling aligned with Worker `IMAGE_HARD_LIMITS` (15 MB + hard pixel ceilings)
- Clear i18n copy explaining which rule was broken (pt/en/es/fr/sw)

## 1.0.281 contents

- Story/image uploads use a raw `POST /api/upload` body (headers for bucket) so the request reaches the Worker; **auth, magic bytes, image profile, rate limits and R2 measurement are unchanged**
- Upload route always answers JSON on failure (no opaque English "Upload failed." from HTML challenge/500 pages)
- Client detects `cf-mitigated` / HTML responses and surfaces a clear edge-block message
- Publish progress card stays only on the Home feed (no floating strip on profile or other pages)

## 1.0.279 contents

- Shorts people/community suggestion tiles use a compact avatar (~56px) that stays inside the glass card
- Stacked layout (avatar → copy → CTA) with no feed-style tuck, so “Acompanhar” / “Aderir” no longer cover the reason line
- Glass cards clip overflow and keep breathing room in the 2×2 interstitial between Shorts

## 1.0.278 contents

- Topics with a live conversation (messages in the last 24h) also go viral via conversation heat

## 1.0.277 contents

- Group avatar stays inside the coloured topic card (top-left inset, overflow clipped)

## 1.0.276 contents

- Shorter group-topic feed card; topic title centred and heavier; access CTA on one row with the group name
- Eyebrow copy follows ranking signals: featured (member), trending (viral), or personal suggestion
- Mutual-companion participant avatars on the card (topic writers first, then group members), scored into the ranking
- Group avatar always pinned top-left over the coloured face (flag / banner / fallback icon)

## 1.0.275 contents

- Live group topics appear between posts in the Home discovery mix (theme colour, CTA to the group chat, group name under the card)
- Sparse threads get a platform-wide viral boost that fades as people write; membership and affinity stay primary
- Worker `GET /api/feed/group-topics` + SQL `feed_group_topics` (no new browser DB calls)

## 1.0.274 contents

- Upload progress is flat `#000` with no glass/border — same as the ultra-dark page background

## 1.0.273 contents

- Upload progress card is always ultra-dark liquid glass; thumbnail stays post-card 4:5 at the current height

## 1.0.272 contents

- Upload progress thumbnail uses the post card’s 4:5 shape and radius, same height as before

## 1.0.271 contents

- Upload progress thumbnail sizing pass (superseded by 1.0.272)

## 1.0.270 contents

- Failed publish cards keep retry + close; starting another upload dismisses them

## 1.0.269 contents

- Upload progress card uses `ui-card` surface tokens: ultra-dark / white / pink with the active appearance mode
- Progress % is always visible; success clears itself after a few seconds (no X while running)

## 1.0.268 contents

- Story photo pick validates type, magic bytes and decode in the editor — a refused photo never reaches the tray as “ligação falhou”
- Worker image refusals keep their real wording in the tray (not retried as network)

## 1.0.267 contents

- Upload progress sits below the Home mode bar with a gap — its own card, not glued to + / messages / notifications

## 1.0.266 contents

- Upload progress sits under the Home mode bar (+ / messages / notifications), not under the stories band

## 1.0.265 contents

- Upload progress as a full-width strip (not a floating glass modal); feed photos keep real aspect with glass reflection fill; photo TypeErrors are not labelled as network failures

## 1.0.264 contents

- Publishing a turismo story never requests device location (no pin, no permission prompt)

## 1.0.263 contents

- Story publish no longer opens a geolocation permission dialog after the composer closes (hang forever in the tray)
- HEIC/HEIF magic-byte check accepts real iPhone brands (`mif1`, `heix`, …); photos always re-encoded before upload
- Story upload type errors keep actionable wording instead of only the generic tray sentence

## 1.0.262 contents

- Success toast “Começaste a acompanhar …” on accompany
- Similar-people carousel opens only after that toast paints (720ms + prefetch); soft panel spring, no spinner sheet under the toast

## 1.0.261 contents

- Person / group names on feed suggestion tiles wrap onto a second line (2-line clamp), same as reason phrases; card height stays 318

## 1.0.260 contents

- “Porque…” / reason / proof lines wrap onto a second line (2-line clamp); names still ellipsize; card height stays 318

## 1.0.259 contents

- Large **160px** avatar fills the upper face of the 212×318 tile
- Fixed card height — names / reasons / proof use ellipsis (no growth)
- Acompanhar / Aderir tucked under the face like the post comment field (top seam)

## 1.0.258 contents

- Feed / glass suggestion tiles use `min-h-[318px]` (not fixed `h`) so full wrapped names cannot clip under `overflow-hidden`

## 1.0.257 contents

- Feed / glass suggestion tiles: names and reasons wrap in full — no `…` / truncate
- Tile height grows with the copy (`min-height`) so nothing is cut off
- People + community rail avatars locked at 72px; group flag fills the circle (`object-cover`)
- Rail tile size locked to the reference card: **212×318**
- Acompanhar / Aderir glued like the feed post comment field (same height + bottom corners), accent fill kept
- Social proof row: overlapping mini-avatars + “N companheiros em comum / cidade / grupo / …” from `rec_people_proof`

## 1.0.256 contents

- Drop blocked third-party product name from docs/comments so the vocabulary gate passes; same tile layout as 1.0.255

## 1.0.255 contents

- Home people/community suggestion tiles: theme `surface-2` fill, no stroke, large centred avatar, name + reason, full-width **Acompanhar** / Aderir

## 1.0.254 contents

- Post-accompany carousel: no boxed panel or card contour — suggestions sit on frosted glass
- Rail slides edge-to-edge (no side walls / lateral clip)

## 1.0.253 contents

- Suggestion rail cards use the same `ui-card` surface/border as feed posts (account theme)
- People action stays **Acompanhar** on the accent button (never Seguir)

## 1.0.252 contents

- People and community suggestion rail cards use the active mode accent (blue / pink), not the inverted CTA black/white

## 1.0.251 contents

- Post-accompany carousel: real similarity to the accompanied profile first; fill with proximity to the viewer (city / origin / destination / groups / profession / affinity) when the seed set is thin — no blind discovery floor on the seed tier

## 1.0.250 contents

- Event and Community Help carousels never sit next to each other in the Home feed

## 1.0.249 contents

- People / communities / stories / Shorts may follow each other or take a wider pause — driven by the reader budget and session seed, not a hard ban
- Fallback Shorts strip no longer glues to a trailing discovery block

## 1.0.248 contents

- Story suggestion rows follow the same variable placement rules as people and communities — wide gap between different suggestion kinds so they do not stack

## 1.0.247 contents

- People and community suggestion rails no longer stick to the top: first landing is session-stable and variable (first item, ~20, or ~50) from the reader's discovery budget
- People and community rails never follow each other as consecutive discovery blocks

## 1.0.246 contents

- Similar-after-accompany opens as a modal over frosted glass morphism; cards have no border; X (and glass tap / Escape) dismisses the carousel

## 1.0.245 contents

- `rec_surface_people` / `rec_similar_to_seed` skip empty signup shells and keep a discovery floor — people rails and the accompany carousel get real candidates again
- Feed rails treat `isFetching` as pending; carousel resolves the session token if the host session omits it

## 1.0.244 contents

- Feed people rails no longer lock empty on first paint while `rec_recommend` is still loading
- Post-accompany carousel: eager host, buffered open (profile avatar), people fallback when similar-to is empty, loading shell + higher z-index

## 1.0.243 contents

- After Acompanhar on any surface, a horizontal carousel of similar profiles via Worker `GET /api/rec/similar-to` (`rec_similar_to_seed`); soft-empty when empty

## 1.0.242 contents

- Group cover topic find reaches the close button and uses an opaque SearchField fill so the cover photo does not show through

## 1.0.241 contents

- Topic find and in-topic message search both use `SearchField` filled — the same control as the platform search page

## 1.0.240 contents

- Group topic search uses the same 28px pill, type and clear control as message search in a topic

## 1.0.239 contents

- Incoming audio bubbles no longer carry a second border on top of the player chrome
- Native `<audio controls>` in topic chat lose outline / box-shadow so the card is one frame

## 1.0.238 contents

- Group chat message cards restored to the layout from before the bubble redesign (#334–#338)
- Removes the SVG tail, cluster corners, + tip measure lock, and related bubble CSS

## 1.0.237 contents

- HIMMIH chat card locked to owner crop Image_20261125_185855_609: 28px avatar bottom-aligned, 8px gap, SVG tail, 18px/4px corners, pad 10×12×8×12, body 15.5/1.4, time 11px inside
- ⋮ options and borderless + reaction tip kept; topic colours unchanged

## 1.0.236 contents

- HIMMIH chat bubble measures match the owner screenshots: 28px avatar, 6px gap, 18px radius / 4px tail corner, 8×10 pad, name 13px, body 15.5px, time 11px, 24px + tip
- No stroke on the card; cluster corners for consecutive messages; + still opens borderless reactions

## 1.0.235 contents

- HIMMIH chat messages use the card structure from the owner screenshots (avatar at the tip, name and time inside the bubble)
- A + on the tip of the card opens reactions only, without a border
- Jump-to-latest when scrolled to the top of the thread

## 1.0.234 contents

- People recommendations are much more aggressive: higher share, people-first rails, more cards per rail, shorter cooldown

## 1.0.233 contents

- The comment sheet keeps a dark veil in Claro and Pink so white letters stay readable

## 1.0.232 contents

- Comment like and dislike go through the Worker and write to the database
- Choosing one clears the other so a refresh matches the sheet

## 1.0.231 contents

- The comment modal's write field keeps white letters on a dark chip in every appearance mode

## 1.0.230 contents

- The feed open-comments hit is a bit narrower, toward the right
- The icon and count stay in the right corner of the field

## 1.0.229 contents

- A group's Conteúdo comment field has no open-comments control — only write and send
- The feed still opens the thread from the right half of the field

## 1.0.228 contents

- Almost the right half of the comment field opens the thread

## 1.0.227 contents

- The comment field uses theme surface and border tokens so it stays readable in every appearance mode

## 1.0.226 contents

- The comment field's bottom corners use the same radius as the post card

## 1.0.225 contents

- The feed comment field's top follows the card's bottom curve, so the sides meet
- Clicking that field to type draws no blue outline

## 1.0.224 contents

- The group cover is shorter: it ends at the buttons, with less padding around them

## 1.0.223 contents

- The feed comment field sits on the bottom edge of the card
- Like, repost, share and save come after that field
- The comment count beside the field opens the thread

## 1.0.222 contents

- The comment field under a group's Conteúdo card is a little shorter
- The same field sits under a feed card, outside the card, so the card keeps its height

## 1.0.221 contents

- A topic card in the group list no longer carries a delete button
- The group cover and the buttons on it stay fixed while the page scrolls
- The comment field sits inside the post card in Conteúdo

## 1.0.220 contents

- Each post in a group's Conteúdo tab has one comment field under the card; that field is the comment button, and the count sits inside it

## 1.0.219 contents

- The group cover reaches the top of the screen again while its controls stay on it

## 1.0.218 contents

- The group cover and its glass controls stay fixed while the page scrolls
- While scrolling the cover turns frosted glass and the group name appears on it
- Topic search opens in the bar over the cover; join sits beside Rules

## 1.0.217 contents

- Group cover is the short straight band; the controls on it are solid light circles
- The options control opens group info, share, and a notifications switch stored on the membership
- Conteúdo lists approved posts by the group's members, one page at a time, and only after that tab is opened

## 1.0.216 contents

- Group page header: round controls over the cover, then avatar, name, figures, membership button, bell, description and the two links
- The group name is shown as stored, without an `r/` prefix

## 1.0.215 contents

- `/auth` glass overlay: Entrar CTA stays accent blue with black letters in light / pink / dark / mono (no black-on-black)
- Selected Entrar/Criar conta tab keeps black on blue; unselected tabs stay muted white

## 1.0.214 contents

- Ads signed-out landing no longer crashes: Lucide `Map` is imported as `MapIcon` so `new Map()` stays the built-in

## 1.0.213 contents

- `/auth` opens as a **glass morphism** card over the Join HIMMIH TRIP landing
- Glass letters stay crisp white (+ strong halo) in pink / light / dark / mono / high-contrast

## 1.0.212 contents

- Airport cinema title is English everywhere: **Kinshasa N’djili Airport**
- HIMMIH Ads signed-out landing matches Business (N'djili film, sky title, glass chrome, mobile full-bleed)
- Shared landing scene CSS/components under `src/lib/landing/`

## 1.0.211 contents

- Phone: video forced full viewport (`cover` + 100dvh); header compacted to mark + small chips/CTA (wordmark hidden)

## 1.0.210 contents

- Phone: airport video covers the full viewport; floating header is thinner and smaller

## 1.0.209 contents

- HIMMIH Business hero/chrome stay hidden until the cinematic sky title finishes
- **Africa Source of Life** parts out of cloud veils in the filmed sky band (16:9 stage)
- Landing ink stays crisp white (+ halo) over the film in pink / light / dark / mono

## 1.0.208 contents

- Business landing N'djili loop re-encoded **1280×720 @ 30fps** (no soft downscale); video uses **object-fit: contain** (no crop-zoom)
- Cinematic opening: airport name descends from the sky, then **Africa Source of Life**

## 1.0.207 contents

- Business landing background is **N'djili (FIH, Kinshasa)** — ~16s muted WebM from four short cuts of the source film (not the full tour), local day/night grade

## 1.0.206 contents

- Business landing uses authentic **AIAAN** (NBJ) plates: exterior, aerial tower, airside — light WebP orbit with local day/night
- Sources documented in `public/landing-aiaan/SOURCES.md` (Wikimedia Commons airside + AIAAN stills)

## 1.0.205 contents

- Business landing airport background follows the viewer's local day/night (06:00–18:00 day scene)

## 1.0.204 contents

- Business landing: eased section scroll + fade/slide reveal; feature gallery direction-aware slide transition
- Floating glass header pill (blur, inset, modern nav chips)

## 1.0.203 contents

- Business landing: photoreal airport takeoff background (fixed scene) and glassmorphism cards / panels
- Thin left section rail (.01–.03) with smooth scroll to Projects / Contact

## 1.0.202 contents

- HIMMIH Business signed-out landing matches the TURA portfolio structure: full-height hero, focused feature gallery, contact panel with soft depth
- Keeps HIMMIH Business ultra-dark tokens and platform-blue CTAs

## 1.0.201 contents

- Reverts 1.0.200 (comment-style companions preload). @ picker is again the 1.0.199 search card; Worker deploy follows later.

## 1.0.200 contents (reverted)

- Advocacia @ picker loaded org companions once and filtered locally
- Invite by profile id; `business_relocation_mention_candidates`

## 1.0.199 contents

- Advocacia @ people search shows results in a card above the field (same layout as comment mentions)

## 1.0.198 contents

- Every organization page (`/organization/:id`) has Acompanhar for non-members
- `organization_followers` + `follow_organization` / `unfollow_organization`
- Advocacia @ search ranks people who accompany that organization first

## 1.0.197 contents

- Advocacia → Casos: "+ Novo caso" chooses Preenchimento manual vs Ligar a um perfil
- Manual opens the form without invite; link uses @ people search, prefills name, then invite + notify
- Search ranks mutual/org accompany with the firm’s HIMMIH page (then the staff caller’s graph)
- RPC `business_relocation_search_people` + Worker allowlist

## 1.0.196 contents

- Left Business rail: Panfilo.ai (Sparkles) opens /advocacia/panfilo — same Agent gate as Advocacia

## 1.0.195 contents

- Advocacia → Sala do Caso rebuilt on DashKit (KPIs, approvals, docs, desk cases)
- Advocacia exit control is icon-only (no Visão geral pill in the practice tabs)

## 1.0.194 contents

- Advocacia → Casos rebuilt on the Business DashKit (KPI cluster, stage bars, rows) matching Visão geral

## 1.0.193 contents

- Advocacia replaces primary top tabs with practice tabs (Visão geral to leave)
- Casos: link HIMMIH account (invite request) on list and new-case form
- When the person accepts, empty case fields fill from their Travel Dashboard; linked_plan + progress stay live

## 1.0.192 contents

- HIMMIH Business: new Advocacia section with tabs (Panfilo.ai, Sala do Caso, Casos, Passaporte, Formularios, Clientes)
- Same Panfilo.ai Business agent and plan gate; legacy /panfilo and /relocation redirect into /advocacia/*
- Worker case/desk links point at /advocacia/sala and /advocacia/casos

## 1.0.191 contents

- DM mention card sits above the composer (like group chat), always green
- Article title in the card and in the bubble is the exact published title (not truncated slug text)
- direct-db-audit ceiling 706→707 for blog title hydrate on plain-text surfaces

## 1.0.190 contents

- Same `&slug` article mentions (green) in DMs, post editor, story caption, and Short caption
- Viewers see green article links in DM bubbles, story captions, and Short captions (posts via sanitize)

## 1.0.189 contents

- Comments and group chat: mention published blog articles (`&slug`, green); people `@` stay blue in comment sheets too
- Unified picker: `@` shows people + articles; `&` searches articles only

## 1.0.188 contents

- Group chat `@` mentions only people who already posted in that tema (not the whole group)
- `@` goes blue as soon as the message is sent (no leave/re-enter)

## 1.0.187 contents

- Rate-limit glass notice always names the wait in minutes (or hours), never raw seconds

## 1.0.186 contents

- Error/warning alerts open a centered glass notice (above the comment sheet), not a bottom toast under the modal
- Rate-limit copy names the wait in hours/minutes instead of raw seconds

## 1.0.185 contents

- Group chat: `@` mentions current members (same picker/format as comments); persist via `register_message_mentions`; notify with `/chat-group/:id?message=`
- Platform-wide `#hashtags` paint in pink/raspberry and open search; comments, group messages, Short captions, and post HTML

## 1.0.184 contents

- Mention notifications deep-link to `/post|shorts/:id?comment=:commentId`; sheet seeds, scrolls and highlights that comment

## 1.0.183 contents

- Comments sheet: newest first; the viewer's own comments always stay on top (roots and replies)

## 1.0.182 contents

- `@` picker: derive mentionable handles from email / spaced / empty usernames; load accompany graph both ways; show empty hint; keep picker in normal flow (not clipped)

## 1.0.181 contents

- Comments sheet: disambiguate `author:profiles!…_author_id_fkey` so PostgREST no longer returns 300 (PGRST201) after `comment_mentions` linked comments↔profiles

## 1.0.180 contents

- Comments: `@` mentions people you accompany only (local cache, no global search); persist by `user_id` via `register_comment_mentions` (cap 5, graph re-check); notify once with dedupe

## 1.0.179 contents

- Comment author name uses unlayered `font-weight: 700` (`.comment-author-name`) so it is actually bold — `.ui-row-title` was forcing 500 over Tailwind `font-bold`

## 1.0.178 contents

- Comment author name sits on the same row as the avatar and is bold (`font-bold`)

## 1.0.177 contents

- Comments: name above text (clickable to profile); like/dislike under avatar with counts below; liked/disliked hearts red; reply compose matches foot input without avatar; `comment_dislikes` table

## 1.0.176 contents

- Paths + comments use the same liquid glass as profile cards (`ui-liquid-dialog` veil/blur/contour); keep white ink, strong discs and dark avatar chips in Claro / Escuro / Mono / Pink

## 1.0.175 contents

- Revert Paths/comments media frost to exact 1.0.172 (45% black veil + `blur(6px)`, no folder rim/corners/float) — owner rejected the iOS folder look

## 1.0.174 contents

- Comments float with inset margins and all four 38px corners; Paths/comments glass uses iOS folder milk (`#ffffff` 22% + `blur(28px) saturate(1.8)`), bright hairline rim, `--lg-contour`, and soft elevation shadow

## 1.0.173 contents

- Paths + comments media frost first pass at iOS folder corners/rim (superseded by 1.0.174 milk fill)

## 1.0.172 contents

- Paths + comments media frost: veil 35%→45%, blur 3px→6px (still see-through)

## 1.0.171 contents

- Comments modal uses the same media-frost glass as Paths (chat-header 3px veil, white ink, dark avatar chips) — shared `.media-frost-panel` / `.media-frost-scrim`

## 1.0.170 contents

- Paths drawer locks dark `surface-2` chips so avatar photos and Lucide thumb icons stay visible in Claro and Pink (light chips + light icons had cancelled each other)

## 1.0.169 contents

- Paths drawer keeps chat-header glass but forces white ink + stronger white discs in Claro / Escuro / Mono / Pink so titles and close/pills stay sharp over the Short

## 1.0.168 contents

- Paths drawer panel and scrim use the exact group-chat header glass recipe (35% black veil + `blur(3px)`), not the default liquid-dialog 7px/brightness glass

## 1.0.167 contents

- Short Paths drawer backdrop uses the same light guide frost (3px, thin veil) so the video behind stays visible — no more `bg-black/70`

## 1.0.166 contents

- Topic chat header frost reduced to guide backdrop (3px, thin topic veil) so messages behind the bar stay readable

## 1.0.165 contents

- Group topic chat header uses the guide bubble frost (18px blur + veil) under Back / title / actions so messages soft-blur behind the bar

## 1.0.164 contents

- Case desk case/approval lists use `/api/biz/panfilo/tool` (same executor as chat) so the page works without a Worker redeploy while R2/Analytics Engine block `wrangler deploy`

## 1.0.163 contents

- HIMMIH Business Case desk loads cases/approvals and HITL decide/execute only through `/api/biz` (`business_panfilo_*`); no social Supabase client (fixes `permission denied for function panfilo_ensure_business_tenant`)
- Allowlist + org-scoped decide/execute RPCs; desk copy in en/pt/fr/es/sw

## 1.0.162 contents

- HIMMIH Business: Plano appears in the primary top nav (flag `business.plans.enabled`); overview links to `/plan`; active-plan banner no longer hides the way into plans

## 1.0.161 contents

- Companions sheet sets `maxPages` (query audit) and advances offset from the last page so trimming never re-fetches the same window

## 1.0.160 contents

- Companheiros / Acompanhando sheet head shows the profile's full counter; list pages via `list_companions` / `list_accompanying` offset as the reader scrolls

## 1.0.159 contents

- Post/short/journey comment sheets fetch and nest `COMMENT_PAGE_SIZE` rows at a time; more pages load as the list scrolls (stories buffer then page the same way)

## 1.0.158 contents

- While the Home stories strip is idle-collapsed, a tap on a feed/menu control runs the button first; the strip expands on the bubble click (same defer as Shorts `usePointerIdle`)

## 1.0.157 contents

- BottomNav pill 44px; tab icons 22px with strokeWidth 2.5 so the drawings read more loaded
- App / Saved FAB / CallMini clearances synced to the taller bar

## 1.0.156 contents

- Profile header shows a real username, else the registration full name (never an email-as-username as the title)
- Avatar upload failures from R2 entitlement (10042) surface as storage unavailable (503) instead of a generic 500

## 1.0.155 contents

- Become specialist requires ≥ 15 real companions (`user_follows` via `member_companions_count`) in addition to name + photo; UI offers copy/share profile link
- Creating a service requires ≥ 100 companions (create path of `service_save` only; edits stay open)
- Enforcement is database fail-closed; client counts are UI preflight only

## 1.0.154 contents

- Service bank payments mint full HS- references (date/time, name, location) and capture transfer evidence like credits; Admin Service Payment shows the same coloured reference + selfie chips
- Card still only marks the booking approved via `payment_fulfill_service_booking` after HandyPay confirm — client never invents approved

## 1.0.153 contents

- Card checkout for `service_booking` uses the same HandyPay hosted path as credit packs (wellFormed accepted the booking id; begin RPC + session attach unchanged)

## 1.0.152 contents

- Paid mentoring/services reuse the "Como queres pagar" sheet as purpose `service_booking` (pending_payment hold, card auto-confirm, bank/crypto admin approval)
- Admin → Service Payment (Pedidos / Confirmados / Concluídos / Não Concluídos) with 95% refund flag
- Mentoring presence heartbeat (85%) and end-of-session confirm / no-show refund path

## 1.0.151 contents

- The tip-up of the centre story circle uses the same spring as the rest of the coverflow

## 1.0.150 contents

- Swiping the centre story circle up tips it onto its back; the next story takes that centre spot (no spring-back flash)

## 1.0.149 contents

- Opening an ad (story, feed, Shorts, explore, search) goes straight to the ad page — no RouteShell flash and no wait skeleton when the unit was already on the card

## 1.0.148 contents

- A failed Home aggregator page (empty 200) no longer blanks the centre feed. Today's reads take over, and an empty feed shows retry instead of a black column

## 1.0.147 contents

- The member's own stories stay on the Home carousel after viewing, with the ads
- The story swipe seats for two frames before snap returns, as in 1.0.145

## 1.0.146 contents

- A story the member just published is on the Home carousel at once, with no extra feed query

## 1.0.145 contents

- One person's story turns like a cube against the next person's, and a sponsored slide does the same

## 1.0.144 contents

- A short swipe up stays on the next story. The snap no longer pulls a forward move back while the finger is down

## 1.0.143 contents

- A swipe up turns the story once and stays. It no longer shakes against the snap

## 1.0.142 contents

- A short, quick swipe on the photo turns the story. It no longer springs back unless the finger runs the full height

## 1.0.141 contents

- A story ad moves with one page turn, the same one a turismo story uses
- That turn is the only thing that moves the scroll, so the page does not shake
- Crossing an ad slides flat, like the next story of the same person

## 1.0.140 contents

- A story ad advances and goes back with the same page turn as a turismo story
- The extra snap that shook the page and held it on the story beside the ad is gone

## 1.0.139 contents

- Next and previous on a story ad land on that ad, and leave it for the story on either side
- A video ad that has not been played advances on the same clock as an image ad

## 1.0.138 contents

- Terms, Privacy and Cookies name HandyPay, which uses Stripe. Card payments stay closed
- Admin → Geral has an empty Vendedor section. The Terms name a company only after those fields are saved

## 1.0.137 contents

- In Panfilo.ai, Enter changes line. An empty send becomes the microphone and drops under where send sat
- Messages scroll under the header buttons and under the writing field, on social and on business

## 1.0.136 contents

- Panfilo.ai, on social and on business, uses the group chat's header, buttons and writing field

## 1.0.135 contents

- On a computer the chat box is the group cover's width, and its colour no longer spills past that width

## 1.0.134 contents

- On a computer the chat is the same width as the group cover
- A reaction is stored again. The old rule refused every one

## 1.0.133 contents

- A sent image opens over the chat and closes from the close control, the dark area, or Escape
- On a computer the chat is the phone chat, and it is as wide as the group page

## 1.0.132 contents

- The audio button sits under send. An empty send becomes that audio button. Text, an emoji or a photo still sends
- Pinning says the theme was pinned to the profile. Turning anonymous mode on says so
- A message reaction is stored and shown again. Each message shows its author's avatar

## 1.0.131 contents

- The writing field's black card was the platform fill. It is cleared in the same place Panfilo's field is cleared

## 1.0.130 contents

- The writing field uses the message card's corner and sits closer to the screen edge. Its buttons stay inside the field

## 1.0.129 contents

- Enter in the writing field starts a new line. The sent message keeps those line breaks. Sending stays on the button

## 1.0.128 contents

- The phone no longer paints a black card over the writing field's glass

## 1.0.127 contents

- The writing field's example text is "Oque tens a dizer?"

## 1.0.126 contents

- The writing field has no "Comentar" placeholder. The black card over the glass is gone, so the messages show through it

## 1.0.125 contents

- The writing field is dark glass and floats over the messages, with a gap under it. Scrolling brings the last message clear of it

## 1.0.124 contents

- The message you are replying to stays readable on the topic colour, in the light theme and in the dark theme

## 1.0.123 contents

- On a phone, the writing field and the search field stay the topic colour. The light theme no longer paints them white
- The strip under the chat on a phone is the topic colour
- The writing field is taller and sits on the bottom edge of the chat
- Opening a photo in the chat shows it immediately, above the chat. Close sits level with the chat header
- The chat header has the pin, including on Geral. One pin, on the profile

## 1.0.122 contents

- The chat header has no bar under it. Its buttons sit on the messages
- The writing field sits on the messages. The white strip under it on a phone is gone

## 1.0.121 contents

- A topic's chat uses the same bar as an organization's page: Back, the name centred, the actions on the right

## 1.0.120 contents

- The message search field is shorter, and its interior is the topic colour
- The white bar on the writing field is gone; that field's interior is the topic colour

## 1.0.119 contents

- Each topic in the group list is filled, edge to edge, with that topic's colour
- The colour dot on the row is gone

## 1.0.118 contents

- Creating a topic no longer lists the group's topics in that card
- A member pins one topic on their profile. Anyone who sees the profile can open it, and it opens straight into that chat
- Someone who is not in the group is asked to join, and does not see the messages
- Pinning another topic replaces the one already pinned

## 1.0.117 contents

- Black, grey and white are among the colours offered when a topic is created
- The Geral channel of every group is black

## 1.0.116 contents

- The group chat field has no second box inside it
- The field sits at the bottom of the screen; the empty band under it is gone

## 1.0.115 contents

- Creating a topic shows more than fifty distinct colours, and a colour of one's own
- The open chat is painted in tones of that colour: background, cards and bars. Light, dark and pink mode do not change it
- Words stay readable on every one of those tones
- The chat menu no longer offers leaving the group

## 1.0.114 contents

- The chat field has no outline and sits at the bottom of the screen, so the messages have the room above it
- A message's options button stays visible in every theme
- Message text cannot be selected
- A topic opens already covering the screen; there is no minimize control

## 1.0.113 contents

- A replied-to message stays readable when the theme changes
- The group cover runs under the bar, with Back on the picture, as on an organization's page
- An expanded group chat covers the whole screen

## 1.0.112 contents

- Opening a chat draws the newest 30 messages. Older ones load a page at a time as the reader moves up.
- A fresh socket no longer replays the room's history into the list.

## 1.0.111 contents

- A new in-app notification is announced on a private channel for that account; the event is the row id
- The notifications table remains the history, including what arrived while the app was closed

## 1.0.110 contents

- A new chat message is delivered by a private Broadcast for that conversation; the table remains the history
- Opening a conversation still reads the history from the table, and a reconnect reads what arrived while the socket was down

## 1.0.109 contents

- A Short this viewer has already been shown waits behind every Short they have not seen, on the Home row and in Para ti
- The Short is not removed, so a catalogue they have finished still plays after the new ones

## 1.0.108 contents

- Opening Home no longer returns the shared first page when those posts are already in the viewer's seen list
- That first page is the newest approved posts outside that list, and scrolling continues from there

## 1.0.107 contents

- Home puts posts the viewer has not seen ahead of posts they already saw
- Posts newer than the cached pool are merged in, so a new post does not wait for the pool refresh
- After the ranked head, scrolling continues through older approved posts one page at a time

## 1.0.106 contents

- The first-visit guide blurs the whole platform; only the step's target stays sharp
- The focus ring pulses by the same number of pixels on every side

## 1.0.105 contents

- The avatar at the top of the chat, beside the menu, opens the PANFILO.ai page

## 1.0.104 contents

- Chat and document generation are charged from the tokens actually used; an unused hold returns to the session and the week
- A very long answer is priced at the long rate for the whole request, including the hold
- Public page PANFILO.ai explains what Panfilo does and how usage is counted, without naming models or internal prices

## 1.0.103 contents

- Removed the visa-outcome refusal that replaced or prefixed Panfilo answers on Trip and Business
- Removed the server rule that told every model call to decline work and to open with “not legal advice”
- Offer letters, visa steps and contracts are answered directly

## 1.0.102 contents

- Removed the canned Trip/Business intro (`answer_for_agent` no longer answers ordinary questions)
- Ordinary questions no longer fall back to that intro when the model is quiet
- "What can you do" stays a curated list; "ajuda-me", "acho que podes" and "o que pode acontecer" stay on the model

## 1.0.101 contents

- Panfilo Social and Business: canned intros / legacy refusals are replaced with the journey model so the chat answers the member's question
- apps/ai: non-legal turns call the assistant model (Trip vs Business prompts); regulation search no longer steals visa/travel chat
- Worker `immigration-panfilo` repairs canned wrong answers until the AI container image rebuilds

## 1.0.100 contents

- Estadia / Alojamento matches Jobs & Serviços: `DirectorySearchBar`, `FilterDialog`, `UiEmptyState`, `ui-card--padded` list cards, stacked detail in `ui-page` / `ui-shell`
- Removed marketplace black overlays and raw CTA fills; contact uses `ui-pill--primary`; create form uses platform `Switch`

## 1.0.99 contents

- Settings › Aparência (Escuro / Claro / Pink / Preto e branco) saves again to `profiles.theme`
- Cause: `content_quality_prefs_valid` was revoked from `authenticated` while still used by a CHECK on every profile UPDATE; grant restored like accessibility

## 1.0.98 contents

- Home Stories strip uses display-only delivery: live STORIES creatives keep appearing while the campaign/unit is active, without being blanked by Feed/lightbox session or daily frequency caps
- Ad preview timer matches turismo stories and only starts once the ad is on screen

## 1.0.97 contents

- Canvas stays at **preview/full** quality; speed comes from cache, not downsizing
- Catalog shards use `force-cache` + sessionStorage hydrate; display-tier image bytes are prefetched into the browser HTTP cache (Cloudflare already holds them immutable at the edge)
- Feed warms preview; Stories strip warms full before the lightbox

## 1.0.96 contents

- Strip ad preview freezes the coverflow tray (stories + ads) and pages with the same scroll-snap / activeId / offSlide system as Turismo stories
- Ad auto-advance uses the same duration clocks (image timer / video playback) as organic stories; seed land once so paging is not yanked back

## 1.0.95 contents

- Feed and profile cartazes back to Canvas **preview** (~960); Stories viewers back to **full** (~1600)
- Thumb stays for pickers/grids only — Cloudflare already optimizes delivery, so viewers must not downshift quality

## 1.0.94 contents

- Stories lightbox restored to the original viewer design/path (1.0.90 base)
- Strip ad still opens as in-viewer StoryAdSlide preview; scroll forward/back works without the snap fight that broke paging

## 1.0.93 contents

- Ads-only Stories preview builds the full strip ad tray so swipe/arrows advance to the next ad (and end prompt); no longer a single-slide dead end

## 1.0.92 contents

- Ads-only strip tap no longer crashes Home (`story.id` on null while offSlide was still unset); lands on StoryAdSlide on first paint

## 1.0.91 contents

- Tapping a Stories ad in the Home coverflow opens the StoryAdSlide preview in the Stories viewer; `/publicidade` only from the preview CTA

## 1.0.90 contents

- Home Stories coverflow shows STORIES ad cards even when `turismo_posts` has no live organic stories (ads-only strip up to 6 cards)

## 1.0.89 contents

- Canvas catalog expanded to **531** backgrounds across **24** categories (África, Nigéria, Brasil, Estados Unidos, Canadá, França, Reino Unido, Europa, Portugal, Ásia, and more)
- New country categories in the picker with Portuguese labels; CC / public-domain sources with an attribution ledger in `CANVAS/_attribution.jsonl`
- Feed and profile cartazes use the light thumb tier (~10 KB); Stories strip warms Canvas shards before the lightbox
- `canvas-build` encodes in parallel and reuses finished `img/` folders after interrupted runs

## 1.0.88 contents

- Home Stories coverflow interleaves STORIES ad cards among organic stories (tap opens `/publicidade/:id`)
- Lightbox short-tray guarantee counts filled ads only (failed auction no longer blocks the end-of-tray slot)

## 1.0.87 contents

- Every platform ad surface shows the existing ShareMenu (\AdShareButton\) to \/publicidade/:id- Stories ads: short/single-author trays get a sponsored slide; cadence default \stories_after_groups\ = 2
- Ads video upload: Shorts delivery profile + mandatory thumbnail (\poster_asset_id\); \creative.video_max_seconds\ = 180

## 1.0.86 contents

- Lead cluster (Peritos / Serviços / Estadia / Empregos): larger title type via clamp, still safe on 320px phones
- Page two: Ajustes + Ajuda, then Sair where Ajustes was; Guardados as half-pill where Sair was

## 1.0.85 contents

- Menu credits tile label is "AI credits" (page title stays the translated aiCredits string)

## 1.0.84 contents

- Menu top bar shows the username; if missing, the full name; never the account email
- Reservas (short label) and Blog close page one where Guardados/Ajustes were
- Guardados, Ajuda and Ajustes move to page two (phone second swipe)

## 1.0.83 contents

- Peritos / Serviços / Estadia / Empregos keep one shared outline, with half-pill faces (disc + word) in a 2×2 alone on top — two left, two right, nothing beside or above them

## 1.0.82 contents

- Menu top bar: Back | member name | "+" — language glyph removed from the header
- Peritos / Serviços / Estadia / Empregos share one glass outline again (the cluster that united the four circles), pulled near the phone sides like a feed post card

## 1.0.81 contents

- Peritos / Serviços / Estadia / Empregos are four half-pills alone on the top two rows (two left, two right) — nothing packs beside or above them

## 1.0.80 contents

- Boost / Promote Post from HIMMIH social → Ads Manager (`?post=`, source `promote_post`, flag `ads.promote_post` on)
- Lead Ads: native HIMMIH form (`LeadAdForm`), `ad_leads`, Ads Manager Leads page, Panfilo `list_ads_leads`
- Pixel: `himmih_click` on LINK_CLICK → conversion tokens → `GET /api/public/ads/pixel`
- Retargeting: `engaged_page_ids` targeting + local page-visit audience; CampaignBuilder checkbox for linked page
- Panfilo understands LEADS / MESSAGES / POST_ENGAGEMENT and engaged_page_ids drafts

## 1.0.79 contents

- Platform menu: Guardados, Ajuda and Ajustes sit under every other button (page one for members; page two for visitors)

## 1.0.78 contents

- Platform menu: Perfil removed (stays on navbar / Feed chrome)
- Peritos / Serviços / Estadia / Empregos cluster spans the full top of page one (larger buttons on phone)

## 1.0.77 contents

- Platform Control Center menu no longer shows Início (feed), Procurar, Avisos or Mensagens — those stay on the navbar / Feed chrome

## 1.0.76 contents

- SEND_MESSAGE opens chat with the linked HIMMIH Business page owner (`/messages?type=user&id=…`)
- Website `destination_url` stays available on every ad detail (secondary when SEND_MESSAGE)
- New bookable placement NOTIFICATIONS (IMAGE) via delivery v2 + `ads.notifications` flag
- Inventory exposes page logo, `page_id`, and `message_user_id` for messaging CTAs

## 1.0.75 contents

- Organic Shorts: HIMMIH Business `page_name` is smaller and not bold
- Reverts 1.0.74 ads advertiser-name typography (Ads names stay as before)

## 1.0.74 contents

- Advertiser / organisation name on ads is smaller and not bold (Shorts, Stories, Explore, search, overlays, Ads Manager preview) — superseded by 1.0.75 for Ads; kept for Business Shorts intent

## 1.0.73 contents

- IMAGE ads can also appear as an in-stream banner over an organic Short (delivery algorithm)

## 1.0.72 contents

- Path drawer adds `h-full` so surface.css `max-height: calc(100dvh - 24px)` no longer leaves a black strip under the glass

## 1.0.71 contents

- Sponsored Shorts avatar matches organic Shorts (rail Avatar + white ring + page logo)
- SHORTS placement accepts IMAGE as well as VIDEO; still fills the reel like a paused Short

## 1.0.70 contents

- Path drawer stretches with `inset-y-0` (not `100dvh`) and drops bottom shell padding so no black gap under the glass on phone

## 1.0.69 contents

- Suggestion slides: blurred colour wash from portraits/flags behind liquid-glass 2×2 tiles

## 1.0.68 contents

- Path list drops `custom-scrollbar` entirely (`scrollbar-hide` only) so the phone never shows a track

## 1.0.67 contents

- Phone / touch: no scrollbar on Shorts feed, suggestion pages, or Path list (swipe still works)

## 1.0.66 contents

- People and community suggestion slides in Shorts: four tiles per page (2×2), swipe between pages, page dots

## 1.0.65 contents

- Path drawer on phone: `100dvh` and no bottom corner radius, so the sheet reaches the bottom edge like the Short

## 1.0.64 contents

- `shortFitMode` → `cover` so the Short reaches the phone top and sides (no black letterbox bands)
- Camera preview matches playback; local `/api/auth/` proxy so sign-in is not a silent 404

## 1.0.63 contents

- ShortViewerModal marks chrome edge-to-edge so ShortCard no longer reserves BottomNav space under a covered tab bar
- Opening path only; shortFitMode stay contain; desktop unchanged

## 1.0.62 contents

- Phone only: ShortViewerModal opens edge-to-edge (`100dvh` / black shell); desktop framed player unchanged
- Opening shell only — no fit mode, ShortsPage, or ShortPlayer changes

## 1.0.61 contents

- List pay wallets through `fin_list_pay_assets` / `fin_list_pay_networks` (paths without `crypto`) so Android Chrome ad-blockers do not block the sheet
- Serve QR images from `/pay-qr/` instead of `/crypto-qr/`

## 1.0.60 contents

- Crypto pay: after USDT/USDC, list networks only; tapping one opens name, large QR, wrong-network warning and copyable address


## 1.0.59 contents

- Raise direct-db-audit BASELINE 674→680 for the six crypto wallet reads/RPCs in financeClient (admin Finanças + pay sheet)


## 1.0.58 contents

- Security gate: a Sui receive address (`0x` + 64 hex) in a migration is a public deposit target, not a secret — unblocks Pages deploy of crypto wallets


## 1.0.57 contents

- Pay with cryptocurrency (USDT / USDC) beside card and bank transfer: networks, QR images, copy address; nothing credits until staff confirm
- Admin Finanças → Criptomoedas: edit assets/networks/addresses/QR behind `financial_crypto` security code; RLS select-only; writes via gated RPCs

## 1.0.56 contents

- Suggestion chips (cases, sales, audience, marketing, job, offer, report) stay above the composer mid-conversation — not only on a new chat

## 1.0.55 contents

- Business chat showed only a whitelist of confirmation cards; 7 case/desk writes (`create_case`, `request_document`, `generate_form_draft`, `send_client_message`, `create_booking_draft`, `create_calendar_event`, `escalate_to_human`) were minted then silently dropped — now render in `ProposalCard` with a gate test

## 1.0.54 contents

- When the queue streams NDJSON tokens, do not also publish the same pieces to Redis (pump was racing ahead → garbled overlapping capability text)

## 1.0.53 contents

- Raise answer/stream cap from ~2000 to 8000 and clip only at paragraph/sentence ends — Business «o que podes fazer» was cutting mid-item 8 («relatórios seman…»)

## 1.0.52 contents

- Capability lists (Trip + Business) use Markdown `**negrito**` on brands and section titles so ChatMarkdown renders emphasis

## 1.0.51 contents

- Capability asks (“o que podes fazer…”) return the full platform list for that chat: Trip = HIMMIH TRIP end-to-end; Business = cases, shop, Talent, Ads, relocation, reports, org — never travel-only copy on Business
- Business queue turns send organization name in member_context

## 1.0.50 contents

- Stop Redis + NDJSON both appending the same answer (garbled overlapping English in the chat)
- Portuguese capability asks (“o que podes fazer…”) stay in Portuguese — no English canned echo of the user line

## 1.0.49 contents

- Pin `immigration-ai` container digest `sha256:42377894…` (no apps/ai simple path) — rolled by Cloudflare Workers Builds
- Document Workers Builds as the canonical image rebuild path; GitHub Actions deploy workflow is optional `workflow_dispatch` only (runners currently empty on this private repo)
- Workers Builds watch paths: `apps/ai` / `worker-ai` / lockfile only (digest-only `wrangler.ai.jsonc` pins do not re-trigger a rebuild loop)

## 1.0.48 contents

- Bridge: when the still-old `immigration-ai` container returns a simple-path visa refusal, `worker-panfilo` replaces it with the journey model stack (travel/visa process allowed)
- Hold NDJSON tokens until the result so a refusal never flashes before the repair
- Re-allow `claude-haiku-5-5` in `worker-panfilo` for that repair call

## 1.0.47 contents

- Remove apps/ai short “simple reply” path (it refused visas/travel work the product owns)
- Remove worker-panfilo canned/fillSimpleModelReply bypass
- Every turn goes through the graph; “criar processo de viagem” routes to `create_case` (HITL card)
- Graph non-regulation answers help with the full travel process (visas included as guidance; never promise approval)

## 1.0.46 contents

- Panfilo `/api/internal/panfilo/assistant-chat` runs the same stack as `/api/ai/turn`: `claude-haiku-5-5` → `@cf/zai-org/glm-5.3-flash` → `@cf/zai-org/glm-4.7-flash` → `google-ai-studio/gemini-3.5-flash` → `gpt-4.1-mini` → GLM direct
- Drop the fast-tier-only simple-reply path; `ASSISTANT_MODEL_NAME` defaults to `claude-haiku-5-5`
- Raise simple-reply `max_tokens` so process/creation answers are not cut mid-sentence

## 1.0.45 contents

- Wire apps/ai simple replies to Workers AI via `/api/internal/panfilo/assistant-chat` (reuse GLM/Llama stack; no model secrets on the container)
- Stop SSE double-delivery when NDJSON already streamed tokens (Redis leftovers skipped)
- `immigration-ai` service binding `IMMIGRATION` + ASSISTANT_MODEL_* defaults

## 1.0.44 contents

- AI image digest `16510a79…` (psycopg binary+pool); pooler DSN rewrite; skip checkpointer `setup()` when tables exist
- Container keep-warm cron + `max_instances=1`; `PANFILO_ROLL_HINT` for forced rolls
- CI Dockerfile/workflow for remote image builds (no local Docker)
- Admin source-facts RPCs + Source Refresh UI; edge e2e script
- Live browser Social/Business: turn 202 → case SSE `agent_response`; healthz `graph=langgraph_postgres`

## 1.0.43 contents

- Root cause of empty Social answers with runtime on: `immigration-panfilo` fetched `immigration-ai.workers.dev` (same-zone Worker fetch blocked → `ai_runtime_404` → `agent_error`)
- `immigration-panfilo` and `immigration` call `immigration-ai` via **service binding** `AI_RUNTIME`
- Consumer retries 403/404 (transient block / cold start) instead of failing the case
- Admin runtime health uses the same binding

## 1.0.42 contents

- `PANFILO_RUNTIME=on` permanently (never roll back to off)
- CaseSession: clear stale terminals on new chat turn (fixes empty reply from replaying prior `agent_error`)
- Clients ignore terminals whose `turn_event_id` is not this turn
- Admin → Panfilo.ai: runtime status card (`GET /api/admin/panfilo-runtime`)
- Redeploy `immigration-panfilo` with `turn_event_id` on terminal payloads

## 1.0.41 contents

- `PANFILO_RUNTIME=off` — restore Worker-owned turns after 1.0.40 gate failure
- Keeps 1.0.39 queuedMs client fix for the next runtime attempt

## 1.0.40 contents

- `PANFILO_RUNTIME=on` — API Worker enqueues; `apps/ai` owns the turn
- Depends on 1.0.39 queuedMs client fix + 1.0.36 edge desk + AI image `@sha256:dcc9f028…`
- Social gate failed again → rolled back in 1.0.41

## 1.0.39 contents

- Social + Business clients: `queuedMs` (120 s) for the case-stream wait after `202`; restart clock on each SSE event; `agent_error` → unavailable
- `PANFILO_RUNTIME=off` until re-gate

## 1.0.38 contents

- `PANFILO_RUNTIME=off` — restore working Panfilo on Social and Business after runtime-on gate failure
- Keeps 1.0.36/1.0.37 edge desk + AI image; flag stays off until runtime path is fixed and re-gated

## 1.0.37 contents

- `PANFILO_RUNTIME=on` — API Worker enqueues; `apps/ai` owns the turn
- Depends on 1.0.36: edge desk reads, credit-hold fix, identity (Social = HIMMIH TRIP; Business = organization), `immigration-ai` `@sha256:dcc9f028…`
- Social gate failed → rolled back in 1.0.38

## 1.0.36 contents

- Edge bridge: `RUNTIME_READ_TOOLS` + `runRuntimeBusinessRead` (org id from CaseSession); Social reads via existing `runTool`
- `apps/ai` registers Social/Business edge read tools (`edge_reads.py`) for LangGraph turns
- Credit hold: `toolTurnReservation` caps prompt re-reads at 2 (wallet of 9 no longer blocked by ~18 hold)
- Identity: Social «nós» = HIMMIH TRIP; Business «nós» = THIS organization
- `PANFILO_RUNTIME=off` until prod gate (Social + Business) passes with runtime on
- `immigration-ai` image rebuilt with edge desk reads (`@sha256:dcc9f028…`)

## 1.0.35 contents

- `PANFILO_RUNTIME=off` — restore working Panfilo on Social and Business
- Keeps 1.0.34 registry deploy path for immigration-ai

## 1.0.34 contents

- `PANFILO_RUNTIME=on` — API Worker enqueues; `apps/ai` owns the turn
- `immigration-ai` image pinned to Cloudflare registry digest; `cf:deploy:ai` rolls out immediately without local Docker
- Requires live `/healthz` `graph=langgraph_postgres` (DATABASE_URL secret already on the Worker)
- Keeps 1.0.33: Redis token drain into the case session

## 1.0.33 contents

- Redis PUBLISH + RPUSH token channel; edge LPOP drain into the case session
- Keeps 1.0.32: weekly sources, Trip tools, Business desk, edge path behind the flag

## 1.0.32 contents

- Weekly `ai_source_facts` refresh (cron + admin order), including owner Actors (FCDO, Itamaraty, Africa visa portals, visa requirements)
- Assistant reads that base; never invents a missing fact; never books travel from chat
- Trip case tools and journey case rows; Business Panfilo desk
- Edge enqueue / tool bridge behind the runtime flag (Worker still runs the model until the flag is safe)
- Keeps 1.0.31: sound and screen follow the account

## 1.0.31 contents

- Sound effects and in-app alerts, on until turned off
- Shorts and stories open with sound, on until turned off
- Hands-free advance to the next Short, off until turned on
- Keeps 1.0.30: a slow network lightens the app and covers still load

## 1.0.30 contents

- Automatic data management follows the network and is on by default
- Covers still load; the video file waits for a tap
- Keeps 1.0.29: content quality follows the account

## 1.0.29 contents

- Three content-quality switches, saved on the account
- Less mobile data still turns autoplay off
- Keeps 1.0.28: 2G and 3G buffer the first second of the next Short

## 1.0.28 contents

- 2G and 3G buffer the first second of the next Short, then stop
- Settings › Data usage: data saver turns autoplay off
- Keeps 1.0.27: the next Short still buffers its opening seconds on a normal connection

## 1.0.27 contents

- The next Short preloads its opening media before the swipe
- Keeps 1.0.26: no processing ring on the cover

## 1.0.26 contents

- The Short player no longer covers the opening frame with a processing ring

## 1.0.25 contents

- Shared lite shell in colo and KV (fresh 30s, usable 5 min)
- First 100 lite cards stay on the shell, so a scroll does not hydrate again

## 1.0.24 contents

- `usesEmbeddedElement` is off: HandyPay Checkout Sessions, not PaymentIntents
- Open hosted sessions are reused again
- Keeps 1.0.23 home lite stale-while-revalidate

## 1.0.23 contents

- Stale-while-revalidate lite shell (fresh 30s, usable 5 min)
- Lite shell hydrate defers colo/KV writes so the cold build returns the cards first

## 1.0.22 contents

- Embedded purposes drop a reused hosted session (`hosted_superseded`) and open Payment Element
- Keeps 1.0.21 home lite page-0 cache

## 1.0.21 contents

- `peekLitePage0Response` — warm page-0 returns cached JSON + etag
- Lite shell TTL 10s → 30s
- Keeps 1.0.20 uncapped lite + empty-200 fallback

## 1.0.20 contents

- preferLite uncapped; empty 200 on transient failure
- 50k saudável; 100k 2xx=1.0 / p50~1.1s

## 1.0.19–1.0.7

- See git history / prior PLATFORM_VERSION entries on main
