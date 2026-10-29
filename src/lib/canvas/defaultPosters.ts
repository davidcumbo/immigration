/**
 * The cartaz a profile shows until its owner chooses one (the owner, 2026-10-29): a Canvas photo,
 * never the avatar again behind the avatar.
 *
 * The pool is a hand-picked set of the catalog's high-quality photos — portrait, at least 1080×1350
 * at the source, landscapes, cities and travel; no flags, food or objects — whose `preview` file
 * (what the profile draws) weighs 20–120 KB. defaultPosters.test.ts holds every id to the built
 * catalog and to those numbers, so a retired or replaced photo fails the build, not a profile.
 *
 * Each profile gets one of them "at random", but always the same one: the photo is picked from the
 * profile's id, so there is nothing to store, no write and no query — the default costs one cached
 * static file. Whoever picks a cartaz (a Canvas photo or an upload) replaces it; removing theirs
 * brings the default back.
 */
export const DEFAULT_POSTER_IDS = [
  'africa-baobab-por-do-sol',
  'africa-elefante-savana-africana',
  'africa-mapa-africa-girafas-aquarela',
  'africa-savana-por-do-sol-animais',
  'africa-arranha-ceu-nairobi',
  'americas-estrada-monument-valley',
  'americas-manhattan-empire-state-taxis',
  'americas-moai-ilha-de-pascoa',
  'americas-rua-outono-nova-inglaterra',
  'cities-rua-palmeiras-ilustracao-urbana',
  'europe-torre-eiffel-noturna',
  'nature-praia-paraiso-coqueiros',
  'portugal-arco-rua-augusta-lisboa-2',
  'travel-airports-aviao-decolagem-por-do-s',
  'travel-airports-aviao-skyline-poster',
  'travel-airports-cafe-mapa-mundo-aeroport',
  'travel-airports-mala-passaporte-embarque',
  'work-logistica-global-transporte',
] as const;

/** FNV-1a, 32 bits: the same id always lands on the same photo, and ids spread evenly over the pool. */
function hash(value: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** The default cartaz of a profile, or null when there is no profile id to pick from. */
export function defaultPosterId(profileId: string | null | undefined): string | null {
  if (!profileId) return null;
  return DEFAULT_POSTER_IDS[hash(profileId) % DEFAULT_POSTER_IDS.length];
}

/**
 * Which Canvas photo a profile's cartaz is: the one its owner chose, else — when the owner uploaded
 * none either — its default. Null when an upload is the cartaz.
 */
export function posterCanvasId(profile: { id?: string | null; poster_url?: string | null; poster_background_id?: string | null } | null | undefined): string | null {
  if (!profile) return null;
  if (profile.poster_background_id) return profile.poster_background_id;
  if (profile.poster_url) return null;
  return defaultPosterId(profile.id);
}
