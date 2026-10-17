import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readSource } from '../test/readSource';

const mocks = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock('./supabase', () => ({ supabase: { auth: { getSession: mocks.getSession } } }));

import { freshAccessToken } from './freshAccessToken';

const signedIn = (userId: string, token: string) => ({ data: { session: { user: { id: userId }, access_token: token } } });

describe('freshAccessToken', () => {
  beforeEach(() => mocks.getSession.mockReset());

  it('answers with the token supabase-js holds now (getSession waits for a due refresh)', async () => {
    mocks.getSession.mockResolvedValue(signedIn('viewer', 'refreshed'));
    await expect(freshAccessToken()).resolves.toBe('refreshed');
    await expect(freshAccessToken('viewer')).resolves.toBe('refreshed');
  });

  it('gives nothing without a session, or for a session of another account', async () => {
    mocks.getSession.mockResolvedValue({ data: { session: null } });
    await expect(freshAccessToken()).resolves.toBeNull();
    mocks.getSession.mockResolvedValue(signedIn('someone-else', 'theirs'));
    await expect(freshAccessToken('viewer')).resolves.toBeNull();
  });
});

/**
 * React state's `session.access_token` is the expired token after an iOS resume: every Worker
 * route answered it 401 (measured 2026-10-11..15) and its caller fell back to direct Postgres
 * reads. No source file reads the token off an object any more, except these files and the reads
 * below that take it from where supabase-js keeps it now.
 */
const READS_A_SESSION_IT_WAS_HANDED: Record<string, string> = {
  'src/lib/freshAccessToken.ts': 'the one place the live session is read',
  'src/lib/authIdentity.ts': 'compares sessions; sends nothing',
  'src/pages/AuthPage.tsx': "hands the sign-in gateway's new session to supabase.auth.setSession",
  'src/console/ConsoleSignIn.tsx': "the staff console's sign-in: hands the gateway's new session to supabase.auth.setSession",
};

/** Reads of the token supabase-js holds now: what getSession() answered, where it was asked. */
const READS_OF_THE_LIVE_SESSION: readonly RegExp[] = [
  /const \{ data \} = await supabase\.auth\.getSession\(\);\s*const token = data\.session\?\.access_token;/g,
  /\(await supabase\.auth\.getSession\(\)\)\.data\.session\?\.access_token/g,
  // shortsClient.ts storedAccessToken: the auth client's own stored session, read synchronously
  // for a page that is going away (no await is possible there).
  /\(JSON\.parse\(raw\) as \{ access_token\?: unknown \}\)\.access_token/g,
];

/**
 * Every way left to take the token off an object: `x.access_token` / `x?.access_token` (React
 * state's `session`, `auth.session`, a renamed `s`), `x['access_token']`, and `{ access_token }`
 * destructured in a declaration or a parameter list.
 */
const TOKEN_READS: readonly RegExp[] = [
  /\??\.access_token\b/,
  /\[\s*['"`]access_token['"`]\s*\]/,
  /(?:const|let|var)\s*\{[^{}]*\baccess_token\b[^{}]*\}\s*=/,
  /\(\s*\{[^{}]*\baccess_token\b[^{}]*\}\s*(?::[^)]*)?\)\s*(?:=>|\{)/,
];

function readsTheTokenOffAnObject(source: string): boolean {
  const rest = READS_OF_THE_LIVE_SESSION.reduce((text, read) => text.replace(read, ''), source);
  return TOKEN_READS.some((read) => read.test(rest));
}

function sourceFiles(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

describe('no Worker call takes its bearer token from React state', () => {
  it('catches the token read off any object, whatever it is called', () => {
    for (const read of [
      'const token = session.access_token;',
      'const token = session?.access_token;',
      'const token = s.access_token;',
      'fetch(url, { headers: { Authorization: `Bearer ${auth.session.access_token}` } });',
      'const token = auth.session?.access_token ?? null;',
      "const token = session['access_token'];",
      'const { access_token } = session;',
      'const { access_token: token } = useAuth().session!;',
      'const send = ({ access_token }: Session) => fetch(url, { headers: { Authorization: access_token } });',
    ]) expect(readsTheTokenOffAnObject(read), read).toBe(true);
  });

  it('lets through the token supabase-js holds now, and what only names the field', () => {
    for (const fresh of [
      'const { data } = await supabase.auth.getSession();\n  const token = data.session?.access_token;',
      'token = (await supabase.auth.getSession()).data.session?.access_token ?? null;',
      'await supabase.auth.setSession({ access_token: next, refresh_token: refresh });',
      'interface GatewaySession { access_token: string; refresh_token: string }',
    ]) expect(readsTheTokenOffAnObject(fresh), fresh).toBe(false);
  });

  it('reads every token through freshAccessToken (or getSession) instead of a session object', () => {
    const offenders = sourceFiles(path.join(process.cwd(), 'src'))
      .map((file) => path.relative(process.cwd(), file).split(path.sep).join('/'))
      .filter((file) => !(file in READS_A_SESSION_IT_WAS_HANDED))
      .filter((file) => readsTheTokenOffAnObject(readSource(file)));
    expect(offenders).toEqual([]);
  });
});
