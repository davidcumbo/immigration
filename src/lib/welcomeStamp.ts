import type { User } from '@supabase/supabase-js';

/**
 * The APPROVED! stamp also welcomes a new member (the owner, 2026-10-24: "também deve aparecer
 * quando alguém termina de criar a sua conta na HIMMIH TRIP … mesmo se entrar com Google pela
 * primeira vez"). Supabase keeps no "new account" flag, but the session tells: on the very first
 * sign-in — the email confirmation link, or a first Google entry — the account was confirmed at
 * the moment of that sign-in. Every later sign-in moves `last_sign_in_at` away from it.
 */
const FIRST_SIGN_IN_WINDOW_MS = 2 * 60 * 1000;
/** A first session left open for days is not a welcome any more. */
const NEW_ACCOUNT_MAX_AGE_MS = 2 * 24 * 60 * 60 * 1000;

const time = (value: string | undefined) => (value ? Date.parse(value) : Number.NaN);

/** Whether this session is the account's first sign-in, on an account made in the last two days. */
export function isFirstSignIn(user: Pick<User, 'created_at' | 'last_sign_in_at' | 'confirmed_at' | 'email_confirmed_at'>, now: number): boolean {
  const signedIn = time(user.last_sign_in_at);
  const confirmed = time(user.confirmed_at ?? user.email_confirmed_at);
  const created = time(user.created_at);
  if ([signedIn, confirmed, created].some(Number.isNaN)) return false;
  return Math.abs(signedIn - confirmed) <= FIRST_SIGN_IN_WINDOW_MS && now - created <= NEW_ACCOUNT_MAX_AGE_MS;
}

const SEEN_KEY = (userId: string) => `himmih:welcome-stamped:${userId}`;
/** Without storage (a private window), at least never twice in one page's life. */
const seenThisPage = new Set<string>();

/** True the first time it is asked for this member on this device; the welcome plays once. */
export function claimWelcomeStamp(userId: string): boolean {
  if (seenThisPage.has(userId)) return false;
  seenThisPage.add(userId);
  try {
    if (window.localStorage.getItem(SEEN_KEY(userId))) return false;
    window.localStorage.setItem(SEEN_KEY(userId), '1');
  } catch {
    // Storage refused: the page-life guard above still holds.
  }
  return true;
}
