-- ============================================================================
-- Starred messages in the Panfilo.ai journey-prep chat.
--
-- journey_ai_outputs.interview_chat_messages is a single JSONB array per user
-- (one row, upserted whole — see JourneyPrepTab.tsx), not individual message
-- rows, so there's no FK to hang a real ON DELETE CASCADE off. Each message
-- object now carries a client-generated `id` (crypto.randomUUID()); this table
-- just references that id by value. "Cascade on chat delete" is therefore
-- enforced at the application layer instead: whenever the app clears
-- interview_chat_messages (restart simulation), it also deletes this user's
-- rows here in the same action — see clearStarredMessages() in
-- JourneyPrepTab.tsx.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.journey_chat_starred_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(user_id, message_id)
);

ALTER TABLE public.journey_chat_starred_messages ENABLE ROW LEVEL SECURITY;

-- Private to the owner — nobody else's starred messages, unlike the public
-- likes/reposts tables elsewhere in this schema.
CREATE POLICY "Users manage their own starred messages" ON public.journey_chat_starred_messages
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_journey_chat_starred_user
  ON public.journey_chat_starred_messages (user_id);

-- This project's default privileges grant ALL on new public tables to anon AND
-- authenticated (see reference_supabase memory GOTCHA) — anon gets nothing at
-- all here (private data), authenticated is gated by the RLS policy above.
REVOKE ALL ON public.journey_chat_starred_messages FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.journey_chat_starred_messages TO authenticated;
