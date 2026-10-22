import { describe, expect, it, vi } from 'vitest';
import {
  ADZUNA_HOSTS, EXTERNAL_JOB_PROVIDERS, boardLink, configuredExternalJobProviders, isExternalJobs, normalizeExternalJobQuery, plainText, searchExternalJobs,
  type ExternalJobsEnv,
} from './external';

/** The cache bypassed (no Redis, no KV): every search reaches the provider double. */
const BARE_ENV: ExternalJobsEnv = { REDIS_CACHE_ENABLED: 'false', KV_CACHE_ENABLED: 'false' };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/** A fetch double answering by host, recording every URL it was asked. */
function fetchDouble(answers: Record<string, (url: URL, init?: RequestInit) => Response | Promise<Response>>) {
  const calls: string[] = [];
  const impl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push(url.toString());
    const answer = answers[url.hostname];
    if (!answer) throw new Error(`unexpected host ${url.hostname}`);
    return answer(url, init);
  });
  return { impl: impl as unknown as typeof fetch, calls };
}

describe('what a board sends is reduced to plain, bounded, safe text', () => {
  it('strips HTML, decodes entities, collapses whitespace and bounds the length', () => {
    expect(plainText('<b>Senior</b> &amp; Staff\n\n Engineer &nbsp; (m/w/d)', 80)).toBe('Senior & Staff Engineer (m/w/d)');
    expect(plainText('x'.repeat(100), 20)).toHaveLength(20);
    expect(plainText('', 80)).toBeNull();
    expect(plainText(42, 80)).toBeNull();
  });

  it('decodes a numeric entity only when it names a printable code point; a malformed one never throws', () => {
    expect(plainText('Caf&#233; &#x41;', 80)).toBe('Café &#x41;');
    expect(plainText('bad &#99999999; &#55296; &#7;', 80)).toBe('bad &#99999999; &#55296; &#7;');
  });

  it('keeps a link only when it is https on the board\'s own hosts', () => {
    const hosts = ADZUNA_HOSTS;
    expect(boardLink('https://www.adzuna.co.uk/jobs/land/ad/123', hosts)).toBe('https://www.adzuna.co.uk/jobs/land/ad/123');
    expect(boardLink('http://www.adzuna.co.uk/jobs/1', hosts)).toBeNull();
    expect(boardLink('https://evil.example/adzuna.co.uk', hosts)).toBeNull();
    expect(boardLink('https://adzuna.co.uk.evil.example/x', hosts)).toBeNull();
    expect(boardLink('https://user:pw@www.adzuna.co.uk/x', hosts)).toBeNull();
    expect(boardLink('javascript:alert(1)', hosts)).toBeNull();
  });

  it('normalizes the query: bounded text, ISO country, sane limit', () => {
    expect(normalizeExternalJobQuery({ text: '  <i>nurse</i> ', countryCode: 'pt', limit: 500 })).toEqual({ text: 'nurse', countryCode: 'PT', city: null, remote: undefined, limit: 20 });
    expect(normalizeExternalJobQuery({ countryCode: 'Portugal', limit: 0 })).toMatchObject({ countryCode: null, limit: 1 });
  });
});

describe('providers are switched on by their credentials, never by default', () => {
  it('registers only what is credentialed; the keyless boards can be switched off', () => {
    expect(configuredExternalJobProviders({}).map((p) => p.id)).toEqual(['remotive', 'arbeitnow']);
    expect(configuredExternalJobProviders({ EXTERNAL_JOBS_PUBLIC_BOARDS: 'off' })).toEqual([]);
    expect(configuredExternalJobProviders({ ADZUNA_APP_ID: 'id', ADZUNA_APP_KEY: 'key', JOOBLE_API_KEY: 'abcdefgh12345', EXTERNAL_JOBS_PUBLIC_BOARDS: 'off' }).map((p) => p.id)).toEqual(['adzuna', 'jooble']);
    expect(configuredExternalJobProviders({ ADZUNA_APP_ID: 'id' }).map((p) => p.id)).not.toContain('adzuna');
    expect(EXTERNAL_JOB_PROVIDERS.map((p) => p.id)).toEqual(['adzuna', 'jooble', 'remotive', 'arbeitnow']);
  });

  it('answers "pending" with no provider, never an empty "none found"', async () => {
    const result = await searchExternalJobs({ ...BARE_ENV, EXTERNAL_JOBS_PUBLIC_BOARDS: 'off' }, { text: 'nurse' });
    expect(result).toEqual({ providers: [], jobs: [], errors: [], pending: true });
  });
});

describe('each board is read on its own API and normalized to one shape', () => {
  it('Adzuna: credentials in the query, country in the path, "Jobs by Adzuna" kept, junk dropped', async () => {
    const { impl, calls } = fetchDouble({
      'api.adzuna.com': () => jsonResponse({ results: [
        { id: 1, title: 'Nurse <b>RN</b>', company: { display_name: 'Hospital &amp; Clinic' }, location: { display_name: 'Lisbon, Portugal' }, salary_min: 28000.4, salary_max: 35000, redirect_url: 'https://www.adzuna.co.uk/land/ad/1', created: '2026-10-20T10:00:00Z' },
        { id: 2, title: 'Phishing', redirect_url: 'https://evil.example/adzuna', created: '2026-10-21T10:00:00Z' },
        { id: 3, title: '', redirect_url: 'https://www.adzuna.co.uk/land/ad/3' },
      ] }),
    });
    const env: ExternalJobsEnv = { ...BARE_ENV, ADZUNA_APP_ID: 'app', ADZUNA_APP_KEY: 'secret', EXTERNAL_JOBS_PUBLIC_BOARDS: 'off' };
    const result = await searchExternalJobs(env, { text: 'nurse', countryCode: 'PT', limit: 5 }, { fetchImpl: impl });
    // Portugal is not an Adzuna country: nothing is asked, nothing is invented.
    expect(result.jobs).toEqual([]);
    expect(calls).toEqual([]);

    const gb = await searchExternalJobs(env, { text: 'nurse', countryCode: 'GB', limit: 5 }, { fetchImpl: impl });
    expect(calls[0]).toContain('https://api.adzuna.com/v1/api/jobs/gb/search/1?');
    expect(calls[0]).toContain('app_id=app');
    expect(calls[0]).toContain('what=nurse');
    expect(gb.providers).toEqual(['adzuna']);
    expect(gb.jobs).toEqual([{
      id: 'adzuna:1', provider: 'adzuna', provider_name: 'Adzuna', title: 'Nurse RN', company: 'Hospital & Clinic', location: 'Lisbon, Portugal',
      country_code: 'GB', remote: null, salary: { min: 28000, max: 35000, currency: null }, published_at: '2026-10-20T10:00:00.000Z',
      url: 'https://www.adzuna.co.uk/land/ad/1', attribution: 'Jobs by Adzuna',
    }]);
  });

  it('Jooble: the key only in the path, the place as a name, links only on jooble.org', async () => {
    const { impl, calls } = fetchDouble({
      'jooble.org': (_url, init) => {
        expect(JSON.parse(String(init?.body))).toEqual({ keywords: 'nurse', location: 'Porto, Portugal', page: 1 });
        return jsonResponse({ jobs: [
          { id: 'j1', title: 'Enfermeiro/a', location: 'Porto', company: 'Clínica', link: 'https://pt.jooble.org/jdp/1', updated: '2026-10-19T08:00:00Z', type: 'Remote' },
          { id: 'j2', title: 'Elsewhere', link: 'https://example.org/x' },
        ] });
      },
    });
    const env: ExternalJobsEnv = { ...BARE_ENV, JOOBLE_API_KEY: 'partner-key-12345', EXTERNAL_JOBS_PUBLIC_BOARDS: 'off' };
    const result = await searchExternalJobs(env, { text: 'nurse', countryCode: 'PT', city: 'Porto' }, { fetchImpl: impl });
    expect(calls[0]).toBe('https://jooble.org/api/partner-key-12345');
    expect(result.jobs.map((j) => j.id)).toEqual(['jooble:j1']);
    expect(result.jobs[0]).toMatchObject({ remote: true, url: 'https://pt.jooble.org/jdp/1', attribution: null, company: 'Clínica' });
  });

  it('Remotive and Arbeitnow: keyless, remote-aware, attribution kept, other countries filtered', async () => {
    const { impl } = fetchDouble({
      'remotive.com': () => jsonResponse({ jobs: [
        { id: 10, url: 'https://remotive.com/remote-jobs/software-dev/dev-10', title: 'Backend Developer', company_name: 'Acme', candidate_required_location: 'Europe', publication_date: '2026-10-21T00:00:00' },
      ] }),
      'www.arbeitnow.com': () => jsonResponse({ data: [
        { slug: 'a1', url: 'https://www.arbeitnow.com/jobs/companies/x/a1', title: 'Pflegekraft', company_name: 'Klinik', remote: false, location: 'Berlin, Germany', created_at: 1_760_000_000 },
        { slug: 'a2', url: 'https://www.arbeitnow.com/jobs/companies/x/a2', title: 'Remote Dev', company_name: 'Co', remote: true, location: 'Remote', created_at: 1_761_000_000 },
        // The board's usual shape: a German city, no country word.
        { slug: 'a3', url: 'https://www.arbeitnow.com/jobs/companies/x/a3', title: 'Elektriker', company_name: 'Werk', remote: false, location: 'München', created_at: 1_759_000_000 },
      ] }),
    });
    const pt = await searchExternalJobs(BARE_ENV, { text: 'dev', countryCode: 'PT' }, { fetchImpl: impl });
    expect(pt.providers.sort()).toEqual(['arbeitnow', 'remotive']);
    // On-site postings in Berlin and Munich are not Portugal results; the remote posting and Remotive's are.
    // Newest first: Remotive's 2026 posting before Arbeitnow's 2025 one.
    expect(pt.jobs.map((j) => j.id)).toEqual(['remotive:10', 'arbeitnow:a2']);
    expect(pt.jobs.find((j) => j.provider === 'remotive')).toMatchObject({ remote: true, attribution: 'Remote jobs by Remotive', url: 'https://remotive.com/remote-jobs/software-dev/dev-10' });

    // A search for Germany keeps every on-site posting, whether or not its place names the country.
    const de = await searchExternalJobs(BARE_ENV, { text: 'pflege', countryCode: 'DE', remote: false }, { fetchImpl: impl });
    expect(de.jobs.map((j) => j.id)).toEqual(['arbeitnow:a1', 'arbeitnow:a3']);
    expect(de.jobs[0]).toMatchObject({ country_code: 'DE', remote: false, published_at: new Date(1_760_000_000 * 1000).toISOString() });
  });

  it('a failing board is named in errors; the others still answer; nothing is filled in', async () => {
    const { impl } = fetchDouble({
      'remotive.com': () => jsonResponse({ error: 'rate limited' }, 429),
      'www.arbeitnow.com': () => jsonResponse({ data: [{ slug: 'a2', url: 'https://www.arbeitnow.com/jobs/companies/x/a2', title: 'Remote Dev', remote: true, location: 'Remote', created_at: 1_761_000_000 }] }),
    });
    const log = vi.fn();
    const result = await searchExternalJobs(BARE_ENV, { text: 'dev' }, { fetchImpl: impl, log });
    expect(result.pending).toBe(false);
    expect(result.providers).toEqual(['arbeitnow']);
    expect(result.errors).toEqual([{ provider: 'remotive', reason: 'remotive_429' }]);
    expect(result.jobs).toHaveLength(1);
    expect(log).toHaveBeenCalledWith('external_jobs_provider_failed', { provider: 'remotive', reason: 'remotive_429' });
  });

  it('a board\'s raw failure never reaches the answer or the log: only a coded reason', async () => {
    const { impl } = fetchDouble({
      'remotive.com': () => { throw new Error('fetch failed: https://api.example/search?app_key=secret'); },
      'www.arbeitnow.com': () => { throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' }); },
    });
    const log = vi.fn();
    const result = await searchExternalJobs(BARE_ENV, { text: 'dev' }, { fetchImpl: impl, log });
    expect(result.errors).toEqual([{ provider: 'remotive', reason: 'failed' }, { provider: 'arbeitnow', reason: 'timeout' }]);
    expect(JSON.stringify(log.mock.calls)).not.toContain('secret');
  });

  it('only a well-formed https list passes the cache validator', () => {
    expect(isExternalJobs([{ id: 'x:1', provider: 'x', title: 't', url: 'https://x.example/1' }])).toBe(true);
    expect(isExternalJobs([{ id: 'x:1', provider: 'x', title: 't', url: 'http://x.example/1' }])).toBe(false);
    expect(isExternalJobs('nope')).toBe(false);
  });
});
