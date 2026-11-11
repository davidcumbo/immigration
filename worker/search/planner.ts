/**
 * Query planning: intent inference and execution-strategy selection.
 *
 * DETERMINISTIC BY DESIGN — NO MODEL CALL.
 * ----------------------------------------
 * Every search request runs through this. Putting a generative model on that path would
 * add hundreds of milliseconds and real per-query cost to answer a question that keyword
 * lookup answers correctly: "is this person asking about jobs, housing, or a person?".
 * It would also make search results non-reproducible, which makes them untestable.
 *
 * So the planner is a lexicon. It is multilingual because the platform is: the audience
 * writes in Portuguese, English, French and Spanish, frequently mixed within one query
 * ("quarto para alugar in Lisboa"). The old client-side implementation had the same
 * instinct — a synonym table — but used it to widen an ILIKE fan-out across ten tables.
 * Here the same knowledge steers WEIGHTS instead, and the weights are one small jsonb
 * argument to a single database call.
 *
 * WHAT THE PLANNER MAY AND MAY NOT DO
 * -----------------------------------
 * It may: bias type weights, pick an execution strategy, note a location hint.
 * It may NOT: fan out, choose tables, add round trips, or drop a type entirely. A query
 * planned as "employment" still searches everything — jobs simply score higher. Nobody
 * loses a result because a lexicon guessed wrong.
 */

import { SEARCH_ENTITY_TYPES, SEARCH_REGISTRY, type SearchEntityType } from './registry';

export type SearchIntent =
  | 'entity_lookup'
  | 'employment'
  | 'commerce'
  | 'housing'
  | 'education'
  | 'support'
  | 'event'
  | 'service'
  | 'community'
  | 'media'
  | 'general';

/**
 * Execution strategies. The planner picks exactly ONE. It never runs two.
 *
 *   hybrid     Cloudflare AI Search retrieval -> candidate ids -> one DB hydration.
 *   lexical    One DB call that both retrieves and hydrates (search_query_v1).
 *
 * `lexical` is not a degraded mode — it is the correct choice for a short exact-name
 * lookup, where semantic retrieval adds latency and nothing else, and it is also the
 * permanent fallback when AI Search is unavailable.
 */
export type SearchStrategy = 'hybrid' | 'lexical';

export interface QueryPlan {
  /** Whitespace-normalized, length-bounded query actually sent downstream. */
  readonly normalizedQuery: string;
  readonly intent: SearchIntent;
  readonly strategy: SearchStrategy;
  /** Additive per-type score bonuses handed to the database as one jsonb argument. */
  readonly typeWeights: Readonly<Partial<Record<SearchEntityType, number>>>;
  /** Types the planner considers primary — used only for UI section ordering. */
  readonly primaryTypes: readonly SearchEntityType[];
  /** A location token spotted in the text, for telemetry and UI hinting only. */
  readonly locationHint: string | null;
  /** True when the query looks like a person/company name rather than a topic. */
  readonly exactNameIntent: boolean;
}

/**
 * Intent lexicons, pt/en/fr/es. Matched against accent-folded, lowercased tokens.
 *
 * Keep these as STEMS where the languages allow it ('aluga' covers aluga/alugar/aluguer/
 * alugando), because matching is prefix-based below. Do not add a term so generic it fires
 * on ordinary prose — 'casa' earns its place, 'para' would not.
 */
const INTENT_LEXICON: Readonly<Record<Exclude<SearchIntent, 'entity_lookup' | 'general'>, readonly string[]>> = {
  employment: [
    'emprego', 'empregos', 'trabalho', 'trabalhar', 'vaga', 'vagas', 'contrata', 'salario',
    'job', 'jobs', 'work', 'working', 'hiring', 'vacancy', 'vacancies', 'salary', 'career',
    'emploi', 'emplois', 'travail', 'travailler', 'embauche', 'salaire', 'poste',
    'empleo', 'empleos', 'trabajo', 'contratacion', 'sueldo',
    'cozinheiro', 'cook', 'chef', 'motorista', 'driver', 'pedreiro', 'estagio', 'internship',
  ],
  housing: [
    'alojamento', 'aluga', 'aluguer', 'aluguel', 'arrenda', 'quarto', 'quartos', 'casa',
    'apartamento', 'moradia', 'morar', 'habitacao',
    'accommodation', 'housing', 'rent', 'rental', 'renting', 'room', 'rooms', 'flat',
    'apartment', 'house', 'lodging', 'sublet',
    'logement', 'louer', 'loyer', 'chambre', 'appartement', 'maison', 'hebergement',
    'alojamiento', 'alquiler', 'alquilar', 'habitacion', 'piso', 'vivienda',
  ],
  commerce: [
    'comprar', 'compra', 'vender', 'venda', 'barato', 'barata', 'preco', 'usado', 'novo',
    'mercado', 'produto', 'loja',
    'empresa', 'empresas', 'organizacao', 'organizacoes', 'companhia',
    'buy', 'sell', 'selling', 'cheap', 'price', 'used', 'secondhand', 'marketplace',
    'product', 'shop', 'deal', 'bargain',
    'company', 'companies', 'organization', 'organisation',
    'acheter', 'vendre', 'vente', 'pas cher', 'prix', 'occasion', 'marche', 'produit',
    'entreprise', 'entreprises',
    'comprar', 'vender', 'barato', 'precio', 'usado', 'mercado', 'tienda',
    'empresa', 'empresas', 'organizacion',
    'iphone', 'telemovel', 'telefone', 'phone', 'portatil', 'laptop', 'carro', 'car',
  ],
  education: [
    'bolsa', 'bolsas', 'estudar', 'estudo', 'estudos', 'universidade', 'faculdade', 'curso',
    'cursos', 'aprender', 'formacao', 'ensino', 'mestrado', 'licenciatura', 'doutoramento',
    'scholarship', 'scholarships', 'study', 'studying', 'university', 'college', 'course',
    'courses', 'learn', 'learning', 'degree', 'master', 'phd', 'education', 'training',
    'bourse', 'bourses', 'etudier', 'etudes', 'universite', 'cours', 'apprendre', 'formation',
    'beca', 'becas', 'estudiar', 'universidad', 'curso', 'aprender', 'maestria',
  ],
  service: [
    'servico', 'servicos', 'advogado', 'advocacia', 'contabilista', 'tradutor', 'traducao',
    'consultoria', 'especialista', 'agendar', 'marcacao', 'despachante',
    'service', 'services', 'lawyer', 'attorney', 'accountant', 'translator', 'translation',
    'consultant', 'consulting', 'specialist', 'booking', 'appointment', 'notary',
    'avocat', 'comptable', 'traducteur', 'traduction', 'consultant', 'specialiste',
    'abogado', 'contador', 'traductor', 'asesoria', 'especialista', 'cita',
    'visto', 'visa', 'vistos', 'visas', 'imigracao', 'immigration', 'cidadania',
    'citizenship', 'nacionalidade', 'nationalite', 'passaporte', 'passport', 'residencia',
  ],
  support: [
    'ajuda', 'ajudar', 'apoio', 'socorro', 'preciso', 'urgente', 'doacao', 'donativo',
    'vaquinha', 'angariar',
    'help', 'support', 'assistance', 'urgent', 'need', 'donate', 'donation', 'fundraiser',
    'fundraising',
    'aide', 'aider', 'soutien', 'urgent', 'besoin', 'don', 'cagnotte',
    'ayuda', 'apoyo', 'urgente', 'necesito', 'donacion',
  ],
  event: [
    'evento', 'eventos', 'encontro', 'festa', 'conferencia', 'workshop', 'meetup',
    'palestra', 'feira',
    'event', 'events', 'meetup', 'meeting', 'party', 'conference', 'workshop', 'talk',
    'fair', 'festival',
    'evenement', 'evenements', 'rencontre', 'fete', 'conference', 'atelier', 'salon',
    'evento', 'eventos', 'encuentro', 'fiesta', 'conferencia', 'taller',
  ],
  community: [
    'comunidade', 'comunidades', 'grupo', 'grupos', 'associacao', 'membros',
    'community', 'communities', 'group', 'groups', 'association', 'members', 'forum',
    'communaute', 'communautes', 'groupe', 'groupes', 'association', 'membres',
    'comunidad', 'grupo', 'grupos', 'asociacion', 'miembros',
  ],
  // Format words, not topical ones - a video host's name is not ABOUT anything, so no caption or
  // post body will ever mention it on its own. This intent exists specifically so a
  // navigational query for a media KIND still lands on shorts/posts/articles instead of
  // depending on their text to coincidentally mention it (see the projection-side keyword
  // fix in 20260912150000_search_media_intent_keywords.sql, which is what actually makes
  // these queries retrievable at all - this lexicon entry only affects ranking/section order).
  //
  // Tokens reach scoreIntent already accent-folded (see foldText in planQuery), so every
  // stem below is written unaccented - an accented entry would simply never match. Each
  // concept appears as exactly ONE stem, not one entry per inflection: 'short' already
  // covers 'shorts' by the same prefix rule that lets 'aluga' cover 'aluguer' above, so
  // listing both would double-count a single query as two independent lexicon hits (the
  // 'visto'/'vistos' collision documented below, but by accident instead of on purpose) and
  // wrongly cross the >=2 confidence threshold that forces the lexical-only path - exactly
  // what a bare format word like "Imagens" must NOT do, since nothing may lexically match
  // the word "imagens" itself. 'imag' is deliberately short because it is the only common
  // stem across imagem/imagens/image/images/imagen/imagenes in one entry.
  media: [
    'video', 'youtube', 'short', 'reels', 'curto', 'imag', 'foto', 'photo',
    'conteudo', 'content', 'contenu', 'contenido', 'publicac', 'post',
    'artigo', 'article', 'articulo', 'noticia', 'news', 'actualite', 'picture',
    // Polls ride on posts (question text is projected into the parent post).
    'sondag', 'enquete', 'poll', 'votacao', 'voto', 'opcoes',
  ],
};

/** Which types an intent promotes, and by how much. Bounded so relevance stays dominant. */
const INTENT_BOOSTS: Readonly<Record<SearchIntent, Readonly<Partial<Record<SearchEntityType, number>>>>> = {
  employment:    { job: 2.2, organization: 1.2, service: 0.6, community_group: 0.4, post: 0.2 },
  housing:       { accommodation: 2.2, post: 0.3, community_group: 0.3, service: 0.2 },
  commerce:      { market_item: 2.2, organization: 1.8, service: 0.6, post: 0.2 },
  education:     { scholarship: 2.2, business: 1.4, organization: 1.0, blog_post: 0.5, service: 0.3, community_group: 0.2 },
  service:       { service: 2.0, business: 1.6, blog_post: 0.3 },
  support:       { help_request: 2.2, community_group: 0.5, post: 0.3 },
  event:         { event: 2.2, community_group: 0.4 },
  community:     { community_group: 2.0, profile: 0.4 },
  media:         { short: 2.2, post: 1.8, blog_post: 1.0 },
  entity_lookup: { profile: 2.2, business: 1.8, organization: 1.6, community_group: 0.3 },
  general:       {},
};

const PRIMARY_TYPES: Readonly<Record<SearchIntent, readonly SearchEntityType[]>> = {
  employment:    ['job', 'organization', 'service'],
  housing:       ['accommodation'],
  commerce:      ['market_item', 'organization', 'service'],
  // Institutions (business) + scholarships + guides — "universidade em Lisboa" must surface schools.
  education:     ['scholarship', 'business', 'organization', 'blog_post'],
  service:       ['service', 'business'],
  support:       ['help_request'],
  event:         ['event'],
  community:     ['community_group'],
  media:         ['short', 'post', 'blog_post'],
  entity_lookup: ['profile', 'business', 'organization'],
  general:       [],
};

/** "in Porto", "em Lisboa", "à Paris", "en Madrid" — the token after a location preposition. */
const LOCATION_PATTERN =
  /(?:^|\s)(?:em|no|na|in|at|à|a|en|dans)\s+([\p{L}][\p{L}\-']{1,28}(?:\s+[\p{L}][\p{L}\-']{1,28})?)\s*$/iu;

/** Long natural-language phrases (PT/FR/ES/EN) stay under one typed sentence. */
export const SEARCH_MAX_QUERY_LENGTH = 280;

/** Accent-folded, lowercased. Mirrors the database's paths_normalize_text(). */
export function foldText(value: string): string {
  // U+0300-U+036F is the combining-diacritical-marks block that NFD splits accents into.
  // Written as escapes, not literal marks, so the source stays readable in any editor.
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function normalizeQuery(raw: string): string {
  return raw.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, SEARCH_MAX_QUERY_LENGTH);
}

function scoreIntent(tokens: readonly string[]): { intent: SearchIntent; score: number } {
  let best: SearchIntent = 'general';
  let bestScore = 0;
  for (const [intent, terms] of Object.entries(INTENT_LEXICON)) {
    let score = 0;
    for (const term of terms) {
      // Prefix match, so 'aluga' covers 'alugar'/'aluguer' without listing each form.
      // Requires the token to be at least as long as the stem minus nothing, which keeps
      // 'car' from matching inside 'carta' only because a token equals or extends the stem.
      if (tokens.some((token) => token === term || token.startsWith(term) || term.startsWith(token) && token.length >= 4)) {
        score += 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = intent as SearchIntent;
    }
  }
  return { intent: best, score: bestScore };
}

/**
 * Looks like a name: two-to-four capitalized words, no lexicon hit, no digits.
 *
 * Checked on the RAW text, because capitalization is the whole signal — "Maria Fernandes"
 * is a person, "maria fernandes" could be, and "cook in porto" is not. A quoted string is
 * treated as an explicit exact-name request.
 */
function looksLikeName(raw: string): boolean {
  const trimmed = raw.trim();
  if (/^".+"$/.test(trimmed) || /^'.+'$/.test(trimmed)) return true;
  if (/\d/.test(trimmed)) return false;
  const words = trimmed.split(/\s+/);
  if (words.length < 2 || words.length > 4) return false;
  return words.every((word) => /^[\p{Lu}][\p{L}'’\-]{1,}$/u.test(word));
}

export interface PlanOptions {
  /** True only when the AI Search binding exists AND the kill switch has not disabled it. */
  readonly aiSearchAvailable: boolean;
  /** An explicit type filter from the client pins the plan to those types. */
  readonly requestedTypes?: readonly SearchEntityType[];
}

export function planQuery(rawQuery: string, options: PlanOptions): QueryPlan {
  const normalizedQuery = normalizeQuery(rawQuery);
  const folded = foldText(normalizedQuery);
  const tokens = folded.split(' ').filter((token) => token.length >= 2);

  const exactNameIntent = looksLikeName(normalizedQuery);
  const lexical = scoreIntent(tokens);

  // A name beats the lexicon: "Chef Silva" is a person, not an employment query. Only when
  // the lexicon is confident (2+ distinct hits) does topical intent win back.
  const intent: SearchIntent =
    exactNameIntent && lexical.score < 2 ? 'entity_lookup'
      : lexical.score > 0 ? lexical.intent
        : 'general';

  const typeWeights: Partial<Record<SearchEntityType, number>> = {};
  for (const type of SEARCH_ENTITY_TYPES) {
    typeWeights[type] = SEARCH_REGISTRY[type].baseWeight;
  }
  for (const [type, boost] of Object.entries(INTENT_BOOSTS[intent])) {
    typeWeights[type as SearchEntityType] =
      (typeWeights[type as SearchEntityType] ?? 0) + (boost as number);
  }

  const locationMatch = LOCATION_PATTERN.exec(normalizedQuery);
  const locationHint = locationMatch ? locationMatch[1].trim() : null;

  // Strategy.
  //
  // Two cases stay on lexical even when AI Search is available, because a vector round
  // trip would only add latency to a query that already has a precise answer:
  //   - a name lookup (handled above via exactNameIntent);
  //   - a genuinely trivial token (<=4 chars: a prefix, an acronym, "US", "PT") — a
  //     fuzzy/prefix trigram match answers these exactly and embeddings add nothing;
  //   - a short query the lexicon already recognizes with HIGH confidence (score >= 2,
  //     the same threshold entity_lookup uses above) — type-weight boosting has already
  //     done its job for those.
  //
  // Everything else short — a single common word the lexicon does not recognize with high
  // confidence (a single media-intent hit like "Imagens"/"Conteúdo" scores 1, not 2 — it
  // gets its type boost but still takes the hybrid path, since it names a KIND of content
  // rather than a specific one and AI Search is what actually finds instances of it), or a
  // city the lexicon has never heard of — still gets a hybrid attempt. This is deliberately
  // NOT the same query twice: AI
  // Search's own retrieval_type is "hybrid" (vector + keyword, fused with RRF), so an
  // exact substring match is never lost, only ever supplemented by a semantic one that can
  // find something related when the literal match returns nothing at all.
  const veryShortQuery = normalizedQuery.length <= 4;
  const confidentLexicalMatch = lexical.score >= 2;
  const shortQuery = tokens.length <= 2 && (veryShortQuery || confidentLexicalMatch);
  const strategy: SearchStrategy =
    !options.aiSearchAvailable || exactNameIntent || shortQuery ? 'lexical' : 'hybrid';

  const primaryTypes = options.requestedTypes?.length
    ? options.requestedTypes
    : PRIMARY_TYPES[intent];

  return {
    normalizedQuery,
    intent,
    strategy,
    typeWeights,
    primaryTypes,
    locationHint,
    exactNameIntent,
  };
}
