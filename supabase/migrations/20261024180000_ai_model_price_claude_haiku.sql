-- Claude Haiku 5.5 answers the journey chats first when the Worker has ANTHROPIC_API_KEY
-- (worker/ai/claude.ts). ai_settle_turn bills the model that answered only when it is priced here;
-- without this row a Claude turn would be billed at the reserved GLM-5.3 price. Anthropic list
-- price for prompts up to 100K tokens (the journey prompts are far below): $0.10 in, $0.50 out.
insert into public.ai_model_prices (model_id, label, input_usd_per_mtok, output_usd_per_mtok, is_active)
values ('claude-haiku-5-5', 'Claude Haiku 5.5 (conversas da Jornada)', 0.10, 0.50, true)
on conflict (model_id) do update
  set label = excluded.label,
      input_usd_per_mtok = excluded.input_usd_per_mtok,
      output_usd_per_mtok = excluded.output_usd_per_mtok,
      is_active = true,
      updated_at = now();
