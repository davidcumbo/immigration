/**
 * How related one ad is to another — the ranking behind the detail page's sidebar.
 *
 * Deliberately a module of its own, with NO React and NO Supabase imports: the scoring is
 * the part worth testing, and keeping it free of the data layer lets it run in the plain
 * node test environment the rest of the suite uses.
 */

export interface Advertisement {
  id: string;
  type: string | null;
  title: string | null;
  content: string | null;
  image_url: string | null;
  link_url: string | null;
  code_ref: string | null;
  cta_label: string | null;
  display_seconds: number | null;
  placement: string | null;
  target_continent: string | null;
  target_country: string | null;
  target_group_id: string | null;
  created_at: string | null;
}

/**
 * How much each signal is worth when ranking one ad's relatedness to another.
 *
 * Ordered by how strongly each one actually predicts "the viewer who opened THAT wants
 * this too". Same advertiser leads by a distance: two ads pointing at the same domain are
 * the same campaign or the same company, which beats any amount of topical overlap.
 */
export const AD_RELATEDNESS_WEIGHTS = Object.freeze({
  sameAdvertiser: 6,
  sameGroup: 4,
  sameCountry: 4,
  sameContinent: 2,
  samePlacement: 2,
  sameType: 1,
  sharedKeyword: 1.5,
  /** At most three keywords count, so a wordy ad cannot dominate on text alone. */
  maxKeywordMatches: 3,
  /**
   * A candidate with no geographic targeting is running everywhere, so it is a defensible
   * fallback for any viewer. Small on purpose — it breaks ties, it does not win them.
   */
  untargetedReach: 0.5,
});

/**
 * Words too common to mean anything. Portuguese first (the platform's primary language),
 * then the English and Spanish that appear in ad copy here.
 */
const AD_STOPWORDS = new Set([
  'para', 'como', 'mais', 'muito', 'voce', 'seu', 'sua', 'com', 'sem', 'por',
  'que', 'uma', 'dos', 'das', 'este', 'esta', 'isso', 'aqui', 'tudo', 'todos', 'todas',
  'melhor', 'agora', 'nosso', 'nossa', 'pelo', 'pela', 'onde', 'quando', 'sobre', 'entre',
  'the', 'and', 'for', 'with', 'your', 'you', 'from', 'best', 'now', 'here', 'all',
  'los', 'las', 'con', 'mejor',
]);

/** Combining diacritical marks — what `normalize('NFD')` splits an accent into. */
const COMBINING_MARKS = /[̀-ͯ]/g;

/**
 * Content words from an ad's title and body.
 *
 * Accents are stripped so "saúde" and "saude" match, and anything under four characters is
 * dropped — short tokens are almost all noise and they match far too eagerly.
 */
export function adKeywords(ad: Pick<Advertisement, 'title' | 'content'>): Set<string> {
  const text = `${ad.title ?? ''} ${ad.content ?? ''}`
    .toLowerCase()
    .normalize('NFD')
    .replace(COMBINING_MARKS, '');
  const tokens = text
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 4 && !AD_STOPWORDS.has(token));
  return new Set(tokens);
}

/**
 * The host an ad points at, or null. Identifies the advertiser: `www.` is dropped so
 * `www.insparya.pt` and `insparya.pt` are recognised as the same company.
 */
export function adAdvertiserHost(ad: Pick<Advertisement, 'link_url'>): string | null {
  if (typeof ad.link_url !== 'string' || !ad.link_url.trim()) return null;
  try {
    return new URL(ad.link_url.trim()).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

/** Relatedness of `candidate` to `current`. Higher is more related; 0 means nothing shared. */
export function scoreAdRelatedness(current: Advertisement, candidate: Advertisement): number {
  const w = AD_RELATEDNESS_WEIGHTS;
  let score = 0;

  const currentHost = adAdvertiserHost(current);
  if (currentHost && currentHost === adAdvertiserHost(candidate)) score += w.sameAdvertiser;

  // Each comparison requires BOTH sides to be set. Two ads that merely share a null are
  // not related by that field — treating them as such would make every untargeted ad
  // score as a close match for every other one.
  if (current.target_group_id && current.target_group_id === candidate.target_group_id) score += w.sameGroup;
  if (current.target_country && current.target_country === candidate.target_country) score += w.sameCountry;
  if (current.target_continent && current.target_continent === candidate.target_continent) score += w.sameContinent;
  if (current.placement && current.placement === candidate.placement) score += w.samePlacement;
  if (current.type && current.type === candidate.type) score += w.sameType;

  if (!candidate.target_continent && !candidate.target_country) score += w.untargetedReach;

  const currentWords = adKeywords(current);
  let matches = 0;
  for (const word of adKeywords(candidate)) {
    if (!currentWords.has(word)) continue;
    matches++;
    if (matches >= w.maxKeywordMatches) break;
  }
  score += matches * w.sharedKeyword;

  return score;
}

/**
 * Whether an ad's targeting matches this viewer. An empty target means "everyone"; a set
 * one must match the viewer's own profile exactly.
 *
 * Every ad-bearing surface (the Shorts overlay, the feed cards) evaluates targeting on the
 * client, the same way ProfilePage already does for cover slides: the campaign list is
 * small and, for the feed placement, served through a public edge cache that must return
 * byte-identical bytes to every visitor — so per-viewer filtering cannot happen upstream of
 * this function.
 */
export function adMatchesViewer(
  ad: Pick<Advertisement, 'target_continent' | 'target_country'>,
  continent: string | null,
  country: string | null
): boolean {
  if (ad.target_continent && ad.target_continent !== continent) return false;
  if (ad.target_country && ad.target_country !== country) return false;
  return true;
}

/** Newest first, with rows carrying no timestamp sorted last rather than unpredictably. */
function byRecency(a: Advertisement, b: Advertisement): number {
  const left = Date.parse(a.created_at ?? '');
  const right = Date.parse(b.created_at ?? '');
  if (Number.isNaN(left) && Number.isNaN(right)) return 0;
  if (Number.isNaN(left)) return 1;
  if (Number.isNaN(right)) return -1;
  return right - left;
}

/**
 * The ads to show alongside `current`, most related first.
 *
 * The current ad is always excluded. Ties break on recency, so among equally related ads
 * the freshest campaign wins rather than whatever order Postgres happened to return.
 */
export function rankRelatedAds(
  current: Advertisement,
  pool: Advertisement[],
  limit = 6
): Advertisement[] {
  return pool
    .filter((candidate) => candidate.id !== current.id)
    .map((candidate) => ({ candidate, score: scoreAdRelatedness(current, candidate) }))
    .sort((a, b) => (b.score - a.score) || byRecency(a.candidate, b.candidate))
    .slice(0, limit)
    .map((entry) => entry.candidate);
}
