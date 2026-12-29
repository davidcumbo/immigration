-- History reads the room as the caller, so the shared room function is unused.
-- Never edit 20261229240000.

drop function if exists public.chat_group_messages_room(uuid, bigint, bigint, integer);
