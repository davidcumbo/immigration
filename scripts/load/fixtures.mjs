/**
 * What the fake Supabase answers — one handler per RPC function and per table the Worker reads.
 *
 * Shapes follow the SQL that defines each function (supabase/migrations/*) closely enough that the
 * Worker's own validators accept them (worker/cache/feed.ts isFeedPagePayload,
 * worker/cache/homeSidebar.ts isHomeSidebarData, worker/cache/profileView.ts
 * isProfileViewPayload, worker/cache/playback.ts isPlaybackFact, worker/events/consumer.ts
 * readResults). Rows are deterministic (ids.mjs), realistic in size, and generated once per
 * distinct argument set so a hot loop pays no per-request cost beyond JSON serialisation.
 *
 * Pure: no I/O, no clock reads beyond `ctx.now`. The server (fake-supabase.mjs) does the HTTP.
 */
import { deterministicUuid, hash32, pick } from './ids.mjs';

/**
 * @typedef {object} FixtureContext
 * @property {string} method
 * @property {string} path
 * @property {URLSearchParams} query
 * @property {string | null} bearer          the raw bearer string (JWT or api key)
 * @property {string | null} sub             the caller's account id when the bearer is a JWT
 * @property {number} now                    ms since epoch
 */

/** A handler may return plain JSON (→ 200) or this, to control the status. */
export class FixtureResponse {
  /**
   * @param {number} status
   * @param {unknown} body
   */
  constructor(status, body) {
    this.status = status;
    this.body = body;
  }
}

// --- Fixed identities every scenario can rely on ---------------------------------------------

/** The profile `profile-view` opens. Distinct from every simulated user's own sub. */
export const FIXTURE_PROFILE_ID = deterministicUuid('fixture:profile:viewed');

/** Twelve public Shorts — one feed window, the batch a playback-token mint carries. */
export const FIXTURE_SHORT_IDS = Object.freeze(
  Array.from({ length: 12 }, (_unused, index) => deterministicUuid(`fixture:short:${index}`)),
);

/** Four business pages that publish the Shorts; also the "authors" the block check sees. */
export const FIXTURE_BUSINESS_IDS = Object.freeze(
  Array.from({ length: 4 }, (_unused, index) => deterministicUuid(`fixture:business:${index}`)),
);
const FIXTURE_SHORT_AUTHOR_IDS = Object.freeze(
  Array.from({ length: 4 }, (_unused, index) => deterministicUuid(`fixture:short-author:${index}`)),
);
const FIXTURE_POST_AUTHOR_IDS = Object.freeze(
  Array.from({ length: 7 }, (_unused, index) => deterministicUuid(`fixture:post-author:${index}`)),
);

/** A fixed "now" for timestamps, so cached payloads compare equal between runs. */
const EPOCH = Date.UTC(2026, 9, 7, 12, 0, 0); // 2026-10-07T12:00:00Z
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** @param {number} ms */
const iso = (ms) => new Date(ms).toISOString();

const FIRST_NAMES = ['Ana', 'Bruno', 'Carla', 'Diogo', 'Eva', 'Fábio', 'Gisela', 'Hugo', 'Inês', 'João', 'Kátia', 'Luís', 'Marta', 'Nuno', 'Olga', 'Paulo'];
const LAST_NAMES = ['Silva', 'Santos', 'Ferreira', 'Pereira', 'Oliveira', 'Costa', 'Rodrigues', 'Martins', 'Jesus', 'Sousa', 'Fernandes', 'Gonçalves'];
const CITIES = ['Lisboa', 'Porto', 'Toronto', 'Paris', 'Luxemburgo', 'Genebra', 'Dublin', 'Berlim', 'Madrid', 'Londres', 'Montreal', 'Boston'];
const COUNTRIES = [
  { code: 'PT', name: 'Portugal' }, { code: 'CA', name: 'Canadá' }, { code: 'FR', name: 'França' },
  { code: 'LU', name: 'Luxemburgo' }, { code: 'CH', name: 'Suíça' }, { code: 'IE', name: 'Irlanda' },
  { code: 'DE', name: 'Alemanha' }, { code: 'ES', name: 'Espanha' }, { code: 'GB', name: 'Reino Unido' },
  { code: 'US', name: 'Estados Unidos' },
];
const POST_TITLES = [
  'Primeira semana no novo país', 'Como abri conta bancária sem morada fixa', 'Dicas para a entrevista do visto',
  'Onde encontrar quarto perto do trabalho', 'Reconhecimento de diploma: o que correu bem', 'Transporte público: passe mensal vale a pena?',
  'Aprender a língua em 6 meses', 'Documentos que levei e os que faltaram', 'Primeiro emprego: contrato temporário', 'Médico de família — como me inscrevi',
];
const POST_BODIES = [
  'Partilho aqui o que aprendi nestas semanas. A burocracia demora, mas com os documentos certos tudo anda. Perguntem o que quiserem nos comentários.',
  'Levei três idas à repartição até perceber que faltava a tradução certificada. Fica a dica para quem vem a seguir: confirmem a lista antes de marcar.',
  'Consegui marcar a consulta pela aplicação. Demorou duas semanas mas o atendimento foi excelente. Deixo os passos que segui.',
  'Depois de muitos anúncios falsos, encontrei um quarto através de um grupo da comunidade. Nunca paguem adiantado sem ver o contrato.',
];
const EVENT_TITLES = ['Encontro da comunidade', 'Workshop: currículo europeu', 'Sessão de dúvidas sobre vistos', 'Caminhada de domingo', 'Noite de línguas', 'Feira de emprego'];
const EVENT_CATEGORIES = ['community', 'career', 'legal', 'leisure', 'language'];
const HELP_TITLES = ['Ajuda com renda do primeiro mês', 'Passagem para reunir a família', 'Material escolar para duas crianças', 'Cadeira de rodas para a avó'];
const SHORT_CAPTIONS = ['3 erros a evitar no primeiro mês', 'Como pedir o NIF em 2 minutos', 'O que levar para a entrevista', 'Quanto custa viver aqui? (preços reais)', 'Visita ao bairro onde moro', 'Como funciona o passe de transporte'];
const SHORT_CATEGORIES = ['housing', 'documents', 'work', 'daily-life', 'transport', 'health'];
const ACCOMMODATION_TITLES = ['Quarto individual com varanda', 'T1 mobilado perto do metro', 'Estúdio renovado, contas incluídas'];
const PROPERTY_TYPES = ['room', 'apartment', 'studio'];
const BUSINESS_NAMES = ['Ponte Legal — Advogados', 'Casa Nova Relocation', 'Fala Comigo — Escola de Línguas'];
const BUSINESS_CATEGORIES = [['legal', 'visas'], ['relocation', 'housing'], ['education', 'language']];
const BLOG_TITLES = ['Guia completo do visto de trabalho', 'Checklist de chegada: os primeiros 30 dias', 'Como funciona o sistema de saúde', 'Arrendar sem fiador: o que é possível'];
const NEWS_TITLES = ['Novas regras para o reagrupamento familiar entram em vigor', 'Prazo das renovações prolongado até dezembro', 'Centro de atendimento abre segunda unidade', 'Alteração nas taxas consulares a partir de novembro'];
const BLOG_CATEGORIES = ['visas', 'arrival', 'health', 'housing'];

/** @param {string} seed */
function personName(seed) {
  return `${pick(FIRST_NAMES, `${seed}:first`)} ${pick(LAST_NAMES, `${seed}:last`)}`;
}
/** @param {string} id */
const avatarUrl = (id) => `https://media.immitrip.com/avatars/${id}.webp`;

/**
 * @param {string} id
 * @returns {string}
 */
export function authorForShort(id) {
  const index = FIXTURE_SHORT_IDS.indexOf(id);
  return index >= 0 ? FIXTURE_SHORT_AUTHOR_IDS[index % FIXTURE_SHORT_AUTHOR_IDS.length] : deterministicUuid(`fixture:short-author:${id}`);
}

// --- Row builders -----------------------------------------------------------------------------

/**
 * One approved feed post, with the keys get_cached_feed_page selects and the nested objects it
 * builds (author, business, referenced_article, slides, poll).
 * @param {number} page
 * @param {number} index
 * @param {string} [authorId]
 */
function postRow(page, index, authorId) {
  const ordinal = page * 20 + index;
  const id = deterministicUuid(`fixture:post:${page}:${index}:${authorId ?? ''}`);
  const author = authorId ?? FIXTURE_POST_AUTHOR_IDS[ordinal % FIXTURE_POST_AUTHOR_IDS.length];
  const variant = ordinal % 3;
  return {
    id,
    title: pick(POST_TITLES, `${id}:title`),
    content: pick(POST_BODIES, `${id}:body`),
    image_url: variant === 0 ? `https://media.immitrip.com/posts/${id}.webp` : null,
    background_id: variant === 1 ? pick(['aurora', 'dusk', 'paper', 'graphite'], `${id}:bg`) : null,
    youtube_url: null,
    created_at: iso(EPOCH - ordinal * 37 * MINUTE),
    author_id: author,
    business_id: null,
    text_align: 'left',
    vertical_align: 'center',
    likes_count: (ordinal * 7) % 240,
    comments_count: (ordinal * 3) % 40,
    reposts_count: (ordinal * 2) % 15,
    status: 'approved',
    moderation_note: null,
    author: { name: personName(author), avatar: avatarUrl(author), role: 'user' },
    business: null,
    referenced_article: null,
    slides: [],
    poll: null,
  };
}

/**
 * One turismo story, as get_paginated_turismo_posts returns it.
 * @param {number} index
 * @param {number} [offsetMinutes]
 */
function turismoRow(index, offsetMinutes = 0) {
  const id = deterministicUuid(`fixture:turismo:${index}:${offsetMinutes}`);
  const userId = FIXTURE_POST_AUTHOR_IDS[index % FIXTURE_POST_AUTHOR_IDS.length];
  const createdAt = EPOCH - (offsetMinutes + index * 95) * MINUTE;
  return {
    id,
    user_id: userId,
    media_url: `https://media.immitrip.com/stories/${id}.webp`,
    description: pick(['Pôr do sol no rio', 'Primeiro dia de neve', 'Mercado de sábado', 'Vista do escritório', 'Café da esquina'], id),
    created_at: iso(createdAt),
    expires_at: iso(createdAt + 2 * DAY),
    reactions_count: (index * 11) % 90,
    views_count: 120 + (index * 53) % 900,
    full_name: personName(userId),
    avatar_url: avatarUrl(userId),
  };
}

/**
 * One published journey (turismo_journeys row + the author's profile projection).
 * @param {number} page
 * @param {number} index
 * @param {string} [userId]
 */
function journeyRow(page, index, userId) {
  const id = deterministicUuid(`fixture:journey:${page}:${index}:${userId ?? ''}`);
  const user = userId ?? FIXTURE_POST_AUTHOR_IDS[(page * 5 + index) % FIXTURE_POST_AUTHOR_IDS.length];
  const country = pick(COUNTRIES, `${id}:country`);
  return {
    id,
    user_id: user,
    title: `A minha jornada para ${country.name}`,
    description: pick(POST_BODIES, `${id}:desc`),
    status: 'published',
    origin_country: 'Portugal',
    destination_country: country.name,
    destination_city: pick(CITIES, `${id}:city`),
    cover_image_url: `https://media.immitrip.com/journeys/${id}.webp`,
    stage: pick(['planning', 'arrived', 'settled'], `${id}:stage`),
    likes_count: (index * 13) % 70,
    comments_count: (index * 5) % 20,
    created_at: iso(EPOCH - (page * 5 + index) * 6 * HOUR),
    updated_at: iso(EPOCH - (page * 5 + index) * 5 * HOUR),
    profiles: { full_name: personName(user), avatar_url: avatarUrl(user), role: 'user' },
  };
}

/**
 * @param {number} page
 * @param {number} index
 */
function eventRow(page, index) {
  const ordinal = page * 5 + index;
  const id = deterministicUuid(`fixture:event:${page}:${index}`);
  const country = pick(COUNTRIES, `${id}:country`);
  return {
    id,
    title: pick(EVENT_TITLES, `${id}:title`),
    description: 'Encontro aberto a toda a comunidade. Traz um amigo e as tuas dúvidas.',
    category: pick(EVENT_CATEGORIES, `${id}:cat`),
    city: pick(CITIES, `${id}:city`),
    event_date: iso(EPOCH + (ordinal + 2) * DAY).slice(0, 10),
    start_time: `${String(17 + (ordinal % 4)).padStart(2, '0')}:30:00`,
    max_participants: 20 + (ordinal % 5) * 10,
    participant_count: 4 + (ordinal * 3) % 17,
    created_at: iso(EPOCH - ordinal * 9 * HOUR),
    countries: { name: country.name },
  };
}

/** @param {number} index */
function helpRow(index) {
  const id = deterministicUuid(`fixture:help:${index}`);
  const country = pick(COUNTRIES, `${id}:country`);
  const target = 400 + index * 350;
  const confirmed = Math.round(target * (0.25 + 0.3 * index));
  return {
    id,
    title: pick(HELP_TITLES, `${id}:title`),
    city: pick(CITIES, `${id}:city`),
    country_name: country.name,
    currency: 'EUR',
    target_amount: target,
    confirmed_gross: confirmed,
    progress_pct: Math.min(100, Math.round((confirmed / target) * 100)),
    created_at: iso(EPOCH - (index + 1) * 20 * HOUR),
  };
}

/**
 * One Short with the columns shorts_get_one / shorts_for_you_feed / shorts_viral_feed return.
 * @param {string} id
 * @param {number} [index]
 */
function shortRow(id, index = Math.max(0, FIXTURE_SHORT_IDS.indexOf(id))) {
  const business = FIXTURE_BUSINESS_IDS[index % FIXTURE_BUSINESS_IDS.length];
  return {
    id,
    business_page_id: business,
    page_name: BUSINESS_NAMES[index % BUSINESS_NAMES.length],
    page_logo_url: `https://media.immitrip.com/logos/${business}.webp`,
    page_category: BUSINESS_CATEGORIES[index % BUSINESS_CATEGORIES.length][0],
    page_public_id: `biz-${index % FIXTURE_BUSINESS_IDS.length + 1}`,
    author_user_id: authorForShort(id),
    caption: pick(SHORT_CAPTIONS, `${id}:caption`),
    category: pick(SHORT_CATEGORIES, `${id}:cat`),
    language: pick(['pt', 'en', 'fr', 'es'], `${id}:lang`),
    duration_seconds: 18 + (index * 7) % 40,
    width: 720,
    height: 1280,
    aspect_ratio: 0.5625,
    playback_type: 'progressive',
    video_path: `shorts/${id}/720p.mp4`,
    master_manifest_path: null,
    poster_path: `shorts/${id}/poster.webp`,
    thumbnail_path: `shorts/${id}/thumb.webp`,
    likes_count: (index * 31) % 900,
    comments_count: (index * 5) % 60,
    shares_count: (index * 3) % 40,
    saves_count: (index * 2) % 30,
    views_count: 1_000 + (index * 977) % 40_000,
    is_sponsored: false,
    published_at: iso(EPOCH - (index + 1) * 5 * HOUR),
    viewer_liked: false,
    viewer_saved: false,
    viewer_following: false,
    score: Number((0.42 + (index % 5) * 0.07).toFixed(6)),
  };
}

/**
 * The profile row get_cached_profile_view builds (public columns only).
 * @param {string} id
 */
function profileRow(id) {
  const country = pick(COUNTRIES, `${id}:dest`);
  return {
    id,
    username: `membro_${id.slice(0, 6)}`,
    full_name: personName(id),
    created_at: iso(EPOCH - 400 * DAY),
    role: 'user',
    avatar_url: avatarUrl(id),
    poster_url: `https://media.immitrip.com/posters/${id}.webp`,
    poster_background_id: null,
    continent: 'Europe',
    country: country.name,
    language: 'pt',
    preferred_language: 'pt',
    theme: 'dark',
    bio: 'Cheguei há dois anos. Partilho o que aprendi para que o caminho seja mais curto para quem vem a seguir.',
    origin_continent: 'South America',
    origin_country: 'Brasil',
    origin_city: 'Recife',
    current_city: pick(CITIES, `${id}:city`),
    spoken_languages: ['pt', 'en'],
    profession: pick(['Enfermeira', 'Programador', 'Cozinheiro', 'Professora', 'Eletricista'], `${id}:job`),
    interests: ['housing', 'work', 'community'],
    platform_role: null,
    leadership_country_id: null,
    leadership_city: null,
    appointed_at: null,
    appointed_by: null,
    community_visas: null,
    leadership_country: null,
  };
}

/** @type {Map<string, unknown>} */
const memo = new Map();
/**
 * @template T
 * @param {string} key
 * @param {() => T} build
 * @returns {T}
 */
function memoized(key, build) {
  let value = memo.get(key);
  if (value === undefined) {
    value = build();
    memo.set(key, value);
  }
  return /** @type {T} */ (value);
}

/**
 * @param {unknown} value
 * @param {number} fallback
 * @param {number} min
 * @param {number} max
 */
function boundedInt(value, fallback, min, max) {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

/** @param {unknown} value */
function uuidList(value) {
  return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];
}

// --- Payload builders shared by several functions -----------------------------------------------

/**
 * @param {number} page
 * @returns {{ posts: object[], turismo: object[], journeys: object[], events: object[], help: object[] }}
 */
export function feedPagePayload(page) {
  return memoized(`feed:${page}`, () => ({
    posts: Array.from({ length: 20 }, (_u, i) => postRow(page, i)),
    turismo: Array.from({ length: 10 }, (_u, i) => turismoRow(i)),
    journeys: Array.from({ length: 5 }, (_u, i) => journeyRow(page, i)),
    events: Array.from({ length: 5 }, (_u, i) => eventRow(page, i)),
    help: Array.from({ length: 2 }, (_u, i) => helpRow(i)),
  }));
}

/**
 * @param {string} profileId
 */
export function profileViewPayload(profileId) {
  return memoized(`profile:${profileId}`, () => ({
    profile: profileRow(profileId),
    posts: Array.from({ length: 12 }, (_u, i) => postRow(0, i, profileId)),
    postsCount: 12,
    reposts: [],
    journeys: [journeyRow(0, 0, profileId)],
    businessProfile: null,
  }));
}

/** The three sidebar tables, as PostgREST would return each full row. */
export const SIDEBAR_ROWS = Object.freeze({
  accommodations: Array.from({ length: 3 }, (_u, i) => {
    const id = deterministicUuid(`fixture:accommodation:${i}`);
    const country = COUNTRIES[i % COUNTRIES.length];
    return {
      id,
      title: ACCOMMODATION_TITLES[i],
      price: 450 + i * 175,
      currency: 'EUR',
      location_city: CITIES[i],
      location_country: country.name,
      property_type: PROPERTY_TYPES[i],
      images: [`https://media.immitrip.com/accommodations/${id}/1.webp`],
      status: 'active',
      created_at: iso(EPOCH - (i + 1) * 30 * HOUR),
    };
  }),
  business_profiles: FIXTURE_BUSINESS_IDS.slice(0, 3).map((id, i) => ({
    id,
    business_name: BUSINESS_NAMES[i],
    categories: BUSINESS_CATEGORIES[i],
    logo_url: `https://media.immitrip.com/logos/${id}.webp`,
    is_verified: i !== 2,
    status: 'active',
    public_id: `biz-${i + 1}`,
    owner_id: deterministicUuid(`fixture:business-owner:${i}`),
  })),
  blog_posts: [
    ...Array.from({ length: 4 }, (_u, i) => blogRow(i, false)),
    ...Array.from({ length: 4 }, (_u, i) => blogRow(i, true)),
  ],
});

/**
 * @param {number} index
 * @param {boolean} isNews
 */
function blogRow(index, isNews) {
  const id = deterministicUuid(`fixture:blog:${isNews ? 'news' : 'article'}:${index}`);
  const title = isNews ? NEWS_TITLES[index] : BLOG_TITLES[index];
  return {
    id,
    title,
    slug: title.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, ''),
    category: BLOG_CATEGORIES[index],
    cover_image: `https://media.immitrip.com/blog/${id}.webp`,
    read_time: 3 + index * 2,
    is_news: isNews,
    is_published: true,
    summary: isNews ? 'O que muda, para quem, e a partir de quando.' : 'Passo a passo, com os documentos e os prazos reais.',
    urgency: isNews && index === 0 ? 'high' : null,
    author_name: isNews ? 'Redação HIMMIH' : personName(id),
    created_at: iso(EPOCH - (index + 1) * (isNews ? 10 : 50) * HOUR),
  };
}

// --- RPC handlers -------------------------------------------------------------------------------

/**
 * Keyed by function name. Each receives the JSON body (the named arguments) and the context.
 * @type {Record<string, (body: Record<string, unknown>, ctx: FixtureContext) => unknown>}
 */
export const rpc = {
  // worker/cache/feed.ts — SECURITY INVOKER, same page for every caller.
  get_cached_feed_page: (body) => feedPagePayload(boundedInt(body.p_page, 0, 0, 500)),

  // worker/cache/profileView.ts
  get_cached_profile_view: (body) => profileViewPayload(typeof body.p_profile_id === 'string' ? body.p_profile_id : FIXTURE_PROFILE_ID),

  // worker/index.ts stripBlockedFromFeedPage / handleShortsPlaybackToken: uuid[] → nobody blocked.
  rec_blocked_among: () => [],

  // worker/index.ts handleProfileView: boolean.
  users_are_blocked: () => false,

  // src/lib/feedOverlay.ts (direct browser RPC today).
  feed_viewer_overlay: () => ({ stamped: [], reposted: [], saved: [], blocked: [], order: null, story_order: null }),

  // src/lib/sessionPulseStore.ts
  session_pulse: () => ({ unread_messages: false, unread_notifications: false, pending_compliance: false }),

  // src/lib/sessionAccount.ts
  session_bootstrap: (_body, ctx) => ({
    profile: { ...profileRow(ctx.sub ?? FIXTURE_PROFILE_ID), email: null, is_locked: false },
    worker: null,
    pulse: { unread_messages: false, unread_notifications: false, pending_compliance: false },
  }),

  // worker/index.ts hasPendingCompliance: only a literal `false` unlocks.
  has_pending_compliance: () => false,

  // worker/index.ts handleShortsPlaybackToken fast path: every requested public id, with its author.
  shorts_playback_facts: (body) => uuidList(body.p_ids).slice(0, 50).map((id) => ({ id, author_user_id: authorForShort(id) })),

  // Slow path / deep link: a one-row table.
  shorts_get_one: (body) => (typeof body.p_short_id === 'string' ? [shortRow(body.p_short_id)] : []),

  shorts_for_you_feed: (body) => shortsFeed(boundedInt(body.p_limit, 10, 1, 30), uuidList(body.p_exclude)),
  shorts_viral_feed: (body) => shortsFeed(boundedInt(body.p_limit, 12, 1, 30), uuidList(body.p_exclude)),

  // worker/cache/homeSidebar.ts openTalentJobs — reads `.jobs`.
  talent_list_open_jobs: () => ({ enabled: true, jobs: [] }),

  // worker/events/consumer.ts — one call per delivery; every message applied.
  shorts_ingest_engagement_batch: (body) => {
    const batch = Array.isArray(body.p_batch) ? body.p_batch : [];
    return {
      results: batch.slice(0, 100).map((message) => {
        const m = message && typeof message === 'object' ? /** @type {Record<string, unknown>} */ (message) : {};
        return { id: typeof m.id === 'string' ? m.id : null, status: 'applied' };
      }),
    };
  },

  // worker/events/fold.ts (cron) — nothing queued in the fake.
  shorts_fold_counter_deltas: () => ({ rows: 0, shorts: 0, rescored: 0, receipts_pruned: 0 }),

  // The direct path the player uses while the pipeline is off.
  shorts_record_engagement: (body) => ({ success: true, events: Array.isArray(body.p_events) ? body.p_events.length : 0 }),

  // src/lib/inboxSummary.ts — a table: one row per contact.
  messages_inbox: () => memoized('inbox', () => Array.from({ length: 3 }, (_u, i) => {
    const other = FIXTURE_POST_AUTHOR_IDS[i];
    return {
      other_id: other,
      last_message: pick(['Obrigada pela ajuda!', 'Consegui marcar para terça.', 'Envio-te o contacto já.'], other),
      last_message_at: iso(EPOCH - (i + 1) * 3 * HOUR),
      business_id: i === 1 ? FIXTURE_BUSINESS_IDS[0] : null,
      unread_count: i === 0 ? 1 : 0,
    };
  })),

  // src/lib/recommendations — resolved per viewer, no raw weights.
  rec_get_config: () => ({ enabled: true, learning: true, personalizationAllowed: true, surfaces: {}, onboarded: true, homeFeedSessions: false }),

  // The story strip RPC (also what get_cached_feed_page's `turismo` list comes from).
  get_paginated_turismo_posts: (body) => Array.from({ length: boundedInt(body.p_limit, 10, 1, 50) }, (_u, i) => turismoRow(i)),
};

/**
 * @param {number} limit
 * @param {string[]} exclude
 */
function shortsFeed(limit, exclude) {
  const excluded = new Set(exclude);
  return FIXTURE_SHORT_IDS.filter((id) => !excluded.has(id)).slice(0, limit).map((id) => shortRow(id));
}

// --- Table handlers -----------------------------------------------------------------------------

/**
 * Keyed by table name; each returns the FULL rows — the server applies the PostgREST query
 * (filters, select, limit) through applyPostgrestQuery so the Worker's own query string is honoured.
 * @type {Record<string, (query: URLSearchParams, ctx: FixtureContext) => object[]>}
 */
export const tables = {
  accommodations: () => SIDEBAR_ROWS.accommodations,
  business_profiles: () => SIDEBAR_ROWS.business_profiles,
  blog_posts: () => SIDEBAR_ROWS.blog_posts,
  posts: () => feedPagePayload(0).posts,
  direct_messages: () => [],
  admin_user_messages: () => [],
  messages: () => [],
};

const RESERVED_PARAMS = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns']);

/**
 * The subset of PostgREST's query language the Worker uses: `col=eq.value` filters, a flat
 * `select` column list, `limit` and `offset`. Anything else (embedded resources, `is.`, `in.`,
 * ordering) is accepted and ignored — the fixtures are already in the order the query asks for.
 *
 * @param {object[]} rows
 * @param {URLSearchParams} query
 * @returns {object[]}
 */
export function applyPostgrestQuery(rows, query) {
  let result = rows;
  for (const [key, value] of query.entries()) {
    if (RESERVED_PARAMS.has(key)) continue;
    if (value.startsWith('eq.')) {
      const expected = value.slice(3);
      result = result.filter((row) => String(/** @type {any} */ (row)[key]) === expected);
    }
  }
  const offset = Number(query.get('offset') ?? 0);
  if (Number.isInteger(offset) && offset > 0) result = result.slice(offset);
  const limit = Number(query.get('limit') ?? NaN);
  if (Number.isInteger(limit) && limit >= 0) result = result.slice(0, limit);
  const select = query.get('select');
  if (select && select !== '*' && !/[()]/.test(select)) {
    const columns = select.split(',').map((column) => column.trim()).filter(Boolean);
    result = result.map((row) => Object.fromEntries(columns.map((column) => [column, /** @type {any} */ (row)[column] ?? null])));
  }
  return result;
}

// --- The Home aggregator's leaves (worker/feed/leaves.ts validators; migration 20261007110000) ----

/** The pool: the newest 400 approved posts — the same rows as feed pages 0..19, so hydration by id finds them. */
export function feedPoolPosts(limit = 400) {
  return memoized(`pool:posts:${limit}`, () => {
    const rows = [];
    for (let page = 0; rows.length < limit; page += 1) rows.push(...feedPagePayload(page).posts);
    return rows.slice(0, limit).map((post) => ({
      id: post.id,
      author_id: post.author_id,
      business_id: post.business_id,
      created_at: post.created_at,
      likes_count: post.likes_count,
      comments_count: post.comments_count,
      reposts_count: post.reposts_count,
      topics: hash32(post.id) % 3 === 0 ? [] : [pick(SHORT_CATEGORIES, `${post.id}:topic`)],
      country_id: null,
    }));
  });
}

/** Every post the pool can name, by id — what feed_hydrate_posts answers from. */
function pooledPostById(id) {
  return memoized('pool:posts:index', () => new Map(feedPoolPosts(400).map((row) => [row.id, row]))).get(id);
}

export function feedPoolStories(limit = 100) {
  return memoized(`pool:stories:${limit}`, () => Array.from({ length: Math.min(limit, 40) }, (_u, i) => ({
    ...turismoRow(i),
    media_type: 'image',
    video_path: null,
    poster_path: null,
    duration_seconds: null,
    width: 1080,
    height: 1920,
    background_id: null,
    help_request_id: null,
    topics: [],
    country_id: null,
    recent_views: (i * 7) % 50,
    author_groups: [],
  })));
}

export function feedPoolShortsViral(limit = 60) {
  return memoized(`pool:shorts:${limit}`, () => FIXTURE_SHORT_IDS.slice(0, limit).map((id) => {
    const row = shortRow(id);
    return { ...row, created_at: row.published_at, quality_score: row.score, ranking_score: row.score, is_sponsored: false };
  }));
}

/** The viewer's interest vector: personalised, two topics, nothing excluded. userId MUST be the caller's. */
export function feedViewerVector(sub) {
  return {
    userId: sub,
    personalized: true,
    cold: false,
    topic: { housing: 0.8, work: 0.5 },
    country: {},
    followedBusinesses: [],
    joinedGroups: [],
    followedUsers: [],
    suppressedAuthors: [],
    suppressedCountries: [],
    suppressedTopics: [],
    suppressedEntities: [],
    excludedUsers: [],
    viewerCountry: null,
    seenPosts: [],
    seenStories: [],
    shortCategories: [],
    shortsHidden: [],
    likedShorts: [],
    savedShorts: [],
    storyAuthorsEngaged: {},
  };
}

export const FEED_RANKER_SETTINGS = Object.freeze({
  recommendations_enabled: true,
  weights: { home_feed: {}, stories: {} },
  limits: {},
  surfaces: {},
  shorts_enabled: true,
  shorts_ranking: {},
});

Object.assign(rpc, {
  // worker/feed/leaves.ts — viewer-independent leaves, cached by the Worker and refreshed by its cron.
  feed_ranker_settings: () => FEED_RANKER_SETTINGS,
  feed_pool_posts: (body) => feedPoolPosts(boundedInt(body.p_limit, 400, 50, 1000)),
  feed_pool_stories: (body) => feedPoolStories(boundedInt(body.p_limit, 100, 12, 400)),
  feed_pool_shorts_viral: (body) => feedPoolShortsViral(boundedInt(body.p_limit, 60, 1, 60)),
  // Per viewer: the vector names the caller (the Worker refuses one that does not).
  feed_viewer_vector: (_body, ctx) => feedViewerVector(ctx.sub ?? FIXTURE_PROFILE_ID),
  // Cards by id, in get_cached_feed_page's row shape; ids the pool never named are simply absent.
  feed_hydrate_posts: (body) => uuidList(body.p_ids).slice(0, 50).map((id) => {
    const pooled = pooledPostById(id);
    if (!pooled) return null;
    const page = Math.floor(feedPoolPosts(400).indexOf(pooled) / 20);
    return feedPagePayload(page).posts.find((post) => post.id === id) ?? null;
  }).filter(Boolean),
  // The one per-page database call: the viewer's lists plus the posts' live counters (20261007120000).
  feed_page_overlay: (body) => ({
    stamped: [], reposted: [], saved: [], blocked: [],
    counts: uuidList(body.p_post_ids).slice(0, 200).map((id) => {
      const pooled = pooledPostById(id);
      return { id, likes_count: (pooled?.likes_count ?? 0) + 1, comments_count: pooled?.comments_count ?? 0, reposts_count: pooled?.reposts_count ?? 0 };
    }),
  }),
});

/** Builds the sidebar payload the Worker assembles from the table fixtures (for tests and docs). */
export function homeSidebarPayload() {
  const select = (table, params) => applyPostgrestQuery(tables[table](new URLSearchParams(params), /** @type {any} */ ({})), new URLSearchParams(params));
  const blogSelect = 'id,title,slug,category,cover_image,read_time,is_news,summary,urgency,author_name,created_at';
  return {
    jobs: /** @type {{ jobs: object[] }} */ (rpc.talent_list_open_jobs({}, /** @type {any} */ ({}))).jobs,
    accommodations: select('accommodations', { select: 'id,title,price,currency,location_city,location_country,property_type,images', status: 'eq.active', order: 'created_at.desc', limit: '3' }),
    specialists: select('business_profiles', { select: 'id,business_name,categories,logo_url,is_verified', status: 'eq.active', limit: '3' }),
    blog: select('blog_posts', { select: blogSelect, is_published: 'eq.true', is_news: 'eq.false', order: 'created_at.desc', limit: '4' }),
    blogNews: select('blog_posts', { select: blogSelect, is_published: 'eq.true', is_news: 'eq.true', order: 'created_at.desc', limit: '4' }),
  };
}

/** PostgREST's "unknown function" error, as the real server words it. */
export function unknownFunctionError(fn, argNames) {
  return new FixtureResponse(404, {
    code: 'PGRST202',
    details: 'Searched for the function public.' + fn + (argNames.length ? ' with parameters ' + argNames.join(', ') : ' without parameters') + ' or with a single unnamed json/jsonb parameter, but no matches were found in the schema cache.',
    hint: null,
    message: `Could not find the function public.${fn}(${argNames.join(', ')}) in the schema cache`,
  });
}

/** PostgREST's "unknown table" error. */
export function unknownTableError(table) {
  return new FixtureResponse(404, {
    code: 'PGRST205',
    details: null,
    hint: null,
    message: `Could not find the table 'public.${table}' in the schema cache`,
  });
}
