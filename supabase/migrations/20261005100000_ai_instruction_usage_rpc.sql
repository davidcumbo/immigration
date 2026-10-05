-- Migration: brain usage logged through a validating RPC (plan F10)
-- Created At: 2026-10-05
--
-- journey_ai_instruction_usage feeds the two usage charts in Admin > Panfilo.ai Intelligence.
-- Its INSERT policy is WITH CHECK (true), so any signed-in user could write rows with any title
-- and any feature and bend those charts. From now on usage is recorded only through
-- log_ai_instruction_usage(): it takes instruction ids, keeps only ACTIVE instructions, copies
-- their titles from the table itself, and accepts only the features that embed the brain.
--
-- This migration only adds the function. The direct INSERT is withdrawn by the next migration
-- (20261005100100), applied once the code that calls this function is live — withdrawing it
-- first would make the live pages' logging fail until the deploy.

CREATE OR REPLACE FUNCTION public.log_ai_instruction_usage(p_instruction_ids UUID[], p_feature TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_count INTEGER;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Não autorizado.' USING ERRCODE = '42501';
    END IF;
    IF p_feature IS NULL OR p_feature NOT IN (
        'discovery_chat', 'interview_chat', 'document_analysis', 'document_generation',
        'interview_prep', 'situation_analysis', 'auto_list_documents'
    ) THEN
        RAISE EXCEPTION 'Funcionalidade desconhecida.' USING ERRCODE = '22023';
    END IF;
    IF p_instruction_ids IS NULL OR cardinality(p_instruction_ids) = 0 THEN
        RETURN 0;
    END IF;
    IF cardinality(p_instruction_ids) > 100 THEN
        RAISE EXCEPTION 'Demasiadas instruções.' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.journey_ai_instruction_usage (instruction_id, instruction_title, ai_feature)
    SELECT i.id, i.title, p_feature
    FROM public.journey_ai_instructions i
    WHERE i.id = ANY (p_instruction_ids) AND i.is_active;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.log_ai_instruction_usage(UUID[], TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_ai_instruction_usage(UUID[], TEXT) TO authenticated;
