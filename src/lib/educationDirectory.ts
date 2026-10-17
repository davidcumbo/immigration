/**
 * /education — the directory of teaching institutions.
 *
 * The list ships with the app (src/data/mockEducationData.ts, and src/data/africanFriendlyInstitutions.ts — the
 * institutions that receive many students from Africa, and src/data/africanUniversities.ts — renowned
 * universities on the continent): it is not in the database, so nobody can
 * rename an institution or change where its link goes from inside HIMMIH — a change is a code change,
 * reviewed like any other. It is read here once, in its own chunk (the page's code does not carry 450 KB
 * of data), cleaned, and frozen:
 *   - an institution listed twice (same name, same city) is listed once;
 *   - a link is kept only when it is a plain web address (http or https, a real host name, no spaces, no
 *     user name or password, no other port) — anything else is not drawn as a link at all;
 *   - an e-mail or phone that is not one is shown as text, never as a link;
 *   - the cost, written in many currencies ("€€", "R$$$", "C$$$$", "Grátis/€"…), gets one comparable level.
 */
export interface Institution {
  id: string;
  name: string;
  category: string;
  description: string;
  country: string;
  city: string;
  price_level: string;
  official_link: string;
  amenities: string[];
  admission_requirements: string[];
  application_dates: string;
  contact_email: string;
  phone: string;
  founded?: string;
  ranking?: string;
  curriculum?: string;
  languages?: string[];
}

/** 0 free, 1 economic, 2 medium, 3 high, 4 premium. */
export type CostTier = 0 | 1 | 2 | 3 | 4;

export interface EducationEntry {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly description: string;
  readonly country: string;
  readonly city: string;
  /** The cost as the source writes it, shown as is. */
  readonly priceLevel: string;
  readonly costTier: CostTier;
  /** The official site, or null when the stored address is not a safe web address. */
  readonly link: { readonly href: string; readonly host: string } | null;
  readonly email: string | null;
  readonly phone: string | null;
  readonly amenities: readonly string[];
  readonly requirements: readonly string[];
  readonly applicationDates: string;
  readonly founded: string | null;
  readonly ranking: string | null;
  readonly curriculum: string | null;
  readonly languages: readonly string[];
}

const HOST = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

/** A plain web address — or null. What the user sees as the host is what the link opens. */
export function officialLink(value: unknown): { href: string; host: string } | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text || /\s/.test(text) || text.length > 300) return null;
  let url: URL;
  try { url = new URL(text); } catch { return null; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.port) return null;
  if (!HOST.test(url.hostname)) return null;
  return { href: url.href, host: url.hostname.replace(/^www\./, '') };
}

/** One comparable level for a cost written in any currency. */
export function costTier(level: string): CostTier {
  const text = level.trim();
  if (/^(gr[aá]tis|gratuito)/i.test(text)) return 0;
  if (/^(subvencionado|acess[ií]vel)/i.test(text)) return 1;
  const symbols = (text.match(/[€$£₹¥]/g) ?? []).length;
  return Math.min(4, Math.max(1, symbols)) as CostTier;
}

const EMAIL = /^[^@\s<>"']{1,64}@[a-z0-9.-]{1,253}\.[a-z]{2,63}$/i;
const PHONE = /^\+?[0-9 ()./-]{6,24}$/;

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const list = (value: unknown): readonly string[] =>
  Object.freeze(Array.isArray(value) ? value.map(text).filter(Boolean) : []);

/** The source list, cleaned and frozen (see the module's comment). */
export function normalizeInstitutions(raw: readonly Institution[]): readonly EducationEntry[] {
  const seen = new Set<string>();
  const entries: EducationEntry[] = [];
  for (const item of raw) {
    const name = text(item.name);
    const city = text(item.city);
    if (!name) continue;
    const key = `${name.toLocaleLowerCase()}|${city.toLocaleLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const email = text(item.contact_email);
    const phone = text(item.phone);
    entries.push(Object.freeze({
      id: text(item.id),
      name,
      category: text(item.category),
      description: text(item.description),
      country: text(item.country),
      city,
      priceLevel: text(item.price_level),
      costTier: costTier(text(item.price_level)),
      link: (() => { const link = officialLink(item.official_link); return link ? Object.freeze(link) : null; })(),
      email: EMAIL.test(email) ? email : null,
      phone: PHONE.test(phone) ? phone : null,
      amenities: list(item.amenities),
      requirements: list(item.admission_requirements),
      applicationDates: text(item.application_dates),
      founded: text(item.founded) || null,
      ranking: text(item.ranking) || null,
      curriculum: text(item.curriculum) || null,
      languages: list(item.languages),
    }));
  }
  return Object.freeze(entries);
}

let loading: Promise<readonly EducationEntry[]> | null = null;

/** The institutions, read once per visit from their own chunk. A failed read can be tried again. */
export function loadInstitutions(): Promise<readonly EducationEntry[]> {
  loading ??= Promise.all([import('../data/mockEducationData'), import('../data/africanFriendlyInstitutions'), import('../data/africanUniversities')])
    .then(([base, african, continent]) => normalizeInstitutions([...base.mockInstitutions, ...african.africanFriendlyInstitutions, ...continent.africanUniversities]))
    .catch((error) => { loading = null; throw error; });
  return loading;
}
