import { activeBusinessLocale, t } from './i18n/runtime';

/** Country name in the reader's language ("PT" → "Portugal"), or the code if Intl cannot name it. */
export function countryName(code: string | null | undefined): string {
  if (!code) return '';
  try {
    return new Intl.DisplayNames([activeBusinessLocale()], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** ISO 3166-1 alpha-2 codes Intl can name, sorted by name in the reader's language. */
export function countryOptions(): Array<{ code: string; name: string }> {
  const codes: string[] = [];
  for (let a = 65; a <= 90; a += 1) {
    for (let b = 65; b <= 90; b += 1) codes.push(String.fromCharCode(a, b));
  }
  let names: Intl.DisplayNames | null = null;
  try {
    names = new Intl.DisplayNames([activeBusinessLocale()], { type: 'region', fallback: 'none' });
  } catch {
    names = null;
  }
  const options = codes
    .map((code) => ({ code, name: names?.of(code) ?? '' }))
    // Unassigned and user-assigned codes come back empty or unchanged; real regions get a name.
    .filter(({ code, name }) => name && name !== code && !['EU', 'EZ', 'UN', 'QO', 'XA', 'XB', 'ZZ'].includes(code));
  const collator = new Intl.Collator(activeBusinessLocale());
  return options.sort((x, y) => collator.compare(x.name, y.name));
}

/** A whole number in the reader's language ("1 250", "1,250"). */
export function formatCount(value: number): string {
  return new Intl.NumberFormat(activeBusinessLocale(), { maximumFractionDigits: 0 }).format(value);
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(activeBusinessLocale(), { dateStyle: 'medium' }).format(date);
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(activeBusinessLocale(), { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

export const roleLabel = (role: string) => t(`role.${role}`);
export const orgTypeLabel = (type: string) => t(`orgType.${type}`);
export const verificationLabel = (status: string) => t(`verification.${status}`);

/** Audit actions are stable codes ("member.invited"); unknown ones are shown as the code. */
export function auditActionLabel(action: string): string {
  const key = `audit.action.${action}`;
  const label = t(key);
  return label === key ? action : label;
}
