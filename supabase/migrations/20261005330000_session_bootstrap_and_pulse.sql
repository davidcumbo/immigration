-- =====================================================================================
-- Session bootstrap + session pulse
--
-- Two argument-free, read-only functions that replace the requests a signed-in browser
-- made at startup and while idle. Both are ADDITIVE: nothing existing changes, and the
-- frontend that calls them falls back to its previous table reads until they exist
-- (src/lib/rpcFallback.ts), so this migration and that deploy can go in either order.
--
-- WHAT THEY REPLACE
--   At startup, per signed-in page load (about twelve requests before any content):
--     - the profile row, read twice (two code paths both fire at startup);
--     - the worker row, read twice;
--     - theme and language, each preceded by a round trip to the Auth server;
--     - three exact counts of unread rows;
--     - one read of pending compliance demands.
--   While idle, per signed-in tab:
--     - six Realtime postgres_changes subscriptions held open on every page, to light
--       two badges;
--     - a compliance_demands read every 60 seconds.
--
--   session_bootstrap()  -> the startup set, one request.
--   session_pulse()      -> the idle set, one request per minute per VISIBLE tab, and no
--                           Realtime connection at all outside a chat.
--
-- WHY SECURITY INVOKER
--   Every read below goes through the caller's own row-level security, exactly as the
--   table reads they replace did. That matters for one rule in particular: a notification
--   scheduled for the future is invisible to its owner until it is due — that lives in
--   the notifications policies, and an INVOKER function inherits it instead of having to
--   restate it (and then drift from it). Neither function takes an argument: the account
--   is always auth.uid(), so there is no way to ask about anyone else.
-- =====================================================================================

-- "Is anything unread?" must be one index probe however long the history is.
-- direct_messages already has idx_direct_messages_unread, and compliance_demands has
-- compliance_demands_one_pending; these two tables had only a plain index on the owner,
-- so the same question walked every row the account had ever received.
create index if not exists admin_user_messages_unread_idx
  on public.admin_user_messages (receiver_id)
  where is_read = false;

create index if not exists notifications_unread_idx
  on public.notifications (user_id)
  where is_read = false;

create or replace function public.session_pulse()
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog, public
as $function$
  select jsonb_build_object(
    'unread_messages',
      exists (
        select 1 from public.direct_messages m
         where m.receiver_id = viewer.id and m.is_read = false
      )
      or exists (
        select 1 from public.admin_user_messages m
         where m.receiver_id = viewer.id and m.is_read = false
      ),
    'unread_notifications',
      exists (
        select 1 from public.notifications n
         where n.user_id = viewer.id and n.is_read = false
      ),
    'pending_compliance',
      exists (
        select 1 from public.compliance_demands d
         where d.user_id = viewer.id and d.status = 'pending'
      )
  )
  from (select auth.uid() as id) viewer
  where viewer.id is not null;
$function$;

comment on function public.session_pulse() is
  'The caller''s own unread/compliance flags in one read. Replaces six Realtime subscriptions and a per-minute poll; see src/lib/sessionPulseStore.ts.';

create or replace function public.session_bootstrap()
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog, public
as $function$
  select jsonb_build_object(
    -- The caller's own row, with the private columns: profiles_private returns the full
    -- row for your own id. to_jsonb(row) keeps this in step with the view — a column
    -- added there appears here without touching this function.
    'profile', (
      select to_jsonb(p) from public.profiles_private p where p.id = viewer.id
    ),
    -- Null for everyone who is not active staff, which is nearly everyone.
    'worker', (
      select jsonb_build_object('permissions', coalesce(w.permissions, '[]'::jsonb))
        from public.workers w
       where w.id = viewer.id and w.is_active
    ),
    'pulse', public.session_pulse()
  )
  from (select auth.uid() as id) viewer
  where viewer.id is not null;
$function$;

comment on function public.session_bootstrap() is
  'Everything the app needs about the signed-in account at startup (profile, staff permissions, first pulse) in one read; see src/lib/sessionAccount.ts.';

-- Postgres grants EXECUTE on every new function to PUBLIC, and anon reaches it through
-- that — so both are named explicitly. Signed-in accounts only.
revoke all on function public.session_pulse() from public, anon;
revoke all on function public.session_bootstrap() from public, anon;
grant execute on function public.session_pulse() to authenticated;
grant execute on function public.session_bootstrap() to authenticated;
