import { LIST_SECTIONS, type ListSection, type TalentProfile } from './model';

/**
 * Autosave for the Professional Profile editor.
 *
 *   - Edits change local state only; a save starts after `delayMs` without further edits
 *     (never one write per keystroke).
 *   - One save at a time. Edits made while a save is in flight are saved right after it,
 *     from the newest state — an older response can never overwrite newer edits.
 *   - Only what changed is sent: the header (small) and the list sections whose content differs
 *     from what the server last confirmed.
 *   - Optimistic concurrency: every save carries the version it was based on; a stale one is
 *     refused by the database and the editor stops autosaving until the member reloads.
 */

export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'error' | 'conflict';

export interface SaveRequest {
  expectedVersion: number | null;
  profile: Record<string, unknown>;
  sections: Partial<Record<ListSection, unknown[]>>;
}

export interface SaveResult {
  id: string;
  version: number;
}

export class ConflictError extends Error {}

/** Fields the database computes or owns; never sent back. */
const READ_ONLY = new Set(['id', 'version', 'updated_at', 'photo', ...LIST_SECTIONS]);

export function headerOf(profile: TalentProfile): Record<string, unknown> {
  return Object.fromEntries(Object.entries(profile).filter(([key]) => !READ_ONLY.has(key)));
}

const stable = (value: unknown) => JSON.stringify(value ?? null);

export interface Autosave {
  /** The latest local state. Schedules a save. */
  update(profile: TalentProfile): void;
  /** Saves now (e.g. before leaving the page). Resolves when nothing is left to save. */
  flush(): Promise<void>;
  dispose(): void;
}

export function createAutosave(options: {
  initial: TalentProfile;
  version: number | null;
  delayMs?: number;
  save(request: SaveRequest): Promise<SaveResult>;
  onStatus(status: SaveStatus): void;
  onSaved?(result: SaveResult): void;
}): Autosave {
  const delay = options.delayMs ?? 1500;
  let version = options.version;
  let latest = options.initial;
  let confirmedHeader = stable(headerOf(options.initial));
  const confirmedSections = new Map<ListSection, string>(LIST_SECTIONS.map((key) => [key, stable(options.initial[key] ?? [])]));
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight: Promise<void> | null = null;
  let stopped = false;

  const pendingChanges = () => {
    const header = stable(headerOf(latest));
    const sections: Partial<Record<ListSection, unknown[]>> = {};
    for (const key of LIST_SECTIONS) {
      const value = stable(latest[key] ?? []);
      if (value !== confirmedSections.get(key)) sections[key] = (latest[key] ?? []) as unknown[];
    }
    return { header, sections, changed: header !== confirmedHeader || Object.keys(sections).length > 0 };
  };

  const run = async (): Promise<void> => {
    if (stopped) return;
    if (inFlight) {
      await inFlight;
      return run();
    }
    const { header, sections, changed } = pendingChanges();
    if (!changed) {
      options.onStatus('saved');
      return;
    }
    options.onStatus('saving');
    inFlight = (async () => {
      try {
        const result = await options.save({ expectedVersion: version, profile: JSON.parse(header), sections });
        version = result.version;
        confirmedHeader = header;
        for (const [key, value] of Object.entries(sections)) confirmedSections.set(key as ListSection, stable(value));
        options.onSaved?.(result);
      } catch (error) {
        if (error instanceof ConflictError) {
          stopped = true;
          options.onStatus('conflict');
        } else {
          options.onStatus('error');
        }
        throw error;
      } finally {
        inFlight = null;
      }
    })();
    try {
      await inFlight;
    } catch {
      return;
    }
    // Edits that arrived during the save are saved now, from the newest state.
    if (pendingChanges().changed) {
      if (!timer) return run();
      options.onStatus('dirty');
      return;
    }
    options.onStatus('saved');
  };

  return {
    update(profile) {
      if (stopped) return;
      latest = profile;
      options.onStatus(pendingChanges().changed ? 'dirty' : 'saved');
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = null; void run(); }, delay);
    },
    async flush() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      await run();
    },
    dispose() {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}
