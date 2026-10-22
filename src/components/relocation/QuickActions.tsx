import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Briefcase, Home, Landmark, Loader2, Plane, Zap } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { runPanfiloTool } from '../../lib/relocationClient';
import { safeExternalHref } from '../../lib/safeUrl';
import type { ExternalJobsPayload } from '../../lib/externalJobsClient';
import { ExternalJobsList } from '../jobs/ExternalJobs';
import { CardHead } from './RelocationCards';
import { formatMoney } from './format';

/**
 * The dashboard's quick actions: the same read tools Panfilo.ai uses, run directly, with the
 * results drawn as data — jobs with their match reasons as codes the page translates,
 * accommodation listings, the official sources registry, and the honest "pending" of a travel
 * search while no provider is contracted.
 */

type Action = 'jobs' | 'housing' | 'sources' | 'travel';

interface JobMatch {
  id: string; title: string; organization: string | null; organization_verified: boolean; city: string | null; country_code: string | null;
  visa_sponsorship: boolean | null; reasons: string[]; blockers: string[]; link: string;
  salary: { min: number | null; max: number | null; currency: string | null } | null;
}
interface Stay { id: string; title: string | null; city: string | null; country: string | null; price: number | null; currency: string | null; property_type: string | null; link: string }
interface Source { id: string; country_code: string; topic: string; authority: string; title: string; source_url: string; verified: boolean }

const UNSAFE_LINK = /[^a-z0-9/?=&_-]/i;
const internal = (link: string): string | null => (link.startsWith('/') && !link.startsWith('//') && !UNSAFE_LINK.test(link) ? link : null);

export function QuickActions({ userId, destination }: { userId: string; destination: string | null }) {
  const { t, language } = useLanguage();
  const [active, setActive] = useState<Action | null>(null);
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [jobs, setJobs] = useState<JobMatch[] | null>(null);
  // What the authorized external boards answered when the platform had nothing (null = not asked).
  const [externalJobs, setExternalJobs] = useState<ExternalJobsPayload | null>(null);
  const [stays, setStays] = useState<Stay[] | null>(null);
  const [sources, setSources] = useState<Source[] | null>(null);
  const [travelPending, setTravelPending] = useState<string | null>(null);

  async function run(action: Action) {
    setActive(action);
    setBusy(action);
    setError(null);
    try {
      const tool = action === 'jobs' ? 'search_jobs' : action === 'housing' ? 'search_accommodation' : action === 'sources' ? 'search_immigration_sources' : 'search_travel_options';
      const args: Record<string, unknown> = action === 'sources' ? { country: destination ?? '' } : action === 'travel' ? { kind: 'flight', destination: destination ?? '' } : {};
      if ((action === 'sources' || action === 'travel') && !destination) throw new Error(t('relocNoPlanDesc'));
      const outcome = await runPanfiloTool({ tool, args, language }, userId);
      if (outcome.status !== 'ok') throw new Error('message' in outcome ? outcome.message : t('relocToolError'));
      const result = outcome.result as Record<string, unknown>;
      if (action === 'jobs') {
        setJobs(Array.isArray(result.matches) ? result.matches as JobMatch[] : []);
        const external = result.external && typeof result.external === 'object' ? result.external as Partial<ExternalJobsPayload> : null;
        setExternalJobs(external ? {
          providers: Array.isArray(external.providers) ? external.providers : [],
          jobs: Array.isArray(external.jobs) ? external.jobs : [],
          errors: Array.isArray(external.errors) ? external.errors : [],
          pending: external.pending === true,
          message: typeof external.message === 'string' ? external.message : null,
        } : null);
      }
      if (action === 'housing') setStays(Array.isArray(result.matches) ? result.matches as Stay[] : []);
      if (action === 'sources') setSources(Array.isArray(result.sources) ? result.sources as Source[] : []);
      if (action === 'travel') setTravelPending(result.pending === true ? (typeof result.message === 'string' ? result.message : t('relocTravelPending')) : null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('relocToolError'));
    } finally {
      setBusy(null);
    }
  }

  const button = (action: Action, icon: React.ReactNode, label: string) => (
    <button type="button" className={active === action ? 'reloc-btn-primary reloc-btn--sm' : 'reloc-btn reloc-btn--sm'} disabled={busy !== null} onClick={() => run(action)}>
      {busy === action ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : icon}{label}
    </button>
  );

  return (
    <section className="ui-card reloc-card reloc-card--wide">
      <CardHead icon={<Zap size={18} />} title={t('relocQuickActions')} />
      <div className="reloc-chips">
        {button('jobs', <Briefcase size={14} aria-hidden="true" />, t('relocFindJobs'))}
        {button('housing', <Home size={14} aria-hidden="true" />, t('relocFindHousing'))}
        {button('sources', <Landmark size={14} aria-hidden="true" />, t('relocOfficialSources'))}
        {button('travel', <Plane size={14} aria-hidden="true" />, t('relocTravel'))}
      </div>
      {error && <p className="reloc-error" role="alert">{error}</p>}

      {active === 'jobs' && jobs && (
        <div>
          <p className="reloc-muted">{t('relocJobsSource')}</p>
          {jobs.length === 0 ? (
            <div className="mt-2 flex flex-col gap-3">
              <p className="reloc-muted">{t('relocJobsNone')}</p>
              {externalJobs && (
                <div>
                  <p className="reloc-row-title">{t('relocExternalTitle')}</p>
                  <p className="reloc-muted mb-2">{t('relocExternalDesc')}</p>
                  <ExternalJobsList data={externalJobs} />
                </div>
              )}
            </div>
          ) : (
            <ul className="reloc-list mt-2">
              {jobs.map((job) => {
                const to = internal(job.link);
                const body = (
                  <>
                    <div className="reloc-row-main">
                      <p className="reloc-row-title">{job.title}</p>
                      <p className="reloc-row-meta">
                        {job.organization && <span>{job.organization}{job.organization_verified ? ` · ${t('verified')}` : ''}</span>}
                        {(job.city || job.country_code) && <span>{[job.city, job.country_code].filter(Boolean).join(', ')}</span>}
                        {job.salary && (job.salary.min !== null || job.salary.max !== null) && job.salary.currency && (
                          <span>{[job.salary.min, job.salary.max].filter((v): v is number => v !== null).map((v) => formatMoney(v, job.salary!.currency!, language)).join(' – ')}</span>
                        )}
                      </p>
                      <div className="reloc-chips mt-1">
                        {job.reasons.map((reason) => <span key={reason} className="reloc-chip reloc-chip--on">{t(`relocReason_${reason}`) || reason}</span>)}
                        {job.blockers.map((blocker) => <span key={blocker} className="reloc-chip reloc-chip--error">{t(`relocBlocker_${blocker}`) || blocker}</span>)}
                      </div>
                    </div>
                  </>
                );
                return <li key={job.id}>{to ? <Link to={to} className="reloc-row">{body}</Link> : <div className="reloc-row">{body}</div>}</li>;
              })}
            </ul>
          )}
        </div>
      )}

      {active === 'housing' && stays && (
        <div>
          <p className="reloc-muted">{t('relocHousingTitle')}</p>
          {stays.length === 0 ? <p className="reloc-muted mt-2">{t('relocHousingNone')}</p> : (
            <ul className="reloc-list mt-2">
              {stays.map((stay) => {
                const to = internal(stay.link);
                const body = (
                  <div className="reloc-row-main">
                    <p className="reloc-row-title">{stay.title ?? '—'}</p>
                    <p className="reloc-row-meta">
                      <span>{[stay.city, stay.country].filter(Boolean).join(', ')}</span>
                      {stay.price !== null && stay.currency && <span>{formatMoney(stay.price, stay.currency, language)}</span>}
                      {stay.property_type && <span>{stay.property_type}</span>}
                    </p>
                  </div>
                );
                return <li key={stay.id}>{to ? <Link to={to} className="reloc-row">{body}</Link> : <div className="reloc-row">{body}</div>}</li>;
              })}
            </ul>
          )}
        </div>
      )}

      {active === 'sources' && sources && (
        <div>
          {sources.length === 0 ? <p className="reloc-muted">{t('relocSourcesNone')}</p> : (
            <ul className="reloc-list">
              {sources.map((source) => (
                <li key={source.id} className="reloc-row">
                  <div className="reloc-row-main">
                    <p className="reloc-row-title">{source.title}</p>
                    <p className="reloc-row-meta"><span>{source.authority}</span><span>{source.country_code} · {source.topic}</span><span>{source.verified ? t('relocVerifiedSource') : t('relocUnverifiedSource')}</span></p>
                  </div>
                  <a href={safeExternalHref(source.source_url)} target="_blank" rel="noopener noreferrer nofollow" referrerPolicy="no-referrer" className="reloc-btn reloc-btn--sm">{t('relocOfficialSources')}</a>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {active === 'travel' && travelPending && <p className="reloc-muted">{travelPending}</p>}
      {active === 'travel' && !busy && travelPending === null && <p className="reloc-muted">{t('relocTravelPending')}</p>}
    </section>
  );
}
