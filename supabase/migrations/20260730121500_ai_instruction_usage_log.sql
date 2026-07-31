-- Logs every time an active journey_ai_instructions row is injected into an AI prompt
-- (getBrainInstructions() in MyJourneyPage.tsx), so Admin > Panfilo.ai Intelligence can
-- chart how often each instruction is actually used and by which AI feature.
--
-- This measures INJECTION frequency (the instruction was part of the prompt sent to the
-- model), not whether the model's reply semantically complied with it — that would
-- require a separate LLM-based audit and is out of scope here.

CREATE TABLE IF NOT EXISTS public.journey_ai_instruction_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  instruction_id uuid REFERENCES public.journey_ai_instructions(id) ON DELETE SET NULL,
  -- Denormalized so the chart still shows a name if the instruction is later edited/deleted.
  instruction_title text NOT NULL,
  ai_feature text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS journey_ai_instruction_usage_created_at_idx
  ON public.journey_ai_instruction_usage (created_at DESC);
CREATE INDEX IF NOT EXISTS journey_ai_instruction_usage_instruction_id_idx
  ON public.journey_ai_instruction_usage (instruction_id);

ALTER TABLE public.journey_ai_instruction_usage ENABLE ROW LEVEL SECURITY;

-- Any signed-in user's browser logs a row whenever an AI feature they use injects the
-- brain instructions — this is anonymous usage-frequency analytics, not personal data,
-- so no user_id is captured and no per-user SELECT is needed.
CREATE POLICY "Authenticated users can log instruction usage"
  ON public.journey_ai_instruction_usage FOR INSERT TO authenticated
  WITH CHECK (true);

CREATE POLICY "Admins can view instruction usage"
  ON public.journey_ai_instruction_usage FOR SELECT
  USING (public.is_admin());

-- This project grants ALL on new public tables to anon/authenticated by default privileges,
-- so writing GRANT SELECT alone would restrict nothing — revoke everything first, then
-- grant back only what's needed. See memory: default-privileges gotcha.
REVOKE ALL ON public.journey_ai_instruction_usage FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.journey_ai_instruction_usage TO authenticated;
