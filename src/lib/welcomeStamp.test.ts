// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { claimWelcomeStamp, isFirstSignIn } from './welcomeStamp';
import { readSource } from '../test/readSource';

const now = Date.parse('2026-10-24T12:00:00Z');

describe('isFirstSignIn — the welcome stamp is for a new account, once', () => {
  it('is the first Google entry: created, confirmed and signed in at the same moment', () => {
    const at = '2026-10-24T11:59:00Z';
    expect(isFirstSignIn({ created_at: at, confirmed_at: at, email_confirmed_at: at, last_sign_in_at: at }, now)).toBe(true);
  });

  it('is the email confirmation link: signed up earlier, signed in as it was confirmed', () => {
    expect(isFirstSignIn({
      created_at: '2026-10-24T09:00:00Z',
      email_confirmed_at: '2026-10-24T11:50:00Z',
      last_sign_in_at: '2026-10-24T11:50:01Z',
    }, now)).toBe(true);
  });

  it('is not any later sign-in, an old account, or a user without timestamps', () => {
    expect(isFirstSignIn({
      created_at: '2026-10-24T09:00:00Z',
      confirmed_at: '2026-10-24T09:00:00Z',
      last_sign_in_at: '2026-10-24T11:00:00Z',
    }, now)).toBe(false);
    const old = '2026-10-20T10:00:00Z';
    expect(isFirstSignIn({ created_at: old, confirmed_at: old, last_sign_in_at: old }, now)).toBe(false);
    expect(isFirstSignIn({ created_at: '2026-10-24T11:59:00Z' }, now)).toBe(false);
  });
});

describe('claimWelcomeStamp — once per member on a device', () => {
  beforeEach(() => window.localStorage.clear());

  it('plays the first time only, even after a reload', () => {
    expect(claimWelcomeStamp('member-1')).toBe(true);
    expect(claimWelcomeStamp('member-1')).toBe(false);
    expect(window.localStorage.getItem('himmih:welcome-stamped:member-1')).toBe('1');
    expect(claimWelcomeStamp('member-2')).toBe(true);
  });

  it('is mounted after the gates, as an untappable layer the scroll lock ignores', () => {
    const app = readSource('src/App.tsx');
    expect(app).toContain('{session?.user && isFirstSignIn(session.user, Date.now()) && <Suspense fallback={null}><WelcomeStamp userId={session.user.id} /></Suspense>}');
    // After the Google country gate returns early, so a Google member is stamped in the app itself.
    expect(app.indexOf('<WelcomeStamp')).toBeGreaterThan(app.indexOf('<CompleteProfilePage'));
    const host = readSource('src/components/WelcomeStamp.tsx');
    expect(host).toContain('className="pointer-events-none fixed inset-0 z-[11000]" aria-hidden="true"');
    expect(host).toContain('<ApprovedStamp active={stamped} />');
  });

  // Seen in production (2026-10-24): a new member's first visit on a phone also opens the install
  // sheet (z-[200]); under it the stamp came down blurred behind the sheet's backdrop. The owner:
  // "por sobre tudo" — so it must out-rank every layer the app draws.
  it('sits over every other layer of the app', () => {
    const files = readdirSync('src', { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.(tsx|ts|css)$/.test(file) && !/\.test\.tsx?$/.test(file) && !file.endsWith('WelcomeStamp.tsx'))
      .map((file) => path.join('src', file));
    const layers = [...files, 'index.html'].flatMap((file) => {
      const text = readFileSync(file, 'utf8');
      return [...text.matchAll(/z-\[(\d+)\]|z-index:\s*(\d+)|zIndex:\s*(\d+)/g)].map((m) => Number(m[1] ?? m[2] ?? m[3]));
    });
    expect(layers.length).toBeGreaterThan(100);
    expect(Math.max(...layers)).toBeLessThan(11000);
  });
});
