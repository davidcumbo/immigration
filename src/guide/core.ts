/**
 * The first-visit guide's always-loaded core — kept tiny on purpose (docs/guia-primeira-vez.md), and
 * framework-free: the social app, HIMMIH Ads and HIMMIH Business all load it.
 *
 * Everything else of the guide (bubbles, chapters, the engine) is a separate chunk that a member
 * downloads only while a chapter is still to do: once every chapter is done on this device, the
 * app does not fetch a single byte of it again. What lives here is what the screens and the gate
 * need without that chunk: the chapter names, the signals a screen sends when an action happens
 * that a tap cannot show (a story published, a message sent to Panfilo.ai), and this device's copy
 * of the member's progress.
 */

/** The social app's chapters (immitrip.com; social/chapters.ts). */
export const SOCIAL_GUIDE_CHAPTERS = [
  'feed', 'menu', 'journey', 'interview', 'read_aloud', 'community', 'country_community', 'communities', 'groups', 'group', 'relationships',
  'jobs', 'talent', 'specialists', 'services', 'market', 'events', 'event_create', 'shorts', 'pins', 'turismo', 'accessibility',
] as const;
/** HIMMIH Ads' chapters (ads.immitrip.com; src/ads/guide/chapters.ts). */
export const ADS_GUIDE_CHAPTERS = [
  'ads_start', 'ads_overview', 'ads_campaigns', 'ads_builder', 'ads_creatives', 'ads_billing', 'ads_reports', 'ads_team',
] as const;
/** HIMMIH Business' chapters (business.immitrip.com; src/business/guide/chapters.ts). */
export const BUSINESS_GUIDE_CHAPTERS = [
  'biz_start', 'biz_create', 'biz_verify', 'biz_members', 'biz_jobs', 'biz_job_editor', 'biz_talents', 'biz_panfilo', 'biz_plan', 'biz_market',
] as const;

/**
 * Every chapter of every product — exactly public.first_visit_guide_chapters() (migrations 20261107180000
 * and 20261107190000) and worker/account/guide.ts. One member, one progress, whichever app they open.
 */
export const GUIDE_CHAPTER_NAMES = [...SOCIAL_GUIDE_CHAPTERS, ...ADS_GUIDE_CHAPTERS, ...BUSINESS_GUIDE_CHAPTERS] as const;
export type GuideChapterName = (typeof GUIDE_CHAPTER_NAMES)[number];

export type GuideProgress = Partial<Record<GuideChapterName, { step: number; done: boolean }>>;

// ── Signals ────────────────────────────────────────────────────────────────────────────────

/** What a screen tells the guide; a tap on the highlighted control needs no signal. */
export type GuideSignal = 'story-media' | 'story-published' | 'journey-sent' | 'group-topic-created' | 'event-created';

const SIGNAL_EVENT = 'himmih:guide-signal';

/** Says that `name` happened. Costs one event dispatch; nothing listens unless a chapter is open. */
export function guideSignal(name: GuideSignal): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<GuideSignal>(SIGNAL_EVENT, { detail: name }));
}

export function onGuideSignal(listener: (name: GuideSignal) => void): () => void {
  const handle = (event: Event) => listener((event as CustomEvent<GuideSignal>).detail);
  window.addEventListener(SIGNAL_EVENT, handle);
  return () => window.removeEventListener(SIGNAL_EVENT, handle);
}

// ── The progress ──────────────────────────────────────────────────────────────────────────

/** Keep in step with the migration's check and worker/account/guide.ts. */
export const GUIDE_MAX_STEP = 20;

function isName(value: string): value is GuideChapterName {
  return (GUIDE_CHAPTER_NAMES as readonly string[]).includes(value);
}

/**
 * A progress record read from outside (the Worker's answer, this device's storage), checked field
 * by field: a chapter name this version does not know is dropped; a malformed row makes the whole
 * record unusable (null), because a guide that guesses could repeat a chapter someone finished.
 */
export function parseGuideProgress(value: unknown): GuideProgress | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const out: GuideProgress = {};
  for (const [name, row] of Object.entries(value as Record<string, unknown>)) {
    if (!isName(name)) continue;
    if (!row || typeof row !== 'object') return null;
    const { step, done } = row as { step?: unknown; done?: unknown };
    if (typeof step !== 'number' || !Number.isInteger(step) || step < 0 || step > GUIDE_MAX_STEP || typeof done !== 'boolean') return null;
    out[name] = { step, done };
  }
  return out;
}

// ── This device's copy ────────────────────────────────────────────────────────────────────

const storageKey = (userId: string) => `himmih:guide:v1:${userId}`;

/**
 * Which run of the guide this device's copy belongs to. To make the guide start again for everyone (the owner,
 * 2026-11-07: "repita guia para todos usuarios"): raise this number, deploy, THEN clear public.first_visit_guide_progress
 * (docs/runbooks/first-visit-guide-repeat.md). A device copy written under an older number is ignored, so it cannot
 * bring back what the database no longer has — progress is "done on either side is done" (mergeGuideProgress).
 * Epoch 1 is the first run, which wrote no number at all.
 */
export const GUIDE_EPOCH = 2;
const EPOCH_FIELD = '_epoch';
/** How long "Mais tarde" / "Later" keeps a chapter quiet on this device (the owner, 2026-11-09). */
export const GUIDE_LATER_MS = 4 * 60 * 60 * 1000;

/**
 * What tapping the bubble's exit does: snooze for hours, or finish the chapter (payment / optional
 * steps — the owner, 2026-11-09: Ignorar so the score is not held to a purchase).
 */
export type GuideDismissAction =
  | { kind: 'later'; until: number }
  | { kind: 'ignore'; step: number; done: true };

export function dismissGuideChapter(
  chapter: { dismiss?: 'later' | 'ignore'; steps: readonly unknown[] },
  now = Date.now(),
): GuideDismissAction {
  if (chapter.dismiss === 'ignore') return { kind: 'ignore', step: chapter.steps.length, done: true };
  return { kind: 'later', until: now + GUIDE_LATER_MS };
}
const LATER_FIELD = '_later';

/** This device's copy of the member's progress; {} when there is none, it cannot be read or it is from an earlier run. */
export function readLocalGuide(userId: string): GuideProgress {
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    const stored = raw ? JSON.parse(raw) : null;
    if (!stored || typeof stored !== 'object' || (stored as Record<string, unknown>)[EPOCH_FIELD] !== GUIDE_EPOCH) return {};
    return parseGuideProgress(stored) || {};
  } catch {
    return {};
  }
}

export function writeLocalGuide(userId: string, progress: GuideProgress): void {
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    let later: unknown;
    try {
      later = raw ? (JSON.parse(raw) as Record<string, unknown>)[LATER_FIELD] : undefined;
    } catch {
      later = undefined;
    }
    const payload: Record<string, unknown> = { ...progress, [EPOCH_FIELD]: GUIDE_EPOCH };
    if (later && typeof later === 'object' && !Array.isArray(later)) payload[LATER_FIELD] = later;
    window.localStorage.setItem(storageKey(userId), JSON.stringify(payload));
  } catch {
    // A private window or a full store: the database still has it.
  }
}

/**
 * Chapters put away with "Mais tarde" until a timestamp (ms since epoch). Expired rows are dropped.
 * Lives only on this device — never sent to the database (docs/guia-primeira-vez.md).
 */
export type GuideLaterUntil = Partial<Record<GuideChapterName, number>>;

export function readLocalGuideLater(userId: string, now = Date.now()): GuideLaterUntil {
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    const stored = raw ? JSON.parse(raw) : null;
    if (!stored || typeof stored !== 'object' || (stored as Record<string, unknown>)[EPOCH_FIELD] !== GUIDE_EPOCH) return {};
    const later = (stored as Record<string, unknown>)[LATER_FIELD];
    if (!later || typeof later !== 'object' || Array.isArray(later)) return {};
    const out: GuideLaterUntil = {};
    for (const [name, until] of Object.entries(later as Record<string, unknown>)) {
      if (!isName(name) || typeof until !== 'number' || !Number.isFinite(until) || until <= now) continue;
      out[name] = until;
    }
    return out;
  } catch {
    return {};
  }
}

export function writeLocalGuideLater(userId: string, later: GuideLaterUntil): void {
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    let progress: GuideProgress = {};
    try {
      const stored = raw ? JSON.parse(raw) : null;
      if (stored && typeof stored === 'object' && (stored as Record<string, unknown>)[EPOCH_FIELD] === GUIDE_EPOCH) {
        progress = parseGuideProgress(stored) || {};
      }
    } catch {
      progress = {};
    }
    window.localStorage.setItem(storageKey(userId), JSON.stringify({
      ...progress,
      [EPOCH_FIELD]: GUIDE_EPOCH,
      [LATER_FIELD]: later,
    }));
  } catch {
    // Same as writeLocalGuide: the bubble is already gone for this visit.
  }
}

/** Active "Mais tarde" chapters as a set the engine can filter on. */
export function guideLaterSet(later: GuideLaterUntil, now = Date.now()): Set<GuideChapterName> {
  const out = new Set<GuideChapterName>();
  for (const [name, until] of Object.entries(later) as [GuideChapterName, number | undefined][]) {
    if (typeof until === 'number' && until > now) out.add(name);
  }
  return out;
}

/** Every one of `names` is done in `progress`: that product's gate does not load the guide at all. */
export function guideFinished(progress: GuideProgress, names: readonly GuideChapterName[]): boolean {
  return names.every((name) => progress[name]?.done === true);
}

/** The guide as the database answers it, `{ enabled, chapters }`, checked field by field. */
export function parseGuideState(value: unknown): { enabled: boolean; progress: GuideProgress } | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { enabled, chapters } = value as { enabled?: unknown; chapters?: unknown };
  const progress = parseGuideProgress(chapters);
  return typeof enabled === 'boolean' && progress ? { enabled, progress } : null;
}

/** What loading the guide's state can end in, whichever app asks. */
export type GuideOutcome =
  | { status: 'ok'; enabled: boolean; progress: GuideProgress }
  /** The database functions are not there (the migration unapplied): the guide shows nothing. */
  | { status: 'off' }
  | { status: 'failed' };

/** Two copies of the progress joined: done on either side is done, otherwise the further step wins. */
export function mergeGuideProgress(a: GuideProgress, b: GuideProgress): GuideProgress {
  const out: GuideProgress = {};
  for (const name of GUIDE_CHAPTER_NAMES) {
    const x = a[name];
    const y = b[name];
    if (!x && !y) continue;
    if (x?.done || y?.done) {
      out[name] = { step: Math.max(x?.done ? x.step : 0, y?.done ? y.step : 0), done: true };
    } else {
      out[name] = { step: Math.max(x?.step ?? 0, y?.step ?? 0), done: false };
    }
  }
  return out;
}
