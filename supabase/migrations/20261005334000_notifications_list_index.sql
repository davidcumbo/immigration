-- =====================================================================================
-- notifications: the index the paginated list reads
--
-- NotificationsPage now reads one page at a time — an account's newest 30, then older pages by
-- keyset — instead of every notification the account ever received, on every open and on every
-- arrival (src/lib/notificationsList.ts). The query is
--
--   where user_id = $1 [and (created_at, id) < cursor] order by created_at desc, id desc limit 30
--
-- With only idx_notifications_user_id, Postgres fetches ALL of the account's rows and sorts them
-- to hand back 30. This index hands back the 30 in order and stops.
--
-- idx_notifications_user_id becomes redundant: a lookup by user_id alone is served by this
-- index's leading column, and the pulse's "anything unread?" has its own partial index
-- (notifications_unread_idx, 20261005330000). Dropped, so every insert maintains one index fewer.
--
-- A plain CREATE INDEX: the table holds about 120 rows today, so the write lock lasts
-- milliseconds. On a large table this would be CREATE INDEX CONCURRENTLY, outside a transaction.
--
-- Additive for the frontend: the page works with or without it.
-- =====================================================================================

create index if not exists notifications_user_created_idx
  on public.notifications (user_id, created_at desc, id desc);

drop index if exists public.idx_notifications_user_id;
