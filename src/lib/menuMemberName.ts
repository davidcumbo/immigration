/**
 * Name shown in the platform menu top bar (owner, 2026-11-15):
 * the username, else the full name — never the account email.
 */

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function menuMemberName(input: {
  username?: string | null;
  full_name?: string | null;
  email?: string | null;
} | null | undefined): string | null {
  if (!input) return null;
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';

  const pick = (raw: unknown): string | null => {
    if (typeof raw !== 'string') return null;
    const value = raw.trim();
    if (!value) return null;
    if (EMAIL_SHAPE.test(value)) return null;
    if (email && value.toLowerCase() === email) return null;
    return value;
  };

  return pick(input.username) || pick(input.full_name) || null;
}
