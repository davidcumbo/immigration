import { describe, expect, it } from 'vitest';
import { creditsForTokens, TYPICAL_TURN_TOKENS } from './aiUsageClient';

// The admin preview must agree with public.ai_credits_for_tokens(). These cases are the same
// numbers supabase/tests/ai_turn_authorization.mjs proves against the live database.
const GLM = { input_usd_per_mtok: 0.0605, output_usd_per_mtok: 0.4 };
const CREDIT = 0.001;

describe('creditsForTokens (admin preview of public.ai_credits_for_tokens)', () => {
  it('matches the database for the reserved and the settled amount of a turn', () => {
    expect(creditsForTokens(GLM, CREDIT, 100_000, 8_000)).toBe(10);
    expect(creditsForTokens(GLM, CREDIT, 6_000, 800)).toBe(1);
    expect(creditsForTokens(GLM, CREDIT, 1_000, 500)).toBe(1);
  });

  it('keeps a typical Panfilo turn at one credit with the seeded prices', () => {
    expect(creditsForTokens(GLM, CREDIT, TYPICAL_TURN_TOKENS.input, TYPICAL_TURN_TOKENS.output)).toBe(1);
  });

  it('never charges less than one credit, and never rounds an exact amount up', () => {
    expect(creditsForTokens(GLM, CREDIT, 0, 0)).toBe(1);
    // 2,500 output tokens at $0.40/M is exactly $0.001 = one credit.
    expect(creditsForTokens({ input_usd_per_mtok: 0, output_usd_per_mtok: 0.4 }, CREDIT, 0, 2_500)).toBe(1);
    expect(creditsForTokens({ input_usd_per_mtok: 0, output_usd_per_mtok: 0.4 }, CREDIT, 0, 2_501)).toBe(2);
  });

  it('shows nothing for an invalid credit value instead of dividing by zero', () => {
    expect(creditsForTokens(GLM, 0, 100, 100)).toBe(0);
    expect(creditsForTokens(GLM, Number.NaN, 100, 100)).toBe(0);
  });
});
