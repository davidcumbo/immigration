-- Claude Haiku 5.5 bills the whole request at a higher rate once the prompt passes
-- 100,000 tokens (Anthropic list: $0.50 in / $2.50 out). One short rate undercharged
-- those turns. ai_begin_turn and ai_settle_turn both price through this function,
-- so the hold and the charge follow the rate of the token count they are given.

alter table public.ai_model_prices
  add column if not exists long_context_tokens integer,
  add column if not exists long_input_usd_per_mtok numeric(12, 6),
  add column if not exists long_output_usd_per_mtok numeric(12, 6);

alter table public.ai_model_prices drop constraint if exists ai_model_prices_long_context_check;
alter table public.ai_model_prices
  add constraint ai_model_prices_long_context_check check (
    (long_context_tokens is null and long_input_usd_per_mtok is null and long_output_usd_per_mtok is null)
    or (long_context_tokens > 0 and long_input_usd_per_mtok > 0 and long_output_usd_per_mtok > 0)
  );

update public.ai_model_prices
set long_context_tokens = 100000,
    long_input_usd_per_mtok = 0.50,
    long_output_usd_per_mtok = 2.50,
    updated_at = now()
where model_id = 'claude-haiku-5-5';

create or replace function public.ai_credits_for_tokens(p_model_id text, p_input_tokens bigint, p_output_tokens bigint)
returns int
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
    v_price public.ai_model_prices%rowtype;
    v_credit_value numeric;
    v_input_rate numeric;
    v_output_rate numeric;
    v_cost numeric;
begin
    select * into v_price from public.ai_model_prices where model_id = p_model_id;
    if not found then
        raise exception 'Modelo de IA sem preço configurado: %', p_model_id using errcode = 'P0002';
    end if;
    select credit_value_usd into v_credit_value from public.ai_settings where id;

    -- A prompt past the threshold is priced entirely at the long rate, not only the excess.
    if v_price.long_context_tokens is not null and greatest(p_input_tokens, 0) > v_price.long_context_tokens then
        v_input_rate := v_price.long_input_usd_per_mtok;
        v_output_rate := v_price.long_output_usd_per_mtok;
    else
        v_input_rate := v_price.input_usd_per_mtok;
        v_output_rate := v_price.output_usd_per_mtok;
    end if;

    v_cost := (greatest(p_input_tokens, 0) * v_input_rate + greatest(p_output_tokens, 0) * v_output_rate) / 1000000.0;
    return greatest(1, ceil(v_cost / v_credit_value))::int;
end;
$$;

revoke all on function public.ai_credits_for_tokens(text, bigint, bigint) from public, anon, authenticated;
