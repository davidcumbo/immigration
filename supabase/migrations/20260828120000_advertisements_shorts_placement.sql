-- Shorts ads: an Instagram-style overlay that appears over a playing Short for a few
-- seconds, without interrupting playback, and opens a detail page when tapped.
--
-- Three changes to `advertisements`:
--   1. 'shorts' becomes a legal placement.
--   2. `display_seconds` — how long the overlay stays on screen. Seconds, not days:
--      `duration_days` remains the CAMPAIGN length and is a different thing entirely.
--   3. `cta_label` — the button's wording ("Reservar agora"), so the call to action can
--      match the offer instead of always reading "Saber mais".
--
-- GRANTS ARE LOAD-BEARING HERE. This table's privileges for `authenticated` are
-- COLUMN-level, not table-level, and a column added without an explicit grant is simply
-- not readable — which would make the `select('*')` the profile cover already runs fail
-- with "permission denied" and take the cover carousel down for every logged-in user.

alter table public.advertisements
  drop constraint if exists advertisements_placement_check;

alter table public.advertisements
  add constraint advertisements_placement_check
  check (placement = any (array['cover'::text, 'chat'::text, 'feed'::text, 'shorts'::text]));

alter table public.advertisements
  add column if not exists display_seconds integer,
  add column if not exists cta_label text;

alter table public.advertisements
  drop constraint if exists advertisements_display_seconds_check;

-- Bounded on both ends: under 3s nobody can read the card, over 60s it stops being an
-- overlay and becomes permanent furniture on someone else's video.
alter table public.advertisements
  add constraint advertisements_display_seconds_check
  check (display_seconds is null or (display_seconds between 3 and 60));

alter table public.advertisements
  drop constraint if exists advertisements_cta_label_check;

alter table public.advertisements
  add constraint advertisements_cta_label_check
  check (cta_label is null or char_length(cta_label) <= 40);

grant select (display_seconds, cta_label) on public.advertisements to authenticated;
grant insert (display_seconds, cta_label) on public.advertisements to authenticated;
grant update (display_seconds, cta_label) on public.advertisements to authenticated;
grant select, insert, update (display_seconds, cta_label) on public.advertisements to service_role;
