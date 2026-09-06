/**
 * One-line view instrumentation for a detail surface.
 *
 * Mounting with an id emits an open; unmounting emits either real dwell time or a quick
 * abandon. That pair is the whole §4 signal set for a "viewed something" surface, and
 * getting it from one hook is what keeps every page reporting it the same way instead of
 * each one inventing its own idea of what counts as a view.
 *
 * Deliberately fires on the id CHANGING as well as on mount: a page that swaps its
 * selected job without unmounting (JobsPage, AccommodationsPage, BlogPage all do this)
 * would otherwise report one open for a session in which five things were read.
 *
 * Nothing here can throw or block — the underlying emitter buffers in memory and swallows
 * its own failures, so an instrumented page behaves exactly like an uninstrumented one if
 * telemetry is off or broken.
 */

import { useEffect } from 'react';
import { startDwell } from './signals';
import type { RecEntityKind } from './types';

export function useEntityView(
  kind: RecEntityKind,
  id: string | null | undefined,
  surface?: string
): void {
  useEffect(() => {
    if (!id) return;
    const session = startDwell(kind, id, surface);
    return () => session.close();
  }, [kind, id, surface]);
}
