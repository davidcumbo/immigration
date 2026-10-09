# Phase 1 — browser validation checklist

Fill the blanks in as you go, then hand this file back. Nothing here is
pre-filled with invented numbers.

Commits under test: `65808ac`, `7021c7f`, `b4ddb29`.

---

## 0. Setup — read this part first

### Start the dev server

```bash
npm run dev
```

It serves on **http://localhost:5173**. If that port is busy, an older dev
server is already running — stop it first, or you will be testing old code.

### Open the console

Chrome/Edge: **F12** (or `Ctrl+Shift+I`) → **Console** tab.

### ⚠️ Turn on Verbose, or you will see nothing

All instrumentation uses `console.debug`, which Chrome **hides by default**.

1. In the Console toolbar, find the **Default levels** dropdown.
2. Tick **Verbose**.

Nothing below works until this is on. This is the single most common reason the
`[perf]` output appears to be missing.

### Filter to just the metrics

Type `[perf]` in the Console **Filter** box. Every line this instrumentation
prints is prefixed that way.

### The three console commands

| Command | What it prints |
|---|---|
| `__immihRoute()` | The **current** route's request counters, right now |
| `__immihPerf()` | A table of **every** Web Vital collected this page load |
| `__immihChannels()` | How many Realtime channels the Supabase client holds, and their topics |

All three exist in dev only. They are compiled out of production builds
(verified by grepping the built bundle — zero occurrences).

### Reading a route block

`__immihRoute()` prints:

```
[perf] /
  networkRequests:   11     <- every fetch this route made
  apiRequests:       4      <- of those, calls to /api/* (the Worker)
  supabaseRequests:  7      <- of those, direct browser→Supabase reads
  otherRequests:     0
  reactQueryFetches: 3      <- queries that actually hit the network
  settleMs:          412    <- COPY THIS as "load duration"
  timeOnRouteMs:     8134   <- how long you sat there; ignore it
```

**Copy `settleMs`, not `timeOnRouteMs`.** `settleMs` is route start → last
request finished, which is the load cost. `timeOnRouteMs` just measures how long
you looked at the page.

`settleMs: n/a (no requests)` on a repeat visit is a **good** result — it means
the navigation was served entirely from cache.

### Initial vs repeated navigation — how to tell them apart

This distinction is the whole point of the exercise, so be strict about it:

- **Initial load** = hard reload on that URL: `Ctrl+Shift+R`. Fresh JS parse,
  fresh cache, auth bootstrap runs.
- **Repeated navigation** = go somewhere else using the app's own links, then
  come back the same way. **Do not reload.** A reload is another initial load.

Counters reset automatically when the route changes. To reset deliberately,
hard-reload.

### Getting final LCP / CLS / INP

`web-vitals` does not finalise these while you are looking at the page: LCP
settles at first interaction or when the page is hidden, CLS and INP report on
visibility change.

So for each route: load it, interact briefly (scroll, one click), then
**switch to another browser tab and back**, then run `__immihPerf()`. Without
the tab switch, LCP and CLS will be missing or provisional.

---

## 1. Home (`/`)

| Measurement | Value |
|---|---|
| Initial `networkRequests` | |
| Initial `apiRequests` | |
| Initial `supabaseRequests` | |
| Initial `reactQueryFetches` | |
| Initial `settleMs` | |
| Repeated-navigation `networkRequests` | |
| Repeated-navigation `settleMs` | |
| LCP | |
| CLS | |
| INP (if reported) | |

Steps: hard-reload `/` → interact → tab away and back → `__immihPerf()` →
`__immihRoute()`. Then navigate to `/blog` and back to `/` via the nav, and run
`__immihRoute()` again for the repeat row.

> For reference, the audit's static estimate for a cold Home load was ~12
> network operations. A wildly different number is worth flagging rather than
> just recording.

---

## 2. Shorts (`/shorts`)

| Measurement | Value |
|---|---|
| Initial `networkRequests` | |
| Initial `apiRequests` | |
| Initial `supabaseRequests` | |
| Initial `settleMs` (usable load) | |
| LCP | |

- [ ] First Short plays
- [ ] Scrolling to the next Short does not stall

---

## 3. Messages — the main event

Use a conversation with **significant history** (ideally 200+ messages). If none
exists, use the longest available and say which it was.

Conversation used: ____________  Approx. message count: ______

### 3a. Bounded initial load

Open the conversation with the DevTools **Network** tab open, filtered to
`direct_messages` or `admin_user_messages`.

- [ ] The initial request URL contains **`limit=30`**
- [ ] The response contains **at most 30 rows** (check the response preview)
- [ ] The newest messages are shown, not the oldest
- [ ] The whole history did **not** load

Rows in initial response: ______

### 3b. Loading older messages

- [ ] A **"Load earlier messages"** button appears at the top
- [ ] Clicking it prepends ~30 older messages
- [ ] **Scroll position does not jump** — the message you were reading stays put
- [ ] Clicking repeatedly keeps working
- [ ] **No duplicate messages** appear at the seam between pages
- [ ] Clicking rapidly twice does not double-load a page
- [ ] Once history is exhausted, the button disappears and the conversation
      header ("start of conversation") appears

### 3c. Sending and realtime

- [ ] Sending a message works; it appears once
- [ ] An **incoming** message from the other account appears **exactly once**
- [ ] It appears in the right chronological position
- [ ] Incoming messages do **not** reset your scroll if you scrolled up
- [ ] Images still send and render (support conversation)
- [ ] Audio messages still play

### 3d. Replies — the bug fixed in `7021c7f`

**Support conversation** (the one pinned to the top, "Suporte IMMIGRATION"):

- [ ] The reply button **is** offered on a message
- [ ] Replying works, and the sent message shows its "Respondeu a: …" quote

**Normal direct conversation** (any other person):

- [ ] The reply button is **not** offered — this is correct and intentional
- [ ] Ordinary sending still works
- [ ] No error toast appears during normal sending

> Why the button is gone there: `direct_messages` has no `reply_to_id` column,
> and never has. Previously the button was shown, and using it made the send
> fail silently — PostgREST rejected the insert and the only handling was a
> `console.error`. Replies are a support-chat feature by design (migration
> `20240326_add_chat_features.sql` adds the column to `admin_user_messages`
> alone). If you consider replies in direct messages a genuine product
> requirement, that is a schema change and a separate piece of work — say so and
> I will scope it rather than fake it in the client.

- [ ] Start a reply in the support chat, then switch to a direct conversation:
      the reply banner should **clear**, not carry across

### 3e. Realtime channels do not accumulate

1. Run `__immihChannels()` — note the count: ______
2. Switch between conversations **50 times** (clicking back and forth is fine)
3. Run `__immihChannels()` again — note the count: ______

- [ ] The second count is **not** meaningfully higher than the first

> Before `65808ac` this grew by roughly two per switch, because `unsubscribe()`
> closes a channel's topic but leaves the object registered on the client.

---

## 4. Languages

For **each** of `en`, `pt`, `fr`, `es`:

| Locale | First load OK | In-app switch OK | Hard refresh OK | No untranslated flash | No blank screen |
|---|---|---|---|---|---|
| en | | | | | |
| pt | | | | | |
| fr | | | | | |
| es | | | | | |

### Confirm only one locale chunk loads

1. Open the **Network** tab, filter to **JS**
2. Hard-reload
3. Look for chunks named `en-*.js`, `pt-*.js`, `fr-*.js`, `es-*.js`

- [ ] **Exactly one** locale chunk is requested on first load
- [ ] Switching language in-app fetches **one more** — the newly selected one
- [ ] Switching back to a previously used language fetches **nothing**
      (it is cached in memory for the session)

Locale chunk loaded on first load: ______  Size: ______

---

## 5. Regression sweep

- [ ] Login works
- [ ] Logout works
- [ ] Refresh keeps you signed in
- [ ] Account switch (if you have a second account) — the previous account's
      data does not appear
- [ ] Notifications page loads and its badge updates
- [ ] Group chat (`/community` → a community → a group) loads, sends, receives
- [ ] Group chat "Load earlier messages" works
- [ ] Admin page loads (if you have access)

---

## 6. Anything broken?

Record anything unexpected here — console errors, visual glitches, slow spots.
A failing checkbox is more useful than a blank one.

```
(notes)
```
