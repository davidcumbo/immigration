-- `/api/public/ad-inventory` is part of the anonymous public surface (worker/cache/publicSurface.ts),
-- which by rule reads through SECURITY DEFINER functions with the ANON key and never holds a
-- service-role credential (scripts/security-gate.mjs enforces this). The inventory is public by
-- nature — approved ads, their advertiser's name and the main targeting parameters, which the DSA
-- requires to be shown to the people who see the ad — so the anon role may execute it.
--
-- This is exactly the grant whose absence broke v1: `public_feed_ads()` was granted to
-- `service_role` only while the Worker called it with the anon key, and `/api/public/ads` answered
-- 500 from 2026-09-27 on.
grant execute on function public.public_ad_inventory() to anon;
