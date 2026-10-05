/** Locale-aware formatting for CV templates. No HTML, no dictionary: Intl only. */

export function monthYear(locale: string, month: number | null | undefined, year: number | null | undefined): string {
  if (!year) return '';
  if (!month) return String(year);
  try {
    return new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric' }).format(new Date(Date.UTC(year, month - 1, 15)));
  } catch {
    return `${String(month).padStart(2, '0')}/${year}`;
  }
}

export function period(locale: string, present: string, entry: {
  start_month?: number | null; start_year?: number | null; end_month?: number | null; end_year?: number | null; is_current?: boolean;
}): string {
  const start = monthYear(locale, entry.start_month, entry.start_year);
  const end = entry.is_current ? present : monthYear(locale, entry.end_month, entry.end_year);
  if (start && end) return `${start} – ${end}`;
  return start || end;
}

const regionCache = new Map<string, Intl.DisplayNames | null>();
export function countryName(locale: string, code: string | null | undefined): string {
  if (!code) return '';
  if (!regionCache.has(locale)) {
    try {
      regionCache.set(locale, new Intl.DisplayNames([locale], { type: 'region' }));
    } catch {
      regionCache.set(locale, null);
    }
  }
  return regionCache.get(locale)?.of(code) ?? code;
}

export function place(locale: string, city: string | null | undefined, country: string | null | undefined): string {
  return [city?.trim(), countryName(locale, country)].filter(Boolean).join(', ');
}

export function fullDate(locale: string, iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(date);
}

/** Display form of a link: the host and path, without the scheme. */
export function linkText(url: string): string {
  return url.replace(/^https:\/\//, '').replace(/\/$/, '');
}
