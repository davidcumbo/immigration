-- Migration: journey documents — a storage key that can be saved, and AI verdicts nobody can forge
-- Created At: 2026-10-04
--
-- 1. THE UPLOAD BUG. The Documents tab stored each file's private R2 key
--    ("private/journey/<uid>/<file>") in journey_documents.image_url. The platform text trigger
--    validates every column whose name ends in "url" as a URL (http(s):// or a "/" path), so every
--    upload was refused with 22023 after the file had already reached R2 — no document had a file.
--    The key now lives in storage_key, bound to its owner by a CHECK; image_url keeps real URLs only.
--
-- 2. FORGEABLE VERDICTS (plan F3). The browser wrote status/is_completed itself after the AI call,
--    and the table grants UPDATE on every column, so anyone could mark a document "approved"
--    without any analysis. The trustworthy fields are now ai_verified + ai_review_id, written only
--    by journey_record_ai_review(), which accepts a verdict only with an HMAC signature from the
--    Worker (key in Vault as 'journey_ai_review_signing_key', the same value as the Worker secret
--    AI_REVIEW_SIGNING_KEY). A trigger keeps every other write from raising them; a new file voids
--    the old verdict. The Worker has no service-role key and calls as the user, which is exactly
--    why a signature (and not a role check) is what tells the two apart.
--
-- Purely additive for existing callers: status, ai_feedback, ai_suggestions and is_completed stay
-- writable by the owner as before.

-- ====================================================================
-- 1. STORAGE KEY
-- ====================================================================
ALTER TABLE public.journey_documents ADD COLUMN IF NOT EXISTS storage_key TEXT;

ALTER TABLE public.journey_documents DROP CONSTRAINT IF EXISTS journey_documents_storage_key_owner;
ALTER TABLE public.journey_documents ADD CONSTRAINT journey_documents_storage_key_owner CHECK (
    storage_key IS NULL
    OR (
        storage_key ~ '^private/journey/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,200}$'
        AND storage_key LIKE 'private/journey/' || user_id::text || '/%'
    )
);

COMMENT ON COLUMN public.journey_documents.storage_key IS
    'Private R2 key of the uploaded file (private/journey/<owner>/<file>). Shown through short-lived signed URLs only.';

-- ====================================================================
-- 2. SIGNED AI REVIEWS
-- ====================================================================
CREATE TABLE IF NOT EXISTS public.journey_document_ai_reviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id UUID NOT NULL REFERENCES public.journey_documents(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    verdict TEXT NOT NULL CHECK (verdict IN ('approved', 'rejected', 'needs_correction')),
    feedback TEXT NOT NULL CHECK (char_length(feedback) BETWEEN 1 AND 6000),
    suggestions JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(suggestions) = 'array' AND jsonb_array_length(suggestions) <= 10),
    model_id TEXT NOT NULL CHECK (char_length(model_id) BETWEEN 3 AND 120),
    prompt_version TEXT NOT NULL CHECK (char_length(prompt_version) BETWEEN 3 AND 64),
    storage_key TEXT NOT NULL,
    file_sha256 TEXT NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
    issued_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS journey_document_ai_reviews_document_idx ON public.journey_document_ai_reviews (document_id, created_at DESC);
CREATE INDEX IF NOT EXISTS journey_document_ai_reviews_user_idx ON public.journey_document_ai_reviews (user_id);

ALTER TABLE public.journey_document_ai_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.journey_document_ai_reviews FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.journey_document_ai_reviews TO authenticated;

DROP POLICY IF EXISTS journey_document_ai_reviews_select_own ON public.journey_document_ai_reviews;
CREATE POLICY journey_document_ai_reviews_select_own ON public.journey_document_ai_reviews
    FOR SELECT TO authenticated
    USING (user_id = (SELECT auth.uid()));

ALTER TABLE public.journey_documents
    ADD COLUMN IF NOT EXISTS ai_verified BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS ai_review_id UUID REFERENCES public.journey_document_ai_reviews(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS journey_documents_ai_review_id_idx ON public.journey_documents (ai_review_id);

-- ====================================================================
-- 3. GUARD: only journey_record_ai_review() may raise the verdict
-- ====================================================================
CREATE OR REPLACE FUNCTION public.journey_documents_guard_ai_verdict()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF current_setting('app.journey_ai_review_writer', true) = 'on' THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' THEN
        NEW.ai_verified := false;
        NEW.ai_review_id := NULL;
        RETURN NEW;
    END IF;

    -- A different file voids whatever was concluded about the old one.
    IF NEW.storage_key IS DISTINCT FROM OLD.storage_key OR NEW.image_url IS DISTINCT FROM OLD.image_url THEN
        NEW.ai_verified := false;
        NEW.ai_review_id := NULL;
        RETURN NEW;
    END IF;

    -- Lowering is always allowed (and is what ON DELETE SET NULL does); raising never is.
    IF NEW.ai_review_id IS NOT NULL AND NEW.ai_review_id IS DISTINCT FROM OLD.ai_review_id THEN
        NEW.ai_review_id := OLD.ai_review_id;
    END IF;
    IF NEW.ai_verified AND NOT OLD.ai_verified THEN
        NEW.ai_verified := false;
    END IF;
    IF NEW.ai_review_id IS NULL THEN
        NEW.ai_verified := false;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS journey_documents_guard_ai_verdict_trigger ON public.journey_documents;
CREATE TRIGGER journey_documents_guard_ai_verdict_trigger
    BEFORE INSERT OR UPDATE ON public.journey_documents
    FOR EACH ROW EXECUTE FUNCTION public.journey_documents_guard_ai_verdict();

REVOKE ALL ON FUNCTION public.journey_documents_guard_ai_verdict() FROM PUBLIC, anon, authenticated;

-- ====================================================================
-- 4. journey_record_ai_review — accepts a verdict only with the Worker's signature
-- ====================================================================
-- Signed text (the Worker builds the same string, byte for byte):
--   'journey-ai-review-v1' | document_id | user_id | storage_key | issued_at_ms | p_review
-- p_review is the exact JSON text that was signed (parsed here only after verification), so no
-- JSON re-serialisation can ever make the two sides disagree.
CREATE OR REPLACE FUNCTION public.journey_record_ai_review(
    p_document_id UUID,
    p_storage_key TEXT,
    p_issued_at_ms BIGINT,
    p_review TEXT,
    p_signature TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_doc public.journey_documents%ROWTYPE;
    v_key TEXT;
    v_expected TEXT;
    v_review JSONB;
    v_verdict TEXT;
    v_feedback TEXT;
    v_suggestions JSONB;
    v_review_id UUID;
    v_now_ms BIGINT := (extract(epoch FROM clock_timestamp()) * 1000)::BIGINT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Não autorizado.' USING ERRCODE = '42501';
    END IF;
    IF p_signature IS NULL OR p_signature !~ '^[0-9a-f]{64}$' OR p_review IS NULL OR octet_length(p_review) > 32000 THEN
        RAISE EXCEPTION 'Veredito inválido.' USING ERRCODE = '22023';
    END IF;
    -- A signature is good for five minutes, so a captured one cannot be replayed later.
    IF p_issued_at_ms IS NULL OR p_issued_at_ms < v_now_ms - 300000 OR p_issued_at_ms > v_now_ms + 60000 THEN
        RAISE EXCEPTION 'Veredito expirado.' USING ERRCODE = '22023';
    END IF;

    SELECT decrypted_secret INTO v_key FROM vault.decrypted_secrets WHERE name = 'journey_ai_review_signing_key' LIMIT 1;
    IF v_key IS NULL OR char_length(v_key) < 32 THEN
        RAISE EXCEPTION 'Assinatura de vereditos não configurada.' USING ERRCODE = '55000';
    END IF;

    v_expected := encode(
        extensions.hmac(
            convert_to(concat_ws('|', 'journey-ai-review-v1', p_document_id::text, v_uid::text, p_storage_key, p_issued_at_ms::text, p_review), 'UTF8'),
            convert_to(v_key, 'UTF8'),
            'sha256'
        ),
        'hex'
    );
    IF v_expected <> p_signature THEN
        RAISE EXCEPTION 'Assinatura inválida.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_doc FROM public.journey_documents WHERE id = p_document_id FOR UPDATE;
    IF NOT FOUND OR v_doc.user_id <> v_uid THEN
        RAISE EXCEPTION 'Documento não encontrado.' USING ERRCODE = 'P0002';
    END IF;
    -- The verdict is about one file: if it was replaced meanwhile, this verdict is not about it.
    IF v_doc.storage_key IS DISTINCT FROM p_storage_key THEN
        RAISE EXCEPTION 'O ficheiro mudou entretanto.' USING ERRCODE = '40001';
    END IF;

    v_review := p_review::jsonb;
    v_verdict := v_review ->> 'status';
    v_feedback := v_review ->> 'feedback';
    v_suggestions := COALESCE(v_review -> 'suggestions', '[]'::jsonb);

    INSERT INTO public.journey_document_ai_reviews (document_id, user_id, verdict, feedback, suggestions, model_id,
                                                    prompt_version, storage_key, file_sha256, issued_at)
    VALUES (p_document_id, v_uid, v_verdict, v_feedback, v_suggestions, v_review ->> 'model_id',
            v_review ->> 'prompt_version', p_storage_key, v_review ->> 'file_sha256', to_timestamp(p_issued_at_ms / 1000.0))
    RETURNING id INTO v_review_id;

    PERFORM set_config('app.journey_ai_review_writer', 'on', true);
    UPDATE public.journey_documents
    SET ai_verified = (v_verdict = 'approved'),
        ai_review_id = v_review_id,
        status = v_verdict,
        ai_feedback = to_jsonb(v_feedback),
        ai_suggestions = v_suggestions,
        analysis_result = left(v_feedback, 2000),
        is_completed = (v_verdict = 'approved')
    WHERE id = p_document_id;
    PERFORM set_config('app.journey_ai_review_writer', 'off', true);

    RETURN jsonb_build_object('success', true, 'review_id', v_review_id, 'verdict', v_verdict, 'ai_verified', v_verdict = 'approved');
END;
$$;

REVOKE ALL ON FUNCTION public.journey_record_ai_review(UUID, TEXT, BIGINT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.journey_record_ai_review(UUID, TEXT, BIGINT, TEXT, TEXT) TO authenticated;

-- ====================================================================
-- 5. PRICE for the vision model the review uses today
-- ====================================================================
-- Same conservative estimate as the other Google row (see 20261003120000): confirm in Admin > Créditos.
INSERT INTO public.ai_model_prices (model_id, label, input_usd_per_mtok, output_usd_per_mtok) VALUES
    ('google-ai-studio/gemini-3.5-flash', 'Gemini 3.5 Flash (visão, estimativa)', 0.30, 2.50)
ON CONFLICT (model_id) DO NOTHING;
