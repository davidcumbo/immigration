# Reviewed migrations waiting for a code deploy

These files passed review but must not be applied before the code they depend on is in production.
They live outside `supabase/migrations/` so no tool applies them by accident. Move a file back into
`supabase/migrations/` (keeping its version, which must still be higher than the latest one recorded
in production) in the same change that ships its code, then rehearse and apply it as usual.

- `20261107190600_shorts_rpcs_worker_only.sql` — closes the unsigned Shorts completion functions.
  Needs the Worker to call `shorts_complete_upload_signed` / `shorts_attach_media_signed`
  (worker/index.ts, HMAC like worker/ai/refundSignature.ts). It refuses to run until one upload has
  gone through the signed path.
- `20261107191100_second_factor_member_tables.sql` — the restrictive "second factor when enrolled"
  policy on 49 member tables. Needs the client's second-factor gate to run before the profile and
  deactivation screens (src/App.tsx) and the Worker to answer `MFA_REQUIRED` on member routes.
