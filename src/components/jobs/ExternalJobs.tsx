import { useEffect, useState } from 'react';
import { ExternalLink, Globe, Loader2 } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { countryCodeFromText } from '../../lib/ads/geoNames';
import { fetchExternalJobs, type ExternalJob, type ExternalJobsPayload } from '../../lib/externalJobsClient';
import { safeExternalHref } from '../../lib/safeUrl';

/**
 * Jobs from the authorized external boards, shown only when HIMMIH Talent had nothing for the
 * search. Every item names its source, opens on the board's own page (https, checked by the
 * Worker and again by safeExternalHref here) and is plain text. The boards' attribution lines are
 * shown as their terms ask. Nothing here reads Google, and nothing is invented: with no board
 * configured the section says so.
 */

function fill(text: string, vars: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (_, key: string) => String(vars[key] ?? ''));
}

function formatMoney(value: number, currency: string | null, language: string): string {
  if (!currency) return String(value);
  try {
    return new Intl.NumberFormat(language, { style: 'currency', currency, maximumFractionDigits: 0 }).format(value);
  } catch {
    return `${value} ${currency}`;
  }
}

function formatDate(iso: string | null, language: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  return new Intl.DateTimeFormat(language, { dateStyle: 'medium' }).format(date);
}

/** The result of a search, as data: the list, the boards that answered and the ones that failed. */
export function ExternalJobsList({ data }: { data: ExternalJobsPayload | (Omit<ExternalJobsPayload, 'message'> & { message?: string | null }) }) {
  const { t, language } = useLanguage();
  const attributions = Array.from(new Set(data.jobs.map((job) => job.attribution).filter((a): a is string => Boolean(a))));

  if (data.pending) {
    return <p className="text-sm text-muted-foreground">{data.message ?? t('relocExternalPending')}</p>;
  }
  return (
    <div className="flex flex-col gap-3">
      {data.jobs.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('relocExternalNone')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {data.jobs.map((job: ExternalJob) => {
            // The Worker already kept only https links on the board's own hosts; the page re-checks with the platform helper.
            if (!safeExternalHref(job.url)) return null;
            const salary = job.salary && (job.salary.min !== null || job.salary.max !== null)
              ? [job.salary.min, job.salary.max].filter((v): v is number => v !== null).map((v) => formatMoney(v, job.salary!.currency, language)).join(' – ')
              : null;
            return (
              <li key={job.id}>
                <a href={safeExternalHref(job.url)} target="_blank" rel="noopener noreferrer nofollow" referrerPolicy="no-referrer"
                  className="ui-card ui-card--padded flex flex-col gap-1.5 transition-colors hover:border-accent/50">
                  <span className="flex items-start justify-between gap-3">
                    <span className="ui-row-title line-clamp-2">{job.title}</span>
                    <ExternalLink size={14} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </span>
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    {job.company && <span>{job.company}</span>}
                    {job.location && <span>{job.location}</span>}
                    {job.remote && <span className="ui-chip ui-chip--sm">{t('relocExternalRemote')}</span>}
                    {salary && <span>{salary}</span>}
                    {job.published_at && <span>{formatDate(job.published_at, language)}</span>}
                  </span>
                  <span className="text-[11px] font-semibold text-muted-foreground">{fill(t('relocExternalSource'), { name: job.provider_name })}</span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
      {attributions.length > 0 && <p className="text-[11px] text-muted-foreground">{attributions.join(' · ')}</p>}
      {data.errors.length > 0 && (
        <p className="text-xs font-semibold text-error" role="status">
          {data.errors.map((e) => fill(t('relocExternalUnavailable'), { name: e.provider })).join(' · ')}
        </p>
      )}
    </div>
  );
}

/**
 * The fallback on the jobs page: searches the boards for the words and the place the member
 * typed, once, when the platform's own list is empty. A place that names a country becomes the
 * country filter; any other place is sent as a city.
 */
export function ExternalJobsFallback({ query, location, userId }: { query: string; location: string; userId: string | undefined }) {
  const { t } = useLanguage();
  const [data, setData] = useState<ExternalJobsPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    const country = countryCodeFromText(location) ?? null;
    fetchExternalJobs({ q: query || null, country, city: country ? null : location || null, limit: 10 }, userId)
      .then((payload) => { if (!cancelled) setData(payload); })
      .catch((err: unknown) => { if (!cancelled) setError(err instanceof Error ? err.message : t('relocToolError')); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [query, location, userId, t]);

  if (!userId) return null;
  return (
    <section className="mt-6 flex flex-col gap-3" aria-labelledby="external-jobs-title">
      <div>
        <h2 id="external-jobs-title" className="flex items-center gap-2 text-base font-bold text-foreground"><Globe size={16} className="text-accent" aria-hidden="true" />{t('relocExternalTitle')}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t('relocExternalDesc')}</p>
      </div>
      {loading && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 size={14} className="animate-spin" aria-hidden="true" />{t('relocExternalSearching')}</p>}
      {error && <p className="text-sm font-semibold text-error" role="alert">{error}</p>}
      {data && !loading && <ExternalJobsList data={data} />}
    </section>
  );
}
