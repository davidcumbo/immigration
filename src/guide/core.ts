/**
 * The first-visit guide's always-loaded core — kept tiny on purpose (docs/guia-primeira-vez.md).
 *
 * Everything else of the guide (bubbles, chapters, the engine) is a separate chunk that a member
 * downloads only while a chapter is still to do: once every chapter is done on this device, the
 * app does not fetch a single byte of it again. What lives here is what the screens and the gate
 * need without that chunk: the chapter names, the signals a screen sends when an action happens
 * that a tap cannot show (a story published, a message sent to Panfilo.ai), and this device's copy
 * of the member's progress.
 */

/** Keep in step with public.first_visit_guide_chapters() (migration 20261107180000) and worker/account/guide.ts. */
export const GUIDE_CHAPTER_NAMES = [
  'feed', 'menu', 'journey', 'interview', 'read_aloud', 'community', 'country_community', 'communities', 'groups', 'group', 'relationships',
  'jobs', 'talent', 'specialists', 'services', 'market', 'events', 'event_create', 'shorts', 'pins', 'turismo', 'accessibility',
] as const;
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

/** This device's copy of the member's progress; {} when there is none or it cannot be read. */
export function readLocalGuide(userId: string): GuideProgress {
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    return (raw && parseGuideProgress(JSON.parse(raw))) || {};
  } catch {
    return {};
  }
}

export function writeLocalGuide(userId: string, progress: GuideProgress): void {
  try {
    window.localStorage.setItem(storageKey(userId), JSON.stringify(progress));
  } catch {
    // A private window or a full store: the database still has it.
  }
}

/** Every chapter is done on this device's copy: the gate does not load the guide at all. */
export function guideFinished(progress: GuideProgress): boolean {
  return GUIDE_CHAPTER_NAMES.every((name) => progress[name]?.done === true);
}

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
