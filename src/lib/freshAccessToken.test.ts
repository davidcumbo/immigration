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
 * reads. No source file reads the token off a session object any more, except these.
 */
const READS_A_SESSION_IT_WAS_HANDED: Record<string, string> = {
  'src/lib/freshAccessToken.ts': 'the one place the live session is read',
  'src/lib/authIdentity.ts': 'compares sessions; sends nothing',
  'src/pages/AuthPage.tsx': "hands the sign-in gateway's new session to supabase.auth.setSession",
};

function sourceFiles(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

describe('no Worker call takes its bearer token from React state', () => {
  it('reads every token through freshAccessToken (or getSession) instead of a session object', () => {
    const offenders = sourceFiles(path.join(process.cwd(), 'src'))
      .map((file) => path.relative(process.cwd(), file).split(path.sep).join('/'))
      .filter((file) => !(file in READS_A_SESSION_IT_WAS_HANDED))
      .filter((file) => /(?<![\w.])session[!?]?\.access_token/.test(readSource(file)));
    expect(offenders).toEqual([]);
  });
});
