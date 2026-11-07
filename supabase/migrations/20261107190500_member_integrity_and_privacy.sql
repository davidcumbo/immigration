-- Member data integrity and privacy: the gaps the 2026-11-07 production audit confirmed on what a
-- signed-in member can read, write or call. Every definition below starts from the PRODUCTION body
-- (pg_get_functiondef) and changes only what each gap needs; the long functions are patched in place
-- at a single anchor, through pg_temp.patch_function(), which refuses to run when the live body is not
-- the one that was read (anchor absent or repeated) and skips a change the body already carries.
--
-- Version 20261107190000 was already recorded in production (first_visit_guide_products) while this was
-- written, so this file takes 20261107190500.
--
--  1. Engagement counters. posts, comments, turismo_posts, turismo_journeys, turismo_journey_comments and
--     events grant INSERT (and posts, turismo_journeys, events, profiles UPDATE) on likes/comments/reposts/
--     views/reactions/participant/companions/accompanying/community_visas to authenticated, with an
--     owner's INSERT or UPDATE policy, and no trigger pins them. An author could set likes_count = 100000
--     on a post (rec_feed_posts ranks on it), 250000 followers on a specialist's public page or a full
--     house on their own event. The only legitimate writers are SECURITY DEFINER functions owned by
--     postgres (sync_*, increment_*) and the Worker (service_role), so a BEFORE trigger keeps the stored
--     value whenever the writer is a client role. (business_profiles.followers_count / reviews_count are
--     also granted, but business_profiles_update admits administrators only; community_groups and
--     poll_options have no member write policy.) Production counters match their source tables today
--     (checked read-only), except turismo_posts.comments_count: sync_story_comments_count() ran as the
--     commenter, whom RLS never let update a story, so the count never moved; it is made SECURITY
--     DEFINER like its siblings and the stored counts are recounted once.
--  2. profiles.birth_date and profiles.gender were SELECT-granted to authenticated and returned by
--     get_profile_by_id() for any profile. The dating features read them through SECURITY DEFINER
--     functions since 20261005311000; no client reads them for another person (the profile edit page
--     reads its own row and falls back to profiles_private). Revoked; get_profile_by_id() returns them
--     for the caller only.
--  3. Blocks. users_are_blocked(p_a, p_b) answered for any pair, so a member could learn whether two
--     other people had blocked each other (user_blocks RLS hides that). It now answers only when the
--     caller is one of the two (or staff, or the Worker's service role with no user); otherwise NULL,
--     which the Worker already treats as "undecided" (worker/index.ts profile view). list_companions,
--     list_accompanying and shorts_page_feed, plus the shorts_select_public policy, honour a block with
--     the target the way get_profile_by_id and shorts_get_one already do. The two list functions also
--     apply their offset and limit to the rows rather than to the aggregate, as intended.
--  4. admin_user_messages INSERT allowed any receiver, so a member could write into another member's
--     Support chat as the team (phishing as the platform). A member may now write only to staff
--     (support_contact_id(), a user_roles admin or an active worker with 'messages') who has not blocked
--     them; staff keep writing to members.
--  5. Invitations. business_invite_member / ads_invite_member created a row only when the e-mail belonged
--     to an account, and the member listings and the invitations tables showed the invitee's name and id,
--     so an e-mail list could be mapped to HIMMIH identities. Both now store the address typed, keep a row
--     for every valid address (with the account attached only when one exists, is not blocked and is
--     not a member), audit every invitation, list only the address typed, and the tables' read policies
--     answer the invitee only (a manager no longer reads invitee_user_id from the table).
--     Responding and bootstrapping keep matching invitee_user_id = auth.uid(), so a row with no account
--     is never offered to anyone and lapses after 14 days. Ads gets the invite limit the gateway applies
--     (20 per account per hour), inside the database. The listings return the address under 'email' and,
--     until the screens read that key, also under the key the deployed screens draw ('full_name' on
--     Business, 'name' on Ads), so the pending list shows the address typed instead of a blank name.
--  6. Legacy RPCs executable by members: create_pending_credit_purchase (unlimited 'pending' purchase
--     rows; nothing calls it), mark_notification_sent and send_booking_reminders where they exist.
--  7. Bounded inputs and rate limits: get_paginated_turismo_posts p_limit (NULL meant LIMIT ALL);
--     story upload part size (1-byte parts made 52 million receipts) and the etag / multipart id length
--     and shape on both upload-progress RPCs; increment_turismo_reactions (one reaction per viewer per
--     story per day, 300/hour); fin_log_payment_instructions_shown (one audit row per viewer, account
--     and hour); log_ai_instruction_usage and paths_record_signals (the same ceilings their siblings
--     have); the rec_surface_* / rec_feed_posts rankers are no longer callable directly (rec_recommend
--     and rec_feed_open_session, which throttle, call them as their owner).
--  8. Shorts negative signals: 'not interested' toggling and repeat reports added a negative signal every
--     time. short_user_signals.negative_counted remembers that this viewer was counted once, for the two
--     RPCs and for the engagement batch.
--  9. shorts_complete_upload / shorts_attach_media accept caller-invented measured facts. Signed twins
--     take the Worker's HMAC (the pattern of refund_ai_usage_signed: Vault journey_ai_review_signing_key,
--     five minutes). The unsigned functions stay executable until the Worker calls the signed ones;
--     20261107190600_shorts_rpcs_worker_only.sql closes them afterwards, and refuses to run before a
--     session shows the signed path in use (short_uploads.completed_signed_at). The signed completion
--     never accepts a session a member completed through the unsigned function.
-- 10. Moderation drift: approval workers may decide menus and business pages (fin_can_moderate), but the
--     BEFORE triggers trusted is_admin() only, so a worker's menu decision was silently undone while the
--     owner was notified, and a worker could never activate a business. The triggers honour the
--     transaction-local flag the moderation RPCs set, as services do (20261017130000), and no moderator
--     decides their own menu, page or accommodation.
-- 11. Community Help: a city leader passed community_can() for country-level items (city NULL, no event)
--     and a leader could review, fund-confirm, restore and mark resolved their own request. The same
--     scope gap let a city leader send a 'country' communication: community_resolve_scope() pinned the
--     city to theirs, then the message went to every member of the country; that scope is now the
--     Country Leader's and the Global Admin's.
-- 12. business_create_organization took the network location from the caller; it is now written only by
--     the gateway through business_record_creation_network() (service_role). The parameters stay for
--     compatibility and are ignored. Until the Worker calls the new function, staff see no network
--     location for new organizations ("—"), never a forged one.
-- 13. Relocation invitations: 30 per organization per hour and 3 per person per organization per day.
-- 14. AI quotas in the database: immigration_assessment_record keeps the monthly entitlement under an
--     advisory lock; ai_begin_turn serialises a member's first turns (concurrent calls created several
--     sessions); business_ai_begin_turn caps one member at 2 open holds and 60 turns per hour.
-- 15. The over-broad legacy policies of the migration-level audit (messages / posts / services /
--     business_profiles "Authenticated users can …", the notifications business-owner policies,
--     immigration_news "Admin can manage news", the two storage policies) do not exist in production
--     (pg_policies, 2026-11-07); the drops below are no-ops that keep a replay of this repository honest,
--     and the final check refuses a database where one is present.
--
-- Everything here runs as one transaction; the tables it indexes are small (organization_invitations 0
-- rows, ad_account_invitations 1, organization_relocation_events 1), so no index needs CONCURRENTLY.
--
-- Code that follows (none is needed for the deployed Worker and site to keep working):
--   * worker/index.ts Shorts: sign and call shorts_complete_upload_signed / shorts_attach_media_signed,
--     then apply 20261107190600_shorts_rpcs_worker_only.sql.
--   * worker/business/api.ts: after business_create_organization, call business_record_creation_network
--     with the request's cf.country / cf.city as service_role.
--   * src/business (InvitationRow, Members.tsx) and src/ads/pages/Team.tsx: show invitation.email; the
--     legacy 'full_name' / 'name' keys of the invitations can then be dropped.
--   * src/pages/ProfileEditPage.tsx: read the own row from profiles_private (the direct read of
--     birth_date / gender now answers 42501 and the page falls back to the session profile).
--
-- ROLLBACK: each step only removes access no legitimate caller uses or adds a check no legitimate caller
-- fails. To undo one function, re-create it from its previous definition in production's
-- supabase_migrations.schema_migrations; to undo the counter pins, drop the zz_pin_counters triggers.

set local lock_timeout = '5s';

-- ── Helper: patch one function at one anchor, or refuse ──────────────────────────────────────

create or replace function pg_temp.patch_function(p_signature text, p_anchor text, p_replacement text, p_marker text)
returns void
language plpgsql
as $helper$
declare
  v_fn regprocedure := to_regprocedure(p_signature);
  v_def text;
  v_hits integer;
begin
  if v_fn is null then
    raise exception 'patch: % does not exist in this database', p_signature;
  end if;
  v_def := pg_get_functiondef(v_fn);
  if position(p_marker in v_def) > 0 then
    raise notice 'patch: % already carries this change', p_signature;
    return;
  end if;
  v_hits := (length(v_def) - length(replace(v_def, p_anchor, ''))) / length(p_anchor);
  if v_hits <> 1 then
    raise exception 'patch: % is not the expected shape (anchor found % times); refusing a blind rewrite', p_signature, v_hits;
  end if;
  execute replace(v_def, p_anchor, p_replacement);
  if position(p_marker in pg_get_functiondef(v_fn)) = 0 then
    raise exception 'patch: the change to % did not take', p_signature;
  end if;
end;
$helper$;

-- ── 1. Engagement counters ───────────────────────────────────────────────────────────────────

create or replace function public.pin_engagement_counters()
returns trigger
language plpgsql
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_old jsonb;
  v_pinned jsonb := '{}'::jsonb;
  k text;
begin
  -- The counters' writers are SECURITY DEFINER functions owned by postgres (the sync_* triggers,
  -- increment_turismo_*) and the Worker as service_role: both pass through. A client role gets the
  -- stored value back (0 on a new row), whatever it sent. The column names are the trigger's arguments.
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    v_old := to_jsonb(old);
  end if;
  foreach k in array tg_argv loop
    v_pinned := v_pinned || jsonb_build_object(k, case when tg_op = 'INSERT' then to_jsonb(0) else v_old -> k end);
  end loop;
  return jsonb_populate_record(new, v_pinned);
end;
$function$;

revoke all on function public.pin_engagement_counters() from public, anon, authenticated;

drop trigger if exists zz_pin_counters on public.posts;
create trigger zz_pin_counters before insert or update on public.posts
  for each row execute function public.pin_engagement_counters('likes_count', 'comments_count', 'reposts_count');
drop trigger if exists zz_pin_counters on public.comments;
create trigger zz_pin_counters before insert or update on public.comments
  for each row execute function public.pin_engagement_counters('likes_count');
drop trigger if exists zz_pin_counters on public.turismo_posts;
create trigger zz_pin_counters before insert or update on public.turismo_posts
  for each row execute function public.pin_engagement_counters('views_count', 'reactions_count', 'comments_count');
drop trigger if exists zz_pin_counters on public.turismo_journeys;
create trigger zz_pin_counters before insert or update on public.turismo_journeys
  for each row execute function public.pin_engagement_counters('likes_count', 'comments_count', 'reposts_count');
drop trigger if exists zz_pin_counters on public.turismo_journey_comments;
create trigger zz_pin_counters before insert or update on public.turismo_journey_comments
  for each row execute function public.pin_engagement_counters('likes_count');
drop trigger if exists zz_pin_counters on public.profiles;
create trigger zz_pin_counters before insert or update on public.profiles
  for each row execute function public.pin_engagement_counters('companions_count', 'accompanying_count', 'community_visas');
-- events_insert / events_update let the organizer write the row; sync_event_participant_count() keeps the count.
drop trigger if exists zz_pin_counters on public.events;
create trigger zz_pin_counters before insert or update on public.events
  for each row execute function public.pin_engagement_counters('participant_count');

-- The story comment counter's writer runs as its owner like every other counter writer, so it passes
-- the pin and the story's RLS; its stored counts are recounted once from the comments.
alter function public.sync_story_comments_count() security definer;
revoke all on function public.sync_story_comments_count() from public, anon, authenticated;

update public.turismo_posts tp
   set comments_count = c.n
  from (select story_id, count(*)::integer as n from public.comments where story_id is not null group by story_id) c
 where c.story_id = tp.id and tp.comments_count is distinct from c.n;
update public.turismo_posts tp
   set comments_count = 0
 where tp.comments_count <> 0
   and not exists (select 1 from public.comments c where c.story_id = tp.id);

-- ── 2. profiles.birth_date and profiles.gender ───────────────────────────────────────────────

revoke select (birth_date, gender) on table public.profiles from anon, authenticated;

create or replace function public.get_profile_by_id(p_user_id uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to 'pg_catalog', 'public'
as $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL THEN
    RETURN NULL;
  END IF;

  -- Self is always viewable — you cannot block yourself (user_blocks_not_self), so this
  -- is just a fast path, not a security-relevant branch.
  IF v_uid <> p_user_id AND public.users_are_blocked(v_uid, p_user_id) THEN
    RETURN NULL;
  END IF;

  -- Same column set ProfilePage.tsx selects directly for the owner — including the cartaz
  -- (poster_url / poster_background_id). gender and birth_date are the member's own: they are
  -- returned to the member and to nobody else (the dating features read them server-side).
  RETURN (
    SELECT jsonb_build_object(
      'id', p.id,
      'username', p.username,
      'full_name', p.full_name,
      'created_at', p.created_at,
      'role', p.role,
      'avatar_url', p.avatar_url,
      'poster_url', p.poster_url,
      'poster_background_id', p.poster_background_id,
      'continent', p.continent,
      'country', p.country,
      'language', p.language,
      'preferred_language', p.preferred_language,
      'theme', p.theme,
      'gender', CASE WHEN v_uid = p_user_id THEN p.gender END,
      'birth_date', CASE WHEN v_uid = p_user_id THEN p.birth_date END,
      'bio', p.bio,
      'origin_continent', p.origin_continent,
      'origin_country', p.origin_country,
      'origin_city', p.origin_city,
      'current_city', p.current_city,
      'destination_country', p.destination_country,
      'spoken_languages', p.spoken_languages,
      'profession', p.profession,
      'interests', p.interests,
      'platform_role', p.platform_role,
      'leadership_country_id', p.leadership_country_id,
      'leadership_city', p.leadership_city,
      'appointed_at', p.appointed_at,
      'appointed_by', p.appointed_by,
      'community_visas', p.community_visas,
      'leadership_country', (
        SELECT jsonb_build_object('name', c.name)
          FROM public.countries c
         WHERE c.id = p.leadership_country_id
      )
    )
    FROM public.profiles p
    WHERE p.id = p_user_id
  );
END;
$function$;

-- ── 3. Blocks ────────────────────────────────────────────────────────────────────────────────

create or replace function public.users_are_blocked(p_a uuid, p_b uuid)
returns boolean
language sql
stable security definer
set search_path to 'pg_catalog', 'public'
as $function$
  -- The answer belongs to the two people concerned. A member asking about two others gets NULL
  -- (the Worker already treats anything but a boolean as undecided); staff and the Worker's service
  -- role (no user) are answered, as every internal caller passes auth.uid() as one of the two.
  SELECT CASE
    WHEN (SELECT auth.uid()) IS NOT NULL
     AND (SELECT auth.uid()) IS DISTINCT FROM p_a
     AND (SELECT auth.uid()) IS DISTINCT FROM p_b
     AND NOT COALESCE(public.is_admin(), false)
     AND NOT COALESCE(public.worker_is_active(), false)
      THEN NULL
    ELSE EXISTS (
      SELECT 1 FROM public.user_blocks b
       WHERE b.kind = 'block'
         AND ((b.blocker_id = p_a AND b.blocked_id = p_b)
           OR (b.blocker_id = p_b AND b.blocked_id = p_a))
    )
  END;
$function$;

create or replace function public.list_companions(p_user_id uuid, p_limit integer default 40, p_offset integer default 0)
returns jsonb
language plpgsql
stable security definer
set search_path to 'pg_catalog', 'public'
as $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_excluded uuid[];
  v_limit integer := greatest(1, least(COALESCE(p_limit, 40), 100));
  v_offset integer := greatest(0, COALESCE(p_offset, 0));
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Invalid target' USING ERRCODE = '22023';
  END IF;
  -- A block hides the social graph in either direction, as it hides the profile (get_profile_by_id).
  IF p_user_id <> v_uid AND public.users_are_blocked(v_uid, p_user_id) THEN
    RETURN '[]'::jsonb;
  END IF;

  v_excluded := public.rec_excluded_user_ids(v_uid);

  -- The offset and the limit apply to the rows, not to the one aggregated row.
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
             'id', x.id, 'fullName', x.full_name, 'username', x.username,
             'avatarUrl', x.avatar_url, 'profession', x.profession,
             'createdAt', x.created_at, 'accompanying', x.accompanying
           ) ORDER BY x.created_at DESC)
      FROM (
        SELECT p.id, p.full_name, p.username, p.avatar_url, p.profession, uf.created_at,
               (v.follower_id IS NOT NULL) AS accompanying
          FROM public.user_follows uf
          JOIN public.profiles p ON p.id = uf.follower_id
          LEFT JOIN public.user_follows v ON v.follower_id = v_uid AND v.followed_id = p.id
         WHERE uf.followed_id = p_user_id
           AND NOT (p.id = ANY (v_excluded))
           AND NOT COALESCE(p.is_banned, false)
           AND COALESCE(p.status, 'active') = 'active'
         ORDER BY uf.created_at DESC
        OFFSET v_offset LIMIT v_limit
      ) x
  ), '[]'::jsonb);
END;
$function$;

create or replace function public.list_accompanying(p_user_id uuid, p_limit integer default 40, p_offset integer default 0)
returns jsonb
language plpgsql
stable security definer
set search_path to 'pg_catalog', 'public'
as $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_excluded uuid[];
  v_limit integer := greatest(1, least(COALESCE(p_limit, 40), 100));
  v_offset integer := greatest(0, COALESCE(p_offset, 0));
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Invalid target' USING ERRCODE = '22023';
  END IF;
  -- A block hides the social graph in either direction, as it hides the profile (get_profile_by_id).
  IF p_user_id <> v_uid AND public.users_are_blocked(v_uid, p_user_id) THEN
    RETURN '[]'::jsonb;
  END IF;

  v_excluded := public.rec_excluded_user_ids(v_uid);

  -- The offset and the limit apply to the rows, not to the one aggregated row.
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
             'id', x.id, 'fullName', x.full_name, 'username', x.username,
             'avatarUrl', x.avatar_url, 'profession', x.profession,
             'createdAt', x.created_at, 'accompanying', x.accompanying
           ) ORDER BY x.created_at DESC)
      FROM (
        SELECT p.id, p.full_name, p.username, p.avatar_url, p.profession, uf.created_at,
               (v.follower_id IS NOT NULL) AS accompanying
          FROM public.user_follows uf
          JOIN public.profiles p ON p.id = uf.followed_id
          LEFT JOIN public.user_follows v ON v.follower_id = v_uid AND v.followed_id = p.id
         WHERE uf.follower_id = p_user_id
           AND NOT (p.id = ANY (v_excluded))
           AND NOT COALESCE(p.is_banned, false)
           AND COALESCE(p.status, 'active') = 'active'
         ORDER BY uf.created_at DESC
        OFFSET v_offset LIMIT v_limit
      ) x
  ), '[]'::jsonb);
END;
$function$;

create or replace function public.shorts_page_feed(p_business_page_id uuid, p_limit integer default 12, p_before timestamp with time zone default null)
returns table(id uuid, business_page_id uuid, page_name text, page_logo_url text, page_category text, page_public_id text, author_user_id uuid, caption text, category text, language text, duration_seconds numeric, width integer, height integer, aspect_ratio numeric, playback_type text, video_path text, master_manifest_path text, poster_path text, thumbnail_path text, likes_count integer, comments_count integer, shares_count integer, saves_count integer, views_count bigint, is_sponsored boolean, published_at timestamp with time zone, viewer_liked boolean, viewer_saved boolean, viewer_following boolean, score numeric, reposts_count integer, viewer_reposted boolean)
language sql
stable security definer
set search_path to 'pg_catalog', 'public'
as $function$
  SELECT
    s.id, s.business_page_id,
    COALESCE(bp.business_name, bp.name), bp.logo_url, bp.category, bp.public_id,
    s.author_user_id, s.caption, s.category, s.language,
    s.duration_seconds, s.width, s.height, s.aspect_ratio,
    s.playback_type, s.video_path, s.master_manifest_path, s.poster_path, s.thumbnail_path,
    s.likes_count, s.comments_count, s.shares_count, s.saves_count, s.views_count,
    s.is_sponsored, s.published_at,
    EXISTS (SELECT 1 FROM public.short_likes sl WHERE sl.short_id = s.id AND sl.user_id = auth.uid()),
    EXISTS (SELECT 1 FROM public.saved_items si WHERE si.short_id = s.id AND si.user_id = auth.uid()),
    EXISTS (SELECT 1 FROM public.business_followers bf
             WHERE bf.business_id = s.business_page_id AND bf.user_id = auth.uid()),
    s.quality_score,
    s.reposts_count,
    EXISTS (SELECT 1 FROM public.short_reposts sr WHERE sr.short_id = s.id AND sr.user_id = auth.uid())
  FROM public.shorts s
  JOIN public.business_profiles bp ON bp.id = s.business_page_id
  WHERE s.business_page_id = p_business_page_id
    AND public.shorts_is_visible(s)
    -- A block hides a creator's Shorts in either direction (the predicate shorts_get_one uses).
    AND (s.author_user_id IS NULL OR s.author_user_id = auth.uid() OR public.shorts_can_moderate()
         OR NOT public.users_are_blocked(auth.uid(), s.author_user_id))
    AND (p_before IS NULL OR s.published_at < p_before)
  ORDER BY s.published_at DESC
  LIMIT greatest(1, least(COALESCE(p_limit, 12), 30));
$function$;

-- The direct table read answers the same way as the feeds: the owner and staff keep their own policies.
alter policy shorts_select_public on public.shorts
  using (
    public.shorts_is_visible(shorts.*)
    and (author_user_id is null
         or (select auth.uid()) is null
         or author_user_id = (select auth.uid())
         or not public.users_are_blocked((select auth.uid()), author_user_id))
  );

-- ── 4. The Support chat: a member writes to staff only ───────────────────────────────────────

create or replace function public.admin_message_recipient_is_staff(p_receiver uuid)
returns boolean
language sql
stable security definer
set search_path to 'pg_catalog', 'public'
as $function$
  -- The support account the screens address (support_contact_id()), any administrator, or an active
  -- worker with 'messages' (who answers members from the console).
  select p_receiver is not null
     and (p_receiver = public.support_contact_id()
          or exists (select 1 from public.user_roles ur where ur.user_id = p_receiver and ur.role = 'admin')
          or exists (select 1 from public.workers w where w.id = p_receiver and w.is_active and w.permissions @> '["messages"]'::jsonb));
$function$;

revoke all on function public.admin_message_recipient_is_staff(uuid) from public, anon;
grant execute on function public.admin_message_recipient_is_staff(uuid) to authenticated, service_role;

-- Members reach support (support_contact_id() is a user_roles admin); staff with 'messages' answer them.
-- Nobody writes into another member's Support chat, and nobody reaches a staff member who blocked them.
alter policy admin_user_messages_insert on public.admin_user_messages
  with check (
    (select public.is_admin())
    or (sender_id = (select auth.uid())
        and ((select public.worker_has_permission('messages'))
             or (public.admin_message_recipient_is_staff(receiver_id)
                 and not public.users_are_blocked(sender_id, receiver_id))))
  );

-- ── 5. Invitations: the address typed, never the account behind it ──────────────────────────

-- HIMMIH Business
alter table public.organization_invitations add column if not exists invitee_email text;
update public.organization_invitations i
   set invitee_email = lower(u.email)
  from auth.users u
 where u.id = i.invitee_user_id and i.invitee_email is null;
alter table public.organization_invitations alter column invitee_user_id drop not null;
create unique index if not exists organization_invitations_one_pending_email
  on public.organization_invitations (organization_id, invitee_email) where status = 'pending';

-- The table keeps its SELECT grant (the invitee reads their own row); the policy no longer lets a manager
-- read the invitee's account id.
drop policy if exists organization_invitations_read on public.organization_invitations;
create policy organization_invitations_read on public.organization_invitations
  for select to authenticated
  using (invitee_user_id = (select auth.uid()));

create or replace function public.business_invite_member(p_org_id uuid, p_email text, p_role text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_actor_role text := public.business_require(p_org_id, 'members.manage');
  v_email text := lower(btrim(p_email));
  v_invitee uuid;
  v_target uuid;
  v_invitation uuid;
  v_org_name text;
begin
  if p_role is null or p_role not in ('ADMIN', 'RECRUITER', 'HIRING_MANAGER', 'PARTNER_MANAGER', 'SALES_MANAGER', 'BILLING_MANAGER', 'ANALYST', 'MEMBER') then
    raise exception 'business: invalid role' using errcode = '22023';
  end if;
  if p_role = 'ADMIN' and v_actor_role <> 'OWNER' then
    raise exception 'business: only an owner can invite administrators' using errcode = '42501';
  end if;
  if p_email is null or char_length(p_email) > 320 or p_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'business: enter a valid email address' using errcode = '22023';
  end if;
  perform public.business_plan_require_seat(p_org_id);
  if (select count(*) from public.organization_members m where m.organization_id = p_org_id) >= 500 then
    raise exception 'business: this organization has reached its member limit' using errcode = '54000';
  end if;
  if (select count(*) from public.organization_invitations i
      where i.organization_id = p_org_id and i.created_at > now() - interval '1 hour') >= 50 then
    raise exception 'business: too many invitations, try again later' using errcode = '54000';
  end if;

  select u.id into v_invitee from auth.users u where lower(u.email) = v_email limit 1;

  -- The invitation is addressed to an account only when one exists, may use HIMMIH Business and is not
  -- a member yet. The row is kept all the same otherwise, with no account: the inviter sees the same
  -- thing whether or not the address belongs to someone (no account discovery).
  if v_invitee is not null
     and not public.business_account_blocked(v_invitee)
     and not exists (select 1 from public.organization_members m where m.organization_id = p_org_id and m.user_id = v_invitee) then
    v_target := v_invitee;
    -- The same account may hold a pending invitation under an older address (its e-mail changed since):
    -- it is closed first, so the one-pending-per-account index can never answer differently.
    update public.organization_invitations
       set status = 'revoked', responded_at = now()
     where organization_id = p_org_id and invitee_user_id = v_target and status = 'pending'
       and invitee_email is distinct from v_email;
  end if;

  insert into public.organization_invitations (organization_id, invitee_user_id, invitee_email, role, invited_by)
  values (p_org_id, v_target, v_email, p_role, auth.uid())
  on conflict (organization_id, invitee_email) where status = 'pending'
  do update set role = excluded.role, invited_by = excluded.invited_by, invitee_user_id = excluded.invitee_user_id,
                expires_at = now() + interval '14 days'
  returning id into v_invitation;

  if v_target is not null then
    select o.name into v_org_name from public.organizations o where o.id = p_org_id;
    insert into public.notifications (user_id, type, title, content, status, link_path, dedupe_key)
    values (v_target, 'business_invitation', 'Convite para o HIMMIH Business',
            left(v_org_name, 120) || ' convidou-o para a equipa no HIMMIH Business.', 'sent',
            '/business-sso', 'business_invitation:' || v_invitation::text)
    on conflict (dedupe_key) do nothing;
  end if;

  -- Audited the same way in both cases: the audit log must not say whether the address has an account.
  perform public.business_audit('member.invited', p_org_id, 'organization_invitation', v_invitation,
    jsonb_build_object('role', p_role));
  return jsonb_build_object('ok', true);
end;
$function$;

create or replace function public.business_list_members(p_org_id uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_role text := public.business_require(p_org_id, 'members.read');
begin
  return jsonb_build_object(
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', m.user_id, 'role', m.role, 'created_at', m.created_at,
        'full_name', p.full_name, 'username', p.username, 'avatar_url', p.avatar_url,
        'is_self', m.user_id = auth.uid()
      ) order by case m.role when 'OWNER' then 0 when 'ADMIN' then 1 else 2 end, p.full_name nulls last)
      from public.organization_members m
      left join public.profiles p on p.id = m.user_id
      where m.organization_id = p_org_id
    ), '[]'::jsonb),
    -- A pending invitation shows the address the inviter typed, and nothing about the account behind it.
    -- 'full_name' carries the same address for the screens deployed before they read 'email'.
    'invitations', case when public.business_role_allows(v_role, 'members.manage') then coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'role', i.role, 'created_at', i.created_at, 'expires_at', i.expires_at,
        'email', i.invitee_email, 'full_name', i.invitee_email, 'username', null
      ) order by i.created_at desc)
      from public.organization_invitations i
      where i.organization_id = p_org_id and i.status = 'pending' and i.expires_at > now()
    ), '[]'::jsonb) else '[]'::jsonb end
  );
end;
$function$;

-- HIMMIH Ads
alter table public.ad_account_invitations add column if not exists invitee_email text;
update public.ad_account_invitations i
   set invitee_email = lower(u.email)
  from auth.users u
 where u.id = i.invitee_user_id and i.invitee_email is null;
alter table public.ad_account_invitations alter column invitee_user_id drop not null;
create unique index if not exists ad_account_invitations_one_pending_email
  on public.ad_account_invitations (ad_account_id, invitee_email) where status = 'pending';

drop policy if exists ad_account_invitations_read on public.ad_account_invitations;
create policy ad_account_invitations_read on public.ad_account_invitations
  for select to authenticated
  using (invitee_user_id = (select auth.uid()));

create or replace function public.ads_invite_member(p_account_id uuid, p_email text, p_role text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_actor_role text := public.ads_require(p_account_id, 'members.manage');
  v_tier text;
  v_email text := lower(btrim(p_email));
  v_invitee uuid;
  v_target uuid;
  v_invitation uuid;
begin
  select a.tier into v_tier from public.ad_accounts a where a.id = p_account_id;
  if v_tier = 'basic' then
    raise exception 'ads: team members need a verified business advertiser account' using errcode = '42501';
  end if;
  if p_role not in ('ADMIN', 'CAMPAIGN_MANAGER', 'CREATIVE_MANAGER', 'ANALYST', 'BILLING_MANAGER') then
    raise exception 'ads: invalid role' using errcode = '22023';
  end if;
  -- Only an owner may create another administrator: no self-propagating escalation.
  if p_role = 'ADMIN' and v_actor_role <> 'OWNER' then
    raise exception 'ads: only an owner can invite administrators' using errcode = '42501';
  end if;
  if p_email is null or char_length(p_email) > 320 or p_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'ads: enter a valid email address' using errcode = '22023';
  end if;
  if (select count(*) from public.ad_account_members m where m.ad_account_id = p_account_id) >= 50 then
    raise exception 'ads: this account has reached its member limit' using errcode = '54000';
  end if;
  -- The gateway's 'invite' class, kept here as well: every valid address leaves a row, so the count is real.
  -- (The gateway's own refusal sentence, which the Ads screens already translate.)
  if (select count(*) from public.ad_account_invitations i
      where i.ad_account_id = p_account_id and i.created_at > now() - interval '1 hour') >= 20 then
    raise exception 'ads: Too many requests. Please wait a moment and try again.' using errcode = '54000';
  end if;

  select u.id into v_invitee from auth.users u where lower(u.email) = v_email limit 1;

  -- Same answer whether or not the address is registered or already a member: a row is kept for every
  -- valid address, with the account attached only when there is one to invite.
  if v_invitee is not null
     and not exists (select 1 from public.ad_account_members m where m.ad_account_id = p_account_id and m.user_id = v_invitee) then
    v_target := v_invitee;
    update public.ad_account_invitations
       set status = 'revoked', responded_at = now()
     where ad_account_id = p_account_id and invitee_user_id = v_target and status = 'pending'
       and invitee_email is distinct from v_email;
  end if;

  insert into public.ad_account_invitations (ad_account_id, invitee_user_id, invitee_email, role, invited_by)
  values (p_account_id, v_target, v_email, p_role, auth.uid())
  on conflict (ad_account_id, invitee_email) where status = 'pending'
  do update set role = excluded.role, invited_by = excluded.invited_by, invitee_user_id = excluded.invitee_user_id,
                expires_at = now() + interval '14 days'
  returning id into v_invitation;

  perform public.ads_audit('member.invited', p_account_id, 'ad_account_invitation', v_invitation,
    jsonb_build_object('role', p_role));
  return jsonb_build_object('ok', true);
end;
$function$;

create or replace function public.ads_list_members(p_account_id uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_role text := public.ads_require(p_account_id, 'account.read');
begin
  return jsonb_build_object(
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', m.user_id, 'role', m.role, 'name', p.full_name, 'joined_at', m.created_at,
        'is_me', m.user_id = auth.uid()
      ) order by case m.role when 'OWNER' then 0 when 'ADMIN' then 1 else 2 end, p.full_name)
      from public.ad_account_members m left join public.profiles p on p.id = m.user_id
      where m.ad_account_id = p_account_id
    ), '[]'::jsonb),
    -- A pending invitation shows the address the inviter typed, and nothing about the account behind it.
    -- 'name' carries the same address for the screen deployed before it reads 'email'.
    'invitations', case when public.ads_role_allows(v_role, 'members.manage') then coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'role', i.role, 'email', i.invitee_email, 'name', i.invitee_email,
                                          'expires_at', i.expires_at) order by i.created_at desc)
      from public.ad_account_invitations i
      where i.ad_account_id = p_account_id and i.status = 'pending' and i.expires_at > now()
    ), '[]'::jsonb) else '[]'::jsonb end
  );
end;
$function$;

-- ── 6. Legacy RPCs no client calls ───────────────────────────────────────────────────────────

do $legacy$
begin
  if to_regprocedure('public.create_pending_credit_purchase(uuid,text)') is not null then
    revoke all on function public.create_pending_credit_purchase(uuid, text) from public, anon, authenticated;
  end if;
  if to_regprocedure('public.mark_notification_sent(uuid)') is not null then
    revoke all on function public.mark_notification_sent(uuid) from public, anon, authenticated;
  end if;
  if to_regprocedure('public.send_booking_reminders()') is not null then
    revoke all on function public.send_booking_reminders() from public, anon, authenticated;
  end if;
end;
$legacy$;

-- ── 7. Bounded inputs and rate limits ────────────────────────────────────────────────────────

create or replace function public.get_paginated_turismo_posts(p_cursor timestamp with time zone default null, p_limit integer default 10)
returns table(id uuid, user_id uuid, media_url text, description text, created_at timestamp with time zone, expires_at timestamp with time zone, reactions_count integer, views_count integer, full_name text, avatar_url text, media_type text, video_path text, poster_path text, duration_seconds numeric, width integer, height integer, background_id text, help_request_id uuid)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  return query
  select
    tp.id, tp.user_id, tp.media_url, tp.description, tp.created_at, tp.expires_at,
    tp.reactions_count, tp.views_count,
    p.full_name, p.avatar_url,
    tp.media_type, tp.video_path, tp.poster_path,
    tp.duration_seconds, tp.width, tp.height,
    tp.background_id, tp.help_request_id
  from public.turismo_posts tp
  left join public.profiles p on p.id = tp.user_id
  where (p_cursor is null or tp.created_at < p_cursor)
    and (tp.expires_at is null or tp.expires_at > now())
    and tp.status = 'ready'
  order by tp.created_at desc
  -- The callers ask for 10 or 12; NULL used to mean every story.
  limit least(greatest(coalesce(p_limit, 10), 1), 50);
end;
$function$;

-- Story upload sessions: the part size is the Worker's (8 MiB), never a caller's 1 byte.
select pg_temp.patch_function(
  'public.story_video_begin_upload(bigint,integer,text)',
  $old$  if p_part_size_bytes is null or p_part_size_bytes <= 0 then
    return jsonb_build_object('success', false, 'error', 'S0017');
  end if;
$old$,
  $new$  if p_part_size_bytes is null or p_part_size_bytes <= 0 then
    return jsonb_build_object('success', false, 'error', 'S0017');
  end if;
  -- The part size is the Worker's (STORY_VIDEO_LIMITS, 8 MiB), never the caller's: a 1-byte part would
  -- make parts_total about 52 million and let the receipts grow without bound.
  p_part_size_bytes := greatest(5242880, least(p_part_size_bytes, 16777216));
$new$,
  'greatest(5242880');

select pg_temp.patch_function(
  'public.story_video_record_upload_progress(uuid,text,integer,text)',
  $old$  if p_multipart_id is not null then
    update public.turismo_story_uploads
$old$,
  $new$  if p_multipart_id is not null then
    if char_length(p_multipart_id) > 1024 then
      return jsonb_build_object('success', false, 'error', 'S0014');
    end if;
    update public.turismo_story_uploads
$new$,
  'char_length(p_multipart_id) > 1024');

select pg_temp.patch_function(
  'public.story_video_record_upload_progress(uuid,text,integer,text)',
  $old$  if p_part_number is null or p_etag is null
     or p_part_number < 1
     or (v_row.parts_total is not null and p_part_number > v_row.parts_total) then
    return jsonb_build_object('success', false, 'error', 'S0014');
  end if;
$old$,
  $new$  -- A receipt is an R2 part number and ETag, nothing longer or stranger.
  if p_part_number is null or p_etag is null
     or p_part_number < 1 or p_part_number > 10000
     or (v_row.parts_total is not null and p_part_number > v_row.parts_total)
     or char_length(p_etag) > 128 or p_etag !~ '^[A-Za-z0-9"_-]+$' then
    return jsonb_build_object('success', false, 'error', 'S0014');
  end if;
$new$,
  'char_length(p_etag) > 128');

select pg_temp.patch_function(
  'public.shorts_record_upload_progress(uuid,text,integer,text)',
  $old$  v_parts := v_upload.parts;
$old$,
  $new$  IF p_multipart_id IS NOT NULL AND char_length(p_multipart_id) > 1024 THEN
    RAISE EXCEPTION 'Invalid upload session.' USING ERRCODE = 'S0014';
  END IF;

  v_parts := v_upload.parts;
$new$,
  'char_length(p_multipart_id) > 1024');

select pg_temp.patch_function(
  'public.shorts_record_upload_progress(uuid,text,integer,text)',
  $old$    IF p_part_number < 1 OR p_part_number > v_upload.parts_total THEN
      RAISE EXCEPTION 'Invalid part number.' USING ERRCODE = 'S0014';
    END IF;
$old$,
  $new$    IF p_part_number < 1 OR p_part_number > v_upload.parts_total THEN
      RAISE EXCEPTION 'Invalid part number.' USING ERRCODE = 'S0014';
    END IF;
    -- A receipt is an R2 ETag, nothing longer or stranger.
    IF char_length(p_etag) > 128 OR p_etag !~ '^[A-Za-z0-9"_-]+$' THEN
      RAISE EXCEPTION 'Invalid part.' USING ERRCODE = 'S0014';
    END IF;
$new$,
  'char_length(p_etag) > 128');

create or replace function public.increment_turismo_reactions(post_id uuid)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_post uuid := increment_turismo_reactions.post_id;
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if v_post is null then
    return;
  end if;
  if not public.rec_rate_limit('story_reaction', 300, 3600) then
    raise exception 'Too many requests. Please wait and try again.' using errcode = '53400';
  end if;
  -- One reaction per viewer per story per day; a repeat is a silent no-op, as the client already assumes.
  if not public.rec_rate_limit('story_reaction:' || v_post::text, 1, 86400) then
    return;
  end if;
  update public.turismo_posts tp
     set reactions_count = coalesce(tp.reactions_count, 0) + 1
   where tp.id = v_post
     and tp.status = 'ready'
     and (tp.expires_at is null or tp.expires_at > now())
     and not public.users_are_blocked(v_uid, tp.user_id);
end;
$function$;

revoke all on function public.increment_turismo_reactions(uuid) from public, anon;
grant execute on function public.increment_turismo_reactions(uuid) to authenticated, service_role;

create or replace function public.fin_log_payment_instructions_shown(p_bank_account_id uuid)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.bank_accounts where id = p_bank_account_id and is_active) then
    return;
  end if;
  -- One trail row per viewer, account and hour; repeats are silent (the client ignores the answer).
  if not public.rec_rate_limit('fin_instructions_shown:' || p_bank_account_id::text, 1, 3600) then
    return;
  end if;
  perform public.fin_audit('payment_instructions_shown', 'bank_account', p_bank_account_id, '{}'::jsonb);
end;
$function$;

select pg_temp.patch_function(
  'public.log_ai_instruction_usage(uuid[],text)',
  $old$    INSERT INTO public.journey_ai_instruction_usage (instruction_id, instruction_title, ai_feature)
$old$,
  $new$    -- Well above what the credits allow in an hour; both callers are best effort and accept 0.
    IF NOT public.rec_rate_limit('ai_instruction_usage', 300, 3600) THEN
        RETURN 0;
    END IF;

    INSERT INTO public.journey_ai_instruction_usage (instruction_id, instruction_title, ai_feature)
$new$,
  $m$rec_rate_limit('ai_instruction_usage'$m$);

select pg_temp.patch_function(
  'public.paths_record_signals(jsonb,text)',
  $old$  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO s FROM public.paths_settings WHERE id;
$old$,
  $new$  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  -- The ceiling rec_record_events applies to the same table: 12 batches a minute.
  IF NOT public.rec_rate_limit('paths_signals', 12, 60) THEN
    RETURN jsonb_build_object('accepted', 0, 'enabled', true, 'throttled', true);
  END IF;

  SELECT * INTO s FROM public.paths_settings WHERE id;
$new$,
  $m$rec_rate_limit('paths_signals'$m$);

-- The rankers run only inside rec_recommend and rec_feed_open_session, which throttle and call them as
-- their owner; auth.uid() still names the member inside them.
revoke execute on function
  public.rec_surface_specialists(integer, integer),
  public.rec_surface_services(integer, integer),
  public.rec_surface_communities(integer, integer),
  public.rec_surface_people(integer, integer),
  public.rec_surface_jobs(integer, integer),
  public.rec_surface_accommodation(integer, integer),
  public.rec_surface_events(integer, integer),
  public.rec_surface_blog(integer, integer),
  public.rec_surface_help_requests(integer, integer),
  public.rec_surface_stories(integer),
  public.rec_feed_posts(integer, integer)
from public, anon, authenticated;

-- ── 8. Shorts: one negative signal per viewer, ever ──────────────────────────────────────────

alter table public.short_user_signals add column if not exists negative_counted boolean not null default false;
update public.short_user_signals set negative_counted = true where (not_interested or reported) and not negative_counted;

create or replace function public.shorts_set_not_interested(p_short_id uuid, p_value boolean default true)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
DECLARE
  v_uid uuid := auth.uid();
  v_was boolean := false;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501'; END IF;
  IF NOT public.shorts_check_rate_limit('short_feedback', 200, 3600) THEN
    RAISE EXCEPTION 'Too many requests.' USING ERRCODE = 'S0004';
  END IF;

  -- Whether this viewer has EVER been counted as a negative on this Short, not the current flag:
  -- true → false → true must not count again.
  SELECT negative_counted INTO v_was FROM public.short_user_signals
   WHERE short_id = p_short_id AND user_id = v_uid
   FOR UPDATE;

  INSERT INTO public.short_user_signals (short_id, user_id, not_interested, negative_counted)
  VALUES (p_short_id, v_uid, COALESCE(p_value, true), COALESCE(p_value, true))
  ON CONFLICT (short_id, user_id) DO UPDATE
    SET not_interested = COALESCE(p_value, true),
        negative_counted = public.short_user_signals.negative_counted OR COALESCE(p_value, true),
        updated_at = now();

  -- Only the first transition into "not interested" counts as a negative signal;
  -- toggling it must not let one account bury a competitor's video.
  IF COALESCE(p_value, true) AND NOT COALESCE(v_was, false) THEN
    UPDATE public.shorts SET negative_signals_count = negative_signals_count + 1
     WHERE id = p_short_id;
  END IF;

  RETURN jsonb_build_object('success', true, 'not_interested', COALESCE(p_value, true));
END;
$function$;

create or replace function public.shorts_report(p_short_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
DECLARE
  v_uid uuid := auth.uid();
  v_short public.shorts;
  v_was boolean := false;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501'; END IF;
  IF NOT public.shorts_check_rate_limit('short_report', 20, 3600) THEN
    RAISE EXCEPTION 'Too many reports.' USING ERRCODE = 'S0004';
  END IF;

  SELECT * INTO v_short FROM public.shorts WHERE id = p_short_id;
  IF NOT FOUND OR NOT public.shorts_is_visible(v_short) THEN
    RAISE EXCEPTION 'Short not found.' USING ERRCODE = '42501';
  END IF;

  -- reports_reporter_short_uidx makes a repeat report a no-op instead of queue spam.
  INSERT INTO public.reports (reporter_id, short_id, reported_user_id, reason, status)
  VALUES (v_uid, p_short_id, v_short.author_user_id, left(COALESCE(p_reason, 'other'), 500), 'pending')
  ON CONFLICT (reporter_id, short_id) WHERE short_id IS NOT NULL DO NOTHING;

  -- A viewer counts as one negative signal on a Short, however many times they report or dislike it.
  SELECT negative_counted INTO v_was FROM public.short_user_signals
   WHERE short_id = p_short_id AND user_id = v_uid
   FOR UPDATE;

  INSERT INTO public.short_user_signals (short_id, user_id, reported, not_interested, negative_counted)
  VALUES (p_short_id, v_uid, true, true, true)
  ON CONFLICT (short_id, user_id) DO UPDATE
    SET reported = true, not_interested = true, negative_counted = true, updated_at = now();

  UPDATE public.shorts
     SET negative_signals_count = negative_signals_count + CASE WHEN COALESCE(v_was, false) THEN 0 ELSE 1 END,
         -- Enough independent reports pull it out of distribution immediately and put it
         -- in front of a human, rather than waiting for someone to notice.
         moderation_status = CASE
           WHEN moderation_status = 'approved'
            AND (SELECT count(*) FROM public.reports r WHERE r.short_id = p_short_id) >= 4
           THEN 'under_review' ELSE moderation_status END,
         status = CASE
           WHEN status = 'published'
            AND (SELECT count(*) FROM public.reports r WHERE r.short_id = p_short_id) >= 4
           THEN 'moderation_pending' ELSE status END
   WHERE id = p_short_id;

  RETURN jsonb_build_object('success', true);
END;
$function$;

select pg_temp.patch_function(
  'public.shorts_engagement_apply(uuid,public.shorts,jsonb,text,boolean)',
  $old$  v_not_interested := v_sig.not_interested;
$old$,
  $new$  -- A viewer already counted as a negative (here, by a report or by "not interested") never counts again.
  v_not_interested := v_sig.not_interested or v_sig.negative_counted;
$new$,
  'or v_sig.negative_counted');

select pg_temp.patch_function(
  'public.shorts_engagement_apply(uuid,public.shorts,jsonb,text,boolean)',
  $old$         not_interested = not_interested or d_negatives > 0,
$old$,
  $new$         not_interested = not_interested or d_negatives > 0,
         negative_counted = negative_counted or d_negatives > 0,
$new$,
  'negative_counted = negative_counted or d_negatives > 0');

-- ── 9. Shorts completion and attachment with the Worker's proof ──────────────────────────────

-- When an upload session was completed through the signed path. A session completed without it (a direct
-- call of the unsigned function) is never accepted by the signed path afterwards, which closes the race of
-- completing before the Worker with invented facts; 20261107190600 refuses to run until one session shows
-- the Worker signs.
alter table public.short_uploads add column if not exists completed_signed_at timestamp with time zone;

create or replace function public.shorts_complete_upload_signed(
  p_upload_id uuid,
  p_source_size_bytes bigint,
  p_media text,
  p_issued_at_ms bigint,
  p_signature text
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_now_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  v_key text;
  v_expected text;
  v_media jsonb;
  v_status text;
  v_signed_at timestamptz;
  v_result jsonb;
begin
  -- The measured facts of a Short come from the Worker's probe of the assembled bytes, never from the
  -- member. The Worker signs them with the key the AI reviews and refunds use (AI_REVIEW_SIGNING_KEY,
  -- Vault journey_ai_review_signing_key) over the exact text it sends, for five minutes; the member's
  -- token still names the member, so shorts_complete_upload() keeps every check it has.
  if auth.uid() is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if p_upload_id is null or p_media is null or octet_length(p_media) > 4000
     or p_signature is null or p_signature !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid request.' using errcode = '22023';
  end if;
  if p_issued_at_ms is null or p_issued_at_ms < v_now_ms - 300000 or p_issued_at_ms > v_now_ms + 60000 then
    raise exception 'Request expired.' using errcode = '22023';
  end if;

  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'journey_ai_review_signing_key' limit 1;
  if v_key is null or char_length(v_key) < 32 then
    raise exception 'Signature not configured.' using errcode = '55000';
  end if;
  v_expected := encode(extensions.hmac(
    convert_to(concat_ws('|', 'himmih-shorts-complete-v1', lower(p_upload_id::text),
                         coalesce(p_source_size_bytes::text, ''), p_media, p_issued_at_ms::text), 'UTF8'),
    convert_to(v_key, 'UTF8'), 'sha256'), 'hex');
  if v_expected <> p_signature then
    raise exception 'Invalid signature.' using errcode = '42501';
  end if;

  begin
    v_media := p_media::jsonb;
  exception when others then
    raise exception 'Invalid request.' using errcode = '22023';
  end;
  if jsonb_typeof(v_media) <> 'object' then
    raise exception 'Invalid request.' using errcode = '22023';
  end if;

  -- A session the member completed through the unsigned function carries facts nobody measured: the
  -- Worker's signed call must not turn it into a duplicate success and attach the measured bytes to it.
  select u.status, u.completed_signed_at into v_status, v_signed_at
    from public.short_uploads u
   where u.id = p_upload_id and u.user_id = auth.uid()
   for update;
  if v_status = 'uploaded' and v_signed_at is null then
    raise exception 'Upload already completed.' using errcode = '42501';
  end if;

  -- Runs as the function owner, which keeps EXECUTE on shorts_complete_upload() once clients lose it.
  v_result := public.shorts_complete_upload(p_upload_id, p_source_size_bytes, v_media);
  if coalesce((v_result ->> 'success')::boolean, false) then
    update public.short_uploads
       set completed_signed_at = coalesce(completed_signed_at, now())
     where id = p_upload_id;
  end if;
  return v_result;
end;
$function$;

create or replace function public.shorts_attach_media_signed(
  p_short_id uuid,
  p_video_path text,
  p_poster_path text,
  p_thumbnail_path text,
  p_master_manifest_path text,
  p_processed_size_bytes bigint,
  p_issued_at_ms bigint,
  p_signature text
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_now_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  v_key text;
  v_expected text;
begin
  -- The final object paths and the processed size are the Worker's: it promoted the measured bytes.
  if auth.uid() is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if p_short_id is null or p_video_path is null or char_length(p_video_path) > 1024
     or char_length(coalesce(p_poster_path, '')) > 1024 or char_length(coalesce(p_thumbnail_path, '')) > 1024
     or char_length(coalesce(p_master_manifest_path, '')) > 1024
     -- The four paths are joined with '|' in the signed text: a path holding one could be read as two.
     or position('|' in p_video_path || coalesce(p_poster_path, '') || coalesce(p_thumbnail_path, '')
                        || coalesce(p_master_manifest_path, '')) > 0
     or p_signature is null or p_signature !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid request.' using errcode = '22023';
  end if;
  if p_issued_at_ms is null or p_issued_at_ms < v_now_ms - 300000 or p_issued_at_ms > v_now_ms + 60000 then
    raise exception 'Request expired.' using errcode = '22023';
  end if;

  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'journey_ai_review_signing_key' limit 1;
  if v_key is null or char_length(v_key) < 32 then
    raise exception 'Signature not configured.' using errcode = '55000';
  end if;
  v_expected := encode(extensions.hmac(
    convert_to(concat_ws('|', 'himmih-shorts-attach-v1', lower(p_short_id::text), p_video_path,
                         coalesce(p_poster_path, ''), coalesce(p_thumbnail_path, ''), coalesce(p_master_manifest_path, ''),
                         coalesce(p_processed_size_bytes::text, ''), p_issued_at_ms::text), 'UTF8'),
    convert_to(v_key, 'UTF8'), 'sha256'), 'hex');
  if v_expected <> p_signature then
    raise exception 'Invalid signature.' using errcode = '42501';
  end if;

  return public.shorts_attach_media(p_short_id, p_video_path, p_poster_path, p_thumbnail_path, p_master_manifest_path, p_processed_size_bytes);
end;
$function$;

revoke all on function public.shorts_complete_upload_signed(uuid, bigint, text, bigint, text) from public, anon;
grant execute on function public.shorts_complete_upload_signed(uuid, bigint, text, bigint, text) to authenticated, service_role;
revoke all on function public.shorts_attach_media_signed(uuid, text, text, text, text, bigint, bigint, text) from public, anon;
grant execute on function public.shorts_attach_media_signed(uuid, text, text, text, text, bigint, bigint, text) to authenticated, service_role;

-- ── 10. Moderation: the triggers trust the moderation RPCs, not only the administrator ────────

create or replace function public.enforce_menu_moderation()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  -- An administrator, or a moderator (fin_can_moderate: admin, financial rank, 'approvals' worker)
  -- inside moderate_menu(), which raises the transaction-local flag around its UPDATE as services do.
  if (select public.is_admin())
     or (tg_op = 'UPDATE' and current_setting('app.menu_moderation', true) = 'on' and public.fin_can_moderate() is true) then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.status := 'pending';
    new.moderated_at := null;
    new.moderated_by := null;
    new.admin_message := null;
    return new;
  end if;

  new.status := old.status;
  new.moderated_at := old.moderated_at;
  new.moderated_by := old.moderated_by;
  new.admin_message := old.admin_message;
  return new;
end;
$function$;

create or replace function public.enforce_business_moderation()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
BEGIN
  -- Trusted contexts (service/cron, auth.uid() null), admins and a moderator inside moderate_business()
  -- (the transaction-local flag it raises around its UPDATE) are unrestricted.
  IF auth.uid() IS NOT NULL AND NOT public.is_admin()
     AND NOT (TG_OP = 'UPDATE' AND current_setting('app.business_moderation', true) = 'on' AND public.fin_can_moderate() IS TRUE) THEN
    IF TG_OP = 'INSERT' THEN
      -- New businesses start pending, whatever the client sends. (Unverified: see
      -- business_profiles_verification_guard.)
      IF NEW.status = 'active' THEN
        NEW.status := 'pending';
      END IF;
    ELSE -- UPDATE
      IF NEW.status = 'active' AND OLD.status IS DISTINCT FROM 'active' THEN
        RAISE EXCEPTION 'Only an admin can activate a business (moderation review required).';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

select pg_temp.patch_function(
  'public.moderate_menu(uuid,text,text)',
  $old$  select owner_id into v_owner from public.business_profiles where id = v_biz;

  update public.interactive_menus
     set status = p_status, admin_message = v_note, moderated_at = now(), moderated_by = (select auth.uid())
   where id = p_menu_id;
$old$,
  $new$  select owner_id into v_owner from public.business_profiles where id = v_biz;
  if v_owner = (select auth.uid()) then
    raise exception 'A moderator does not moderate their own menu' using errcode = '42501';
  end if;

  perform set_config('app.menu_moderation', 'on', true);
  update public.interactive_menus
     set status = p_status, admin_message = v_note, moderated_at = now(), moderated_by = (select auth.uid())
   where id = p_menu_id;
  perform set_config('app.menu_moderation', '', true);
$new$,
  'does not moderate their own menu');

select pg_temp.patch_function(
  'public.moderate_business(uuid,text,text)',
  $old$  update public.business_profiles
     set status = p_status,
         admin_message = v_note,
         moderated_at = now(),
         moderated_by = (select auth.uid()),
         updated_at = now()
   where id = p_business_id;
$old$,
  $new$  if v_owner = (select auth.uid()) then
    raise exception 'A moderator does not moderate their own business page' using errcode = '42501';
  end if;

  perform set_config('app.business_moderation', 'on', true);
  update public.business_profiles
     set status = p_status,
         admin_message = v_note,
         moderated_at = now(),
         moderated_by = (select auth.uid()),
         updated_at = now()
   where id = p_business_id;
  perform set_config('app.business_moderation', '', true);
$new$,
  'does not moderate their own business page');

select pg_temp.patch_function(
  'public.moderate_accommodation(uuid,text,text)',
  $old$  update public.accommodations
     set status = p_status, admin_message = v_note, moderated_at = now(), moderated_by = (select auth.uid())
   where id = p_accommodation_id;
$old$,
  $new$  if v_owner = (select auth.uid()) then
    raise exception 'A moderator does not moderate their own accommodation' using errcode = '42501';
  end if;

  update public.accommodations
     set status = p_status, admin_message = v_note, moderated_at = now(), moderated_by = (select auth.uid())
   where id = p_accommodation_id;
$new$,
  'does not moderate their own accommodation');

-- ── 11. Community Help: a city leader's scope, and no self-approval ──────────────────────────

select pg_temp.patch_function(
  'public.community_can(text,uuid,text,uuid)',
  $old$    if p_city is not null and public.community_city_key(p_city) is distinct from v_city_key then
      return false;
    end if;
    if p_event_id is not null and v_event_city_key is distinct from v_city_key then
      return false;
    end if;
$old$,
  $new$    if p_city is not null and public.community_city_key(p_city) is distinct from v_city_key then
      return false;
    end if;
    if p_event_id is not null then
      if v_event_city_key is distinct from v_city_key then
        return false;
      end if;
    elsif public.community_city_key(p_city) is distinct from v_city_key then
      -- A resource with no city and no event is country-wide: Country Leader or Global Admin only.
      return false;
    end if;
$new$,
  'country-wide: Country Leader or Global Admin only');

select pg_temp.patch_function(
  'public.community_help_review(uuid,text,text)',
  $old$  perform public.community_rate_limit('help_request_review', 200, 3600);
$old$,
  $new$  -- A leader's own request is decided by another leader or a Global Admin.
  if v_row.requester_id = auth.uid() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  perform public.community_rate_limit('help_request_review', 200, 3600);
$new$,
  'requester_id = auth.uid()');

select pg_temp.patch_function(
  'public.community_help_confirm_contribution(uuid,text)',
  $old$  perform public.community_rate_limit('help_contribution_confirm', 200, 3600);
$old$,
  $new$  -- Nobody confirms money for their own request or their own pledge.
  if v_request.requester_id = auth.uid() or v_contrib.user_id = auth.uid() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  perform public.community_rate_limit('help_contribution_confirm', 200, 3600);
$new$,
  'requester_id = auth.uid()');

select pg_temp.patch_function(
  'public.community_help_confirm_resolution(uuid,text)',
  $old$  perform public.community_rate_limit('help_stage_confirm', 200, 3600);
$old$,
  $new$  -- The resolution of a leader's own request is confirmed by another leader or a Global Admin.
  if v_row.requester_id = auth.uid() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  perform public.community_rate_limit('help_stage_confirm', 200, 3600);
$new$,
  'requester_id = auth.uid()');

select pg_temp.patch_function(
  'public.community_help_restore(uuid)',
  $old$  if v_row.status <> 'suspended' then
$old$,
  $new$  -- A leader's own request is restored by another leader or a Global Admin.
  if v_row.requester_id = auth.uid() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  if v_row.status <> 'suspended' then
$new$,
  'requester_id = auth.uid()');

-- A 'country' communication reaches every member of the country: it is a Country Leader's or a Global
-- Admin's. community_resolve_scope() pins a City Leader to their city, which the 'country' path then dropped.
select pg_temp.patch_function(
  'public.community_send_communication(text,text,text,uuid,text,uuid)',
  $old$    if p_scope = 'city' and v_city is null then
      raise exception 'A city is required' using errcode = '22023';
    end if;
$old$,
  $new$    if p_scope = 'city' and v_city is null then
      raise exception 'A city is required' using errcode = '22023';
    end if;
    if p_scope = 'country' and public.community_role() not in ('country_leader', 'global_admin') then
      -- A City Leader's scope is their city: the whole country is not theirs to message.
      raise exception 'Not authorized' using errcode = '42501';
    end if;
$new$,
  $m$A City Leader's scope is their city: the whole country$m$);

-- ── 12. The network location of a new organization is the gateway's ─────────────────────────

select pg_temp.patch_function(
  'public.business_create_organization(text,text,text,text,text,text,text,text,text,text,double precision,double precision,double precision,timestamptz,text,text)',
  $old$            case when p_network_country ~ '^[A-Z]{2}$' then p_network_country end,
            nullif(left(btrim(coalesce(p_network_city, '')), 120), ''), v_uid);
$old$,
  $new$            -- The network location is the gateway's, written by business_record_creation_network();
            -- whatever the caller sends under p_network_country / p_network_city is ignored.
            null, null, v_uid);
$new$,
  'business_record_creation_network');

create or replace function public.business_record_creation_network(p_org_id uuid, p_user_id uuid, p_country text, p_city text)
returns void
language sql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  -- Cloudflare's edge geolocation of the request that created the organization, written by the Business
  -- gateway (service_role) right after business_create_organization(): once, within five minutes, onto
  -- the row that organization's creator left empty.
  update public.organization_creation_locations
     set network_country = case when p_country ~ '^[A-Z]{2}$' then p_country end,
         network_city = nullif(left(btrim(coalesce(p_city, '')), 120), '')
   where organization_id = p_org_id
     and recorded_by = p_user_id
     and recorded_at > now() - interval '5 minutes'
     and network_country is null
     and network_city is null;
$function$;

revoke all on function public.business_record_creation_network(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.business_record_creation_network(uuid, uuid, text, text) to service_role;

-- ── 13. Relocation invitations ───────────────────────────────────────────────────────────────

create index if not exists relocation_events_org_kind_created_idx
  on public.organization_relocation_events (organization_id, kind, created_at desc);

select pg_temp.patch_function(
  'public.business_relocation_invite_employee(uuid,uuid,text)',
  $old$  select o.name into v_org_name from public.organizations o where o.id = p_org_id;
$old$,
  $new$  -- The gateway's 'invite' class, kept here as well, and a ceiling per person: an invite / unlink loop
  -- would otherwise notify any username at the database's speed.
  if (select count(*) from public.organization_relocation_events e
      where e.organization_id = p_org_id and e.kind = 'invited' and e.created_at > now() - interval '1 hour') >= 30 then
    raise exception 'business: too many invitations, try again later' using errcode = '54000';
  end if;
  -- Three invitations of one person by one organization a day (a re-invite after a decline still notifies).
  if (select count(*) from public.organization_relocation_events e
      where e.organization_id = p_org_id and e.kind = 'invited' and e.to_value = v_username
        and e.created_at > now() - interval '24 hours') >= 3 then
    raise exception 'business: too many invitations, try again later' using errcode = '54000';
  end if;
  select o.name into v_org_name from public.organizations o where o.id = p_org_id;
$new$,
  'e.to_value = v_username');

-- ── 14. AI quotas the database keeps itself ──────────────────────────────────────────────────

select pg_temp.patch_function(
  'public.immigration_assessment_record(bigint,text,text)',
  $old$  v_doc := p_assessment::jsonb;
$old$,
  $new$  -- The monthly entitlement, counted here under a per-member lock: the Worker's check before the
  -- call cannot see a concurrent request.
  perform pg_advisory_xact_lock(hashtext('immigration_assessment_record:' || v_uid::text));
  if (select count(*) from public.immigration_assessments a
       where a.user_id = v_uid and a.created_at >= date_trunc('month', now()))
     >= coalesce((public.immitrip_entitlements() -> 'features' ->> 'assessments_per_month')::integer, 1) then
    raise exception 'Limite mensal de avaliações atingido.' using errcode = '54000';
  end if;

  v_doc := p_assessment::jsonb;
$new$,
  'immigration_assessment_record:');

select pg_temp.patch_function(
  'public.ai_begin_turn(text,text,integer,integer)',
  $old$    PERFORM public.ai_settle_expired_turns(v_uid);
$old$,
  $new$    -- One member's turns begin one at a time: two first turns at once used to open two sessions.
    PERFORM pg_advisory_xact_lock(hashtext('ai_begin_turn:' || v_uid::text));

    PERFORM public.ai_settle_expired_turns(v_uid);
$new$,
  'ai_begin_turn:');

select pg_temp.patch_function(
  'public.business_ai_begin_turn(uuid,text,text,integer,integer)',
  $old$  perform 1 from public.organizations o where o.id = p_org_id for update;
$old$,
  $new$  perform 1 from public.organizations o where o.id = p_org_id for update;
  -- One member's share of the organization's allowance: at most 2 turns held at once, 60 begun an hour.
  if (select count(*) from public.business_ai_turns t
      where t.organization_id = p_org_id and t.user_id = auth.uid() and t.status = 'held') >= 2 then
    raise exception 'business: wait for your current Panfilo.ai answer before asking again' using errcode = '54000';
  end if;
  if (select count(*) from public.business_ai_turns t
      where t.user_id = auth.uid() and t.created_at > now() - interval '1 hour') >= 60 then
    raise exception 'business: too many Panfilo.ai requests in one hour; try again later' using errcode = '54000';
  end if;
$new$,
  'wait for your current Panfilo.ai answer');

-- ── 15. Legacy over-broad policies (none exist in production; a replay of the repository may hold them) ──

drop policy if exists "Authenticated users can view messages" on public.messages;
drop policy if exists "Authenticated users can insert messages" on public.messages;
drop policy if exists "Authenticated users can view posts" on public.posts;
drop policy if exists "Authenticated users can view services" on public.services;
drop policy if exists "Authenticated users can view business profiles" on public.business_profiles;
drop policy if exists "Business owners can view their notifications" on public.notifications;
drop policy if exists "Business owners can update their notifications" on public.notifications;

drop function pg_temp.patch_function(text, text, text, text);

-- ── Self-check: the migration aborts unless every gap is closed ──────────────────────────────

do $check$
declare
  v_tbl text;
  v_fn text;
begin
  -- 1. counters
  foreach v_tbl in array array['posts', 'comments', 'turismo_posts', 'turismo_journeys', 'turismo_journey_comments', 'profiles', 'events'] loop
    if not exists (select 1 from pg_trigger t where t.tgrelid = ('public.' || v_tbl)::regclass and t.tgname = 'zz_pin_counters') then
      raise exception 'members: % has no counter pin', v_tbl;
    end if;
  end loop;
  if not (select prosecdef from pg_proc where oid = 'public.sync_story_comments_count()'::regprocedure) then
    raise exception 'members: sync_story_comments_count still runs as the commenter';
  end if;
  -- 2. profiles
  if has_column_privilege('authenticated', 'public.profiles', 'birth_date', 'select')
     or has_column_privilege('authenticated', 'public.profiles', 'gender', 'select')
     or has_column_privilege('anon', 'public.profiles', 'birth_date', 'select') then
    raise exception 'members: birth_date or gender is still readable by clients';
  end if;
  if not has_column_privilege('authenticated', 'public.profiles', 'bio', 'update') then
    raise exception 'members: the own profile edit would break';
  end if;
  if position('CASE WHEN v_uid = p_user_id THEN p.gender END' in pg_get_functiondef('public.get_profile_by_id(uuid)'::regprocedure)) = 0 then
    raise exception 'members: get_profile_by_id still returns gender for others';
  end if;
  -- 3. blocks
  if position('IS DISTINCT FROM p_a' in pg_get_functiondef('public.users_are_blocked(uuid,uuid)'::regprocedure)) = 0 then
    raise exception 'members: users_are_blocked still answers for any pair';
  end if;
  foreach v_fn in array array['public.list_companions(uuid,integer,integer)', 'public.list_accompanying(uuid,integer,integer)', 'public.shorts_page_feed(uuid,integer,timestamptz)'] loop
    if position('users_are_blocked' in pg_get_functiondef(v_fn::regprocedure)) = 0 then
      raise exception 'members: % does not honour a block with the target', v_fn;
    end if;
  end loop;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'shorts' and policyname = 'shorts_select_public'
                   and qual like '%users_are_blocked%') then
    raise exception 'members: shorts_select_public still shows a blocked author''s Shorts';
  end if;
  -- 4. support chat
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'admin_user_messages' and policyname = 'admin_user_messages_insert'
                   and with_check like '%admin_message_recipient_is_staff%' and with_check like '%users_are_blocked%') then
    raise exception 'members: admin_user_messages_insert still accepts any receiver';
  end if;
  -- 5. invitations
  foreach v_tbl in array array['organization_invitations', 'ad_account_invitations'] loop
    if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = v_tbl and column_name = 'invitee_email') then
      raise exception 'members: %.invitee_email is missing', v_tbl;
    end if;
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = v_tbl and column_name = 'invitee_user_id' and is_nullable = 'NO') then
      raise exception 'members: %.invitee_user_id is still required', v_tbl;
    end if;
    if has_table_privilege('anon', 'public.' || v_tbl, 'select') then
      raise exception 'members: % is readable anonymously', v_tbl;
    end if;
    if exists (select 1 from pg_policies where schemaname = 'public' and tablename = v_tbl and cmd in ('SELECT', 'ALL')
                 and (qual is null or qual <> '(invitee_user_id = ( SELECT auth.uid() AS uid))')) then
      raise exception 'members: % has a read policy beyond the invitee', v_tbl;
    end if;
  end loop;
  if not exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'organization_invitations_one_pending_email')
     or not exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'ad_account_invitations_one_pending_email') then
    raise exception 'members: the one-pending-per-address indexes are missing';
  end if;
  foreach v_fn in array array['public.business_invite_member(uuid,text,text)', 'public.ads_invite_member(uuid,text,text)'] loop
    if position('invitee_email' in pg_get_functiondef(v_fn::regprocedure)) = 0 then
      raise exception 'members: % does not store the address typed', v_fn;
    end if;
  end loop;
  foreach v_fn in array array['public.business_list_members(uuid)', 'public.ads_list_members(uuid)'] loop
    if position('''email'', i.invitee_email' in pg_get_functiondef(v_fn::regprocedure)) = 0
       or position('p.id = i.invitee_user_id' in pg_get_functiondef(v_fn::regprocedure)) > 0 then
      raise exception 'members: % still lists the invitee''s profile', v_fn;
    end if;
  end loop;
  -- 6. legacy RPCs
  if to_regprocedure('public.create_pending_credit_purchase(uuid,text)') is not null
     and has_function_privilege('authenticated', 'public.create_pending_credit_purchase(uuid,text)', 'execute') then
    raise exception 'members: create_pending_credit_purchase is still executable by members';
  end if;
  if to_regprocedure('public.mark_notification_sent(uuid)') is not null
     and has_function_privilege('authenticated', 'public.mark_notification_sent(uuid)', 'execute') then
    raise exception 'members: mark_notification_sent is still executable by members';
  end if;
  if to_regprocedure('public.send_booking_reminders()') is not null
     and has_function_privilege('authenticated', 'public.send_booking_reminders()', 'execute') then
    raise exception 'members: send_booking_reminders is still executable by members';
  end if;
  -- 7. bounded inputs
  if position('least(greatest(coalesce(p_limit, 10), 1), 50)' in pg_get_functiondef('public.get_paginated_turismo_posts(timestamptz,integer)'::regprocedure)) = 0 then
    raise exception 'members: get_paginated_turismo_posts is unbounded';
  end if;
  if position('greatest(5242880' in pg_get_functiondef('public.story_video_begin_upload(bigint,integer,text)'::regprocedure)) = 0
     or position('char_length(p_etag) > 128' in pg_get_functiondef('public.story_video_record_upload_progress(uuid,text,integer,text)'::regprocedure)) = 0
     or position('char_length(p_multipart_id) > 1024' in pg_get_functiondef('public.story_video_record_upload_progress(uuid,text,integer,text)'::regprocedure)) = 0
     or position('char_length(p_etag) > 128' in pg_get_functiondef('public.shorts_record_upload_progress(uuid,text,integer,text)'::regprocedure)) = 0
     or position('char_length(p_multipart_id) > 1024' in pg_get_functiondef('public.shorts_record_upload_progress(uuid,text,integer,text)'::regprocedure)) = 0 then
    raise exception 'members: an upload-progress RPC still stores unbounded receipts';
  end if;
  foreach v_fn in array array['public.increment_turismo_reactions(uuid)', 'public.fin_log_payment_instructions_shown(uuid)',
                              'public.log_ai_instruction_usage(uuid[],text)', 'public.paths_record_signals(jsonb,text)'] loop
    if position('rec_rate_limit' in pg_get_functiondef(v_fn::regprocedure)) = 0 then
      raise exception 'members: % has no rate limit', v_fn;
    end if;
  end loop;
  foreach v_fn in array array['public.rec_surface_specialists(integer,integer)', 'public.rec_surface_services(integer,integer)',
                              'public.rec_surface_communities(integer,integer)', 'public.rec_surface_people(integer,integer)',
                              'public.rec_surface_jobs(integer,integer)', 'public.rec_surface_accommodation(integer,integer)',
                              'public.rec_surface_events(integer,integer)', 'public.rec_surface_blog(integer,integer)',
                              'public.rec_surface_help_requests(integer,integer)', 'public.rec_surface_stories(integer)',
                              'public.rec_feed_posts(integer,integer)'] loop
    if has_function_privilege('authenticated', v_fn, 'execute') or has_function_privilege('anon', v_fn, 'execute') then
      raise exception 'members: % is still callable directly', v_fn;
    end if;
  end loop;
  -- 8. shorts negatives
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'short_user_signals' and column_name = 'negative_counted') then
    raise exception 'members: short_user_signals.negative_counted is missing';
  end if;
  foreach v_fn in array array['public.shorts_set_not_interested(uuid,boolean)', 'public.shorts_report(uuid,text)',
                              'public.shorts_engagement_apply(uuid,public.shorts,jsonb,text,boolean)'] loop
    if position('negative_counted' in pg_get_functiondef(v_fn::regprocedure)) = 0 then
      raise exception 'members: % still counts a negative signal more than once', v_fn;
    end if;
  end loop;
  -- 9. signed shorts twins
  if not has_function_privilege('authenticated', 'public.shorts_complete_upload_signed(uuid,bigint,text,bigint,text)', 'execute')
     or not has_function_privilege('authenticated', 'public.shorts_attach_media_signed(uuid,text,text,text,text,bigint,bigint,text)', 'execute')
     or has_function_privilege('anon', 'public.shorts_complete_upload_signed(uuid,bigint,text,bigint,text)', 'execute') then
    raise exception 'members: the signed Shorts functions are not granted as intended';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'short_uploads' and column_name = 'completed_signed_at')
     or position('v_signed_at is null' in pg_get_functiondef('public.shorts_complete_upload_signed(uuid,bigint,text,bigint,text)'::regprocedure)) = 0 then
    raise exception 'members: the signed Shorts completion still accepts a session completed without the Worker';
  end if;
  -- 10. moderation
  if position('app.menu_moderation' in pg_get_functiondef('public.enforce_menu_moderation()'::regprocedure)) = 0
     or position('app.business_moderation' in pg_get_functiondef('public.enforce_business_moderation()'::regprocedure)) = 0
     or position('set_config(''app.menu_moderation''' in pg_get_functiondef('public.moderate_menu(uuid,text,text)'::regprocedure)) = 0
     or position('set_config(''app.business_moderation''' in pg_get_functiondef('public.moderate_business(uuid,text,text)'::regprocedure)) = 0 then
    raise exception 'members: the moderation triggers still undo a worker''s decision';
  end if;
  foreach v_fn in array array['public.moderate_menu(uuid,text,text)', 'public.moderate_business(uuid,text,text)', 'public.moderate_accommodation(uuid,text,text)'] loop
    if position('does not moderate their own' in pg_get_functiondef(v_fn::regprocedure)) = 0 then
      raise exception 'members: % lets a moderator decide their own item', v_fn;
    end if;
  end loop;
  -- 11. community
  if position('country-wide: Country Leader or Global Admin only' in pg_get_functiondef('public.community_can(text,uuid,text,uuid)'::regprocedure)) = 0 then
    raise exception 'members: community_can still lets a city leader reach country-level items';
  end if;
  foreach v_fn in array array['public.community_help_review(uuid,text,text)', 'public.community_help_confirm_contribution(uuid,text)',
                              'public.community_help_confirm_resolution(uuid,text)', 'public.community_help_restore(uuid)'] loop
    if position('requester_id = auth.uid()' in pg_get_functiondef(v_fn::regprocedure)) = 0 then
      raise exception 'members: % still allows self-approval', v_fn;
    end if;
  end loop;
  if position('p_scope = ''country'' and public.community_role() not in' in
              pg_get_functiondef('public.community_send_communication(text,text,text,uuid,text,uuid)'::regprocedure)) = 0 then
    raise exception 'members: a City Leader can still message the whole country';
  end if;
  -- 12. network location
  if position('p_network_country ~' in pg_get_functiondef('public.business_create_organization(text,text,text,text,text,text,text,text,text,text,double precision,double precision,double precision,timestamptz,text,text)'::regprocedure)) > 0 then
    raise exception 'members: business_create_organization still stores the caller''s network location';
  end if;
  if has_function_privilege('authenticated', 'public.business_record_creation_network(uuid,uuid,text,text)', 'execute')
     or not has_function_privilege('service_role', 'public.business_record_creation_network(uuid,uuid,text,text)', 'execute') then
    raise exception 'members: business_record_creation_network is not granted as intended';
  end if;
  -- 13. relocation
  if position('e.to_value = v_username' in pg_get_functiondef('public.business_relocation_invite_employee(uuid,uuid,text)'::regprocedure)) = 0 then
    raise exception 'members: relocation invitations are unlimited';
  end if;
  -- 14. AI quotas
  if position('immigration_assessment_record:' in pg_get_functiondef('public.immigration_assessment_record(bigint,text,text)'::regprocedure)) = 0
     or position('ai_begin_turn:' in pg_get_functiondef('public.ai_begin_turn(text,text,integer,integer)'::regprocedure)) = 0
     or position('wait for your current Panfilo.ai answer' in pg_get_functiondef('public.business_ai_begin_turn(uuid,text,text,integer,integer)'::regprocedure)) = 0 then
    raise exception 'members: an AI quota is still kept only by the Worker';
  end if;
  -- 15. legacy policies
  if exists (select 1 from pg_policies where schemaname = 'public'
               and ((tablename in ('messages', 'posts', 'services', 'business_profiles') and policyname ilike 'Authenticated users can %')
                    or (tablename = 'notifications' and policyname ilike 'Business owners%')
                    or (tablename = 'immigration_news' and policyname = 'Admin can manage news')))
     or exists (select 1 from pg_policies where schemaname = 'storage'
               and policyname in ('Authenticated users can upload images', 'Users can delete their own market images'))
     or exists (select 1 from pg_policies where schemaname in ('public', 'storage') and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
               and permissive = 'PERMISSIVE' and roles && array['public', 'anon', 'authenticated']::name[]
               and (qual = 'true' or with_check = 'true')) then
    raise exception 'members: an over-broad legacy policy is present';
  end if;
end;
$check$;
