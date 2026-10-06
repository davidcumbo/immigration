import { supabase } from './supabase';

/**
 * The scholarships directory's data, a page at a time (hooks/useDirectoryList.ts): soonest
 * deadline first, the study level chosen applied by the database. A search answers through the
 * platform's index (title, provider, country, requirements) and the level still applies to what
 * it found (`matchesLevel`).
 */
export const SCHOLARSHIP_COLUMNS = 'id, title, provider, country, education_level, deadline, funding_type, requirements, link';

export interface Scholarship {
  id: string;
  title: string;
  provider: string;
  country: string;
  education_level: string;
  deadline: string;
  // Free-text column in the DB; consumers compare against 'total' and fall back to partial.
  funding_type: string;
  requirements: string;
  link: string;
}

/** The study levels the filter offers (`all` is no filter). Matched as a substring, as before. */
export const SCHOLARSHIP_LEVELS = ['licenciatura', 'mestrado', 'doutoramento', 'cursos-profissionais'] as const;

export function matchesLevel(scholarship: Pick<Scholarship, 'education_level'>, level: string): boolean {
  return level === 'all' || (scholarship.education_level ?? '').toLowerCase().includes(level.toLowerCase());
}

export async function fetchScholarshipsPage(range: { from: number; to: number }, level: string): Promise<Scholarship[]> {
  let query = supabase.from('scholarships').select(SCHOLARSHIP_COLUMNS);
  // Only the levels the filter offers reach the pattern (never free text).
  if ((SCHOLARSHIP_LEVELS as readonly string[]).includes(level)) query = query.ilike('education_level', `%${level}%`);
  const { data, error } = await query
    .order('deadline', { ascending: true, nullsFirst: false })
    .order('id', { ascending: true })
    .range(range.from, range.to);
  if (error) throw error;
  return (data ?? []) as Scholarship[];
}

export async function fetchScholarshipsByIds(ids: string[]): Promise<Scholarship[]> {
  const { data, error } = await supabase.from('scholarships').select(SCHOLARSHIP_COLUMNS).in('id', ids);
  if (error) throw error;
  return (data ?? []) as Scholarship[];
}

/** One scholarship, for a link straight to it (it may not be on the page that is loaded). */
export async function fetchScholarship(id: string): Promise<Scholarship | null> {
  const { data, error } = await supabase.from('scholarships').select(SCHOLARSHIP_COLUMNS).eq('id', id).maybeSingle();
  if (error) throw error;
  return (data ?? null) as Scholarship | null;
}
