import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardCheck, Loader2 } from 'lucide-react';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { AiLimitError } from '../lib/aiClient';
import type { AiUsageStatus } from '../lib/aiUsageClient';
import { AssessmentQuotaError, fetchLatestAssessment, requestAssessment, type AssessmentPathwayRecord, type AssessmentRecord } from '../lib/assessmentClient';
import { fetchRelocationDashboard, runConfirmedTool, type RelocationDashboard } from '../lib/relocationClient';
import { safeExternalHref } from '../lib/safeUrl';
import { PageHeader } from '../components/ui/PageHeader';
import { UiEmptyState } from '../components/ui/Surface';
import { AiUsageBanner } from '../components/ai/AiUsageBanner';
import { fill, formatDate, formatMoney, stageTitleKey } from '../components/relocation/format';
import '../components/relocation/relocation.css';

/**
 * /assessment — the AI immigration assessment: the legal routes to the member's destination,
 * each with its eligibility, requirements, steps, risks and the official sources it cites. The
 * page shows what the database stored (immigration_assessment_get) — never a model's raw text —
 * and a cost or a timeline appears only when it cites a registered official source.
 */

function Pathway({ pathway, sources }: { pathway: AssessmentPathwayRecord; sources: AssessmentRecord['sources'] }) {
  const { t, language } = useLanguage();
  const cited = sources.filter((source) => pathway.source_ids.includes(source.id));
  const list = (title: string, items: string[]) => items.length > 0 && (
    <dl className="reloc-pathway-section"><dt>{title}</dt><dd><ul>{items.map((item, index) => <li key={index}>{item}</li>)}</ul></dd></dl>
  );
  return (
    <li className="reloc-pathway">
      <div className="reloc-pathway-head">
        <h3 className="reloc-pathway-name">{pathway.rank}. {pathway.name}</h3>
        <span className={`reloc-chip${pathway.eligibility === 'likely' ? ' reloc-chip--on' : ''}`}>{t(`assessEligibility_${pathway.eligibility}`)}</span>
      </div>
      <p className="text-sm text-foreground">{pathway.summary}</p>
      {list(t('assessRequirements'), pathway.requirements)}
      {list(t('assessSteps'), pathway.steps)}
      {list(t('assessRisks'), pathway.risks)}
      <dl className="reloc-facts">
        <div>
          <dt>{t('assessCost')}</dt>
          <dd>{pathway.estimated_cost
            ? `${formatMoney(pathway.estimated_cost.amount_min, pathway.estimated_cost.currency, language)}${pathway.estimated_cost.amount_max !== pathway.estimated_cost.amount_min ? ` – ${formatMoney(pathway.estimated_cost.amount_max, pathway.estimated_cost.currency, language)}` : ''}`
            : t('assessNoFigure')}</dd>
        </div>
        <div>
          <dt>{t('assessTimeline')}</dt>
          <dd>{pathway.estimated_timeline ? fill(t('assessWeeks'), { min: pathway.estimated_timeline.min_weeks, max: pathway.estimated_timeline.max_weeks }) : t('assessNoFigure')}</dd>
        </div>
      </dl>
      {cited.length > 0 && (
        <dl className="reloc-pathway-section">
          <dt>{t('assessSources')}</dt>
          <dd>
            <ul className="reloc-list" style={{ listStyle: 'none', paddingLeft: 0 }}>
              {cited.map((source) => (
                <li key={source.id} className="reloc-source">
                  <a href={safeExternalHref(source.source_url)} target="_blank" rel="noopener noreferrer nofollow" referrerPolicy="no-referrer" className="reloc-btn reloc-btn--sm">{source.authority}</a>
                  <span className="reloc-source-host">{source.title} · {source.verified ? t('relocVerifiedSource') : t('relocUnverifiedSource')}</span>
                </li>
              ))}
            </ul>
          </dd>
        </dl>
      )}
    </li>
  );
}

export function AssessmentPage() {
  const { user } = useAuth();
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const userId = user?.id;
  const [assessment, setAssessment] = useState<AssessmentRecord | null | undefined>(undefined);
  const [profile, setProfile] = useState<RelocationDashboard['profile']>(null);
  const [destination, setDestination] = useState('');
  const [origin, setOrigin] = useState('');
  const [purpose, setPurpose] = useState('');
  const [notes, setNotes] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const [usage, setUsage] = useState<AiUsageStatus | null>(null);
  const [limitError, setLimitError] = useState<AiLimitError | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    Promise.all([fetchLatestAssessment(userId), fetchRelocationDashboard(userId).catch(() => null)])
      .then(([latest, payload]) => {
        if (cancelled) return;
        setAssessment(latest);
        const current = payload?.dashboard.profile ?? null;
        setProfile(current);
        setDestination(latest?.destination_country ?? current?.destination_country ?? '');
        setOrigin(latest?.origin_country ?? current?.origin_country ?? current?.nationality ?? '');
        setPurpose(latest?.purpose ?? current?.goal_type ?? current?.purpose ?? '');
        setShowForm(!latest);
      })
      .catch((err) => { if (!cancelled) { setAssessment(null); setError(err instanceof Error ? err.message : t('assessLoadError')); setShowForm(true); } });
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
      setShowForm(false);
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

  return (
    <div className="ui-page min-h-screen bg-background text-foreground">
      <div className="ui-shell ui-shell--wide">
        <PageHeader backTo="/my-journey?tab=relocation" title={t('assessTitle')} subtitle={t('assessSubtitle')} right={<Link to="/my-journey?tab=relocation" className="reloc-btn reloc-btn--sm">{t('assessOpenDashboard')}</Link>} />

        {assessment === undefined && !error && <p className="reloc-muted" aria-busy="true">{t('loading')}</p>}

        {(showForm || !assessment) && assessment !== undefined && (
          <section className="ui-card reloc-card">
            <h2 className="reloc-card-title"><ClipboardCheck size={18} />{assessment ? t('assessNewAssessment') : t('assessTitle')}</h2>
            {!assessment && !error && <p className="reloc-muted">{t('assessEmpty')}</p>}
            <form className="reloc-form" onSubmit={run}>
              <div className="reloc-form-row">
                <label htmlFor="assess-destination">{t('relocDestination')}
                  <input id="assess-destination" className="ui-input" value={destination} onChange={(event) => setDestination(event.target.value)} maxLength={80} required autoComplete="country-name" />
                </label>
                <label htmlFor="assess-origin">{t('relocOrigin')}
                  <input id="assess-origin" className="ui-input" value={origin} onChange={(event) => setOrigin(event.target.value)} maxLength={80} autoComplete="off" />
                </label>
                <label htmlFor="assess-purpose">{t('assessPurposeLabel')}
                  <input id="assess-purpose" className="ui-input" value={purpose} onChange={(event) => setPurpose(event.target.value)} maxLength={80} autoComplete="off" />
                </label>
              </div>
              <label htmlFor="assess-notes">{t('assessNotes')}
                <textarea id="assess-notes" className="ui-input" value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={1000} placeholder={t('assessNotesHint')} />
              </label>
              {error && <p className="reloc-error" role="alert">{error}</p>}
              <AiUsageBanner usage={usage} limitError={limitError} onDismissLimitError={() => setLimitError(null)} />
              <div className="flex gap-2">
                <button type="submit" className="reloc-btn-primary" disabled={running || !destination.trim()}>
                  {running ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : null}{running ? t('assessRunning') : t('assessRun')}
                </button>
                {assessment && <button type="button" className="reloc-btn" onClick={() => setShowForm(false)}>{t('cancel')}</button>}
              </div>
            </form>
          </section>
        )}

        {assessment && !showForm && (
          <div className="flex flex-col gap-3">
            <section className="ui-card reloc-card">
              <div className="reloc-card-head">
                <h2 className="reloc-card-title"><ClipboardCheck size={18} />{assessment.destination_country}</h2>
                <button type="button" className="reloc-btn reloc-btn--sm" onClick={() => setShowForm(true)}>{t('assessNewAssessment')}</button>
              </div>
              <p className="reloc-muted">{fill(t('assessGeneratedAt'), { date: formatDate(assessment.created_at, language, true) })}{assessment.origin_country ? ` · ${t('relocOrigin')}: ${assessment.origin_country}` : ''}{assessment.purpose ? ` · ${assessment.purpose}` : ''}</p>
              <p className="text-sm text-foreground">{assessment.summary}</p>
              {missing.length > 0 && (
                <dl className="reloc-pathway-section"><dt>{t('assessMissing')}</dt><dd><ul>{missing.map((item, index) => <li key={index}>{item}</li>)}</ul></dd></dl>
              )}
              <p className="reloc-muted"><strong>{t('assessNotice')}:</strong> {assessment.disclaimer}</p>
            </section>

            <section className="ui-card reloc-card">
              <h2 className="reloc-card-title">{t('assessPathways')}</h2>
              <ul className="reloc-list">
                {assessment.pathways.map((pathway) => <Pathway key={pathway.id} pathway={pathway} sources={assessment.sources} />)}
              </ul>
            </section>

            {assessment.next_actions.length > 0 && (
              <section className="ui-card reloc-card">
                <div className="reloc-card-head">
                  <h2 className="reloc-card-title">{t('assessNextActions')}</h2>
                  <button type="button" className="reloc-btn-primary reloc-btn--sm" disabled={adding} onClick={() => void addToPlan()}>
                    {adding ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null}{t('assessAddToPlan')}
                  </button>
                </div>
                <ul className="reloc-list">
                  {assessment.next_actions.map((action, index) => {
                    const key = stageTitleKey(action.stage);
                    return (
                      <li key={index} className="reloc-row">
                        <div className="reloc-row-main">
                          <p className="reloc-row-title">{action.title}</p>
                          <p className="reloc-row-meta">{key && <span>{t(key)}</span>}<span>{t(`relocPriority${action.priority.charAt(0).toUpperCase()}${action.priority.slice(1)}`) || action.priority}</span><span>{t(`relocCategory_${action.category}`) || action.category}</span></p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            {assessment.sources.length === 0 && <UiEmptyState title={t('assessNoSources')} />}
            {!profile && null}
          </div>
        )}
      </div>
    </div>
  );
}
