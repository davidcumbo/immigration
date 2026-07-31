-- Home tab "Preparação do Processo" entry flow.
-- Records which path the user picked ("já tenho planos" vs "ainda não tenho ideia"),
-- and stores the Panfilo.ai discovery conversation + the plan it produces.
-- Purely additive: existing columns, policies and grants are untouched.

ALTER TABLE public.journey_profiles
  ADD COLUMN IF NOT EXISTS planning_stage TEXT
    CHECK (planning_stage IS NULL OR planning_stage IN ('has_plans', 'exploring'));

ALTER TABLE public.journey_ai_outputs
  ADD COLUMN IF NOT EXISTS discovery_chat_messages JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS discovery_plan TEXT,
  ADD COLUMN IF NOT EXISTS discovery_completed_at TIMESTAMPTZ;

COMMENT ON COLUMN public.journey_profiles.planning_stage IS
  'Which Home-tab entry path the user chose: has_plans -> classic wizard, exploring -> Panfilo.ai discovery chat.';
COMMENT ON COLUMN public.journey_ai_outputs.discovery_chat_messages IS
  'Panfilo.ai discovery conversation for users who started with no plan, as [{role, content}].';
COMMENT ON COLUMN public.journey_ai_outputs.discovery_plan IS
  'Final personalised plan Panfilo.ai produced at the end of the discovery conversation.';
