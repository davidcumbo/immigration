/**
 * The discovery mix — what the Home Feed shows that the reader did not ask for.
 *
 * THE MODEL (owner's rule, 2026-10-09)
 * ------------------------------------
 * The feed is not a list of inserts at fixed positions. It runs in four steps:
 *
 *   1. INVENTORY — everything that could be shown: posts and stories from the people and
 *      groups this reader follows, plus posts, stories, Shorts, people and communities they
 *      do NOT follow, plus the sponsored cards (ads keep their own plan, src/lib/ads/).
 *   2. SIGNALS — for each candidate: whose it is, how old, which medium, whether this reader
 *      engages with that kind of thing. The engine already answers this (rec_recommend ranks
 *      every surface; user_affinity_scores holds the profile).
 *   3. PREDICTIONS — what the reader is likely to do with it. Also the engine's job.
 *   4. SCORE AND MIX — this module. How MUCH discovery this reader gets right now, and where
 *      it lands, so the feed stays worth opening without exhausting them.
 *
 * The frequency rule is not "every N posts". It is a share of the feed — a budget of
 * discovery slots that MOVES: it grows when the followed inventory runs dry, when the session
 * runs long, when the reader follows almost nobody, when they have been engaging with
 * discovery lately; it shrinks when the feed is already full of people they follow and when
 * they dismiss what is suggested. Meta's published figure for its own feeds is 15–20 % of
 * what people see; that is the baseline here, and the band around it is deliberate.
 *
 * WHY IT IS CLIENT-SIDE AND PURE
 * ------------------------------
 * The mix is a statement about one reader at one moment, and it must settle without a round
 * trip — the budget's inputs (how deep this session is, what was dismissed a second ago, how
 * much followed content the loaded pages actually hold) are only known on the device. One
 * cached read answers the durable half (lib/discovery/client.ts). Everything here is pure, so
 * every rule is tested without React and without a network.
 *
 * STABILITY IS NOT NEGOTIABLE. lib/homeFeed.ts exists because the feed used to move under the
 * reader's thumb. A budget that changes mid-scroll must never re-place something already
 * drawn: both planners here commit a decision per position and never revisit it. A richer
 * budget shows up BELOW, never above.
 */

/**
 * The one switch.
 *
 * Off, the Home Feed goes back to what it was before this engine existed: the stream exactly as
 * it arrives, no label, no held-back story rows, and the blocks placed by the neutral baseline
 * cadence. Modelled on PATHS_SIGNALS_VIA_REC_ENGINE — a constant, so turning it off is a
 * one-line change and a deploy, which is the honest cost of a client-side mix.
 */
export const DISCOVERY_MIX_ENABLED = true;

/** A thing the mix can insert between the stream's items. Posts are mixed, not inserted. */
export type DiscoveryKind = 'people' | 'communities' | 'stories' | 'shorts' | 'topics' | 'places' | 'explorers' | 'events';

export const DISCOVERY_KINDS: readonly DiscoveryKind[] = [
  'people', 'stories', 'communities', 'shorts', 'topics', 'places', 'explorers', 'events',
];

/** How much of each kind is available to place right now. Zero means "nothing loaded (yet)". */
export type DiscoveryAvailability = Readonly<Record<DiscoveryKind, number>>;

/**
 * The durable half of the budget's inputs: one cached read per feed open.
 *
 * Every field is nullable and `null` means UNKNOWN, never zero — a failed read must not be
 * read as "this person follows nobody" (which would push the cadence to its maximum) nor as
 * "this person dismissed nothing".
 */
export interface DiscoveryProfile {
  /** People this reader accompanies. */
  accompanying: number | null;
  /** Groups they belong to. */
  communities: number | null;
  /** Accompanied today / groups joined today: they already acted, so the ask can ease off. */
  addedToday: number | null;
  joinedToday: number | null;
  /** The 7-day learning window, from the recommendation engine. */
  positives: number | null;
  negatives: number | null;
  exposures: number | null;
  /**
   * Authors whose content counts as "followed" for this reader. Capped server-side. People only:
   * a specialist is a person (one profile per person since 2026-10-23), so following one is
   * accompanying them, and the old page-follow list adds nothing this one does not say.
   */
  followedUserIds: readonly string[];
  /**
   * The list COVERS this reader's whole follow set (it did not hit the server's cap).
   *
   * When it does not, 'followed' cannot be told from 'suggested' for the accounts left out,
   * and the mix stands down entirely rather than labelling a friend's post "Sugerido para ti"
   * and holding back their stories.
   */
  followedComplete: boolean;
  /** False when the read did not resolve: the mix then runs at its neutral baseline. */
  resolved: boolean;
}

export const UNKNOWN_DISCOVERY_PROFILE: DiscoveryProfile = Object.freeze({
  accompanying: null,
  communities: null,
  addedToday: null,
  joinedToday: null,
  positives: null,
  negatives: null,
  exposures: null,
  followedUserIds: Object.freeze([]) as readonly string[],
  followedComplete: false,
  resolved: false,
});

/** What the loaded pages actually hold — step 1, measured rather than assumed. */
export interface DiscoveryInventory {
  /** Items from accounts this reader follows (their own posts count as followed). */
  followed: number;
  /** Items from accounts they do not follow. */
  discovery: number;
  /** The followed half is spent: everything still unplaced comes from strangers. */
  exhausted: boolean;
}

export const EMPTY_DISCOVERY_INVENTORY: DiscoveryInventory = Object.freeze({
  followed: 0,
  discovery: 0,
  exhausted: false,
});

/** This visit, as it happens. Held in memory only (lib/discovery/sessionState.ts). */
export interface DiscoverySessionState {
  /** Items the reader has actually scrolled past. A long session earns more discovery. */
  depth: number;
  /** Suggestions dismissed in this visit — the strongest "show me less" there is. */
  dismissals: number;
  /** Suggestions acted on in this visit (followed, joined, opened). */
  engagements: number;
}

export const EMPTY_DISCOVERY_SESSION: DiscoverySessionState = Object.freeze({
  depth: 0,
  dismissals: 0,
  engagements: 0,
});

/**
 * The mix for this reader, right now.
 *
 * `reasons` is why it came out this way. It is never rendered and never sent anywhere — it is
 * what makes a cadence complaint answerable by a test instead of a guess.
 */
export interface DiscoveryBudget {
  /** Share of the feed that may be discovery, 0–1. */
  targetShare: number;
  /** Items that must sit between two inserted blocks. */
  minGap: number;
  /** Inserted blocks in one feed view, all kinds together. */
  maxBlocks: number;
  /** Per kind, within maxBlocks. */
  caps: Readonly<Record<DiscoveryKind, number>>;
  /** Minutes before a rail may be shown again on a later visit. */
  cooldownMinutes: number;
  reasons: readonly string[];
}
