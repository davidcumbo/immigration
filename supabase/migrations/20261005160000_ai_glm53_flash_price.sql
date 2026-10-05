-- Migration: price GLM-5.3-Flash, the journey chats' model (v2 /api/ai/turn)
-- Created At: 2026-10-05
--
-- ai_begin_turn refuses a model without an active price, so this row must exist before the
-- Worker that uses the model is deployed. Workers AI list price (October 2026): $0.15 per M
-- input tokens, $0.50 per M output tokens (cached input is cheaper; billing it at the full
-- input price only ever over-estimates).

INSERT INTO public.ai_model_prices (model_id, label, input_usd_per_mtok, output_usd_per_mtok, is_active)
VALUES ('@cf/zai-org/glm-5.3-flash', 'GLM-5.3-Flash (texto, conversas da Jornada)', 0.15, 0.50, true)
ON CONFLICT (model_id) DO UPDATE
SET label = EXCLUDED.label,
    input_usd_per_mtok = EXCLUDED.input_usd_per_mtok,
    output_usd_per_mtok = EXCLUDED.output_usd_per_mtok,
    is_active = true,
    updated_at = now();
