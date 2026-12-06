/**
 * Unified recommendation engine — client types.
 *
 * The vocabularies here are CLOSED and mirror the database's CHECK constraints and RPC
 * allowlists exactly. That duplication is deliberate: the server is the authority and
 * silently drops anything it does not recognise, so a typo in a call site would otherwise
 * produce an event that vanishes without a trace. Typing them means the compiler catches
 * it instead.
 *
 * If you add a member to RecEventType or RecEntityKind, it must ALSO be added in:
 *   1. the path_signal_events event_type / entity_kind CHECK constraint, and
 *   2. the allowlist inside rec_record_events.
 * Widening only one of those is a known failure mode on this codebase — it was caught once
 * by a behavioural test rather than by a type error.
 */

/** A place recommendations can be requested for. Mirrors rec_recommend's dispatcher. */
export type RecSurface =
  | 'home_feed'
  | 'stories'
  | 'people'
  | 'specialists'
  | 'services'
  | 'communities'
  | 'jobs'
  | 'accommodation'
  | 'events'
  | 'blog';

/** A recommendable thing. Mirrors path_content_tags.kind. */
export type RecEntityKind =
  | 'post'
  | 'short'
  | 'story'
  | 'profile'
  | 'specialist'
  | 'service'
  | 'community'
  | 'job'
  | 'accommodation'
  | 'event'
  | 'blog'
  | 'help_request';

/** Behavioural event vocabulary. Mirrors the rec_record_events allowlist. */
export type RecEventType =
  // Video (shared with the Paths layer, which now routes through the same RPC).
  | 'video_impression' | 'video_open' | 'video_watch' | 'video_complete' | 'video_repeat'
  | 'video_save' | 'video_share' | 'related_click' | 'related_impression' | 'quick_abandon'
  // Exploration.
  | 'search' | 'country_view'
  // Module views — these existed in the database from day one and were never emitted.
  | 'job_view' | 'accommodation_view' | 'specialist_view' | 'community_view' | 'event_view'
  // Generic entity lifecycle, usable from any surface.
  | 'entity_impression' | 'entity_open' | 'entity_dwell' | 'entity_save' | 'entity_share'
  | 'entity_hide' | 'entity_report'
  // People. 'unfollow' is the accompany system's relationship-removal signal — a mild
  // negative (recommendation_settings.event_weights, -3.0), deliberately weaker than and
  // distinct from 'not_interested'/'entity_hide' (see the accompany-system migration).
  | 'profile_open' | 'follow' | 'unfollow' | 'suggestion_dismiss'
  // Communities.
  | 'community_join' | 'community_leave' | 'community_participate'
  // Specialist / service conversion funnel.
  | 'service_view' | 'contact_initiated' | 'booking_start' | 'booking_complete'
  // Stories.
  | 'story_open' | 'story_complete' | 'story_skip' | 'story_reaction'
  // Informational.
  | 'blog_view'
  // Recommendation telemetry, for CTR by surface.
  | 'recommendation_impression' | 'recommendation_click'
  // Paths product events.
  | 'path_impression' | 'path_open' | 'path_dismiss' | 'path_action_click' | 'path_return'
  | 'path_contextual_impression' | 'path_contextual_open'
  | 'not_interested';

/** Objectives. Same closed list as user_intent_scores.intent_type. */
export type RecIntentType =
  | 'move_to_country' | 'work_in_country' | 'study_in_country' | 'visit_country'
  | 'find_accommodation' | 'prepare_documents' | 'understand_visa' | 'settle_in_country'
  | 'start_business' | 'integrate_locally';

/**
 * One behavioural event.
 *
 * There is no score field, and there never will be: the client reports what happened and
 * the server decides what it is worth. A client-supplied weight would be the single
 * easiest way to manipulate ranking (§35).
 */
export interface RecEvent {
  type: RecEventType;
  kind?: RecEntityKind;
  /** The entity's uuid. Omitted for events that are not about a specific thing. */
  id?: string;
  /** Paths product events carry this instead of an entity. */
  pathId?: string;
  countryId?: string;
  intentType?: RecIntentType;
  /**
   * Real elapsed seconds. Never a guess — a fabricated dwell time corrupts the scoring
   * with a number nobody measured.
   */
  dwellSeconds?: number;
  /** Only where a player can genuinely report it. */
  percentWatched?: number;
  /**
   * Search text. Only the DERIVED topics and country are stored server-side; the raw
   * string is never persisted.
   */
  query?: string;
  surface?: string;
}

/**
 * Why an item was recommended (§27).
 *
 * Codes, not prose. The client renders them in the viewer's language, which is also what
 * keeps explanations safe: a closed set of codes cannot leak another user's name or an
 * internal score the way generated text could.
 */
export type RecReasonCode =
  | 'social'
  | 'followed'
  | 'shared_community'
  /** "Companheiros em comum" — people the viewer accompanies who also accompany this one. */
  | 'mutual_companions'
  /**
   * The profile's places (20261009250000). A person or group from the viewer's origin, where the
   * viewer lives ("Angolanos em Portugal" for an Angolan in Portugal) or where they are going.
   */
  | 'diaspora_here'
  | 'diaspora_there'
  /** People only: someone whose destination is the viewer's. */
  | 'same_destination'
  /** People only: someone in the viewer's city. */
  | 'same_city'
  /** Someone living in, or a group in, the viewer's destination country. */
  | 'in_destination'
  | 'same_origin'
  | 'country_and_topic'
  | 'country'
  | 'topic'
  | 'discovery'
  | 'popular'
  | 'article_recommended'
  | 'own'
  | 'recent';

export interface RecItem {
  id: string;
  score: number;
  reason: RecReasonCode;
  /** Enough to render a rail without a second round trip. Absent for home_feed. */
  display?: Record<string, unknown>;
  /** Stories only. */
  userId?: string;
  seen?: boolean;
}

export interface RecResult {
  surface: RecSurface;
  /** False when the engine fell back to a plain recency/quality ordering. */
  personalized: boolean;
  items: RecItem[];
}

export interface RecConfig {
  /** Personalization is on for this viewer AND they have not turned it off. */
  enabled: boolean;
  /** Behavioural events will be recorded. */
  learning: boolean;
  /** The platform allows it; the user may still have opted out. */
  personalizationAllowed: boolean;
  surfaces: Record<string, boolean>;
  onboarded: boolean;
  /**
   * Resolved per-viewer: whether the Home Feed should page through a backend session
   * (rec_feed_open_session/rec_feed_session_page) instead of the in-page reordering. Off
   * for everyone by default; staged in via recommendation_settings.surfaces.
   * home_feed_sessions + home_feed_sessions_rollout_percent, never chosen by the client.
   */
  homeFeedSessions: boolean;
}

export interface RecPreferences {
  personalizedRecommendations: boolean;
  useActivity: boolean;
  destinationCountryIds: string[];
  destinationCities: string[];
  topics: string[];
  goals: RecIntentType[];
  languages: string[];
  onboarded: boolean;
}

/** What the engine believes the viewer cares about. Labels only — never scores. */
export interface RecProfile {
  personalized: boolean;
  cold: boolean;
  topics: string[];
  countries: { id: string; name: string }[];
  goals: RecIntentType[];
}

/** Scope of a "not interested" action. */
export type RecFeedbackScope = 'entity' | 'author' | 'country' | 'topic';

export type RecFeedbackReason =
  | 'not_interested_topic'
  | 'less_from_creator'
  | 'less_from_country'
  | 'already_seen'
  | 'not_relevant'
  | 'other';

/** Everything-off. The shape every read falls back to when the engine is unavailable. */
export const EMPTY_REC_RESULT: Omit<RecResult, 'surface'> = {
  personalized: false,
  items: [],
};

export const DEFAULT_REC_CONFIG: RecConfig = {
  enabled: false,
  learning: false,
  personalizationAllowed: false,
  surfaces: {},
  onboarded: false,
  homeFeedSessions: false,
};

export const DEFAULT_REC_PREFERENCES: RecPreferences = {
  personalizedRecommendations: true,
  useActivity: true,
  destinationCountryIds: [],
  destinationCities: [],
  topics: [],
  goals: [],
  languages: [],
  onboarded: false,
};
