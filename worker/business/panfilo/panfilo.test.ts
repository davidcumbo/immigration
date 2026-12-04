import { afterEach, describe, expect, it, vi } from 'vitest';
import { isConversationKind } from '../../ai/validation';
import { AI_SERVER_SAFETY_RULES } from '../../ai/safety';
import type { ModelMessage, TurnModelCall } from '../../ai/turn';
import type { ToolRound } from '../../ai/toolTurn';
import { buildBusinessSystemPrompt, contextForPrompt, getBusinessOpening, isBusinessPanfiloLanguage } from './prompt';
import { BUSINESS_CHAT_CARD_KIND_SET } from './chatCardKinds';
import {
  BUSINESS_TOOL_DEFINITIONS,
  businessToolsFor,
  confirmationSubject,
  runBusinessTool,
  type BusinessExecutorDeps,
} from './tools';
import { businessConversationKind, businessPanfiloPlan, businessToolNotes, keepBusinessLinks, knownBusinessPaths } from './turn';
import { beginBusinessTurn, releaseBusinessTurn, settleBusinessTurn } from './usage';
import { newToolLoopState } from '../../ai/toolTurn';

const ORG = '33333333-3333-4333-8333-333333333333';
const OTHER_ORG = '55555555-5555-4555-8555-555555555555';
const USER = '11111111-1111-4111-8111-111111111111';
const JOB = '66666666-6666-4666-8666-666666666666';
const PROFILE = '77777777-7777-4777-8777-777777777777';
const SECRET = 'business-panfilo-test-secret-0123456789';
const GLM = '@cf/zai-org/glm-5.3-flash';
const noSleep = async () => {};

afterEach(() => {
  vi.restoreAllMocks();
});

type RpcAnswer = { ok: boolean; status: number; data: any };

function rpcMock(answers: Record<string, RpcAnswer | ((args: Record<string, unknown>) => RpcAnswer)>) {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const rpc = vi.fn(async (fn: string, args: Record<string, unknown>) => {
    calls.push({ fn, args });
    const answer = answers[fn];
    if (!answer) throw new Error(`unexpected rpc ${fn}`);
    return typeof answer === 'function' ? answer(args) : answer;
  });
  return { rpc, calls };
}

function executor(rpc: BusinessExecutorDeps['tools']['rpc'], overrides: Partial<BusinessExecutorDeps> = {}, orgId = ORG): BusinessExecutorDeps {
  return {
    tools: { orgId, userId: USER, language: 'pt', rpc },
    secret: SECRET,
    now: () => 1_800_000_000_000,
    allowRate: async () => true,
    offered: new Set(BUSINESS_TOOL_DEFINITIONS.map((tool) => tool.name)),
    ...overrides,
  };
}

const DRAFT = {
  title: 'Guia turístico em Lisboa',
  description: 'Acompanhar grupos de viajantes em Lisboa, em português e inglês, com horário flexível.',
  employment_type: 'FULL_TIME',
  workplace: 'ONSITE',
  country_code: 'PT',
};

describe('the organization’s money: begin, settle, release', () => {
  it('reserves on the organization with the turn’s figures and reads the hold back', async () => {
    const { rpc, calls } = rpcMock({
      business_ai_begin_turn: { ok: true, status: 200, data: { success: true, reservation_id: 'r-1', held_units: 3, source: 'plan', limit_hit: null, status: { session: { used: 3 } } } },
    });
    const result = await beginBusinessTurn(ORG, { feature: 'glm_chat', modelId: GLM, estimatedInputTokens: 6000.7, maxOutputTokens: 4096 }, rpc);
    expect(result).toEqual({ ok: true, reservationId: 'r-1', heldUnits: 3, source: 'plan', limitHit: null, usage: { session: { used: 3 } } });
    expect(calls).toEqual([{ fn: 'business_ai_begin_turn', args: { p_org_id: ORG, p_feature: 'glm_chat', p_model_id: GLM, p_estimated_input_tokens: 6000, p_max_output_tokens: 4096 } }]);
  });

  it('reads the allowance refusal in the member’s own shape, and the compliance veto', async () => {
    const detail = JSON.stringify({ limit_type: 'week', resets_at: '2026-11-09T00:00:00Z', plan_code: 'visa', plan_name: 'VISA', session_limit: 300, weekly_limit: 2500, weekly_advanced_limit: 250, cost: 3, balance: 0 });
    const limited = await beginBusinessTurn(ORG, { feature: 'glm_chat', modelId: GLM, estimatedInputTokens: 10, maxOutputTokens: 10 },
      rpcMock({ business_ai_begin_turn: { ok: false, status: 400, data: { code: 'D0005', details: detail } } }).rpc);
    expect(limited).toEqual({
      ok: false, kind: 'limit', status: 429,
      limit: { type: 'week', resetsAt: '2026-11-09T00:00:00Z', planCode: 'visa', planName: 'VISA', sessionLimit: 300, weeklyLimit: 2500, weeklyAdvancedLimit: 250, cost: 3, balance: 0 },
    });
    expect(await beginBusinessTurn(ORG, { feature: 'glm_chat', modelId: GLM, estimatedInputTokens: 10, maxOutputTokens: 10 },
      rpcMock({ business_ai_begin_turn: { ok: false, status: 400, data: { code: 'D0006' } } }).rpc)).toEqual({ ok: false, kind: 'compliance', status: 423 });
  });

  it('fails closed: a switch turned off or an unknown error is "unavailable", never a go-ahead', async () => {
    for (const data of [{ code: '42501', message: 'business: Panfilo.ai for business is not open yet' }, { code: 'XX000' }, null]) {
      const result = await beginBusinessTurn(ORG, { feature: 'glm_chat', modelId: GLM, estimatedInputTokens: 10, maxOutputTokens: 10 },
        rpcMock({ business_ai_begin_turn: { ok: false, status: 403, data } }).rpc);
      expect(result).toEqual({ ok: false, kind: 'unavailable', status: 503 });
    }
    const thrown = await beginBusinessTurn(ORG, { feature: 'glm_chat', modelId: GLM, estimatedInputTokens: 10, maxOutputTokens: 10 }, async () => { throw new Error('network'); });
    expect(thrown).toEqual({ ok: false, kind: 'unavailable', status: 503 });
  });

  it('settles what the provider counted and retries only what can succeed later', async () => {
    let attempts = 0;
    const flaky = vi.fn(async () => {
      attempts += 1;
      return attempts < 3 ? { ok: false, status: 503, data: null } : { ok: true, status: 200, data: { success: true, settled_units: 1, returned_units: 2, already_settled: false, usage: { session: { used: 1 } } } };
    });
    expect(await settleBusinessTurn({ reservationId: 'r-1', inputTokens: 5000, outputTokens: 300, modelId: GLM, promptVersion: 'v' }, flaky, noSleep))
      .toEqual({ ok: true, settledUnits: 1, returnedUnits: 2, alreadySettled: false, usage: { session: { used: 1 } } });
    expect(flaky).toHaveBeenCalledTimes(3);
    expect(flaky.mock.calls[0]).toEqual(['business_ai_settle_turn', {
      p_reservation_id: 'r-1', p_input_tokens: 5000, p_output_tokens: 300, p_model_id: GLM, p_tokens_estimated: false, p_prompt_version: 'v',
    }]);
    // PostgREST reports "not found" (P0002) as a 500: a final answer, not retried.
    const notFound = vi.fn(async () => ({ ok: false, status: 500, data: { code: 'P0002', message: 'business: not found' } }));
    expect(await releaseBusinessTurn('r-x', 'no answer', notFound, noSleep)).toEqual({ ok: false, status: 500 });
    expect(notFound).toHaveBeenCalledTimes(1);
  });
});

describe('the tools: as the member, by product, no personal data for the model', () => {
  it('offers only the tools of the products that are on', () => {
    const core = [
      'get_community_pulse', 'get_audience_insights',
      'list_emigration_cases', 'get_emigration_case', 'list_pending_case_approvals', 'search_emigration_regulations',
      'get_case_desk', 'open_case_from_lead', 'queue_case_draft',
      'search_regulations', 'get_case', 'create_case', 'extract_document', 'validate_document', 'request_document', 'generate_form_draft', 'check_deadlines',
      'search_flights', 'search_hotels', 'create_booking_draft', 'send_client_message', 'create_invoice', 'request_payment', 'create_calendar_event', 'escalate_to_human',
    ];
    expect(businessToolsFor({ market: true }).map((tool) => tool.name)).toEqual([
      'get_sales_overview', 'list_products', 'save_product_draft', 'get_product', 'update_product',
      'publish_product', 'pause_product', 'list_orders', ...core,
    ]);
    expect(businessToolsFor({ talent: true, relocation: false }).map((tool) => tool.name)).toEqual([
      'get_hiring_overview', 'search_talents', 'save_job_draft', 'list_applications', 'get_application',
      'evaluate_application', 'move_application_stage', 'publish_job', ...core,
    ]);
    expect(businessToolsFor({ ads: true }).map((tool) => tool.name)).toEqual([
      'get_ads_overview', 'list_ads_campaigns', 'list_ads', 'save_campaign_draft', 'list_ads_creatives', 'get_ads_campaign',
      'save_creative_draft', 'attach_creatives_to_campaign', 'submit_campaign_draft',
      'list_ads_ad_sets', 'list_ads_leads', 'get_ads_report', 'get_ads_billing', 'list_ads_team', 'get_ads_account',
      'pause_ads_campaign', 'withdraw_ads_campaign', 'change_ads_campaign_budget', 'update_ads_campaign',
      'update_ads_creative', 'link_ads_account', 'unlink_ads_account', 'request_ads_verification',
      ...core,
    ]);
    // Community pulse + audience + case tools: offered whatever is on.
    expect(businessToolsFor(null).map((tool) => tool.name)).toEqual(core);
    // Business has its own tools: none of the member's journey tools.
    expect(BUSINESS_TOOL_DEFINITIONS.map((tool) => tool.name)).not.toContain('get_relocation_plan');
  });

  it('runs a read with the organization id, as the member', async () => {
    const { rpc, calls } = rpcMock({ business_market_summary: { ok: true, status: 200, data: { listings: { active: 2 }, orders: {}, revenue: { total: 120, last_30_days: 40 }, top_products: [] } } });
    const outcome = await runBusinessTool({ name: 'get_sales_overview', args: {} }, executor(rpc));
    expect(outcome.status).toBe('ok');
    expect(calls).toEqual([{ fn: 'business_market_summary', args: { p_org_id: ORG } }]);
  });

  it('refuses a tool that is not offered here, unknown arguments, and a spent rate', async () => {
    const { rpc } = rpcMock({});
    expect(await runBusinessTool({ name: 'get_sales_overview', args: {} }, executor(rpc, { offered: new Set(['get_hiring_overview']) })))
      .toMatchObject({ status: 'refused', code: 'unknown_tool' });
    expect(await runBusinessTool({ name: 'get_relocation_plan', args: {} }, executor(rpc))).toMatchObject({ status: 'refused', code: 'unknown_tool' });
    expect(await runBusinessTool({ name: 'list_products', args: { status: 'deleted' } }, executor(rpc))).toMatchObject({ status: 'refused', code: 'invalid_args' });
    expect(await runBusinessTool({ name: 'get_sales_overview', args: { org_id: OTHER_ORG } }, executor(rpc))).toMatchObject({ status: 'refused', code: 'invalid_args' });
    expect(await runBusinessTool({ name: 'get_sales_overview', args: {} }, executor(rpc, { allowRate: async () => false }))).toMatchObject({ status: 'refused', code: 'rate_limited' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('gives the model professional facts and a link for each talent — never a name, photo, company or city', async () => {
    const card = {
      id: PROFILE, full_name: 'Maria Exemplo', headline: 'Guia turística bilingue', photo: 'https://cdn/x.jpg', city: 'Porto', country_code: 'PT',
      target_country_codes: ['ES'], open_to_relocation: true, needs_visa_sponsorship: false, remote_availability: 'HYBRID',
      skills: ['Turismo', 'Inglês'], languages: [{ language: 'English', level: 'C1' }], experience: { job_title: 'Guia', company: 'Empresa X', is_current: true },
    };
    const { rpc, calls } = rpcMock({ business_talent_search: { ok: true, status: 200, data: [card] } });
    const outcome = await runBusinessTool({ name: 'search_talents', args: { query: 'guia', target_country: 'ES', open_to_relocation: true } }, executor(rpc));
    expect(calls[0]).toEqual({ fn: 'business_talent_search', args: { p_org_id: ORG, p_query: 'guia', p_country: null, p_target: 'ES', p_language: null, p_relocation: true, p_limit: 10 } });
    const tool = BUSINESS_TOOL_DEFINITIONS.find((entry) => entry.name === 'search_talents')!;
    const forModel = JSON.stringify(tool.forModel!(outcome.status === 'ok' ? outcome.result : null));
    expect(forModel).toContain(`/talents/${PROFILE}`);
    expect(forModel).toContain('Guia turística bilingue');
    for (const secret of ['Maria', 'Exemplo', 'cdn/x.jpg', 'Empresa X', 'Porto']) expect(forModel).not.toContain(secret);
  });

  it('reads the audience as the member, for one destination, in groups of 20 or more only', async () => {
    const { rpc, calls } = rpcMock({ business_audience_insights: { ok: true, status: 200, data: {
      min_group: 20, rounded_down_to: 10, computed_at: '2026-11-06T03:36:00Z', destination: 'PT', members_going: 340,
      members_by_country: [{ country: 'BR', members: 210 }], members_by_interest: [{ interest: 'study', members: 120 }],
      talents_targeting: 60, talent_skills: [{ skill: 'tourism', profiles: 30 }], members_by_destination: null, talents_by_target: null, talent_languages: null,
    } } });
    const outcome = await runBusinessTool({ name: 'get_audience_insights', args: { destination_country: 'PT' } }, executor(rpc));
    expect(calls).toEqual([{ fn: 'business_audience_insights', args: { p_org_id: ORG, p_destination: 'PT' } }]);
    const tool = BUSINESS_TOOL_DEFINITIONS.find((entry) => entry.name === 'get_audience_insights')!;
    expect(tool.forModel!(outcome.status === 'ok' ? outcome.result : null)).toEqual({
      smallest_group: 20, rounded_down_to: 10, as_of: '2026-11-06', destination: 'PT', members_going: 340,
      members_by_country: [{ country: 'BR', members: 210 }], members_by_interest: [{ interest: 'study', members: 120 }],
      talents_targeting: 60, talent_skills: [{ skill: 'tourism', profiles: 30 }],
    });
    expect(await runBusinessTool({ name: 'get_audience_insights', args: { destination_country: 'Portugal' } }, executor(rpc))).toMatchObject({ status: 'refused', code: 'invalid_args' });
  });

  it('keeps the employees’ names out of the relocation figures', () => {
    const tool = BUSINESS_TOOL_DEFINITIONS.find((entry) => entry.name === 'get_relocation_overview')!;
    const projected = JSON.stringify(tool.forModel!({ cases: { open: 2 }, upcoming: [{ id: JOB, employee_name: 'João Silva', destination_country: 'DE', target_date: '2026-12-01', stage: 'visa' }] }));
    expect(projected).not.toContain('João');
    expect(projected).toContain(`/advocacia/casos/${JOB}`);
  });

  it('turns a database refusal into a short tool error in the migration’s own words', async () => {
    const { rpc } = rpcMock({ business_market_summary: { ok: false, status: 403, data: { code: '42501', message: 'business: your role does not allow this' } } });
    expect(await runBusinessTool({ name: 'get_sales_overview', args: {} }, executor(rpc)))
      .toEqual({ status: 'error', name: 'get_sales_overview', code: 'unavailable', message: 'Your role does not allow this' });
  });
});

const ACCOUNT = '88888888-8888-4888-8888-888888888888';
const CAMPAIGN = '99999999-9999-4999-8999-999999999999';
const PRODUCT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const PRODUCT_DRAFT = {
  name: 'Guia de visto Schengen',
  description: 'PDF com o checklist actualizado para o visto Schengen, em português.',
  subcategory: 'livros_ebooks',
  price: 19.9,
  is_digital: true,
};

const CAMPAIGN_DRAFT = {
  account_id: ACCOUNT,
  name: 'Estudantes para Portugal',
  objective: 'TRAFFIC',
  budget_type: 'DAILY',
  budget_cents: 2500,
  destination_countries: ['PT'],
  contexts: ['STUDY_ABROAD', 'INTERNATIONAL_EDUCATION'],
};

describe('a job draft: proposed on a card, saved only with the member’s confirmation', () => {
  it('first answers with a card and a token, and writes nothing', async () => {
    const { rpc } = rpcMock({});
    const outcome = await runBusinessTool({ name: 'save_job_draft', args: DRAFT }, executor(rpc));
    expect(outcome).toMatchObject({ status: 'confirmation_required', name: 'save_job_draft', args: DRAFT, target: 'job:guia turístico em lisboa' });
    if (outcome.status !== 'confirmation_required') throw new Error('expected a proposal');
    expect(outcome.summary).toBe('Guardar a vaga «Guia turístico em Lisboa» como rascunho em Vagas (não é publicada)');
    expect(outcome.token).toMatch(/^\d{10,16}\.[0-9a-f]{64}$/);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('saves the draft for exactly the confirmed arguments, in this organization', async () => {
    const proposal = await runBusinessTool({ name: 'save_job_draft', args: DRAFT }, executor(rpcMock({}).rpc));
    if (proposal.status !== 'confirmation_required') throw new Error('expected a proposal');
    const { rpc, calls } = rpcMock({ business_talent_save_job: { ok: true, status: 200, data: { id: JOB } } });
    const saved = await runBusinessTool({ name: 'save_job_draft', args: DRAFT, confirmToken: proposal.token }, executor(rpc));
    expect(saved).toEqual({ status: 'ok', name: 'save_job_draft', kind: 'write', result: { id: JOB, status: 'DRAFT', link: `/jobs/${JOB}/edit` } });
    expect(calls).toHaveLength(1);
    expect(calls[0].args).toMatchObject({ p_org_id: ORG, p_job_id: null, p_title: DRAFT.title, p_country_code: 'PT', p_closes_at: null, p_salary_min: null });
  });

  it('refuses the token for other arguments, another organization or another member', async () => {
    const proposal = await runBusinessTool({ name: 'save_job_draft', args: DRAFT }, executor(rpcMock({}).rpc));
    if (proposal.status !== 'confirmation_required') throw new Error('expected a proposal');
    const { rpc } = rpcMock({});
    expect(await runBusinessTool({ name: 'save_job_draft', args: { ...DRAFT, title: 'Outra vaga qualquer' }, confirmToken: proposal.token }, executor(rpc)))
      .toMatchObject({ status: 'refused', code: 'confirmation_invalid' });
    expect(await runBusinessTool({ name: 'save_job_draft', args: DRAFT, confirmToken: proposal.token }, executor(rpc, {}, OTHER_ORG)))
      .toMatchObject({ status: 'refused', code: 'confirmation_invalid' });
    const otherMember = executor(rpc);
    otherMember.tools = { ...otherMember.tools, userId: '22222222-2222-4222-8222-222222222222' };
    expect(await runBusinessTool({ name: 'save_job_draft', args: DRAFT, confirmToken: proposal.token }, otherMember))
      .toMatchObject({ status: 'refused', code: 'confirmation_invalid' });
    expect(rpc).not.toHaveBeenCalled();
    expect(confirmationSubject(ORG, USER)).not.toBe(confirmationSubject(OTHER_ORG, USER));
  });

  it('never proposes a job with a link or an e-mail, or a salary without its currency and period', async () => {
    const { rpc } = rpcMock({});
    expect(await runBusinessTool({ name: 'save_job_draft', args: { ...DRAFT, description: `${DRAFT.description} Envie o CV para rh@empresa.pt` } }, executor(rpc)))
      .toMatchObject({ status: 'error', code: 'invalid' });
    expect(await runBusinessTool({ name: 'save_job_draft', args: { ...DRAFT, salary_min: 1200 } }, executor(rpc)))
      .toMatchObject({ status: 'error', code: 'invalid' });
  });
});

describe('a product draft: proposed on a card, saved only with confirmation', () => {
  it('first answers with a card and writes nothing', async () => {
    const { rpc } = rpcMock({});
    const outcome = await runBusinessTool({ name: 'save_product_draft', args: PRODUCT_DRAFT }, executor(rpc));
    expect(outcome).toMatchObject({ status: 'confirmation_required', name: 'save_product_draft', target: 'product:guia de visto schengen' });
    if (outcome.status !== 'confirmation_required') throw new Error('expected a proposal');
    expect(outcome.summary).toContain('Guia de visto Schengen');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('saves a digital product draft after confirmation', async () => {
    const proposal = await runBusinessTool({ name: 'save_product_draft', args: PRODUCT_DRAFT }, executor(rpcMock({}).rpc));
    if (proposal.status !== 'confirmation_required') throw new Error('expected a proposal');
    const { rpc, calls } = rpcMock({ business_market_save_listing: { ok: true, status: 200, data: { id: PRODUCT, status: 'draft' } } });
    const saved = await runBusinessTool({ name: 'save_product_draft', args: PRODUCT_DRAFT, confirmToken: proposal.token }, executor(rpc));
    expect(saved).toEqual({ status: 'ok', name: 'save_product_draft', kind: 'write', result: { id: PRODUCT, status: 'draft', link: `/market/${PRODUCT}` } });
    expect(calls[0].args.p_listing).toMatchObject({ name: PRODUCT_DRAFT.name, is_digital: true, currency: 'E', subcategory: 'livros_ebooks' });
  });

  it('refuses a physical product without a country', async () => {
    const { rpc } = rpcMock({});
    expect(await runBusinessTool({
      name: 'save_product_draft',
      args: { ...PRODUCT_DRAFT, is_digital: false },
    }, executor(rpc))).toMatchObject({ status: 'error', code: 'invalid' });
  });
});

describe('an Ads campaign draft: proposed on a card, saved only with confirmation', () => {
  it('gives the model the account ids from the overview', () => {
    const tool = BUSINESS_TOOL_DEFINITIONS.find((entry) => entry.name === 'get_ads_overview')!;
    const projected = tool.forModel!({
      accounts: [{
        id: ACCOUNT, name: 'YO', status: 'active', currency: 'USD', my_role: 'OWNER',
        active_campaigns: 0, campaigns_total: 4, campaigns_by_status: { DRAFT: 2, COMPLETED: 2 },
        creatives_total: 2, ads_total: 4, spend_month_cents: 0,
      }],
      linkable: [],
    }) as { accounts: Array<{ id: string | null; campaigns_total: number | null; creatives_total: number | null; ads_total: number | null }> };
    expect(projected.accounts[0]).toMatchObject({ id: ACCOUNT, campaigns_total: 4, creatives_total: 2, ads_total: 4 });
  });

  it('first answers with a card after checking Ads access, and writes nothing yet', async () => {
    const { rpc, calls } = rpcMock({
      business_ads_account_summary: { ok: true, status: 200, data: { id: ACCOUNT, status: 'active' } },
    });
    const outcome = await runBusinessTool({ name: 'save_campaign_draft', args: CAMPAIGN_DRAFT }, executor(rpc));
    expect(outcome).toMatchObject({ status: 'confirmation_required', name: 'save_campaign_draft' });
    if (outcome.status !== 'confirmation_required') throw new Error('expected a proposal');
    expect(outcome.summary).toContain('Estudantes para Portugal');
    expect(calls.map((c) => c.fn)).toEqual(['business_ads_account_summary']);
  });

  it('refuses to mint a card when the member is not on the Ads account', async () => {
    const { rpc } = rpcMock({
      business_ads_account_summary: { ok: false, status: 404, data: { code: 'P0002', message: 'business: not found' } },
    });
    expect(await runBusinessTool({ name: 'save_campaign_draft', args: CAMPAIGN_DRAFT }, executor(rpc)))
      .toMatchObject({ status: 'error', code: 'not_found', message: expect.stringMatching(/can_draft_campaign/i) });
  });

  it('saves the draft on the linked account after confirmation', async () => {
    const proposal = await runBusinessTool(
      { name: 'save_campaign_draft', args: CAMPAIGN_DRAFT },
      executor(rpcMock({ business_ads_account_summary: { ok: true, status: 200, data: { id: ACCOUNT } } }).rpc),
    );
    if (proposal.status !== 'confirmation_required') throw new Error('expected a proposal');
    const { rpc, calls } = rpcMock({
      business_ads_account_summary: { ok: true, status: 200, data: { id: ACCOUNT } },
      business_ads_save_campaign_draft: { ok: true, status: 200, data: { id: CAMPAIGN, status: 'DRAFT', account_id: ACCOUNT, version: 1 } },
    });
    const saved = await runBusinessTool({ name: 'save_campaign_draft', args: CAMPAIGN_DRAFT, confirmToken: proposal.token }, executor(rpc));
    expect(saved).toEqual({
      status: 'ok', name: 'save_campaign_draft', kind: 'write',
      result: { id: CAMPAIGN, account_id: ACCOUNT, status: 'DRAFT', surface: 'ads' },
    });
    expect(calls.map((c) => c.fn)).toEqual(['business_ads_account_summary', 'business_ads_save_campaign_draft']);
    expect(calls[1].args).toMatchObject({
      p_org_id: ORG, p_account_id: ACCOUNT,
      p_draft: expect.objectContaining({
        name: 'Estudantes para Portugal', objective: 'TRAFFIC', budget_type: 'DAILY', budget_cents: 2500,
        ad_set: expect.objectContaining({
          placement_mode: 'AUTO',
          targeting: { destination_countries: ['PT'], contexts: ['STUDY_ABROAD', 'INTERNATIONAL_EDUCATION'] },
        }),
      }),
    });
  });

  it('refuses a bad account id or an end before the start', async () => {
    const { rpc } = rpcMock({
      business_ads_account_summary: { ok: true, status: 200, data: { id: ACCOUNT } },
    });
    expect(await runBusinessTool({ name: 'save_campaign_draft', args: { ...CAMPAIGN_DRAFT, account_id: 'not-a-uuid' } }, executor(rpc)))
      .toMatchObject({ status: 'refused', code: 'invalid_args' });
    expect(await runBusinessTool({
      name: 'save_campaign_draft',
      args: { ...CAMPAIGN_DRAFT, start_at: '2026-12-10T00:00:00Z', end_at: '2026-12-01T00:00:00Z' },
    }, executor(rpc))).toMatchObject({ status: 'error', code: 'invalid' });
  });
});

describe('an Ads creative: proposed on a card, saved only with media + confirmation', () => {
  const CREATIVE = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const MEDIA = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const CREATIVE_DRAFT = {
    account_id: ACCOUNT,
    name: 'Study in Lisbon',
    headline: 'Study in Lisbon',
    primary_text: 'Open day for international students.',
    cta: 'LEARN_MORE',
    destination_url: 'https://a-consulting.pt/',
  };

  it('proposes without writing, and refuses confirm without media_asset_id', async () => {
    const { rpc, calls } = rpcMock({
      business_ads_account_summary: { ok: true, status: 200, data: { id: ACCOUNT } },
    });
    const proposal = await runBusinessTool({ name: 'save_creative_draft', args: CREATIVE_DRAFT }, executor(rpc));
    expect(proposal).toMatchObject({ status: 'confirmation_required', name: 'save_creative_draft' });
    if (proposal.status !== 'confirmation_required') throw new Error('expected a proposal');
    expect(calls.map((c) => c.fn)).toEqual(['business_ads_account_summary']);
    expect(await runBusinessTool({
      name: 'save_creative_draft', args: CREATIVE_DRAFT, confirmToken: proposal.token,
    }, executor(rpc))).toMatchObject({ status: 'error', code: 'invalid' });
  });

  it('saves the creative after confirmation with media_asset_id', async () => {
    const withMedia = { ...CREATIVE_DRAFT, media_asset_id: MEDIA };
    const proposal = await runBusinessTool(
      { name: 'save_creative_draft', args: withMedia },
      executor(rpcMock({ business_ads_account_summary: { ok: true, status: 200, data: { id: ACCOUNT } } }).rpc),
    );
    if (proposal.status !== 'confirmation_required') throw new Error('expected a proposal');
    const { rpc, calls } = rpcMock({
      business_ads_account_summary: { ok: true, status: 200, data: { id: ACCOUNT } },
      business_ads_save_creative: { ok: true, status: 200, data: { id: CREATIVE, account_id: ACCOUNT } },
    });
    const saved = await runBusinessTool({ name: 'save_creative_draft', args: withMedia, confirmToken: proposal.token }, executor(rpc));
    expect(saved).toEqual({
      status: 'ok', name: 'save_creative_draft', kind: 'write',
      result: { id: CREATIVE, account_id: ACCOUNT, surface: 'ads' },
    });
    expect(calls.map((c) => c.fn)).toEqual(['business_ads_account_summary', 'business_ads_save_creative']);
    expect(calls[1].args).toMatchObject({
      p_org_id: ORG, p_account_id: ACCOUNT,
      p_draft: expect.objectContaining({ name: 'Study in Lisbon', media_asset_id: MEDIA, cta: 'LEARN_MORE' }),
    });
  });

  it('attaches creatives and submits only after confirmation', async () => {
    const attachArgs = {
      account_id: ACCOUNT, campaign_id: CAMPAIGN, creative_ids: [CREATIVE], expected_version: 1,
    };
    const proposal = await runBusinessTool({ name: 'attach_creatives_to_campaign', args: attachArgs }, executor(rpcMock({}).rpc));
    expect(proposal).toMatchObject({ status: 'confirmation_required' });
    if (proposal.status !== 'confirmation_required') throw new Error('expected a proposal');
    const { rpc } = rpcMock({
      business_ads_attach_creatives: { ok: true, status: 200, data: { id: CAMPAIGN, account_id: ACCOUNT, version: 2 } },
    });
    expect(await runBusinessTool({ name: 'attach_creatives_to_campaign', args: attachArgs, confirmToken: proposal.token }, executor(rpc)))
      .toMatchObject({ status: 'ok', result: { id: CAMPAIGN, account_id: ACCOUNT, version: 2, status: 'DRAFT' } });

    const submitArgs = { account_id: ACCOUNT, campaign_id: CAMPAIGN, expected_version: 2, name: 'Students PT' };
    const submitProposal = await runBusinessTool({ name: 'submit_campaign_draft', args: submitArgs }, executor(rpcMock({}).rpc));
    if (submitProposal.status !== 'confirmation_required') throw new Error('expected a proposal');
    const submitRpc = rpcMock({
      business_ads_submit_campaign: { ok: true, status: 200, data: { id: CAMPAIGN, account_id: ACCOUNT, status: 'PENDING_REVIEW' } },
    }).rpc;
    expect(await runBusinessTool({ name: 'submit_campaign_draft', args: submitArgs, confirmToken: submitProposal.token }, executor(submitRpc)))
      .toMatchObject({ status: 'ok', result: { id: CAMPAIGN, status: 'PENDING_REVIEW' } });
  });
});

describe('Ads ops the member asks for: pause, edit creative, link — only after a card', () => {
  const CREATIVE = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

  it('pauses only after confirmation', async () => {
    const args = { account_id: ACCOUNT, campaign_id: CAMPAIGN, paused: true, name: 'GTV' };
    const proposal = await runBusinessTool({ name: 'pause_ads_campaign', args }, executor(rpcMock({}).rpc));
    expect(proposal).toMatchObject({ status: 'confirmation_required', name: 'pause_ads_campaign' });
    if (proposal.status !== 'confirmation_required') throw new Error('expected a proposal');
    const { rpc, calls } = rpcMock({
      business_ads_set_campaign_paused: { ok: true, status: 200, data: { id: CAMPAIGN, account_id: ACCOUNT, paused: true } },
    });
    expect(await runBusinessTool({ name: 'pause_ads_campaign', args, confirmToken: proposal.token }, executor(rpc)))
      .toMatchObject({ status: 'ok', result: { id: CAMPAIGN, paused: true, surface: 'ads' } });
    expect(calls[0]).toEqual({
      fn: 'business_ads_set_campaign_paused',
      args: { p_org_id: ORG, p_account_id: ACCOUNT, p_campaign_id: CAMPAIGN, p_paused: true },
    });
  });

  it('updates a creative without requiring a new image', async () => {
    const args = {
      account_id: ACCOUNT,
      creative_id: CREATIVE,
      name: 'Emigracao',
      headline: 'VIDA NA EUROPA',
      primary_text: 'Updated',
      cta: 'VIEW_PROFILE',
      destination_url: 'https://a-consulting.pt/',
    };
    const proposal = await runBusinessTool({ name: 'update_ads_creative', args }, executor(rpcMock({}).rpc));
    if (proposal.status !== 'confirmation_required') throw new Error('expected a proposal');
    const { rpc, calls } = rpcMock({
      business_ads_update_creative: { ok: true, status: 200, data: { id: CREATIVE, account_id: ACCOUNT } },
    });
    expect(await runBusinessTool({ name: 'update_ads_creative', args, confirmToken: proposal.token }, executor(rpc)))
      .toMatchObject({ status: 'ok', result: { id: CREATIVE, account_id: ACCOUNT } });
    expect(calls[0].args.p_draft).not.toHaveProperty('media_asset_id');
  });

  it('links an Ads account only after confirmation', async () => {
    const args = { account_id: ACCOUNT, name: 'YO' };
    const proposal = await runBusinessTool({ name: 'link_ads_account', args }, executor(rpcMock({}).rpc));
    expect(proposal).toMatchObject({ status: 'confirmation_required' });
    if (proposal.status !== 'confirmation_required') throw new Error('expected a proposal');
    const { rpc, calls } = rpcMock({
      business_ads_link_account: { ok: true, status: 200, data: { ok: true } },
    });
    expect(await runBusinessTool({ name: 'link_ads_account', args, confirmToken: proposal.token }, executor(rpc)))
      .toMatchObject({ status: 'ok', result: { linked: true, account_id: ACCOUNT } });
    expect(calls[0].fn).toBe('business_ads_link_account');
  });
});

describe('the answer’s links and the conversation', () => {
  it('keeps one conversation per organization, under a kind the object accepts', () => {
    const kind = businessConversationKind(ORG.toUpperCase());
    expect(kind).toBe('biz_3333333333334333833333333333');
    expect(kind).toHaveLength(32);
    expect(isConversationKind(kind)).toBe(true);
    expect(businessConversationKind(OTHER_ORG)).not.toBe(kind);
  });

  it('keeps the organization’s own pages the data named, and turns every other link into its words', () => {
    const known = knownBusinessPaths([`{"link":"/jobs/${JOB}"}`]);
    const text = [
      `[Vaga](/jobs/${JOB})`, '[Talentos](/talents)', `[Outra](/jobs/${OTHER_ORG})`, '[Site](https://evil.example)', '[JS](javascript:alert(1))',
    ].join(' ');
    expect(keepBusinessLinks(text, known)).toBe(`[Vaga](/jobs/${JOB}) [Talentos](/talents) Outra Site JS`);
  });

  it('notes the cards first, then what was read, under the registry’s own names', () => {
    const state = newToolLoopState();
    state.proposals.push({ tool: 'save_job_draft', summary: 'Guardar a vaga', args: DRAFT, token: 't', expiresAt: 1 } as any);
    state.toolResults.push({ tool: 'get_sales_overview', result: '{"revenue":1}' }, { tool: 'made_up', result: '{}' });
    const notes = businessToolNotes(state)!;
    expect(notes.split('\n')[0]).toContain('save_job_draft');
    expect(notes).toContain('get_sales_overview: {"revenue":1}');
    expect(notes).toContain('unknown: {}');
  });
});

describe('the prompt', () => {
  const context = {
    organization: { name: 'A Travel', type: 'TRAVEL_AGENCY', country: 'PT' },
    my_role: 'ANALYST',
    talent: { open_jobs: [{ id: JOB, title: 'Tour guide', applications: 3 }] },
    market: { top_products: [{ id: PROFILE, name: 'Lisbon tour', sold: 9 }] },
    products_on: { talent: true, market: true, relocation: false, ads: false },
  };

  it('reads the organization as data, turns ids into its own links, and answers in the member’s language', () => {
    const prompt = buildBusinessSystemPrompt({ language: 'fr', now: 'lundi', context, withTools: true, toolNames: ['get_sales_overview'], toolResults: [], proposals: [], earlierToolNotes: [], toolsUnavailable: false });
    expect(prompt).toContain('Write in French');
    expect(prompt).toContain(`"link":"/jobs/${JOB}"`);
    expect(prompt).toContain(`"link":"/market/${PROFILE}"`);
    expect(prompt).not.toContain(`"id":"${JOB}"`);
    expect(prompt).toContain('never rank, score, rate, shortlist or reject an individual');
    expect(prompt).toContain('TOOLS (get_sales_overview)');
    expect(prompt).toContain('INCLUSIVE VOICE');
    expect(prompt).toContain('WHAT WE DO TOGETHER');
    expect(prompt).toContain('THIS organization');
    expect(prompt).toContain('never HIMMIH headquarters');
    expect(getBusinessOpening('pt')).toContain('parte da vossa equipa');
    expect(getBusinessOpening('en')).toContain('part of your team');
    expect(getBusinessOpening('pt')).not.toContain('equipa HIMMIH Business');
    expect(buildBusinessSystemPrompt({ language: 'fr', now: 'lundi', context, withTools: false, toolNames: ['x'], toolResults: [], proposals: [], earlierToolNotes: [], toolsUnavailable: false })).not.toContain('TOOLS (');
  });

  it('bounds what the organization sends', () => {
    const huge = { organization: { name: 'x'.repeat(20_000) } };
    expect(contextForPrompt(huge).length).toBeLessThanOrEqual(6_000);
    expect(getBusinessOpening('pt')).toContain('Business Agent');
    expect(getBusinessOpening('pt')).toContain('Somos o Panfilo.ai');
    expect(getBusinessOpening('pt')).toContain('vamos começar');
    expect(getBusinessOpening('xx')).toBe(getBusinessOpening('en'));
  });

  it('speaks Kiswahili, a HIMMIH Business language, and nothing it does not offer', () => {
    expect(getBusinessOpening('sw')).toContain('Wakala wa Biashara');
    expect(isBusinessPanfiloLanguage('sw')).toBe(true);
    expect(isBusinessPanfiloLanguage('de')).toBe(false);
    expect(isBusinessPanfiloLanguage('toString')).toBe(false);
    const prompt = buildBusinessSystemPrompt({ language: 'sw', now: 'Ijumaa', context: {}, withTools: false, toolNames: [], toolResults: [], proposals: [], earlierToolNotes: [], toolsUnavailable: false });
    expect(prompt).toContain('Write in standard Swahili (Kiswahili sanifu)');
    expect(buildBusinessSystemPrompt({ language: 'de', now: 'x', context: {}, withTools: false, toolNames: [], toolResults: [], proposals: [], earlierToolNotes: [], toolsUnavailable: false })).toContain('Write in English');
  });
});

describe('the turn plan', () => {
  function sse(text: string): Response {
    const body = `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 900, completion_tokens: 30 } })}\n\ndata: [DONE]\n\n`;
    return new Response(body, { status: 200 });
  }

  function planDeps(context: Record<string, unknown>, rounds: ToolRound[] = []) {
    const calls: ModelMessage[][] = [];
    const toolCalls: Array<{ tools: unknown[] }> = [];
    const runTool = vi.fn(async () => ({ status: 'ok' as const, name: 'get_sales_overview', kind: 'read' as const, result: { revenue: { total: 99 } } }));
    return {
      calls,
      toolCalls,
      runTool,
      deps: {
        modelId: GLM,
        callModel: vi.fn(async ({ conversation }: { conversation: ModelMessage[] }): Promise<TurnModelCall> => {
          calls.push(conversation);
          return { upstream: sse('Resposta.'), stage: 'primary:journey', modelId: GLM };
        }),
        callModelWithTools: vi.fn(async (input: { tools: unknown[] }) => {
          toolCalls.push({ tools: input.tools });
          return rounds.shift() ?? { ok: true, calls: [], text: null, usage: null };
        }),
        runTool,
        boundHistory: (messages: any) => messages,
        error: (status: number, message: string) => new Response(JSON.stringify({ error: message }), { status }),
        context,
      },
    };
  }

  it('with no product on, still offers the audience figures; a question that needs no tool is simply answered', async () => {
    const { deps, calls, toolCalls } = planDeps({ organization: { name: 'A Travel' }, products_on: {} });
    const plan = businessPanfiloPlan({ language: 'pt', now: 'agora', orgId: ORG }, deps);
    expect(plan.kind).toBe(businessConversationKind(ORG));
    expect(plan.assistant).toBe('business');
    expect(plan.opening).toBe(getBusinessOpening('pt'));
    const prepared = await plan.prepare([], 'Como vão as vendas?', []);
    if (prepared instanceof Response) throw new Error('expected a turn');
    expect(prepared.reservation.feature).toBe('glm_chat');
    await prepared.call();
    expect((toolCalls[0].tools as Array<{ function: { name: string } }>).map((tool) => tool.function.name)).toEqual([
      'get_community_pulse', 'get_audience_insights',
      'list_emigration_cases', 'get_emigration_case', 'list_pending_case_approvals', 'search_emigration_regulations',
      'get_case_desk', 'open_case_from_lead', 'queue_case_draft',
      'search_regulations', 'get_case', 'create_case', 'extract_document', 'validate_document', 'request_document', 'generate_form_draft', 'check_deadlines',
      'search_flights', 'search_hotels', 'create_booking_draft', 'send_client_message', 'create_invoice', 'request_payment', 'create_calendar_event', 'escalate_to_human',
    ]);
    expect(calls).toHaveLength(1);
    expect(calls[0][0].content.startsWith(AI_SERVER_SAFETY_RULES)).toBe(true);
    expect(calls[0][0].content).toContain('Write in European Portuguese');
    expect(calls[0][1]).toEqual({ role: 'user', content: 'Como vão as vendas?' });
  });

  it('with the shop on, offers its tools, runs what the model asks, and answers from the result', async () => {
    const { deps, calls, toolCalls, runTool } = planDeps({ products_on: { market: true } }, [
      { ok: true, calls: [{ id: 'c1', name: 'get_sales_overview', arguments: '{}' }], text: null, usage: { inputTokens: 100, outputTokens: 10 } },
      { ok: true, calls: [], text: null, usage: { inputTokens: 120, outputTokens: 5 } },
    ]);
    const plan = businessPanfiloPlan({ language: 'en', now: 'now', orgId: ORG }, deps);
    const prepared = await plan.prepare([], 'How are sales?', []);
    if (prepared instanceof Response) throw new Error('expected a turn');
    const call = await prepared.call();
    expect((toolCalls[0].tools as Array<{ function: { name: string } }>).map((tool) => tool.function.name)).toEqual([
      'get_sales_overview', 'list_products', 'save_product_draft', 'get_product', 'update_product',
      'publish_product', 'pause_product', 'list_orders', 'get_community_pulse', 'get_audience_insights',
      'list_emigration_cases', 'get_emigration_case', 'list_pending_case_approvals', 'search_emigration_regulations',
      'get_case_desk', 'open_case_from_lead', 'queue_case_draft',
      'search_regulations', 'get_case', 'create_case', 'extract_document', 'validate_document', 'request_document', 'generate_form_draft', 'check_deadlines',
      'search_flights', 'search_hotels', 'create_booking_draft', 'send_client_message', 'create_invoice', 'request_payment', 'create_calendar_event', 'escalate_to_human',
    ]);
    expect(runTool).toHaveBeenCalledWith('get_sales_overview', {});
    expect(call.extraUsage).toEqual({ inputTokens: 220, outputTokens: 15 });
    // The answer call offers no tools and carries the tool's result.
    expect(calls[0][0].content).toContain('TOOL RESULTS IN THIS ANSWER');
    expect(calls[0][0].content).not.toContain('TOOLS (');
    expect(prepared.toolNotes?.()).toContain('get_sales_overview');
  });

  it('refuses an empty question before anything is reserved', async () => {
    const { deps } = planDeps({ products_on: {} });
    const plan = businessPanfiloPlan({ language: 'en', now: 'now', orgId: ORG }, { ...deps, boundHistory: () => [] });
    const prepared = await plan.prepare([], 'x', []);
    expect(prepared).toBeInstanceOf(Response);
    expect((prepared as Response).status).toBe(400);
  });
});

describe('Business chat confirmation cards', () => {
  it('renders every consequential write tool — none silently return null in ProposalCard', () => {
    const consequential = BUSINESS_TOOL_DEFINITIONS
      .filter((tool) => tool.consequential)
      .map((tool) => tool.name)
      .sort();
    const missing = consequential.filter((name) => !BUSINESS_CHAT_CARD_KIND_SET.has(name));
    expect(missing, `add to chatCardKinds.ts + ProposalCard labels: ${missing.join(', ')}`).toEqual([]);
    // Case desk writes that used to be minted but invisible in chat:
    for (const name of [
      'create_case', 'request_document', 'generate_form_draft', 'send_client_message',
      'create_booking_draft', 'create_calendar_event', 'escalate_to_human',
    ]) {
      expect(BUSINESS_CHAT_CARD_KIND_SET.has(name)).toBe(true);
    }
  });
});
