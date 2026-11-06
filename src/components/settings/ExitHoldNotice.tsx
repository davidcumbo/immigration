/**
 * Why the account cannot be deleted or deactivated yet: a specialist with confirmed services still to perform waits for the last one
 * (the owner's rule of 2026-11-06; the database refuses all the same). Red text, not a red fill — AGENTS.md: a warning is red.
 * Shown by the Delete account sheet (DeleteAccount.tsx). Deactivating is not self-service (the support and the staff console do it), and
 * the console says the same thing with the database's own message (financeClient's HeldAccountError).
 */
import type { AccountExitHold } from '../../lib/accountClient';
import { fillCopy, formatLocalDay, formatSlotTime, localDayOf, viewerTimeZone } from '../../lib/bookingTime';
import { localeTag } from '../../lib/i18n/language';
import { useLanguage } from '../../lib/LanguageContext';

/** The sentence, in the viewer's language and time zone; the generic one when the numbers are not known. */
export function exitHoldMessage(hold: AccountExitHold | null, t: (key: string) => string, language: string): string {
  if (!hold || hold.count < 1 || !hold.until) return t('accountExitHeldGeneric');
  const locale = localeTag(language);
  const zone = viewerTimeZone();
  const day = formatLocalDay(localDayOf(hold.until, zone), locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const date = `${day}, ${formatSlotTime(hold.until, zone, locale)}`;
  return fillCopy(t(hold.count === 1 ? 'accountExitHeldOne' : 'accountExitHeldMany'), { count: String(hold.count), date });
}

export function ExitHoldNotice({ hold }: { hold: AccountExitHold | null }) {
  const { t, language } = useLanguage();
  return <p className="account-exit-hold text-error" role="alert">{exitHoldMessage(hold, t, language)}</p>;
}
