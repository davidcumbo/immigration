import { describe, expect, it, vi } from 'vitest';
import type { RpcResult } from '../../supabaseRpc';
import { runTool, type ExecutorDeps } from './executor';
import { MEMBER_OPS_TOOLS } from './memberOps';
import { TOOL_DEFINITIONS, type MentoringUpcoming, type ToolDeps } from './registry';

const USER = '11111111-1111-4111-8111-111111111111';
const SECRET = 'a-worker-secret-that-is-long-enough-0123456789';
const NOW = 1_800_000_000_000;
const JOB = '5e4f6a7b-8c9d-4e0f-1a2b-3c4d5e6f7a8b';

const ok = (data: unknown): RpcResult => ({ ok: true, status: 200, data });

function harness(rpcs: Record<string, RpcResult> = {}) {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const tools: ToolDeps = {
    userId: USER,
    language: 'en',
    now: () => NOW,
    select: async () => ok([]),
    rpc: async (fn, args) => {
      calls.push({ fn, args });
      return rpcs[fn] ?? { ok: false, status: 503, data: null };
    },
    openJobs: async () => [],
    list: async () => [],
    travelProviders: () => [],
    mentoringVideoOpen: () => false,
    mentoringUpcoming: async (): Promise<MentoringUpcoming> => ({ enabled: false, available: true, sessions: [] }),
    timeZone: 'Europe/Lisbon',
    bookingSlots: async () => null,
  };
  const deps: ExecutorDeps = {
    tools,
    secret: SECRET,
    now: () => NOW,
    allowRate: vi.fn(async () => true),
    entitlements: vi.fn(async () => ({ features: { job_matching: true, dashboard_assistant: true, ai_briefing: true } })),
  };
  return { deps, calls };
}

describe('member ops tools', () => {
  it('are on the Social Panfilo catalog', () => {
    const names = MEMBER_OPS_TOOLS.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining([
      'get_week_checklist', 'apply_to_job', 'save_listing', 'cancel_booking', 'reschedule_booking',
      'attach_documents_to_quote_request', 'join_community_group', 'seed_post_arrival_plan',
      'save_dependent', 'buy_market_product', 'book_travel_option',
    ]));
    expect(names.every((name) => TOOL_DEFINITIONS.some((t) => t.name === name))).toBe(true);
    expect(MEMBER_OPS_TOOLS.filter((t) => t.kind === 'write').every((t) => t.consequential)).toBe(true);
  });

  it('requires a confirmation card before applying to a job', async () => {
    const { deps, calls } = harness();
    const proposed = await runTool({ name: 'apply_to_job', args: { job_id: JOB, title: 'Nurse' } }, deps);
    expect(proposed).toMatchObject({ status: 'confirmation_required', name: 'apply_to_job' });
    expect(calls).toEqual([]);
  });

  it('applies after confirmation', async () => {
    const args = { job_id: JOB, title: 'Nurse' };
    const { deps: prepDeps } = harness();
    const proposal = await runTool({ name: 'apply_to_job', args }, prepDeps);
    expect(proposal).toMatchObject({ status: 'confirmation_required' });
    if (proposal.status !== 'confirmation_required') throw new Error('expected proposal');
    const { deps, calls } = harness({ talent_apply: ok({ ok: true }) });
    const saved = await runTool({ name: 'apply_to_job', args: proposal.args, confirmToken: proposal.token }, deps);
    expect(saved).toMatchObject({ status: 'ok', name: 'apply_to_job' });
    expect(calls[0]).toEqual({ fn: 'talent_apply', args: expect.objectContaining({ p_job_id: JOB }) });
  });

  it('refuses travel booking when no provider is contracted', async () => {
    const { deps } = harness();
    const outcome = await runTool({ name: 'book_travel_option', args: { kind: 'flight' } }, deps);
    expect(outcome).toMatchObject({ status: 'error', code: 'unavailable' });
    expect(String((outcome as { message?: string }).message ?? '')).toMatch(/fornecedor|provider|ainda não|pending/i);
  });
});
