import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PanfiloList } from '../cache/keys';
import {
  findPlatformItems,
  findPlatformItemsWithin,
  readPlatformQuery,
  resetPlatformCaches,
  type HydratedRow,
  type PlatformSources,
} from './platformContext';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** The links the platform search builds for each type (search_hydrate_v1). */
const LINK: Record<string, (row: { id: string; slug?: string; businessId?: string }) => string> = {
  job: ({ id: x }) => `/jobs/${x}`,
  accommodation: ({ id: x }) => `/accommodations/${x}`,
  community_group: ({ id: x }) => `/chat-group/${x}`,
  business: ({ id: x }) => `/specialists/${x}`,
  service: ({ businessId }) => `/specialists/${businessId}?tab=menu`,
  scholarship: ({ id: x }) => `/statistics/${x}`,
  event: ({ id: x }) => `/eventos/${x}`,
  blog_post: ({ slug }) => `/blog?slug=${slug}`,
  country: ({ id: x }) => `/countries/${x}`,
};

interface World {
  jobs?: Array<Record<string, unknown>>;
  /** Rows by table, as the platform cache would hold them. */
  tables?: Record<string, Array<Record<string, unknown>>>;
  /** Title (and slug / business) per id, for the hydration. */
  titles?: Record<string, { title: string; slug?: string; businessId?: string }>;
  /** Ids the hydration drops (deleted, blocked author…). */
  hidden?: string[];
  fail?: Array<'jobs' | 'lists' | 'hydrate'>;
}

/** The table behind each cached list (worker/cache/panfiloPlatform.ts). */
const LIST_TABLE: Record<PanfiloList, string> = {
  accommodations: 'accommodations',
  groups: 'community_groups',
  businesses: 'business_profiles',
  services: 'services',
  scholarships: 'scholarships',
  articles: 'blog_posts',
  products: 'market_items',
};

function world(w: World): PlatformSources & { calls: string[] } {
  const calls: string[] = [];
  const table = (name: string) => (w.fail?.includes('lists') ? null : w.tables?.[name] ?? []);
  return {
    calls,
    async openJobs(country) {
      calls.push(`jobs:${country ?? '*'}`);
      if (w.fail?.includes('jobs')) return null;
      return (w.jobs ?? []).filter((job) => !country || job.country_code === country);
    },
    async list(name) {
      calls.push(`list:${name}`);
      return table(LIST_TABLE[name]);
    },
    async events(day) {
      calls.push(`events:${day}`);
      return table('events');
    },
    async countries() {
      calls.push('countries');
      return table('countries');
    },
    async hydrate(candidates) {
      calls.push(`hydrate:${candidates.length}`);
      if (w.fail?.includes('hydrate')) return null;
      return candidates.flatMap((candidate): HydratedRow[] => {
        if (w.hidden?.includes(candidate.id)) return [];
        const known = w.titles?.[candidate.id] ?? { title: `Item ${candidate.id.slice(-2)}` };
        return [{
          type: candidate.t, id: candidate.id, title: known.title, location: null, category: null, meta: {},
          link: LINK[candidate.t]({ id: candidate.id, slug: known.slug, businessId: known.businessId }),
        }];
      });
    },
  };
}

const PARIS = ['Engenheiro Civil (M/F)', 'Aplicador de Capoto / ETICS (M/F)', 'Servente de Obra (M/F)', 'Pintor de Construção Civil (M/F)', 'Pedreiro (M/F)'];
const CABINDA = ['Consultor Imobiliário (M/F)', 'Gestor de Propriedades (M/F)', 'Assistente Administrativo (M/F)', 'Técnico de Marketing Digital (M/F)'];
const JOBS = [
  ...CABINDA.map((title, i) => ({ id: id(i + 1), title, city: 'Cabinda', country_code: 'AO', organization: { name: 'Kabinda Imobiliária', verified: true } })),
  ...PARIS.map((title, i) => ({ id: id(i + 10), title, city: 'Paris', country_code: 'FR', organization: { name: 'Obras Paris', verified: true }, visa_sponsorship: true })),
];
const JOB_TITLES = Object.fromEntries(JOBS.map((job) => [job.id, { title: job.title }]));

beforeEach(() => resetPlatformCaches());

describe('readPlatformQuery — what to look for comes from what the user said', () => {
  it('reads a need and a place from the message being answered', () => {
    expect(readPlatformQuery(['Aqui na plataforma tem empregos?'])).toMatchObject({ needs: ['jobs'], places: { countries: [], certain: false } });
    expect(readPlatformQuery(['Quero trabalhar em Paris'])).toMatchObject({ needs: ['jobs'], places: { countries: ['FR'], names: ['paris'], certain: true } });
    expect(readPlatformQuery(['quero trabalhar em lisboa']).places).toMatchObject({ countries: ['PT'], certain: true });
    expect(readPlatformQuery(['Olá, tudo bem?']).needs).toEqual([]);
  });

  it('treats a work visa as a question about the visa, not a job hunt', () => {
    const query = readPlatformQuery(['Como tiro o visto de trabalho?']);
    expect(query.needs).not.toContain('jobs');
    expect(query.needs).toContain('articles');
    expect(query.articleTopic).toBe('visto');
  });

  it('carries the need of the message before into a short follow-up, and the place of the latest message that named one', () => {
    expect(readPlatformQuery(['Procuro alojamento em Lisboa', 'e no Porto?'])).toMatchObject({
      needs: ['housing'], places: { countries: ['PT'], names: ['porto'] },
    });
    expect(readPlatformQuery(['Quero trabalhar em Paris', 'E alojamento?'])).toMatchObject({
      needs: ['housing'], places: { countries: ['FR'], names: ['paris'] },
    });
  });

  it('asks for groups or a country page only when the conversation named a country', () => {
    expect(readPlatformQuery(['Há grupos de angolanos?']).needs).toEqual([]);
    expect(readPlatformQuery(['Sou angolano e vou para Portugal, há grupos?']).needs).toEqual(['community']);
  });

  it('never takes a month for a place', () => {
    expect(readPlatformQuery(['Vou trabalhar em Março']).places.names).toEqual([]);
  });

  it('tells where the user comes from or lives now apart from where they are going', () => {
    expect(readPlatformQuery(['Sou de Angola e quero trabalhar em Portugal']).places).toMatchObject({ countries: ['PT'], origins: ['AO'], certain: true });
    expect(readPlatformQuery(['Vivo em Luanda e quero trabalhar em Paris']).places).toMatchObject({ countries: ['FR'], names: ['paris'], origins: ['AO'] });
    // Coming from Angola is not looking for work in Angola.
    expect(readPlatformQuery(['Sou de Angola.', 'Tem empregos?']).places).toMatchObject({ countries: [], certain: false, origins: ['AO'] });
    // The user's own people are a reason to look for groups.
    expect(readPlatformQuery(['Sou de Angola, há grupos?']).needs).toEqual(['community']);
  });
});

describe('findPlatformItems', () => {
  it('the owner’s case: "tem empregos?" shows open jobs; "Quero trabalhar em Paris" shows exactly the five in Paris', async () => {
    const sources = world({ jobs: JOBS, titles: JOB_TITLES });
    const first = await findPlatformItems(readPlatformQuery(['Aqui na plataforma tem empregos?']), sources);
    expect(first.needs).toEqual(['jobs']);
    expect(first.items).toHaveLength(5);

    const second = await findPlatformItems(readPlatformQuery(['Aqui na plataforma tem empregos?', 'Quero trabalhar em Paris']), sources);
    expect(second.items.map((item) => item.title)).toEqual(PARIS);
    expect(second.items[0]).toEqual({
      kind: 'job', title: PARIS[0], link: `/jobs/${id(10)}`, facts: ['Paris, França', 'Obras Paris (verificada)', 'apoio com o visto'],
    });
    expect(sources.calls).toContain('jobs:FR');
    // Where the user named a place, only that place: nothing to count elsewhere.
    expect(second.spread).toBeUndefined();
  });

  it('"tem empregos?" with no place: how many there are where, and a short list from every place, not five from one', async () => {
    const finding = await findPlatformItems(readPlatformQuery(['Aqui na plataforma tem empregos?']), world({ jobs: JOBS, titles: JOB_TITLES }));
    expect(finding.spread).toEqual([{
      need: 'jobs', total: 9, capped: false, places: [{ where: 'Paris, França', count: 5 }, { where: 'Cabinda, Angola', count: 4 }],
    }]);
    // Newest first within each place, one place at a time: Cabinda posted last here.
    expect(finding.items.map((item) => item.facts[0])).toEqual(['Cabinda, Angola', 'Paris, França', 'Cabinda, Angola', 'Paris, França', 'Cabinda, Angola']);
    expect(finding.items.map((item) => item.title).slice(0, 2)).toEqual([CABINDA[0], PARIS[0]]);
  });

  it('keeps what matches the user’s words first, and mixes places only among the rest', async () => {
    const finding = await findPlatformItems(readPlatformQuery(['Sou pedreiro. Tem empregos?']), world({ jobs: JOBS, titles: JOB_TITLES }));
    expect(finding.items.map((item) => item.title).slice(0, 3)).toEqual(['Pedreiro (M/F)', CABINDA[0], PARIS[0]]);
    expect(finding.spread?.[0]).toMatchObject({ total: 9 });
  });

  it('says there are at least as many as it read when the lookup hit its limit', async () => {
    const many = Array.from({ length: 50 }, (_, i) => ({ id: id(100 + i), title: `Vaga ${i}`, city: 'Lisboa', country_code: 'PT' }));
    const finding = await findPlatformItems(readPlatformQuery(['Tem empregos?']), world({ jobs: many }));
    expect(finding.spread).toEqual([{ need: 'jobs', total: 50, capped: true, places: [{ where: 'Lisboa, Portugal', count: 50 }] }]);
  });

  it('counts what there is elsewhere when the place the user named is one the platform has nothing in ("em Chaves")', async () => {
    const finding = await findPlatformItems(readPlatformQuery(['Quero trabalhar em Chaves']), world({ jobs: JOBS, titles: JOB_TITLES }));
    expect(finding.spread?.[0]).toMatchObject({ need: 'jobs', total: 9 });
  });

  it('offers nothing elsewhere when the user named a place and nothing there fits — and says where it looked', async () => {
    const finding = await findPlatformItems(readPlatformQuery(['Quero trabalhar em Lisboa. Há vagas?']), world({ jobs: JOBS, titles: JOB_TITLES }));
    expect(finding).toEqual({ needs: ['jobs'], items: [], where: 'Lisboa (Portugal)' });
  });

  it('names the place as the user wrote it, with its country, once', () => {
    expect(readPlatformQuery(['Quero trabalhar em França']).places.label).toBe('França');
    expect(readPlatformQuery(['vou para são paulo, há vagas?']).places.label).toBe('são paulo (Brasil)');
    expect(readPlatformQuery(['Quero ir para Paris ou para Portugal']).places.label).toBe('Paris (França), Portugal');
    expect(readPlatformQuery(['Tem empregos?']).places.label).toBe('');
  });

  it('prefers the titles that match the user’s words', async () => {
    const finding = await findPlatformItems(readPlatformQuery(['Sou pedreiro e quero trabalhar em França']), world({ jobs: JOBS, titles: JOB_TITLES }));
    expect(finding.items[0].title).toBe('Pedreiro (M/F)');
  });

  it('matches a city it does not know when an item is there ("em Chaves")', async () => {
    const tables = {
      accommodations: [
        { id: id(30), title: 'Apartamento T3', location_city: 'Paris', location_country: 'França', price: 1200, currency: 'EUR' },
        { id: id(31), title: 'Apartamento T2', location_city: 'Chaves', location_country: 'Portugal', price: 450, currency: 'EUR' },
      ],
    };
    const finding = await findPlatformItems(
      readPlatformQuery(['Procuro alojamento em Chaves']),
      world({ tables, titles: { [id(30)]: { title: 'Apartamento T3' }, [id(31)]: { title: 'Apartamento T2' } } }),
    );
    expect(finding.items).toEqual([{ kind: 'accommodation', title: 'Apartamento T2', link: `/accommodations/${id(31)}`, facts: ['Chaves, Portugal', '450 EUR'] }]);
  });

  it('finds the user’s own people in the country they named', async () => {
    const tables = {
      community_groups: [
        { id: id(40), name: 'Brasileiros em Portugal', country_code: 'br', members_count: 1 },
        { id: id(41), name: 'Angolanos em Portugal', country_code: 'ao', members_count: 8 },
        { id: id(42), name: 'Angolanos em França', country_code: 'ao', members_count: 2 },
      ],
    };
    const finding = await findPlatformItems(
      readPlatformQuery(['Sou angolano e vou para Portugal, há grupos?']),
      world({ tables, titles: { [id(40)]: { title: 'Brasileiros em Portugal' }, [id(41)]: { title: 'Angolanos em Portugal' }, [id(42)]: { title: 'Angolanos em França' } } }),
    );
    expect(finding.items.map((item) => item.title)).toEqual(['Angolanos em Portugal', 'Brasileiros em Portugal']);
    expect(finding.items[0].facts).toEqual(['8 membros']);
  });

  it('finds the user’s own people wherever they are when only the country they come from is known', async () => {
    const tables = {
      community_groups: [
        { id: id(43), name: 'Portugueses em Angola', country_code: 'pt', members_count: 30 },
        { id: id(41), name: 'Angolanos em Portugal', country_code: 'ao', members_count: 8 },
        { id: id(42), name: 'Angolanos em França', country_code: 'ao', members_count: 2 },
      ],
    };
    const titles = { [id(41)]: { title: 'Angolanos em Portugal' }, [id(42)]: { title: 'Angolanos em França' }, [id(43)]: { title: 'Portugueses em Angola' } };
    const finding = await findPlatformItems(readPlatformQuery(['Sou de Angola, há grupos?']), world({ tables, titles }));
    expect(finding.items.map((item) => item.title).slice(0, 2)).toEqual(['Angolanos em Portugal', 'Angolanos em França']);
  });

  it('does not offer jobs where the user comes from as if they were going there', async () => {
    const sources = world({ jobs: JOBS, titles: JOB_TITLES });
    await findPlatformItems(readPlatformQuery(['Sou de Angola.', 'Tem empregos?']), sources);
    expect(sources.calls).toContain('jobs:*');
  });

  it('matches the kind of help asked for, services included', async () => {
    const tables = {
      business_profiles: [
        { id: id(50), business_name: 'Advogado de Emigração', category: 'lawyer', is_verified: true },
        { id: id(51), business_name: 'Agência de Viagem', category: 'Agências de Viagens', is_verified: true },
      ],
      services: [{ id: id(52), title: 'Visto CPLP', business_id: id(51) }],
    };
    const finding = await findPlatformItems(
      readPlatformQuery(['Preciso de um advogado para o visto']),
      world({ tables, titles: { [id(50)]: { title: 'Advogado de Emigração' }, [id(52)]: { title: 'Visto CPLP', businessId: id(51) } } }),
    );
    expect(finding.items.map((item) => [item.kind, item.title, item.link])).toEqual([
      ['specialist', 'Advogado de Emigração', `/specialists/${id(50)}`],
      ['service', 'Visto CPLP', `/specialists/${id(51)}?tab=menu`],
    ]);
  });

  it('never offers a name no recommendation may carry, whatever it matched', async () => {
    const tables = {
      business_profiles: [
        { id: id(60), business_name: 'Cool Nigga', category: 'education', is_verified: true },
        { id: id(61), business_name: 'Consultoria EDX', category: 'Consultant', is_verified: true },
      ],
    };
    const finding = await findPlatformItems(
      readPlatformQuery(['Preciso de um especialista']),
      world({ tables, titles: { [id(60)]: { title: 'Cool Nigga' }, [id(61)]: { title: 'Consultoria EDX' } } }),
    );
    expect(finding.items.map((item) => item.title)).toEqual(['Consultoria EDX']);
  });

  it('offers an article only when its own title is about the topic asked', async () => {
    const sources = world({
      tables: {
        blog_posts: [
          { id: id(71), title: 'Notícias da semana' },
          { id: id(70), title: 'Reagrupamento Familiar em Portugal: o guia' },
        ],
        business_profiles: [],
        services: [],
      },
      titles: { [id(70)]: { title: 'Reagrupamento Familiar em Portugal: o guia', slug: 'reagrupamento-familiar' }, [id(71)]: { title: 'Notícias da semana', slug: 'noticias' } },
    });
    const finding = await findPlatformItems(readPlatformQuery(['Como funciona o reagrupamento familiar?']), sources);
    expect(finding.items).toEqual([{ kind: 'article', title: 'Reagrupamento Familiar em Portugal: o guia', link: '/blog?slug=reagrupamento-familiar', facts: [] }]);
    // Only the article about the topic is sent to the hydration.
    expect(sources.calls).toContain('hydrate:1');
  });

  it('reads every list from the cache-backed sources and only the hydration as the user — once per message', async () => {
    const sources = world({ jobs: JOBS, titles: JOB_TITLES, tables: { accommodations: [] } });
    await findPlatformItems(readPlatformQuery(['Quero trabalhar em Paris, e alojamento?']), sources);
    expect(sources.calls.sort()).toEqual(['hydrate:5', 'jobs:FR', 'list:accommodations']);
  });

  it('keeps only what the platform search still shows: hidden items and foreign links are dropped', async () => {
    const jobs = [{ ...JOBS[4], id: id(10) }, { ...JOBS[5], id: id(11) }];
    const sources = world({ jobs, titles: JOB_TITLES, hidden: [id(10)] });
    const finding = await findPlatformItems(readPlatformQuery(['Tem empregos?']), sources);
    expect(finding.items.map((item) => item.link)).toEqual([`/jobs/${id(11)}`]);
  });

  it('claims nothing it could not see: a failed lookup or hydration means no items and no "nothing found"', async () => {
    expect(await findPlatformItems(readPlatformQuery(['Tem empregos?']), world({ fail: ['jobs'] }))).toEqual({ needs: [], items: [] });
    expect(await findPlatformItems(readPlatformQuery(['Tem empregos?']), world({ jobs: JOBS, fail: ['hydrate'] }))).toEqual({ needs: [], items: [] });
    expect(await findPlatformItems(readPlatformQuery(['Procuro alojamento']), world({ fail: ['lists'] }))).toEqual({ needs: [], items: [] });
  });

  it('asks the database nothing when the message needs nothing', async () => {
    const sources = world({ jobs: JOBS });
    expect(await findPlatformItems(readPlatformQuery(['Obrigado, Panfilo!']), sources)).toEqual({ needs: [], items: [] });
    expect(sources.calls).toEqual([]);
  });

  it('never makes an answer wait past its budget', async () => {
    const stuck: PlatformSources = { ...world({}), openJobs: () => new Promise(() => {}) };
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const started = Date.now();
    expect(await findPlatformItemsWithin(readPlatformQuery(['Tem empregos?']), stuck, 30)).toEqual({ needs: [], items: [] });
    expect(Date.now() - started).toBeLessThan(1000);
  });
});
