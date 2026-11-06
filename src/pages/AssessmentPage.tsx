import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, ClipboardCheck, Compass, Loader2 } from 'lucide-react';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { AiLimitError } from '../lib/aiClient';
import type { AiUsageStatus } from '../lib/aiUsageClient';
import { AssessmentQuotaError, fetchLatestAssessment, requestAssessment, type AssessmentPathwayRecord, type AssessmentRecord } from '../lib/assessmentClient';
import { fetchRelocationDashboard, runConfirmedTool } from '../lib/relocationClient';
import { safeExternalHref } from '../lib/safeUrl';
import { useSectionScreen } from '../hooks/useSectionScreen';
import { PageHeader } from '../components/ui/PageHeader';
import { Skeleton } from '../components/ui/Skeleton';
import { UiCard, UiEmptyState, UiField } from '../components/ui/Surface';
import { AiUsageBanner } from '../components/ai/AiUsageBanner';
import { fill, formatDate, formatMoney, stageTitleKey } from '../components/relocation/format';
import { useScreenBack } from '../hooks/useGoBack';
import '../components/ui/listRows.css';
import './contentPages.css';

/**
 * /assessment — the AI immigration assessment: the legal routes to the member's destination,
 * each with its eligibility, requirements, steps, risks and the official sources it cites. The
 * page shows what the database stored (immigration_assessment_get) — never a model's raw text —
 * and a cost or a timeline appears only when it cites a registered official source.
 *
 * Laid out as Settings is (the owner, 2026-11-01): the summary, then the routes as rows — each opens its own
 * screen (?section=<route>) — then the suggested steps; ?section=new is the form for another assessment.
 */

const FORM_SCREEN = 'new';

/** A route's eligibility: the likely ones carry the blue badge, the rest a quiet word. */
function Eligibility({ pathway }: { pathway: AssessmentPathwayRecord }) {
  const { t } = useLanguage();
  const label = t(`assessEligibility_${pathway.eligibility}`);
  return pathway.eligibility === 'likely'
    ? <span className="ui-list-badge">{label}</span>
    : <span className="ui-list-value ui-list-value--quiet">{label}</span>;
}

/** One list of lines of a route (requirements, steps, risks): a group under its own heading. */
function PathwayList({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <section>
      <h2 className="ui-list-heading">{title}</h2>
      <div className="ui-card">
        {items.map((item, index) => <div key={index} className="ui-row"><p className="ui-row-title">{item}</p></div>)}
      </div>
    </section>
  );
}

function PathwayScreen({ pathway, sources }: { pathway: AssessmentPathwayRecord; sources: AssessmentRecord['sources'] }) {
  const { t, language } = useLanguage();
  const cited = sources.filter((source) => pathway.source_ids.includes(source.id));
  const cost = pathway.estimated_cost
    ? `${formatMoney(pathway.estimated_cost.amount_min, pathway.estimated_cost.currency, language)}${pathway.estimated_cost.amount_max !== pathway.estimated_cost.amount_min ? ` – ${formatMoney(pathway.estimated_cost.amount_max, pathway.estimated_cost.currency, language)}` : ''}`
    : t('assessNoFigure');
  const timeline = pathway.estimated_timeline ? fill(t('assessWeeks'), { min: pathway.estimated_timeline.min_weeks, max: pathway.estimated_timeline.max_weeks }) : t('assessNoFigure');
  return (
    <div className="ui-list-page content-page">
      <section className="ui-card">
        <div className="ui-list-row">
          <span className="ui-list-main">
            <span className="ui-list-title settings-name">{pathway.rank}. {pathway.name}</span>
            <span className="ui-list-desc">{pathway.summary}</span>
          </span>
          <Eligibility pathway={pathway} />
        </div>
        <div className="ui-row">
          <p className="ui-row-title">{t('assessCost')}</p>
          <p className="ui-list-value--quiet">{cost}</p>
        </div>
        <div className="ui-row">
          <p className="ui-row-title">{t('assessTimeline')}</p>
          <p className="ui-list-value--quiet">{timeline}</p>
        </div>
      </section>
      <PathwayList title={t('assessRequirements')} items={pathway.requirements} />
      <PathwayList title={t('assessSteps')} items={pathway.steps} />
      <PathwayList title={t('assessRisks')} items={pathway.risks} />
      {cited.length > 0 && (
        <section>
          <h2 className="ui-list-heading">{t('assessSources')}</h2>
          <nav className="ui-card" aria-label={t('assessSources')}>
            {cited.map((source) => (
              <a key={source.id} href={safeExternalHref(source.source_url)} target="_blank" rel="noopener noreferrer nofollow" referrerPolicy="no-referrer" className="ui-list-row">
                <span className="ui-list-main">
                  <span className="ui-list-title">{source.authority}</span>
                  <span className="ui-list-desc">{source.title} · {source.verified ? t('relocVerifiedSource') : t('relocUnverifiedSource')}</span>
                </span>
                <ChevronRight className="ui-list-chevron" aria-hidden="true" />
              </a>
            ))}
          </nav>
        </section>
      )}
    </div>
  );
}

export function AssessmentPage() {
  const { user } = useAuth();
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const userId = user?.id;
  const [assessment, setAssessment] = useState<AssessmentRecord | null | undefined>(undefined);
  const [destination, setDestination] = useState('');
  const [origin, setOrigin] = useState('');
  const [purpose, setPurpose] = useState('');
  const [notes, setNotes] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const [usage, setUsage] = useState<AiUsageStatus | null>(null);
  const [limitError, setLimitError] = useState<AiLimitError | null>(null);
  const [adding, setAdding] = useState(false);
  const pathwayIds = useMemo(() => assessment?.pathways.map((pathway) => pathway.id) ?? [], [assessment]);
  const [view, openView] = useSectionScreen([FORM_SCREEN, ...pathwayIds]);
  const screenBack = useScreenBack();

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    Promise.all([fetchLatestAssessment(userId), fetchRelocationDashboard(userId).catch(() => null)])
      .then(([latest, payload]) => {
        if (cancelled) return;
        setAssessment(latest);
        const current = payload?.dashboard.profile ?? null;
        setDestination(latest?.destination_country ?? current?.destination_country ?? '');
        setOrigin(latest?.origin_country ?? current?.origin_country ?? current?.nationality ?? '');
        setPurpose(latest?.purpose ?? current?.goal_type ?? current?.purpose ?? '');
      })
      .catch((err) => { if (!cancelled) { setAssessment(null); setError(err instanceof Error ? err.message : t('assessLoadError')); } });
    return () => { cancelled = true; };
  }, [userId, t]);

  async function run(event: FormEvent) {
    event.preventDefault();
    if (!destination.trim() || running) return;
    setRunning(true);
    setError(null);
    setLimitError(null);
    try {
      const result = await requestAssessment({ destination: destination.trim(), origin: origin.trim() || undefined, purpose: purpose.trim() || undefined, notes: notes.trim() || undefined, language }, userId);
      setAssessment(result.assessment);
      setMissing(result.missingInformation);
      setUsage(result.usage);
      openView(null);
    } catch (err) {
      if (err instanceof AssessmentQuotaError) setError(fill(t('assessQuota'), { limit: err.limit }));
      else if (err instanceof AiLimitError) setLimitError(err);
      else setError(err instanceof Error ? err.message : t('relocToolError'));
    } finally {
      setRunning(false);
    }
  }

  /** The suggested next steps become real tasks, each through the audited tool; the click is the confirmation. */
  async function addToPlan() {
    if (!assessment || adding) return;
    setAdding(true);
    let added = 0;
    try {
      for (const action of assessment.next_actions) {
        const outcome = await runConfirmedTool({
          tool: 'create_or_update_task',
          args: { title: action.title, priority: action.priority, category: action.category, ...(action.stage ? { stage: action.stage } : {}) },
          language,
        }, async () => true, userId);
        if (outcome?.status === 'ok') added += 1;
      }
      addToast(fill(t('assessAddedToPlan'), { n: added }), added > 0 ? 'success' : 'warning');
    } catch (err) {
      addToast(err instanceof Error ? err.message : t('relocToolError'), 'error');
    } finally {
      setAdding(false);
    }
  }

  const pathway = assessment?.pathways.find((candidate) => candidate.id === view);
  // Without a stored assessment the form is the page; with one, it is a screen of its own.
  const formShown = assessment === null || view === FORM_SCREEN;

  return (
    <div className="ui-page min-h-screen bg-background text-foreground">
      <div className="ui-shell settings-shell pb-16">
        {assessment && view !== null
          ? <PageHeader showOnMobile onBack={() => screenBack(() => openView(null))} title={formShown ? t('assessNewAssessment') : t('assessPathways')} />
          : <PageHeader showOnMobile backTo="/my-journey?tab=relocation" title={t('assessTitle')} />}

        {assessment === undefined && !error && (
          <div className="ui-list-page content-page" aria-busy="true">
            <div className="ui-card">
              {[0, 1, 2].map((row) => (
                <div key={row} className="ui-list-row content-skeleton-row" aria-hidden="true">
                  <div className="ui-list-main"><Skeleton className="h-4 w-1/2" /><Skeleton className="h-3 w-3/4" /></div>
                </div>
              ))}
            </div>
          </div>
        )}

        {formShown && assessment !== undefined && (
          <form className="ui-list-page content-page" onSubmit={run}>
            {!assessment && !error && <p className="content-intro">{t('assessEmpty')}</p>}
            <UiCard>
              <UiField label={t('relocDestination')}>
                <input value={destination} onChange={(event) => setDestination(event.target.value)} maxLength={80} required autoComplete="country-name" />
              </UiField>
              <UiField label={t('relocOrigin')}>
                <input value={origin} onChange={(event) => setOrigin(event.target.value)} maxLength={80} autoComplete="off" />
              </UiField>
              <UiField label={t('assessPurposeLabel')}>
                <input value={purpose} onChange={(event) => setPurpose(event.target.value)} maxLength={80} autoComplete="off" />
              </UiField>
              <UiField label={t('assessNotes')}>
                <textarea rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={1000} placeholder={t('assessNotesHint')} />
              </UiField>
            </UiCard>
            {error && <p className="content-error" role="alert">{error}</p>}
            <AiUsageBanner usage={usage} limitError={limitError} onDismissLimitError={() => setLimitError(null)} />
            <div className="flex gap-2">
              <button type="submit" className="ui-pill ui-pill--primary ui-pill--keep-label" disabled={running || !destination.trim()}>
                {running ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : null}{running ? t('assessRunning') : t('assessRun')}
              </button>
              {assessment && <button type="button" className="ui-pill" onClick={() => openView(null)}>{t('cancel')}</button>}
            </div>
          </form>
        )}

        {assessment && pathway && !formShown && <PathwayScreen pathway={pathway} sources={assessment.sources} />}

        {assessment && view === null && (
          <div className="ui-list-page content-page">
            <p className="content-intro">{t('assessSubtitle')}</p>
            <section className="ui-card">
              <div className="ui-list-row">
                <ClipboardCheck className="ui-list-icon ui-list-icon--accent" aria-hidden />
                <span className="ui-list-main">
                  <span className="ui-list-title settings-name">{assessment.destination_country}</span>
                  <span className="ui-list-desc">{fill(t('assessGeneratedAt'), { date: formatDate(assessment.created_at, language, true) })}{assessment.origin_country ? ` · ${t('relocOrigin')}: ${assessment.origin_country}` : ''}{assessment.purpose ? ` · ${assessment.purpose}` : ''}</span>
                </span>
              </div>
              <p className="content-block content-text">{assessment.summary}</p>
              {missing.length > 0 && (
                <div className="content-block">
                  <p className="ui-list-title">{t('assessMissing')}</p>
                  {missing.map((item, index) => <p key={index} className="ui-list-desc">{item}</p>)}
                </div>
              )}
              <p className="content-block ui-list-desc"><strong>{t('assessNotice')}:</strong> {assessment.disclaimer}</p>
            </section>

            <section>
              <h2 className="ui-list-heading">{t('assessPathways')}</h2>
              <nav className="ui-card" aria-label={t('assessPathways')}>
                {assessment.pathways.map((candidate) => (
                  <button key={candidate.id} type="button" className="ui-list-row" onClick={() => openView(candidate.id)}>
                    <span className="ui-list-main">
                      <span className="ui-list-title content-clamp-2">{candidate.rank}. {candidate.name}</span>
                      <span className="ui-list-desc content-clamp-2">{candidate.summary}</span>
                    </span>
                    <Eligibility pathway={candidate} />
                    <ChevronRight className="ui-list-chevron" aria-hidden="true" />
                  </button>
                ))}
              </nav>
            </section>

            {assessment.next_actions.length > 0 && (
              <section>
                <div className="ui-list-heading-row">
                  <h2 className="ui-list-heading">{t('assessNextActions')}</h2>
                  <button type="button" className="ui-list-link" disabled={adding} onClick={() => void addToPlan()}>
                    {adding ? <Loader2 size={14} className="inline animate-spin" aria-hidden="true" /> : null} {t('assessAddToPlan')}
                  </button>
                </div>
                <div className="ui-card">
                  {assessment.next_actions.map((action, index) => {
                    const key = stageTitleKey(action.stage);
                    const priority = t(`relocPriority${action.priority.charAt(0).toUpperCase()}${action.priority.slice(1)}`) || action.priority;
                    return (
                      <div key={index} className="ui-list-row">
                        <span className="ui-list-main">
                          <span className="ui-list-title">{action.title}</span>
                          <span className="ui-list-desc">{[key ? t(key) : null, priority, t(`relocCategory_${action.category}`) || action.category].filter(Boolean).join(' · ')}</span>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {assessment.sources.length === 0 && <UiEmptyState title={t('assessNoSources')} />}

            <section>
              <nav className="ui-card" aria-label={t('assessTitle')}>
                <button type="button" className="ui-list-row" onClick={() => openView(FORM_SCREEN)}>
                  <ClipboardCheck className="ui-list-icon" aria-hidden />
                  <span className="ui-list-main ui-list-title">{t('assessNewAssessment')}</span>
                  <ChevronRight className="ui-list-chevron" aria-hidden="true" />
                </button>
                <Link to="/my-journey?tab=relocation" className="ui-list-row">
                  <Compass className="ui-list-icon" aria-hidden />
                  <span className="ui-list-main ui-list-title">{t('assessOpenDashboard')}</span>
                  <ChevronRight className="ui-list-chevron" aria-hidden="true" />
                </Link>
              </nav>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
