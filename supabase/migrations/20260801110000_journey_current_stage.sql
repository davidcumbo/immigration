-- Tracks which of the 11 canonical visa-process stages a user is on, so the public
-- "/process" guide can show real progress instead of a hardcoded 5-step mockup.
-- Purely additive: existing columns, policies and grants are untouched.

ALTER TABLE public.journey_profiles
  ADD COLUMN IF NOT EXISTS current_stage TEXT
    CHECK (current_stage IS NULL OR current_stage IN (
      'planning',
      'passport',
      'gather_documents',
      'apply_visa',
      'interview_biometrics',
      'consular_review',
      'receive_visa',
      'prepare_trip',
      'checkin_boarding',
      'immigration_destination',
      'country_entry'
    ));

COMMENT ON COLUMN public.journey_profiles.current_stage IS
  'Which of the 11 canonical visa-process stages (see 20260731140000_panfilo_visa_process_timeline.sql) the user is currently on. Set by the user on /process; read there to render progress.';
