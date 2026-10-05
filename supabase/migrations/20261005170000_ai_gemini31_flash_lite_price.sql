-- Migration: price Gemini 3.1 Flash-Lite, the journey's vision model (document review and the
-- interview officer looking at a document)
-- Created At: 2026-10-05
--
-- ai_begin_turn refuses a model without an active price, so this row must exist before the
-- Worker that uses the model is deployed. An ESTIMATE at the Flash-Lite tier's list price
-- ($0.10 per M input tokens, $0.40 per M output tokens), like the 3.5 Flash row before it;
-- Admin > Créditos > Tarifas de IA corrects it without a deploy.

INSERT INTO public.ai_model_prices (model_id, label, input_usd_per_mtok, output_usd_per_mtok, is_active)
VALUES ('google-ai-studio/gemini-3.1-flash-lite', 'Gemini 3.1 Flash-Lite (visão, estimativa)', 0.10, 0.40, true)
ON CONFLICT (model_id) DO UPDATE
SET label = EXCLUDED.label,
    input_usd_per_mtok = EXCLUDED.input_usd_per_mtok,
    output_usd_per_mtok = EXCLUDED.output_usd_per_mtok,
    is_active = true,
    updated_at = now();
