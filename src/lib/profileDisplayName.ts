/**
 * What the profile header (and share sheets) show as the person's name.
 *
 * Signup parks the registration name in `full_name` and often fills `username` with the
 * email (handle_new_user_profile). An email is not a display handle: when the member has not
 * chosen a real username, the registration full name is what the page must show — never the
 * generic "Utilizador" placeholder while that name exists.
 */

function trimmed(value: string | null | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** A username that looks like an email is the signup default, not a chosen handle. */
export function isEmailLikeUsername(username: string | null | undefined): boolean {
  const value = trimmed(username);
  return value.includes('@');
}

/**
 * Display name for a profile row: chosen username (when it is not just the email), else the
 * registration full name, else the caller's fallback label.
 */
export function profileDisplayName(
  profile: { full_name?: string | null; username?: string | null } | null | undefined,
  fallback = 'Utilizador',
): string {
  const username = trimmed(profile?.username);
  if (username && !isEmailLikeUsername(username)) return username;
  const fullName = trimmed(profile?.full_name);
  if (fullName) return fullName;
  return fallback;
}
