import { describe, expect, it, vi } from 'vitest';
import type { RpcResult } from '../../supabaseRpc';
import { mintConfirmation } from './confirm';
import { describeTools, runTool, toolsForModel, type ExecutorDeps } from './executor';
import { TOOL_DEFINITIONS, TOOL_NAMES, type MentoringUpcoming, type ToolDeps } from './registry';

const USER = '11111111-1111-4111-8111-111111111111';
const SECRET = 'a-worker-secret-that-is-long-enough-0123456789';
const NOW = 1_800_000_000_000;
const JOB = '5e4f6a7b-8c9d-4e0f-1a2b-3c4d5e6f7a8b';
const STAY = '7a6b5c4d-3e2f-4a1b-9c8d-7e6f5a4b3c2d';

const ok = (data: unknown): RpcResult => ({ ok: true, status: 200, data });
const down = (): RpcResult => ({ ok: false, status: 503, data: null });

interface World {
  selects?: Record<string, RpcResult | ((query: string) => RpcResult)>;
  rpcs?: Record<string, RpcResult | ((args: Record<string, unknown>) => RpcResult)>;
  jobs?: Array<Record<string, unknown>> | null;
  lists?: Record<string, Array<Record<string, unknown>>>;
  entitlements?: Record<string, unknown> | null;
  rateAllowed?: boolean;
  mentoring?: { open: boolean; upcoming: MentoringUpcoming };
}

function harness(world: World = {}) {
  const selects: string[] = [];
  const rpcs: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const tools: ToolDeps = {
    userId: USER,
    language: 'pt',
    now: () => NOW,
    select: async (query) => {
      selects.push(query);
      const match = Object.entries(world.selects ?? {}).find(([prefix]) => query.startsWith(prefix));
      if (!match) return ok([]);
      return typeof match[1] === 'function' ? match[1](query) : match[1];
    },
    rpc: async (fn, args) => {
      rpcs.push({ fn, args });
      const entry = world.rpcs?.[fn];
      if (!entry) return down();
      return typeof entry === 'function' ? entry(args) : entry;
    },
    openJobs: async () => (world.jobs === undefined ? [] : world.jobs),
    list: async (name) => world.lists?.[name] ?? [],
    travelProviders: () => [],
    mentoringVideoOpen: () => world.mentoring?.open ?? false,
    mentoringUpcoming: async () => world.mentoring?.upcoming ?? { enabled: false, available: true, sessions: [] },
  };
  const deps: ExecutorDeps = {
    tools,
    secret: SECRET,
    now: () => NOW,
    allowRate: vi.fn(async () => world.rateAllowed ?? true),
    entitlements: vi.fn(async () => (world.entitlements === undefined ? { features: { job_matching: true, dashboard_assistant: true, ai_briefing: true } } : world.entitlements)),
  };
  return { deps, selects, rpcs };
}

describe('the registry', () => {
  it('declares every tool of the master plan, each with a closed schema the model receives', () => {
    expect(TOOL_NAMES).toEqual([
      'get_user_profile', 'get_relocation_plan', 'get_dashboard_summary', 'get_pending_tasks', 'create_or_update_task',
      'create_or_update_milestone', 'create_or_update_budget_item',
      'get_document_checklist', 'get_budget_summary', 'search_immigration_sources', 'compare_destinations', 'search_jobs',
      'search_travel_options', 'search_accommodation', 'search_groups', 'search_specialists', 'search_products', 'search_education', 'search_mentors',
      'get_booking_status', 'create_relocation_plan',
    ]);
    for (const tool of toolsForModel(TOOL_DEFINITIONS)) {
      expect(tool.type).toBe('function');
      expect(tool.function.parameters).toMatchObject({ type: 'object', additionalProperties: false });
    }
    const writes = describeTools(TOOL_DEFINITIONS).filter((tool) => tool.kind === 'write');
    expect(writes.map((tool) => tool.name)).toEqual(['create_or_update_task', 'create_or_update_milestone', 'create_or_update_budget_item', 'create_relocation_plan']);
    expect(writes.every((tool) => tool.consequential)).toBe(true);
  });
});

describe('runTool — the one path every caller takes', () => {
  it('refuses an unknown tool, bad arguments, an unknown field and a rate-limited call before anything runs', async () => {
    const { deps, selects, rpcs } = harness({ rateAllowed: false });
    expect(await runTool({ name: 'drop_everything', args: {} }, deps)).toMatchObject({ status: 'refused', code: 'unknown_tool' });
    expect(await runTool({ name: 'get_pending_tasks', args: { limit: 999 } }, deps)).toMatchObject({ status: 'refused', code: 'invalid_args' });
    expect(await runTool({ name: 'get_pending_tasks', args: { user_id: 'someone-else' } }, deps)).toMatchObject({ status: 'refused', code: 'invalid_args', message: 'user_id: is not a known field' });
    expect(await runTool({ name: 'get_pending_tasks', args: {} }, deps)).toMatchObject({ status: 'refused', code: 'rate_limited' });
    expect(selects).toEqual([]);
    expect(rpcs).toEqual([]);
  });

  it('reads as the member: the pending tasks query names their id and skips done tasks', async () => {
    const { deps, selects } = harness({ selects: { 'journey_tasks?': ok([{ id: 't1', title: 'Pedir o passaporte', status: 'todo' }]) } });
    const outcome = await runTool({ name: 'get_pending_tasks', args: { stage: 'passport', limit: 5 } }, deps);
    expect(outcome).toMatchObject({ status: 'ok', kind: 'read', result: { count: 1 } });
    expect(selects[0]).toContain(`user_id=eq.${USER}`);
    expect(selects[0]).toContain('status=neq.done');
    expect(selects[0]).toContain('stage=eq.passport');
    expect(selects[0]).toContain('limit=5');
  });

  it('a write proposes first, then runs only with the confirmation for those exact arguments', async () => {
    const { deps, rpcs } = harness({ rpcs: { journey_task_upsert: (args) => ok({ id: 't2', ...(args.p_task as object), source: 'panfilo' }) } });
    const args = { title: 'Marcar consulta', priority: 'high', stage: 'apply_visa' };
    const proposal = await runTool({ name: 'create_or_update_task', args }, deps);
    expect(proposal).toMatchObject({ status: 'confirmation_required', name: 'create_or_update_task', summary: 'Criar a tarefa "Marcar consulta"', args });
    expect(rpcs).toEqual([]);
    const token = (proposal as { token: string }).token;

    // Other arguments with the same token: refused, nothing written.
    expect(await runTool({ name: 'create_or_update_task', args: { ...args, title: 'Outra' }, confirmToken: token }, deps)).toMatchObject({ status: 'refused', code: 'confirmation_invalid' });
    expect(rpcs).toEqual([]);

    const done = await runTool({ name: 'create_or_update_task', args, confirmToken: token }, deps);
    expect(done).toMatchObject({ status: 'ok', kind: 'write', result: { id: 't2', title: 'Marcar consulta', source: 'panfilo' } });
    expect(rpcs).toEqual([{ fn: 'journey_task_upsert', args: { p_task: args, p_actor: 'panfilo' } }]);
  });

  it('a token minted for another member is worthless here', async () => {
    const { deps, rpcs } = harness({ rpcs: { journey_task_upsert: ok({ id: 't3' }) } });
    const theirs = await mintConfirmation(SECRET, '22222222-2222-4222-8222-222222222222', 'create_or_update_task', { title: 'x' }, NOW);
    expect(await runTool({ name: 'create_or_update_task', args: { title: 'x' }, confirmToken: theirs.token }, deps)).toMatchObject({ status: 'refused', code: 'confirmation_invalid' });
    expect(rpcs).toEqual([]);
  });

  it('turns what the database refused into a short message, never a stack', async () => {
    const token = (await mintConfirmation(SECRET, USER, 'create_or_update_task', { id: '00000000-0000-4000-8000-000000000000', status: 'done' }, NOW)).token;
    const notFound = harness({ rpcs: { journey_task_upsert: { ok: false, status: 400, data: { code: 'P0002', message: 'Tarefa não encontrada.' } } } });
    expect(await runTool({ name: 'create_or_update_task', args: { id: '00000000-0000-4000-8000-000000000000', status: 'done' }, confirmToken: token }, notFound.deps)).toMatchObject({ status: 'error', code: 'not_found' });
    const broken = harness({ selects: { 'journey_tasks?': down() } });
    expect(await runTool({ name: 'get_pending_tasks', args: {} }, broken.deps)).toMatchObject({ status: 'error', code: 'unavailable', message: 'The action plan is unavailable right now.' });
  });

  it('gates job matching on the member\'s entitlement, read on the server', async () => {
    const { deps } = harness({ entitlements: { features: { job_matching: false } } });
    expect(await runTool({ name: 'search_jobs', args: {} }, deps)).toMatchObject({ status: 'refused', code: 'entitlement' });
    const unknown = harness({ entitlements: null });
    expect(await runTool({ name: 'search_jobs', args: {} }, unknown.deps)).toMatchObject({ status: 'refused', code: 'entitlement' });
  });

  it('ranks HIMMIH Talent jobs for the member\'s situation with reasons and blockers as codes', async () => {
    const { deps } = harness({
      selects: {
        'journey_profiles?': ok([{ destination_country: 'Portugal', nationality: 'Angola', years_of_experience: 5, professional_field: 'Construção civil' }]),
        'profiles?': ok([{ spoken_languages: ['Português'] }]),
      },
      jobs: [
        { id: JOB, title: 'Pedreiro (M/F)', country_code: 'PT', city: 'Lisboa', visa_sponsorship: true, accepts_foreign_candidates: true, organization: { name: 'Obras Lda', verified: true } },
        { id: STAY, title: 'Analista financeiro', country_code: 'PT', accepts_foreign_candidates: false, organization: { name: 'Banco' } },
      ],
    });
    const outcome = await runTool({ name: 'search_jobs', args: { query: 'pedreiro' } }, deps) as any;
    expect(outcome.status).toBe('ok');
    expect(outcome.result.source).toBe('himmih_talent');
    expect(outcome.result.country_code).toBe('PT');
    expect(outcome.result.matches[0]).toMatchObject({ id: JOB, link: `/jobs/${JOB}`, reasons: expect.arrayContaining(['destination_match', 'visa_sponsorship', 'accepts_foreign_candidates', 'field_match']) });
    expect(outcome.result.matches[1]).toMatchObject({ id: STAY, blockers: ['foreign_candidates_not_accepted'] });
  });

  it('searches the accommodation published on HIMMIH by country, city and price, and links each listing', async () => {
    const { deps } = harness({
      lists: { accommodations: [
        { id: STAY, title: 'Quarto em Alvalade', location_city: 'Lisboa', location_country: 'Portugal', price: 450, currency: 'EUR', property_type: 'shared_room' },
        { id: JOB, title: 'T1 no Porto', location_city: 'Porto', location_country: 'Portugal', price: 900, currency: 'EUR', property_type: 'apartment' },
      ] },
    });
    const outcome = await runTool({ name: 'search_accommodation', args: { country: 'Portugal', city: 'lisboa', max_price: 500 } }, deps) as any;
    expect(outcome.result).toMatchObject({ source: 'himmih_accommodations', country_code: 'PT', total_published: 2 });
    expect(outcome.result.matches).toEqual([expect.objectContaining({ id: STAY, link: `/accommodations/${STAY}`, price: 450 })]);
  });

  it('suggests the member\'s exact community group first ("Angolanos em Portugal"), says which they are in, and links each one', async () => {
    const GROUP_PT = '3c2d1e0f-9a8b-4c7d-8e6f-5a4b3c2d1e0f';
    const GROUP_BR = '4d3e2f1a-0b9c-4d8e-9f7a-6b5c4d3e2f1a';
    const GROUP_WORLD = '5e4f3a2b-1c0d-4e9f-8a8b-7c6d5e4f3a2b';
    const { deps, selects } = harness({
      selects: {
        'journey_profiles?': ok([{ destination_country: 'Portugal', nationality: 'Angola' }]),
        'group_members?': ok([{ group_id: GROUP_WORLD }]),
      },
      lists: { groups: [
        { id: GROUP_BR, name: 'Brasileiros em Portugal', origin_country_code: 'BR', host_country_code: 'PT', members_count: 9000 },
        { id: GROUP_WORLD, name: 'Angolanos no Exterior', origin_country_code: 'AO', host_country_code: null, members_count: 4000 },
        { id: GROUP_PT, name: 'Angolanos em Portugal', origin_country_code: 'AO', host_country_code: 'PT', members_count: 1200 },
        { id: STAY, name: 'Cabo-verdianos na França', origin_country_code: 'CV', host_country_code: 'FR', members_count: 50 },
      ] },
    });
    const outcome = await runTool({ name: 'search_groups', args: {} }, deps) as any;
    expect(outcome.status).toBe('ok');
    expect(outcome.result).toMatchObject({ source: 'himmih_groups', origin_code: 'AO', destination_code: 'PT', total_groups: 4, exact_group_exists: true });
    expect(outcome.result.matches.map((m: { id: string }) => m.id)).toEqual([GROUP_PT, GROUP_BR, GROUP_WORLD]);
    expect(outcome.result.matches[0]).toMatchObject({ name: 'Angolanos em Portugal', exact: true, member: false, reasons: ['exact_match'], link: `/chat-group/${GROUP_PT}` });
    expect(outcome.result.matches[2]).toMatchObject({ exact: false, member: true, reasons: ['origin_match', 'worldwide'] });
    expect(selects.find((query) => query.startsWith('group_members?'))).toContain(`user_id=eq.${USER}`);

    // Asked for another destination by name: that country's groups first, then the member's nationality worldwide and elsewhere.
    const france = await runTool({ name: 'search_groups', args: { destination: 'França', limit: 5 } }, deps) as any;
    expect(france.result.destination_code).toBe('FR');
    expect(france.result.matches.map((m: { name: string }) => m.name)).toEqual(['Cabo-verdianos na França', 'Angolanos no Exterior', 'Angolanos em Portugal']);
    expect(france.result.matches.map((m: { reasons: string[] }) => m.reasons)).toEqual([['destination_match'], ['origin_match', 'worldwide'], ['origin_match']]);
    expect(await runTool({ name: 'search_groups', args: { origin: 'Atlantis' } }, deps)).toMatchObject({ status: 'error', code: 'invalid' });
  });

  it('"advogado de emigração" finds the exact specialist first (lawyer listed for visas, in the destination, verified) and links them', async () => {
    const ANA = '6f5e4d3c-2b1a-4f9e-8d7c-6b5a4f3e2d1c';
    const RITA = '7a6b5c4d-3e2f-4a1b-9c8d-7e6f5a4b3c2e';
    const KIALA = '8b7c6d5e-4f3a-4b2c-8d9e-8f7a6b5c4d3f';
    const { deps } = harness({
      selects: { 'journey_profiles?': ok([{ destination_country: 'Portugal', nationality: 'Angola' }]) },
      lists: {
        businesses: [
          { id: RITA, business_name: 'Rita Traduções', categories: ['translation'], address: 'Porto, Portugal', is_verified: false },
          { id: KIALA, business_name: 'Consultoria Kiala', category: 'consultant', address: 'Luanda, Angola', is_verified: true },
          { id: ANA, business_name: 'Ana Advogada', categories: ['lawyer', 'visaSpecialist'], address: 'Lisboa, Portugal', is_verified: true },
        ],
        services: [{ id: STAY, business_id: ANA, title: 'Visto de trabalho D1' }, { id: JOB, business_id: KIALA, title: 'Apoio à imigração' }],
      },
    });
    const outcome = await runTool({ name: 'search_specialists', args: { query: 'Advogado da Emigração' } }, deps) as any;
    expect(outcome.status).toBe('ok');
    expect(outcome.result).toMatchObject({ source: 'himmih_specialists', destination_code: 'PT', kinds_asked: ['lawyer', 'visa'], total_specialists: 3, exact_specialist_exists: true });
    expect(outcome.result.matches.map((m: { id: string }) => m.id)).toEqual([ANA, KIALA]);
    expect(outcome.result.matches[0]).toMatchObject({ name: 'Ana Advogada', exact: true, verified: true, kinds: ['lawyer', 'visa'], services: ['Visto de trabalho D1'], reasons: ['exact_match', 'in_destination', 'verified'], link: `/specialists/${ANA}` });
    expect(outcome.result.matches[1]).toMatchObject({ exact: false, reasons: ['kind_match', 'verified'] });

    // An explicit kind, and a city: the translator in Porto.
    const translator = await runTool({ name: 'search_specialists', args: { kind: 'translator', city: 'Porto' } }, deps) as any;
    expect(translator.result.matches.map((m: { name: string }) => m.name)).toEqual(['Rita Traduções']);
    expect(translator.result.matches[0].reasons).toEqual(['exact_match', 'in_destination', 'in_city']);
    expect(await runTool({ name: 'search_specialists', args: { kind: 'plumber' } }, deps)).toMatchObject({ status: 'refused', code: 'invalid_args' });
  });

  it('finds HIMMIH BUY products for what the member asks, in the destination, and links each one', async () => {
    const ADAPTER = '9c8d7e6f-5a4b-4c3d-8e2f-1a0b9c8d7e6f';
    const GUIDE = 'ad9e8f7a-6b5c-4d4e-9f3a-2b1c0d9e8f7a';
    const { deps } = harness({
      selects: { 'journey_profiles?': ok([{ destination_country: 'Portugal' }]) },
      lists: { products: [
        { id: GUIDE, name: 'Guia digital: primeiro mês em Portugal', price: 9, currency: 'EUR', category: 'guides', subcategory: 'livros', is_digital: true, organization: { id: 'o2', name: 'Editora', verified: true } },
        { id: ADAPTER, name: 'Adaptador de tomada universal', price: 12, currency: 'EUR', category: 'apparel', subcategory: 'telemoveis_tecnologia', is_digital: false, location_country: 'PT', location_city: 'Lisboa', shipping_options: [{ method: 'ship' }], sales_count: 120, organization: { id: 'o1', name: 'Loja do Emigrante', verified: true } },
      ] },
    });
    const outcome = await runTool({ name: 'search_products', args: { query: 'adaptador' } }, deps) as any;
    expect(outcome.status).toBe('ok');
    expect(outcome.result).toMatchObject({ source: 'himmih_buy', destination_code: 'PT', total_on_sale: 2 });
    expect(outcome.result.matches).toEqual([expect.objectContaining({ id: ADAPTER, price: 12, reasons: ['name_match', 'in_destination', 'verified_seller'], seller: { id: 'o1', name: 'Loja do Emigrante', verified: true }, link: `/market/${ADAPTER}` })]);
    const all = await runTool({ name: 'search_products', args: { digital: true } }, deps) as any;
    expect(all.result.matches.map((m: { id: string }) => m.id)).toEqual([GUIDE]);
    expect(await runTool({ name: 'search_products', args: { category: 'Not A Key' } }, deps)).toMatchObject({ status: 'refused', code: 'invalid_args' });
  });

  it('finds teaching institutions of the directory for the destination, by category and words', async () => {
    const { deps } = harness({ selects: { 'journey_profiles?': ok([{ destination_country: 'Portugal' }]) } });
    const outcome = await runTool({ name: 'search_education', args: { category: 'superior', query: 'coimbra', limit: 3 } }, deps) as any;
    expect(outcome.status).toBe('ok');
    expect(outcome.result).toMatchObject({ source: 'himmih_education', destination_code: 'PT' });
    expect(outcome.result.total_institutions).toBeGreaterThan(500);
    expect(outcome.result.matches[0]).toMatchObject({ name: 'Universidade de Coimbra', category: 'superior', country_code: 'PT', city: 'Coimbra', official_site: 'https://www.uc.pt/', reasons: ['category_match', 'name_match', 'in_destination'], link: '/education' });
    expect(await runTool({ name: 'search_education', args: { category: 'kindergarten' } }, deps)).toMatchObject({ status: 'refused', code: 'invalid_args' });
  });

  it('finds the mentors (HIMMIH video sessions or mentoring listed) and lists the member\'s upcoming video sessions', async () => {
    const JOAO = 'bcad9e8f-7a6b-4c5d-8e4f-3a2b1c0d9e8f';
    const { deps } = harness({
      selects: { 'journey_profiles?': ok([{ destination_country: 'Portugal' }]) },
      lists: {
        businesses: [
          { id: JOAO, business_name: 'João Mentor de Carreira', categories: ['consultant'], address: 'Porto, Portugal', is_verified: false },
          { id: STAY, business_name: 'Rita Traduções', categories: ['translation'], address: 'Porto, Portugal', is_verified: false },
        ],
        services: [
          { id: JOB, business_id: JOAO, title: 'Sessão de mentoria', video_mode: 'optional', session_minutes: 60, price: 25, currency: 'EUR' },
          { id: '7b6c5d4e-3f2a-4b1c-9d0e-8f7a6b5c4d3e', business_id: STAY, title: 'Tradução juramentada', video_mode: 'off' },
        ],
      },
      mentoring: { open: true, upcoming: { enabled: true, available: true, sessions: [{ booking_id: JOB, role: 'client', starts_at: '2026-10-23T10:00:00.000Z', ends_at: '2026-10-23T11:00:00.000Z', join_opens_at: '2026-10-23T09:50:00.000Z', status: 'scheduled', counterpart: 'João Mentor de Carreira' }] } },
    });
    const outcome = await runTool({ name: 'search_mentors', args: {} }, deps) as any;
    expect(outcome.status).toBe('ok');
    expect(outcome.result).toMatchObject({ source: 'himmih_mentoring', video_bookings_open: true, destination_code: 'PT' });
    expect(outcome.result.matches).toEqual([expect.objectContaining({ id: JOAO, reasons: ['video_sessions', 'mentoring_listed', 'in_destination'], video_sessions: [{ id: JOB, title: 'Sessão de mentoria', minutes: 60, price: 25, currency: 'EUR', video: 'optional' }], link: `/specialists/${JOAO}?tab=services` })]);
    const bookings = await runTool({ name: 'get_booking_status', args: {} }, deps) as any;
    expect(bookings.result.mentoring).toMatchObject({ enabled: true, sessions: [expect.objectContaining({ booking_id: JOB, role: 'client', counterpart: 'João Mentor de Carreira' })] });
  });

  it('says a travel search is pending while no provider is configured — never an invented option', async () => {
    const { deps } = harness();
    const outcome = await runTool({ name: 'search_travel_options', args: { kind: 'flight', destination: 'Lisboa', depart_on: '2027-02-01' } }, deps) as any;
    expect(outcome.status).toBe('ok');
    expect(outcome.result).toMatchObject({ pending: true, providers: [], options: [] });
    expect(outcome.result.message).toContain('nada é inventado');
  });

  it('reads official sources for a country from the registry, the all-countries row included', async () => {
    const { deps, selects } = harness({ selects: { 'official_sources?': ok([{ id: 's1', country_code: 'PT', topic: 'visa', verified_at: null }]) } });
    const outcome = await runTool({ name: 'search_immigration_sources', args: { country: 'portugal', topic: 'visa' } }, deps) as any;
    expect(outcome.result).toMatchObject({ country_code: 'PT', count: 1 });
    expect(outcome.result.sources[0].verified).toBe(false);
    expect(selects[0]).toContain('country_code=in.(XX,PT)');
    expect(selects[0]).toContain('topic=eq.visa');
    expect(await runTool({ name: 'search_immigration_sources', args: { country: 'Atlantis' } }, deps)).toMatchObject({ status: 'error', code: 'invalid' });
  });

  it('the relocation plan write proposes, then goes through the audited RPC as Panfilo', async () => {
    const { deps, rpcs } = harness({ rpcs: { journey_plan_upsert: (args) => ok({ ...(args.p_plan as object), starter_tasks: 4 }) } });
    const args = { destination_country: 'Canadá', goal_type: 'Estudo', budget_currency: 'cad' };
    const proposal = await runTool({ name: 'create_relocation_plan', args }, deps) as any;
    expect(proposal).toMatchObject({ status: 'confirmation_required', summary: 'Atualizar o plano de relocação para Canadá' });
    const done = await runTool({ name: 'create_relocation_plan', args, confirmToken: proposal.token }, deps);
    expect(done).toMatchObject({ status: 'ok', result: { destination_country: 'Canadá', budget_currency: 'CAD', starter_tasks: 4 } });
    expect(rpcs[0]).toEqual({ fn: 'journey_plan_upsert', args: { p_plan: { ...args, budget_currency: 'CAD' }, p_actor: 'panfilo' } });
  });
});
