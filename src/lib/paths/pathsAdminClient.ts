/**
 * Paths — admin analytics client.
 *
 * Unlike the viewer-facing pathsClient, these DO throw. An admin looking at a dashboard
 * needs to know when a number failed to load; silently rendering a zero would be worse
 * than an error, because a zero is itself a meaningful signal here ("no intent reached
 * HIGH") and must never be faked by a failed request.
 *
 * Every function behind these is admin-gated in its own body, server-side. Nothing here
 * relies on the menu item being hidden.
 */

import { supabase } from '../supabase';
import { platformUrl } from '../platform';

/** Windows the dashboard offers. Kept small; the RPCs clamp anything else. */
export type PathsAdminRange = 1 | 7 | 30;

export interface PathsAdminOverview {
  since: string;
  days: number;
  signals: {
    today: number;
    last_7d: number;
    in_range: number;
    active_users: number;
    active_users_7d: number;
  };
  intent: {
    low_users: number;
    medium_users: number;
    high_users: number;
    total_users: number;
    total_intents: number;
    active_intents: number;
  };
  surfaces: {
    contextual: { impressions: number; opens: number; ctr: number };
    personalized: {
      impressions: number;
      opens: number;
      dismissals: number;
      ctr: number;
      dismissal_rate: number;
    };
    related_videos: { impressions: number; clicks: number; ctr: number };
    video: { opens: number; watches: number; quick_abandons: number };
  };
  actions: {
    path_action_clicks: number;
    jobs: number;
    accommodation: number;
    specialists: number;
    communities: number;
    events: number;
  };
}

export interface PathsAdminDistance {
  buckets: {
    b0_25: number;
    b25_50: number;
    b50_75: number;
    b75_99: number;
    high: number;
    total: number;
  };
  effective_score: { avg: number; p50: number; p75: number; p90: number; max: number };
  /** Which of the three HIGH conditions is actually blocking each row. */
  blockers: {
    blocked_by_score: number;
    blocked_by_signals: number;
    blocked_by_entities: number;
  };
  thresholds: {
    high: number;
    min_signals: number;
    min_entities: number;
    confidence_k: number;
    medium: number;
    half_life_days: number;
    dismiss_cooldown_days: number;
  };
}

export interface PathsAdminBreakdown {
  since: string;
  destinations: Array<{
    destination: string;
    users: number;
    intents: number;
    low: number;
    medium: number;
    high: number;
    avg_score: number | null;
    avg_distinct_videos: number | null;
    last_activity: string | null;
  }>;
  intents: Array<{
    intent_type: string;
    users: number;
    intents: number;
    signals: number | null;
    avg_score: number | null;
    high_count: number;
    medium_count: number;
  }>;
}

export interface PathsAdminPerformance {
  since: string;
  total: number;
  limit: number;
  offset: number;
  rows: Array<{
    slug: string;
    type: string;
    title_pt: string;
    destination: string | null;
    ctx_impressions: number;
    ctx_opens: number;
    pers_impressions: number;
    pers_opens: number;
    dismissals: number;
    action_clicks: number;
    total_impressions: number;
    ctx_ctr: number;
    pers_ctr: number;
    dismissal_rate: number;
    avg_score_at_dismissal: number | null;
    last_activity: string | null;
  }>;
}

export interface PathsAdminCoverage {
  totals: {
    total_videos: number;
    classified: number;
    unclassified: number;
    /** Has text, but none of it matched the keyword vocabulary. Fix: add keywords. */
    no_signal: number;
    with_destination: number;
    with_intent: number;
    /** Had its title fetched from the video host, so the classifier had something to read. */
    enriched: number;
    awaiting_enrichment: number;
    enrichment_failed: number;
    /**
     * No title, no body, no fetched title — literally nothing to classify. Distinct from
     * `no_signal`, and the reason the enrichment run exists.
     */
    no_text_at_all: number;
  };
  by_destination: Array<{
    destination: string;
    total: number;
    visa: number;
    documents: number;
    work: number;
    housing: number;
    cost_of_living: number;
  }>;
  by_topic: Array<{ topic: string; videos: number }>;
  path_coverage: {
    none: number;
    very_low: number;
    low: number;
    moderate: number;
    strong: number;
    total_paths: number;
    thresholds: { very_low: number; low: number; moderate: number; strong: number };
    weakest: Array<{
      slug: string;
      title_pt: string;
      type: string;
      destination: string | null;
      videos: number;
    }>;
  };
}

export interface PathsAdminFunnel {
  since: string;
  funnel: {
    impression: number;
    open: number;
    content_interaction: number;
    action_click: number;
    module_view: number;
  };
  mismatch: {
    personalized_impressions: number;
    dismissed: number;
    opened: number;
    shown_not_opened: number;
    mismatch_proxy_rate: number;
  };
  transitions: Array<{ from_video: string; to_video: string; transitions: number }>;
}

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await supabase.rpc(name as any, args as any);
  if (error) throw error;
  return data as unknown as T;
}

/**
 * The overview the console reads has `signals`, `intent`, `surfaces` and `actions`. Any other shape
 * (the earlier thin one — paths, events, intent_health — came back for weeks after a restore) is an
 * error the panel shows, never a screen read from `undefined`.
 */
export function requireOverviewShape(raw: PathsAdminOverview): PathsAdminOverview {
  const parts: unknown[] = [raw?.signals, raw?.intent, raw?.surfaces, raw?.actions];
  if (!parts.every((part) => typeof part === 'object' && part !== null)) {
    throw new Error('paths_admin_overview returned an unexpected shape.');
  }
  return raw;
}

export function fetchPathsOverview(days: PathsAdminRange) {
  return rpc<PathsAdminOverview>('paths_admin_overview', { p_days: days }).then(requireOverviewShape);
}

export function fetchPathsDistanceToHigh() {
  return rpc<PathsAdminDistance>('paths_admin_distance_to_high', {});
}

export function fetchPathsBreakdown(days: PathsAdminRange) {
  return rpc<PathsAdminBreakdown>('paths_admin_intent_breakdown', { p_days: days });
}

export function fetchPathsPerformance(days: PathsAdminRange, limit = 25, offset = 0) {
  return rpc<PathsAdminPerformance>('paths_admin_path_performance', {
    p_days: days,
    p_limit: limit,
    p_offset: offset,
  });
}

export function fetchPathsCoverage() {
  return rpc<PathsAdminCoverage>('paths_admin_content_coverage', {});
}

export function fetchPathsFunnel(days: PathsAdminRange) {
  return rpc<PathsAdminFunnel>('paths_admin_funnel', { p_days: days });
}

/**
 * Fetches missing video titles from the video host and re-classifies.
 *
 * Goes through the Worker rather than straight to Supabase because the outbound request
 * to the video host has to happen server-side — Postgres cannot make one, and doing it from the
 * browser would expose the admin's session to a third-party origin's timing.
 */
export async function runPathsEnrichment(
  limit = 25
): Promise<{ pending: number; stored: number; failed: number }> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('No active session.');

  const response = await fetch(platformUrl('/api/paths/enrich'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ limit }),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error || `Enrichment failed (${response.status}).`);
  }
  return (await response.json()) as { pending: number; stored: number; failed: number };
}

/**
 * Coverage label for a video count, using the thresholds the server actually applied.
 *
 * Takes the thresholds as an argument rather than hardcoding them, so retuning
 * `paths_settings.coverage_thresholds` changes the labels without a deploy.
 */
export function coverageLabel(
  videos: number,
  thresholds: PathsAdminCoverage['path_coverage']['thresholds']
): { key: string; tone: 'none' | 'weak' | 'ok' | 'good' } {
  if (videos <= 0) return { key: 'pathsCoverageNone', tone: 'none' };
  if (videos < thresholds.low) return { key: 'pathsCoverageVeryLow', tone: 'weak' };
  if (videos < thresholds.moderate) return { key: 'pathsCoverageLow', tone: 'weak' };
  if (videos < thresholds.strong) return { key: 'pathsCoverageModerate', tone: 'ok' };
  return { key: 'pathsCoverageStrong', tone: 'good' };
}

/** Formats a 0-1 rate as a percentage string. Null-safe: an absent rate reads as "—". */
export function asPercent(rate: number | null | undefined, digits = 1): string {
  if (typeof rate !== 'number' || !Number.isFinite(rate)) return '—';
  return `${(rate * 100).toFixed(digits)}%`;
}
