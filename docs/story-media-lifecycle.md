# Story media lifecycle — how an expired story actually leaves R2

## The bug this fixes

Stories (`turismo_posts`) are ephemeral: `expires_at` defaults to `now() + 2 days`, every
read path filters on it, and the pg_cron job `delete-expired-turism-post` (daily, 04:00 UTC)
deletes the expired rows.

The row was the only thing that ever got deleted.

`delete_expired_turism_post()` ran `DELETE FROM turismo_posts`, the row's `media_url` died
with it, and **nothing told R2**. Postgres has no way to reach the bucket, the Worker had no
`scheduled()` handler and no cron trigger, and the bucket had no lifecycle rule beyond
Cloudflare's default multipart-abort. So every story ever posted left its image in R2
permanently — and still publicly fetchable at its `/media/publicity-screens/...` URL long
after the story had vanished from the site.

Measured on 2026-09-05 before the fix: **114 objects under `publicity-screens/`, of which 94
(130 MB) were referenced by no row in any table in the `public` schema.**

## Why it could not be fixed in Postgres

The three things that would each have solved it, and why none was reachable:

| Approach | Why not |
| --- | --- |
| Delete the object from the cron function | Postgres cannot make an authenticated R2 call, and `pg_net` is fire-and-forget with no binding to the bucket. |
| A Worker cron trigger that sweeps the DB | The Worker holds **no** `SUPABASE_SERVICE_ROLE_KEY` (verified with `wrangler secret list`), so a scheduled handler has no privileged way to ask which stories expired. Adding one would widen the blast radius of the Worker for a cleanup job. |
| Delete on the client when a story is deleted | Only covers manual deletion. Expiry is the common case and it happens with nobody watching. |

## What actually fixes it: a dedicated prefix + an R2 lifecycle rule

Story media is the **only ephemeral content in the bucket**. It used to be written under
`publicity-screens/`, sharing a prefix with publicity screens and journey covers, which are
both permanent — so no prefix-wide rule could ever be applied without destroying them.

Story media now has a prefix of its own:

```
stories/{userId}/{uuid}.jpg              image story          public /media/
stories/{userId}/{storyId}/poster.webp   video story poster   public /media/
stories/video/{storyId}/video.mp4        video story video    token-gated /story-media/
stories/temp/{userId}/{uploadId}/source  upload quarantine    unreachable
```

and one R2 lifecycle rule expires all of it:

```
name:    expire-story-media
prefix:  stories/
action:  Expire objects after 4 days, Abort incomplete multipart uploads after 1 day
```

Applied with:

```sh
npx wrangler r2 bucket lifecycle add immigration-media "expire-story-media" "stories/" \
  --expire-days 4 --abort-multipart-days 1
npx wrangler r2 bucket lifecycle list immigration-media   # verify
```

### Why 4 days and not 2

The rule counts from object CREATION, and a story's row can legitimately outlive its own
`expires_at`:

```
story posted            T+0h
story stops being shown T+48h   (expires_at; the RPC and filterActiveStories both enforce it)
row deleted             T+72h   worst case — the sweep runs once a day at 04:00 UTC, so a
                                story expiring at 04:01 waits ~23h for the next run
object expired          T+96h   the lifecycle rule
```

4 days is the first value that is safely greater than the 72h worst case. **Do not lower it
to 3** without first making the cron job run more often than daily — at 3 days the rule
could delete the object of a story that is still live, and the strip would render a hole.

### What this does NOT do

The rule expires by age, not by deletion. A story deleted by its author an hour after
posting still has its object in R2 for the rest of the 4 days. That is accepted, with one
mitigation that matters: **a video story becomes unplayable the instant its row goes.**
`/story-media/` requires an HMAC playback token, `/api/stories/playback-token` only mints
one for a row that is `status='ready'` and unexpired, and the bucket is not directly
addressable. Image stories keep a public `/media/` URL until the rule collects them — the
same exposure they always had, now bounded to days instead of forever.

## The legacy backlog

`scripts/r2-orphan-sweep.mjs` cleans a prefix of objects no row references. It is dry-run by
default, refuses to run on an empty reference file, never touches an object younger than
`--min-age-hours` (default 24), and aborts if none of the referenced keys matched — so it
cannot delete on the basis of a reference list generated for the wrong prefix.

Run on 2026-09-05 against `publicity-screens/`: 114 objects found, 20 referenced, **94
deleted, 130.2 MB reclaimed**, re-listed afterwards to confirm exactly the 20 referenced
objects remained.

The reference set was built by scanning **every** text/varchar/json column in `public` for
the prefix (via `query_to_xml`, so a forgotten table still shows up), then a second pass over
all remaining column types to prove no array or other type held one. Four columns matched:
`publicity_screens.media_url`, `turismo_posts.media_url`, `turismo_journey_steps.media_url`,
`turismo_journeys.media_url`. The script's header carries the SQL.

## The second ephemeral prefix: group chat photos

Added 2026-09-25, on the same reasoning and the same mechanism.

Group chat photos are kept for **30 days**; the conversation itself is kept for **a year**.
Those are two different clocks on purpose, and only one of them can be a lifecycle rule:

| What | How long | Enforced by |
| --- | --- | --- |
| A photo posted in a group | 30 days from upload | R2 rule `expire-group-images` on `group-images/` |
| A group topic and its messages | 1 year from creation | `group_topics.expires_at` + pg_cron `delete-expired-topics`, cascading through `messages.topic_id` |

```sh
npx wrangler r2 bucket lifecycle add immigration-media "expire-group-images" "group-images/" \
  --expire-days 30 --abort-multipart-days 1
```

New photos go to `group-images/`; the old `message-images/` prefix stays readable and
carries **no** rule, so photos already posted there are not retroactively deleted.

**The message outlives its own photo, by design.** After 30 days the row still says
`type='image'` with a `media_url` that now 404s, so `ChatImage` in ChatGroupPage renders
an "expired" placeholder on error rather than the browser's broken-image glyph.
`src/pages/groupMediaRetention.test.ts` guards the join between the code and both rules —
neither fails loudly on its own if the code drifts away from it.

**Why not a lifecycle rule for the topics too, or a cron for the photos?** A rule expires
by object age, which is exactly what "a photo lasts 30 days" means, and nothing else needs
to know. The topic's year is a database fact about a row, and R2 cannot read rows — while
Postgres, which can, cannot reach the bucket. Each clock is enforced where its own
information lives. Direct-message photos (`chat_images/`) have no retention at all and
must never be given this rule: those conversations do not expire.

## Video stories

Video stories reuse the Shorts media pipeline rather than a second copy of it — see
`worker/storyVideo.ts` for what is shared (`probeMp4`, `isWebp`, the HMAC token helpers) and
what is not (30s/30MB limits, user-scoped ownership, `story_video_*` functions). The client
side is the same story: `src/lib/resumableUpload.ts` holds the one implementation and
`shortsUpload.ts` / `storyVideoUpload.ts` are thin adapters over it.

The `stories/` prefix covers video, poster and upload quarantine, so all of it expires under
the same rule with no extra machinery — which is the main reason the prefix split was worth
doing before adding video rather than after.
