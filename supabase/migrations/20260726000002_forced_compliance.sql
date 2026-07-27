-- ============================================================================
-- Migration: Forced compliance demands (photo re-capture + GPS location)
-- Created At: 2026-07-26
--
-- An admin can oblige a user to (a) retake their profile photo with the camera,
-- or (b) share their GPS position. The blocking modal in the app is only the UI;
-- the ENFORCEMENT lives here, so deleting the modal in devtools gains nothing:
--
--   1. Users have NO write grant and NO write policy on compliance_demands —
--      only the SECURITY DEFINER RPCs below can move a demand to 'fulfilled'.
--   2. fulfill_photo_demand() refuses to close a demand unless a NEW object
--      exists in the private `compliance-photos` bucket, under that user's own
--      folder, created AFTER the demand was issued. storage.objects lives in
--      this same database, so this is a real server-side proof of capture — not
--      a client claim. The old avatar, or somebody else's file, cannot satisfy it.
--   3. fulfill_gps_demand() validates the coordinates server-side and stamps its
--      own now()/IP/country/user-agent — the client cannot backdate or forge those.
--   4. RESTRICTIVE policies at the bottom block EVERY content write on the
--      platform while a demand is pending. A user who bypasses the modal can
--      still not post, comment, message, list, book or join anything.
--
-- HONEST LIMIT: no web app can prove the pixels came from a real camera (a
-- virtual-camera driver or Chrome's fake-device flag defeats any browser API),
-- nor that the coordinates are physically true (devtools sensor override). What
-- this design guarantees is that the user must upload a FRESH image they own and
-- submit coordinates, that all evidence is preserved for the admin to review,
-- and that non-compliance is a hard functional lock rather than a dismissible popup.
--
-- NOTE on grants: this project's ALTER DEFAULT PRIVILEGES grants ALL on new
-- public tables to anon AND authenticated, so `GRANT SELECT` alone restricts
-- nothing — every table below explicitly REVOKEs the write privileges first.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ====================================================================
-- 1. TABLES
-- ====================================================================

-- 1.1 The demand issued by an admin. Users may read their own rows (the app needs
--     to know what to ask for) but can never write one — see grants in section 2.
CREATE TABLE IF NOT EXISTS public.compliance_demands (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    demand_type TEXT NOT NULL CHECK (demand_type IN ('photo', 'gps')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'fulfilled', 'cancelled')),
    reason TEXT,
    requested_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    fulfilled_at TIMESTAMPTZ,
    -- Evidence (populated only by the fulfil RPCs, never by the client directly)
    evidence_path TEXT,
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION,
    accuracy_meters DOUBLE PRECISION,
    client_ip TEXT,
    client_country TEXT,
    user_agent TEXT
);

-- One open demand per user per type: re-issuing is idempotent instead of piling up.
CREATE UNIQUE INDEX IF NOT EXISTS compliance_demands_one_pending
    ON public.compliance_demands (user_id, demand_type)
    WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS compliance_demands_user_status
    ON public.compliance_demands (user_id, status);
-- An evidence photo may back exactly one fulfilled demand (no replay of one capture).
CREATE UNIQUE INDEX IF NOT EXISTS compliance_demands_evidence_once
    ON public.compliance_demands (evidence_path)
    WHERE evidence_path IS NOT NULL;

-- 1.2 Location history. Append-only from the RPC; the admin panel reads the latest row.
CREATE TABLE IF NOT EXISTS public.user_locations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    accuracy_meters DOUBLE PRECISION,
    -- 'forced' = admin-demanded capture; 'signup' = recorded at registration.
    source TEXT NOT NULL DEFAULT 'forced' CHECK (source IN ('forced', 'signup', 'app')),
    demand_id UUID REFERENCES public.compliance_demands(id) ON DELETE SET NULL,
    client_ip TEXT,
    client_country TEXT,
    user_agent TEXT,
    captured_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS user_locations_user_captured
    ON public.user_locations (user_id, captured_at DESC);

-- ====================================================================
-- 2. GRANTS — read-only for everybody; all writes go through the RPCs
-- ====================================================================
REVOKE ALL ON public.compliance_demands FROM anon, authenticated;
REVOKE ALL ON public.user_locations     FROM anon, authenticated;
GRANT SELECT ON public.compliance_demands TO authenticated;
GRANT SELECT ON public.user_locations     TO authenticated;

ALTER TABLE public.compliance_demands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_locations     ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own compliance demands" ON public.compliance_demands;
CREATE POLICY "Users read own compliance demands"
    ON public.compliance_demands FOR SELECT TO authenticated
    USING ((select auth.uid()) = user_id OR (select public.is_admin()));

DROP POLICY IF EXISTS "Users read own locations" ON public.user_locations;
CREATE POLICY "Users read own locations"
    ON public.user_locations FOR SELECT TO authenticated
    USING ((select auth.uid()) = user_id OR (select public.is_admin()));

-- ====================================================================
-- 3. PRIVATE EVIDENCE BUCKET
-- ====================================================================
INSERT INTO storage.buckets (id, name, public)
VALUES ('compliance-photos', 'compliance-photos', false)
ON CONFLICT (id) DO NOTHING;

-- Upload is allowed ONLY into the user's own folder and ONLY while that user has
-- a pending photo demand — so the bucket can never be used as free file storage.
DROP POLICY IF EXISTS "Compliance photo upload while demanded" ON storage.objects;
CREATE POLICY "Compliance photo upload while demanded"
    ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (
        bucket_id = 'compliance-photos'
        AND (storage.foldername(name))[1] = (select auth.uid())::text
        AND EXISTS (
            SELECT 1 FROM public.compliance_demands d
            WHERE d.user_id = (select auth.uid())
              AND d.demand_type = 'photo'
              AND d.status = 'pending'
        )
    );

DROP POLICY IF EXISTS "Compliance photo read own or admin" ON storage.objects;
CREATE POLICY "Compliance photo read own or admin"
    ON storage.objects FOR SELECT TO authenticated
    USING (
        bucket_id = 'compliance-photos'
        AND ((storage.foldername(name))[1] = (select auth.uid())::text OR (select public.is_admin()))
    );

-- Evidence is immutable for the user: no UPDATE/DELETE policy is created for
-- them, so a submitted capture cannot be swapped or erased after the fact.
DROP POLICY IF EXISTS "Compliance photo admin delete" ON storage.objects;
CREATE POLICY "Compliance photo admin delete"
    ON storage.objects FOR DELETE TO authenticated
    USING (bucket_id = 'compliance-photos' AND (select public.is_admin()));

-- ====================================================================
-- 4. HELPERS
-- ====================================================================

-- Request metadata captured server-side. PostgREST exposes the real client
-- headers here; the browser cannot set x-forwarded-for/cf-ipcountry itself.
CREATE OR REPLACE FUNCTION public.request_client_meta()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_headers json; v_ip text; v_country text; v_ua text;
BEGIN
    BEGIN
        v_headers := nullif(current_setting('request.headers', true), '')::json;
    EXCEPTION WHEN others THEN
        v_headers := NULL;
    END;
    IF v_headers IS NULL THEN
        RETURN jsonb_build_object('ip', NULL, 'country', NULL, 'user_agent', NULL);
    END IF;
    v_ip      := nullif(btrim(split_part(coalesce(v_headers->>'x-forwarded-for', ''), ',', 1)), '');
    v_country := nullif(coalesce(v_headers->>'cf-ipcountry', v_headers->>'x-vercel-ip-country'), '');
    v_ua      := left(coalesce(v_headers->>'user-agent', ''), 400);
    RETURN jsonb_build_object('ip', v_ip, 'country', v_country, 'user_agent', nullif(v_ua, ''));
END;
$$;

-- True while the caller owes the platform a photo or a location.
-- Used by the RESTRICTIVE gate policies in section 6.
CREATE OR REPLACE FUNCTION public.has_pending_compliance()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.compliance_demands
        WHERE user_id = (select auth.uid()) AND status = 'pending'
    );
$$;

-- ====================================================================
-- 5. RPCs
-- ====================================================================

-- 5.1 Admin issues a demand. Idempotent: re-running while one is already open
--     returns the existing demand instead of raising on the unique index.
CREATE OR REPLACE FUNCTION public.admin_request_compliance(
    p_user_id UUID,
    p_type TEXT,
    p_reason TEXT DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_admin UUID; v_id UUID;
BEGIN
    v_admin := auth.uid();
    IF v_admin IS NULL OR NOT public.is_admin() THEN
        RAISE EXCEPTION 'Apenas um administrador pode exigir verificação.' USING ERRCODE = '42501';
    END IF;
    IF p_type NOT IN ('photo', 'gps') THEN
        RAISE EXCEPTION 'Tipo de exigência inválido.' USING ERRCODE = '22023';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id) THEN
        RAISE EXCEPTION 'Utilizador não encontrado.' USING ERRCODE = 'P0002';
    END IF;

    SELECT id INTO v_id FROM public.compliance_demands
     WHERE user_id = p_user_id AND demand_type = p_type AND status = 'pending';

    IF v_id IS NULL THEN
        INSERT INTO public.compliance_demands (user_id, demand_type, reason, requested_by)
        VALUES (p_user_id, p_type, p_reason, v_admin)
        RETURNING id INTO v_id;
    END IF;

    RETURN jsonb_build_object('success', true, 'demand_id', v_id, 'type', p_type);
END;
$$;

-- 5.2 Admin withdraws a pending demand (unlocks the account without compliance).
CREATE OR REPLACE FUNCTION public.admin_cancel_compliance(p_demand_id UUID)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_rows INT;
BEGIN
    IF auth.uid() IS NULL OR NOT public.is_admin() THEN
        RAISE EXCEPTION 'Apenas um administrador pode cancelar uma exigência.' USING ERRCODE = '42501';
    END IF;
    UPDATE public.compliance_demands
       SET status = 'cancelled'
     WHERE id = p_demand_id AND status = 'pending';
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    RETURN jsonb_build_object('success', v_rows > 0);
END;
$$;

-- 5.3 The user closes a photo demand. Every claim is verified against
--     storage.objects — the only thing the client controls is which of ITS OWN
--     freshly uploaded objects to point at.
CREATE OR REPLACE FUNCTION public.fulfill_photo_demand(
    p_evidence_path TEXT,
    p_avatar_url TEXT
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
    v_uid UUID;
    v_demand public.compliance_demands%ROWTYPE;
    v_meta jsonb;
    v_uploaded_at TIMESTAMPTZ;
BEGIN
    v_uid := auth.uid();
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Não autorizado.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_demand FROM public.compliance_demands
     WHERE user_id = v_uid AND demand_type = 'photo' AND status = 'pending'
     FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Não existe nenhuma exigência de foto pendente.' USING ERRCODE = 'P0002';
    END IF;

    -- The evidence must sit in the caller's own folder of the private bucket.
    IF p_evidence_path IS NULL OR p_evidence_path !~ ('^' || v_uid::text || '/') THEN
        RAISE EXCEPTION 'Caminho da evidência inválido.' USING ERRCODE = '42501';
    END IF;

    -- ...and must have been created AFTER the demand was issued. This is what
    -- makes an existing/old photo useless for closing the demand.
    SELECT created_at INTO v_uploaded_at
      FROM storage.objects
     WHERE bucket_id = 'compliance-photos' AND name = p_evidence_path;
    IF v_uploaded_at IS NULL THEN
        RAISE EXCEPTION 'A foto não foi recebida pelo servidor.' USING ERRCODE = 'P0002';
    END IF;
    IF v_uploaded_at < v_demand.requested_at THEN
        RAISE EXCEPTION 'A foto tem de ser capturada depois do pedido.' USING ERRCODE = '22023';
    END IF;

    -- The new avatar must be an object this user uploaded through /api/upload: the key is
    -- namespaced `avatars/<user id>/<file>`. Anchored end-to-end so neither a foreign host
    -- path segment nor a query-string trick can smuggle in somebody else's image.
    IF p_avatar_url IS NULL
       OR p_avatar_url !~ ('^(https?://[^/?#]+)?/media/avatars/' || v_uid::text || '/[A-Za-z0-9._-]+$') THEN
        RAISE EXCEPTION 'URL de avatar inválido.' USING ERRCODE = '42501';
    END IF;

    v_meta := public.request_client_meta();

    UPDATE public.profiles SET avatar_url = p_avatar_url WHERE id = v_uid;

    UPDATE public.compliance_demands
       SET status         = 'fulfilled',
           fulfilled_at   = now(),
           evidence_path  = p_evidence_path,
           client_ip      = v_meta->>'ip',
           client_country = v_meta->>'country',
           user_agent     = v_meta->>'user_agent'
     WHERE id = v_demand.id;

    RETURN jsonb_build_object('success', true, 'demand_id', v_demand.id);
END;
$$;

-- 5.4 The user closes a GPS demand. Coordinates are range-checked here and the
--     timestamp/IP/country are stamped server-side, so none of them can be forged
--     by editing the request body.
CREATE OR REPLACE FUNCTION public.fulfill_gps_demand(
    p_latitude DOUBLE PRECISION,
    p_longitude DOUBLE PRECISION,
    p_accuracy DOUBLE PRECISION DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
    v_uid UUID;
    v_demand public.compliance_demands%ROWTYPE;
    v_meta jsonb;
BEGIN
    v_uid := auth.uid();
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Não autorizado.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_demand FROM public.compliance_demands
     WHERE user_id = v_uid AND demand_type = 'gps' AND status = 'pending'
     FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Não existe nenhuma exigência de localização pendente.' USING ERRCODE = 'P0002';
    END IF;

    IF p_latitude IS NULL OR p_longitude IS NULL
       OR p_latitude  NOT BETWEEN -90  AND 90
       OR p_longitude NOT BETWEEN -180 AND 180
       -- Null Island: what a stubbed-out geolocation shim returns.
       OR (abs(p_latitude) < 0.0001 AND abs(p_longitude) < 0.0001) THEN
        RAISE EXCEPTION 'Coordenadas inválidas.' USING ERRCODE = '22023';
    END IF;

    -- A fix coarser than ~200 km is an IP-level guess, not a device position.
    IF p_accuracy IS NOT NULL AND (p_accuracy <= 0 OR p_accuracy > 200000) THEN
        RAISE EXCEPTION 'Precisão da localização insuficiente.' USING ERRCODE = '22023';
    END IF;

    v_meta := public.request_client_meta();

    INSERT INTO public.user_locations (
        user_id, latitude, longitude, accuracy_meters, source, demand_id,
        client_ip, client_country, user_agent
    ) VALUES (
        v_uid, p_latitude, p_longitude, p_accuracy, 'forced', v_demand.id,
        v_meta->>'ip', v_meta->>'country', v_meta->>'user_agent'
    );

    UPDATE public.compliance_demands
       SET status          = 'fulfilled',
           fulfilled_at    = now(),
           latitude        = p_latitude,
           longitude       = p_longitude,
           accuracy_meters = p_accuracy,
           client_ip       = v_meta->>'ip',
           client_country  = v_meta->>'country',
           user_agent      = v_meta->>'user_agent'
     WHERE id = v_demand.id;

    RETURN jsonb_build_object('success', true, 'demand_id', v_demand.id);
END;
$$;

-- Postgres grants EXECUTE to PUBLIC on every new function, and revoking from anon alone
-- leaves that PUBLIC grant in place — so revoke PUBLIC first, then grant back deliberately.
REVOKE EXECUTE ON FUNCTION public.admin_request_compliance(UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_cancel_compliance(UUID) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.fulfill_photo_demand(TEXT, TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.fulfill_gps_demand(DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.has_pending_compliance() FROM PUBLIC, anon;
-- Never callable by a client: it only exists to be invoked from inside the fulfil RPCs,
-- which run as their definer and therefore keep access.
REVOKE EXECUTE ON FUNCTION public.request_client_meta() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.admin_request_compliance(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_cancel_compliance(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfill_photo_demand(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfill_gps_demand(DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION) TO authenticated;
-- The RESTRICTIVE gate policies call this as the invoking user, so it must stay executable.
GRANT EXECUTE ON FUNCTION public.has_pending_compliance() TO authenticated;

-- ====================================================================
-- 6. THE LOCK — RESTRICTIVE gate on every content write
-- ====================================================================
-- RESTRICTIVE policies are ANDed with the existing permissive ones, so this adds
-- a veto without touching (or needing to know) any current policy. While a demand
-- is pending the user simply cannot write anything: bypassing the modal buys nothing.
--
-- Deliberately NOT gated: admin_user_messages and reports (a locked user must
-- still be able to reach support), profiles (the fulfil RPC writes the avatar and
-- runs as definer anyway), and the compliance tables themselves.
-- SAFETY: only tables that ALREADY have RLS enabled are touched. Turning RLS on here for a
-- table that never had it would deny every access (no permissive policy exists to allow it)
-- and take the feature down — so such tables are reported instead, never silently switched.
DO $$
DECLARE
    t TEXT;
    v_rls_on BOOLEAN;
    skipped TEXT[] := '{}';
    gated TEXT[] := ARRAY[
        'posts', 'comments', 'post_reactions', 'stories', 'turismo_posts',
        'turismo_journeys', 'direct_messages', 'messages', 'group_members',
        'group_topics', 'market_items', 'market_purchases', 'bookings',
        'reviews', 'jobs', 'accommodations', 'services', 'blog_posts',
        'menu_requests', 'saved_items', 'activation_requests'
    ];
BEGIN
    FOREACH t IN ARRAY gated LOOP
        IF to_regclass('public.' || t) IS NULL THEN
            CONTINUE;
        END IF;

        SELECT relrowsecurity INTO v_rls_on
          FROM pg_class WHERE oid = to_regclass('public.' || t);

        IF NOT v_rls_on THEN
            skipped := skipped || t;
            CONTINUE;
        END IF;

        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'compliance_gate_insert_' || t, t);
        EXECUTE format(
            'CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated '
            'WITH CHECK (NOT (select public.has_pending_compliance()))',
            'compliance_gate_insert_' || t, t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'compliance_gate_update_' || t, t);
        EXECUTE format(
            'CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated '
            'USING (NOT (select public.has_pending_compliance()))',
            'compliance_gate_update_' || t, t);
    END LOOP;

    IF array_length(skipped, 1) IS NOT NULL THEN
        RAISE WARNING 'compliance gate NOT applied (RLS disabled on these tables): %',
            array_to_string(skipped, ', ');
    END IF;
END $$;

-- ====================================================================
-- 7. ADMIN VISIBILITY — the journey profile
-- ====================================================================
-- journey_profiles only had "Users can manage their own journey profile", so the
-- admin panel read nothing back. Admins get read-only access; writes stay with the owner.
DROP POLICY IF EXISTS "Admins can view journey profiles" ON public.journey_profiles;
CREATE POLICY "Admins can view journey profiles"
    ON public.journey_profiles FOR SELECT TO authenticated
    USING ((select public.is_admin()));

-- ====================================================================
-- 8. RELOAD THE API SCHEMA CACHE
-- ====================================================================
-- PostgREST caches the schema; without this the new RPCs answer
-- "Could not find the function public.admin_request_compliance(...) in the schema cache"
-- until the cache happens to refresh on its own.
NOTIFY pgrst, 'reload schema';
