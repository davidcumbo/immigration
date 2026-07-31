-- Dedicated table for the Panfilo.ai discovery conversation on the Journey Home tab.
-- Replaces the journey_ai_outputs.discovery_chat_messages JSONB blob with one row per
-- message, so the conversation is queryable, ordered and append-only.

CREATE TABLE IF NOT EXISTS public.journey_discovery_messages (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id     UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    role        TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content     TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Every read is "this user's conversation, in order".
CREATE INDEX IF NOT EXISTS journey_discovery_messages_user_id_id_idx
    ON public.journey_discovery_messages (user_id, id);

ALTER TABLE public.journey_discovery_messages ENABLE ROW LEVEL SECURITY;

-- A user may read, append to and clear their own conversation. There is deliberately
-- no UPDATE policy: past messages are an immutable record of what was actually said.
DROP POLICY IF EXISTS "Users can read their own discovery messages" ON public.journey_discovery_messages;
CREATE POLICY "Users can read their own discovery messages"
    ON public.journey_discovery_messages FOR SELECT
    USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can insert their own discovery messages" ON public.journey_discovery_messages;
CREATE POLICY "Users can insert their own discovery messages"
    ON public.journey_discovery_messages FOR INSERT
    WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can delete their own discovery messages" ON public.journey_discovery_messages;
CREATE POLICY "Users can delete their own discovery messages"
    ON public.journey_discovery_messages FOR DELETE
    USING ((SELECT auth.uid()) = user_id);

-- This project's ALTER DEFAULT PRIVILEGES grants ALL on new public tables to anon and
-- authenticated, so a plain GRANT would restrict nothing. Strip it back explicitly and
-- re-grant only what the policies above are meant to allow.
REVOKE ALL ON public.journey_discovery_messages FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.journey_discovery_messages TO authenticated;

COMMENT ON TABLE public.journey_discovery_messages IS
    'Panfilo.ai discovery conversation (Journey Home tab), one row per message. Append-only per RLS.';

NOTIFY pgrst, 'reload schema';
