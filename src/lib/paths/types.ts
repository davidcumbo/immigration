/**
 * Paths — shared vocabulary.
 *
 * Paths is an intelligence layer over content that already exists. It does not replace the
 * feed, Shorts, the external video embed or any recommender; it adds a content graph, an intent
 * layer and a Path layer on top of them.
 *
 * The five concepts stay deliberately distinct (and so do the types below):
 *   CONTENT  — what is this video about?          -> PathContentTags
 *   INTEREST — what does this user consume?       -> PathSignal (raw behaviour)
 *   INTENT   — what might they be trying to do?   -> PathConfidence / intent scores
 *   PATH     — how do we organise that discovery? -> PathSummary / PathDetail
 *   ACTION   — which real module helps them next? -> see ./deepLinks
 */

/**
 * The closed set of objectives Paths can model.
 *
 * Product-domain goals only. Nothing here infers a sensitive trait (religion, health,
 * sexual orientation, politics, ethnicity), and the same list is enforced by a CHECK
 * constraint in the database so a future taxonomy edit cannot widen it by accident.
 */
export const PATH_TYPES = [
  'move_to_country',
  'work_in_country',
  'study_in_country',
  'visit_country',
  'find_accommodation',
  'prepare_documents',
  'understand_visa',
  'settle_in_country',
  'start_business',
  'integrate_locally',
] as const;

export type PathType = (typeof PATH_TYPES)[number];

export function isPathType(value: unknown): value is PathType {
  return typeof value === 'string' && (PATH_TYPES as readonly string[]).includes(value);
}

/**
 * Confidence tiers (§8 of the brief).
 *
 *   low    — internal only. Never influences what is shown, never surfaced.
 *   medium — may influence recommendation ranking, but is never named to the user.
 *   high   — may surface a Path suggestion, always phrased as exploration, never as fact.
 */
export type PathConfidence = 'low' | 'medium' | 'high';

/** Whether this confidence level is allowed to put a Path in front of the user. */
export function mayExposePath(confidence: PathConfidence): boolean {
  return confidence === 'high';
}

/** Whether this confidence level is allowed to influence ranking silently. */
export function mayInfluenceRanking(confidence: PathConfidence): boolean {
  return confidence === 'medium' || confidence === 'high';
}

/**
 * Behavioural signal types.
 *
 * IMPORTANT — only emit what can genuinely be measured (§19). The platform embeds external
 * video as a plain <iframe> without the host's player API, so on that surface there is no way to know
 * whether a video finished. `video_complete` and `percentWatched` therefore must NOT be
 * emitted from the embed; the honest substitute is dwell time on `video_watch`. Both
 * remain in the vocabulary for surfaces that can really measure them.
 */
export type PathSignalType =
  | 'video_impression'
  | 'video_open'
  | 'video_watch'
  | 'video_complete'
  | 'video_repeat'
  | 'video_save'
  | 'video_share'
  | 'related_click'
  | 'quick_abandon'
  | 'search'
  | 'country_view'
  | 'job_view'
  | 'accommodation_view'
  | 'specialist_view'
  | 'community_view'
  | 'event_view'
  | 'related_impression'
  // PERSONALIZED Path events — these accompany a claim about the person.
  | 'path_impression'
  | 'path_open'
  | 'path_dismiss'
  | 'path_action_click'
  | 'path_return'
  // THEMATIC Path events — a property of the content, not of the viewer. Deliberately
  // separate types so their CTR is never averaged together with the personalized one:
  // clicking "Explore: Moving to Luxembourg" under a Luxembourg video says nothing about
  // whether the personalization was any good.
  | 'path_contextual_impression'
  | 'path_contextual_open'
  | 'not_interested';

/** Where a signal happened. A closed list so analytics stays groupable. */
export type PathSurface =
  | 'video_page'
  | 'related_rail'
  | 'path_view'
  | 'path_indicator'
  | 'feed'
  | 'search'
  // A Path was surfaced from the Shorts viewer via the swipe-right side panel — kept
  // distinct from `video_page` so the admin can compare CTR of the two channels
  // independently (the two surfaces have different intent shapes: a Short is a passing
  // frame in a stream, a long video is a deliberate landing).
  | 'shorts';

export interface PathSignal {
  type: PathSignalType;
  postId?: string | null;
  pathId?: string | null;
  countryId?: string | null;
  intentType?: PathType | null;
  /** Real elapsed seconds with the player open. Never a guess. */
  watchSeconds?: number | null;
  /** Only when a surface can genuinely measure it. Omit for plain iframes. */
  percentWatched?: number | null;
  surface?: PathSurface | null;
}

/** Resolved, per-viewer feature flags. Every field defaults to off. */
export interface PathsConfig {
  paths_enabled: boolean;
  related_videos_enabled: boolean;
  /** Governs the PERSONALIZED surface, which makes a claim about the viewer. */
  path_suggestions_enabled: boolean;
  /** Governs the THEMATIC surface, which only describes the content. Rolls out separately. */
  contextual_paths_enabled: boolean;
  max_events_per_batch: number;
}

export const DEFAULT_PATHS_CONFIG: PathsConfig = Object.freeze({
  paths_enabled: false,
  related_videos_enabled: false,
  path_suggestions_enabled: false,
  contextual_paths_enabled: false,
  max_events_per_batch: 20,
});

export type PathStatus = 'suggested' | 'active' | 'dismissed' | 'completed';

export interface PathSummary {
  id: string;
  slug: string;
  type: PathType;
  title_pt: string;
  title_en: string;
  icon: string | null;
  destination_country_id: string | null;
  destination_country: string | null;
  destination_city: string | null;
  industry: string | null;
  status: PathStatus;
  confidence: PathConfidence;
  score: number;
  opened_at: string | null;
}

export interface PathStage {
  id: string;
  slug: string;
  title_pt: string;
  title_en: string;
  position: number;
  topics: string[];
  /** Derived from behaviour, never a stored step counter — a Path is not a checklist. */
  visited: boolean;
  videos: PathVideo[];
}

export interface PathVideo {
  id: string;
  title: string | null;
  youtube_url: string | null;
  created_at: string;
}

export interface PathDetail {
  found: boolean;
  path?: {
    id: string;
    slug: string;
    type: PathType;
    title_pt: string;
    title_en: string;
    description_pt: string | null;
    description_en: string | null;
    icon: string | null;
    destination_country_id: string | null;
    destination_country: string | null;
    destination_city: string | null;
    industry: string | null;
  };
  state?: { status: PathStatus; confidence: PathConfidence };
  stages?: PathStage[];
}

/**
 * A Path offered because of what the CURRENT VIDEO is about.
 *
 * Never derived from the viewer's behaviour, so it is identical for everyone watching the
 * same video and is safe to describe with navigational language ("Explore this topic")
 * rather than personal language ("Your Path"). See CONTEXTUAL_PATH_COPY_RULE below.
 */
export interface ContextualPath {
  found: boolean;
  path?: {
    id: string;
    slug: string;
    type: PathType;
    title_pt: string;
    title_en: string;
    icon: string | null;
    destination_country_id: string | null;
    destination_country: string | null;
    destination_city: string | null;
    industry: string | null;
  };
  /** Stage labels shown as the card's subtitle ("Vistos · Documentos · Trabalho"). */
  stages?: Array<{ slug: string; title_pt: string; title_en: string; position: number }>;
  /**
   * Which matching tier produced this. Observability only — it tells the admin whether
   * the classifier is extracting objectives or merely falling back to destinations.
   */
  match?: 'exact_with_industry' | 'intent_and_destination' | 'destination_fallback';
}

/**
 * The copy rule, stated once so it is not re-derived per component.
 *
 * A thematic Path is a fact about a VIDEO. A personalized Path is a claim about a PERSON.
 * Only the second may use second-person intent language, and only once the intent engine
 * has actually reached HIGH confidence. Anything in the thematic surface saying "your",
 * "you are planning", "you want" would be asserting something the system does not know.
 */
export const CONTEXTUAL_PATH_COPY_RULE =
  'Thematic Path copy describes the content ("Explore: Moving to X"), never the viewer.';

export interface RelatedVideo {
  id: string;
  title: string | null;
  youtube_url: string | null;
  created_at: string;
  author_id: string | null;
  business_id: string | null;
  topics: string[] | null;
  country_id: string | null;
}

export interface RelatedVideosResult {
  videos: RelatedVideo[];
  /** Whether intent context actually contributed. Presentation only, never authorization. */
  personalized: boolean;
}

/**
 * The user-facing title for a Path in the viewer's language.
 *
 * Portuguese and English are authored; fr/es viewers see the Portuguese text, matching the
 * existing convention for admin-authored content elsewhere on the platform.
 */
export function pathTitle(
  path: Pick<PathSummary, 'title_pt' | 'title_en'>,
  language: string
): string {
  return language === 'en' ? path.title_en : path.title_pt;
}
