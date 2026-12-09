import { describe, expect, it, vi } from 'vitest';
import type { RpcResult } from '../../supabaseRpc';
import { runTool, type ExecutorDeps } from './executor';
import { TOOL_DEFINITIONS, type MentoringUpcoming, type ToolDeps } from './registry';
import { TALENT_PROFILE_TOOLS } from './talentProfile';

const USER = '11111111-1111-4111-8111-111111111111';
const SECRET = 'a-worker-secret-that-is-long-enough-0123456789';
const NOW = 1_800_000_000_000;

const ok = (data: unknown): RpcResult => ({ ok: true, status: 200, data });

function harness(rpcs: Record<string, RpcResult> = {}) {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const tools: ToolDeps = {
    userId: USER,
    language: 'pt',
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

describe('talent profile tools', () => {
  it('are on the Social Panfilo catalog and writes need confirmation', () => {
    const names = TALENT_PROFILE_TOOLS.map((t) => t.name);
    expect(names).toEqual(['get_talent_profile', 'get_open_job', 'list_cv_types', 'suggest_cv_type', 'save_talent_profile']);
    expect(names.every((name) => TOOL_DEFINITIONS.some((t) => t.name === name))).toBe(true);
    expect(TALENT_PROFILE_TOOLS.filter((t) => t.kind === 'write').every((t) => t.consequential)).toBe(true);
  });

  it('lists every offered CV approach and visual style for Panfilo to suggest', async () => {
    const { deps } = harness();
    const outcome = await runTool({ name: 'list_cv_types', args: {} }, deps);
    expect(outcome).toMatchObject({ status: 'ok', name: 'list_cv_types' });
    if (outcome.status !== 'ok') throw new Error('expected ok');
    const result = outcome.result as {
      approaches: Array<{ id: string }>;
      styles: Array<{ id: string }>;
      international_models: Array<{ id: string }>;
    };
    expect(result.approaches.map((row) => row.id)).toEqual([
      'chronological', 'functional', 'combination', 'academic', 'executive',
    ]);
    expect(result.international_models.map((row) => row.id)).toEqual(expect.arrayContaining([
      'europass', 'american', 'canadian', 'brazilian', 'russian', 'chinese', 'japanese',
    ]));
    expect(result.styles.some((row) => row.id === 'eu_classic')).toBe(true);
    expect(result.styles.some((row) => row.id === 'af_panfilo')).toBe(true);
    expect(result.styles.some((row) => row.id === 'classic_sidebar')).toBe(true);
    expect(result.styles.every((row) => !['modern', 'minimal', 'executive'].includes(row.id))).toBe(true);
  });

  it('suggests a CV type for a European nursing job', async () => {
    const jobId = '22222222-2222-4222-8222-222222222222';
    const { deps, calls } = harness({
      talent_get_public_job: ok({
        id: jobId,
        title: 'Enfermeira',
        country_code: 'PT',
        description: 'Cuidados e triagem em hospital.',
        skills: ['triagem'],
      }),
    });
    const outcome = await runTool({ name: 'suggest_cv_type', args: { job_id: jobId } }, deps);
    expect(outcome).toMatchObject({ status: 'ok', name: 'suggest_cv_type' });
    if (outcome.status !== 'ok') throw new Error('expected ok');
    expect(calls[0]).toEqual({ fn: 'talent_get_public_job', args: { p_job_id: jobId } });
    const result = outcome.result as {
      approach: { id: string };
      recommended: { template_id: string };
      international_model: { id: string };
    };
    expect(result.approach.id).toMatch(/chronological|combination|functional/);
    expect(result.recommended.template_id).toMatch(/eu_|classic_sidebar|af_/);
    expect(result.international_model.id).toMatch(/iberian|europass/);
  });

  it('loads one open job so a CV can be tailored to that vacancy', async () => {
    const jobId = '22222222-2222-4222-8222-222222222222';
    const { deps, calls } = harness({
      talent_get_public_job: ok({
        id: jobId,
        title: 'Enfermeira',
        employment_type: 'FULL_TIME',
        workplace: 'ONSITE',
        country_code: 'PT',
        city: 'Lisboa',
        description: 'Cuidados gerais.',
        skills: ['triagem', 'urgência'],
        required_languages: [{ language: 'pt', level: 'C1' }],
        min_experience_years: 2,
        organization: { name: 'Clínica Norte', verified: true },
      }),
    });
    const outcome = await runTool({ name: 'get_open_job', args: { job_id: jobId } }, deps);
    expect(outcome).toMatchObject({ status: 'ok', name: 'get_open_job' });
    if (outcome.status !== 'ok') throw new Error('expected ok');
    expect(calls).toEqual([{ fn: 'talent_get_public_job', args: { p_job_id: jobId } }]);
    const forModel = TOOL_DEFINITIONS.find((t) => t.name === 'get_open_job')!.forModel!(outcome.result) as Record<string, unknown>;
    expect(forModel).toMatchObject({
      exists: true,
      id: jobId,
      title: 'Enfermeira',
      city: 'Lisboa',
      link: `/jobs/${jobId}`,
    });
    expect(forModel.skills).toEqual(['triagem', 'urgência']);
  });

  it('refuses a malformed job id before calling the database', async () => {
    const { deps, calls } = harness();
    const outcome = await runTool({ name: 'get_open_job', args: { job_id: 'nope' } }, deps);
    expect(outcome.status).toBe('refused');
    expect(calls).toEqual([]);
  });

  it('reads the member\'s own profile and strips contacts for the model', async () => {
    const { deps } = harness({
      talent_profile_get_mine: ok({
        id: '22222222-2222-4222-8222-222222222222',
        version: 3,
        full_name: 'Ana',
        headline: 'Nurse',
        phone: '+351 900',
        professional_email: 'a@b.co',
        address: 'Rua 1',
        references: [{ name: 'Boa', phone: '+351 911', email: 'x@y.z' }],
      }),
    });
    const outcome = await runTool({ name: 'get_talent_profile', args: {} }, deps);
    expect(outcome).toMatchObject({ status: 'ok', name: 'get_talent_profile' });
    if (outcome.status !== 'ok') throw new Error('expected ok');
    const forModel = TOOL_DEFINITIONS.find((t) => t.name === 'get_talent_profile')!.forModel!(outcome.result) as Record<string, unknown>;
    expect(forModel.exists).toBe(true);
    expect(forModel.full_name).toBe('Ana');
    expect(forModel.phone).toBeUndefined();
    expect(forModel.professional_email).toBeUndefined();
    expect(forModel.address).toBeUndefined();
    expect(forModel.references).toEqual([{ name: 'Boa', position: null, company: null }]);
  });

  it('requires a confirmation card whose args list every change before saving', async () => {
    const { deps, calls } = harness({ talent_profile_get_mine: ok(null) });
    const proposed = await runTool({
      name: 'save_talent_profile',
      args: {
        profile: { full_name: 'Ana Bekombe', headline: 'Enfermeira', summary: 'Experiência em cuidados.' },
        sections: { skills: [{ name: 'Cuidados' }], languages: [{ language: 'Português', level: 'NATIVE' }] },
      },
    }, deps);
    expect(proposed).toMatchObject({ status: 'confirmation_required', name: 'save_talent_profile' });
    if (proposed.status !== 'confirmation_required') throw new Error('expected proposal');
    expect(proposed.summary).toMatch(/Criar o Perfil Profissional/);
    expect(Array.isArray(proposed.args.changes)).toBe(true);
    expect((proposed.args.changes as unknown[]).length).toBeGreaterThan(0);
    expect(calls.some((c) => c.fn === 'talent_profile_save')).toBe(false);
  });

  it('saves after confirmation through talent_profile_save', async () => {
    const createDeps = harness({ talent_profile_get_mine: ok(null) });
    const proposal = await runTool({
      name: 'save_talent_profile',
      args: { profile: { full_name: 'Ana', headline: 'Nurse' } },
    }, createDeps.deps);
    expect(proposal).toMatchObject({ status: 'confirmation_required' });
    if (proposal.status !== 'confirmation_required') throw new Error('expected proposal');

    const { deps, calls } = harness({
      talent_profile_get_mine: ok(null),
      talent_profile_save: ok({ id: '33333333-3333-4333-8333-333333333333', version: 1 }),
    });
    const saved = await runTool({ name: 'save_talent_profile', args: proposal.args, confirmToken: proposal.token }, deps);
    expect(saved).toMatchObject({ status: 'ok', name: 'save_talent_profile' });
    expect(calls.find((c) => c.fn === 'talent_profile_save')?.args).toMatchObject({
      p_expected_version: null,
      p_profile: expect.objectContaining({ full_name: 'Ana', headline: 'Nurse' }),
    });
    if (saved.status !== 'ok') throw new Error('expected ok');
    expect(saved.result).toMatchObject({ ok: true, link: '/jobs/profile' });
  });

  it('replaces differing section content on a new CV instead of accumulating old items', async () => {
    const current = {
      id: '22222222-2222-4222-8222-222222222222',
      version: 4,
      full_name: 'Ana',
      headline: 'Rececionista',
      summary: 'Atendimento geral.',
      visibility: 'recruiters',
      photo_source: 'himmih',
      phone_visibility: 'hidden',
      email_visibility: 'hidden',
      address_visibility: 'hidden',
      references_visibility: 'hidden',
      target_country_codes: [],
      work_authorization_country_codes: [],
      references_on_request: false,
      template_id: 'classic_sidebar',
      accent: 'blue',
      photo_shape: 'circle',
      hidden_sections: ['interests'],
      experiences: [],
      education: [],
      certificates: [],
      skills: [{ name: 'Excel' }, { name: 'Telefone' }],
      languages: [{ language: 'Português', level: 'NATIVE' }],
      characteristics: [],
      interests: [],
      references: [],
    };
    const createDeps = harness({ talent_profile_get_mine: ok(current) });
    const proposal = await runTool({
      name: 'save_talent_profile',
      args: {
        mode: 'new_cv',
        profile: { full_name: 'Ana', headline: 'Enfermeira', summary: 'Cuidados e triagem.' },
        sections: { skills: [{ name: 'Triagem' }, { name: 'Urgência' }] },
      },
    }, createDeps.deps);
    expect(proposal).toMatchObject({ status: 'confirmation_required' });
    if (proposal.status !== 'confirmation_required') throw new Error('expected proposal');
    expect(proposal.summary).toMatch(/Novo CV|substitui|New CV|replaces/i);
    expect(proposal.args.mode).toBe('new_cv');
    expect(proposal.args.sections).toEqual({
      skills: [{ name: 'Triagem' }, { name: 'Urgência' }],
    });
    // Old skills must not remain alongside the new list in the confirm payload.
    const skillChange = (proposal.args.changes as Array<{ section: string; value: string }>)
      .find((row) => /Competências|Skills/i.test(row.section));
    expect(skillChange?.value).toMatch(/Triagem/);
    expect(skillChange?.value).not.toMatch(/Excel/);

    const { deps, calls } = harness({
      talent_profile_get_mine: ok(current),
      talent_profile_save: ok({ id: current.id, version: 5 }),
    });
    const saved = await runTool({ name: 'save_talent_profile', args: proposal.args, confirmToken: proposal.token }, deps);
    expect(saved).toMatchObject({ status: 'ok' });
    expect(calls.find((c) => c.fn === 'talent_profile_save')?.args).toMatchObject({
      p_expected_version: 4,
      p_profile: expect.objectContaining({ headline: 'Enfermeira', summary: 'Cuidados e triagem.' }),
      p_sections: { skills: [{ name: 'Triagem' }, { name: 'Urgência' }] },
    });
  });

  it('ignores invented contacts and refuses a no-op save', async () => {
    const current = {
      id: '22222222-2222-4222-8222-222222222222',
      version: 2,
      full_name: 'Ana',
      headline: 'Nurse',
      phone: '+351 900',
      visibility: 'recruiters',
      photo_source: 'himmih',
      experiences: [],
      education: [],
      certificates: [],
      skills: [],
      languages: [],
      characteristics: [],
      interests: [],
      references: [],
    };
    const { deps } = harness({ talent_profile_get_mine: ok(current) });
    const noop = await runTool({
      name: 'save_talent_profile',
      args: { profile: { full_name: 'Ana', headline: 'Nurse', phone: '+351 911', professional_email: 'hack@x.com' } },
    }, deps);
    expect(noop).toMatchObject({ status: 'error', code: 'invalid' });
  });
});
