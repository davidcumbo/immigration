import { lazy, Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Bookmark, Briefcase, Building2, CalendarClock, Eye, FileText, Globe, IdCard, Loader2, MapPin, Pencil, Plane, Send, Sparkles } from 'lucide-react';
import { dismissSavePrompt, promptSaveToCollection } from '../lib/savePrompt';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { uploadToR2 } from '../lib/storage';
import { fetchPublicJob } from '../lib/publicSeoDetail';
import { useEntityView } from '../lib/recommendations/useEntityView';
import { PageHeader } from '../components/ui/PageHeader';
import { FilterDialog, filterInputClassName, filterSelectClassName } from '../components/ui/PageFilters';
import { UiEmptyState } from '../components/ui/Surface';
import { JobCardSkeleton } from '../components/ui/Skeleton';
import { TalentSavedHeaderButton, TalentTabs } from '../components/talentProfile/TalentTabs';
import type { TalentProfile } from '../talentProfile/model';
import { VerifiedBadge } from '../components/VerifiedBadge';
import { organizationPath } from '../lib/organizationPage';
import { buildJobPosting } from '../lib/jobPostingSchema';
import { useJsonLd } from '../lib/useJsonLd';
import { siteUrl } from '../lib/platform';
import { panfiloStartState, talentCvForJobPanfiloMessage } from '../lib/panfiloLaunch';

/**
 * immitrip.com/jobs — HIMMIH Talent, the internal jobs board that replaces the legacy one.
 *
 *   /jobs               open jobs of organizations on HIMMIH Business (signed-in members)
 *   /jobs/:id           one job; public, so it can be shared and indexed; apply when signed in
 *   /jobs/applications  the member's own applications, interviews and outcomes
 *   /jobs/profile       the member's Professional Profile (TalentProfilePage.tsx), required to apply
 *
 * There is no external application path anywhere: the database refuses links and e-mail
 * addresses in jobs, and the only "apply" is talent_apply() with the member's own session.
 * Job text is rendered as plain text (React escapes it); nothing here renders HTML.
 */

interface PublicJob {
  id: string;
  title: string;
  employment_type: string;
  workplace: string;
  country_code: string;
  city: string | null;
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string | null;
  salary_period: string | null;
  visa_sponsorship: boolean;
  relocation_support: boolean;
  accepts_foreign_candidates?: boolean | null;
  origin_country_codes?: string[];
  min_experience_years?: number | null;
  min_education?: string | null;
  required_languages?: Array<{ language: string; level: string | null }>;
  skills?: string[];
  published_at: string | null;
  closes_at: string | null;
  organization: { id: string; name: string; org_type: string; verified: boolean };
  description?: string;
  my_application?: { id: string; stage: string; created_at: string } | null;
}

interface MyApplication {
  id: string;
  stage: string;
  created_at: string;
  stage_changed_at: string;
  job: { id: string; title: string; city: string | null; country_code: string; status: string };
  organization: { name: string; verified: boolean };
  interviews: Array<{ id: string; scheduled_at: string; duration_minutes: number; mode: string; details: string | null; status: string }>;
}

const PAGE = 20;
const CV_MAX_BYTES = 5 * 1024 * 1024;
const WORKPLACES = ['ONSITE', 'HYBRID', 'REMOTE'] as const;

function useFormatters() {
  const { language } = useLanguage();
  return useMemo(() => {
    const regions = (() => { try { return new Intl.DisplayNames([language], { type: 'region' }); } catch { return null; } })();
    return {
      country: (code: string) => regions?.of(code) ?? code,
      date: (iso: string | null | undefined) => (iso ? new Intl.DateTimeFormat(language, { dateStyle: 'medium' }).format(new Date(iso)) : ''),
      dateTime: (iso: string) => new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)),
      money: (value: number, currency: string) => {
        try { return new Intl.NumberFormat(language, { style: 'currency', currency, maximumFractionDigits: 0 }).format(value); } catch { return `${value} ${currency}`; }
      },
    };
  }, [language]);
}

function place(job: Pick<PublicJob, 'city' | 'country_code'>, country: (code: string) => string): string {
  return [job.city, country(job.country_code)].filter(Boolean).join(', ');
}

function Salary({ job }: { job: PublicJob }) {
  const { t } = useLanguage();
  const f = useFormatters();
  if (!job.salary_currency || (job.salary_min == null && job.salary_max == null)) return null;
  const range = [job.salary_min, job.salary_max].filter((v): v is number => v != null).map((v) => f.money(v, job.salary_currency!)).join(' – ');
  return <span>{range} {t(`talentPer${job.salary_period}`)}</span>;
}

function JobFacts({ job }: { job: PublicJob }) {
  const { t } = useLanguage();
  const f = useFormatters();
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-1"><MapPin size={12} aria-hidden="true" />{place(job, f.country)}</span>
      <span className="ui-chip ui-chip--sm">{t(`talentWorkplace${job.workplace}`)}</span>
      <span className="ui-chip ui-chip--sm">{t(`talentType${job.employment_type}`)}</span>
      {job.visa_sponsorship && <span className="ui-chip ui-chip--sm ui-chip--accent"><Globe size={12} aria-hidden="true" />{t('talentVisa')}</span>}
      {job.relocation_support && <span className="ui-chip ui-chip--sm ui-chip--accent"><Plane size={12} aria-hidden="true" />{t('talentRelocation')}</span>}
      {job.accepts_foreign_candidates && <span className="ui-chip ui-chip--sm ui-chip--accent"><Globe size={12} aria-hidden="true" />{t('talentAcceptsForeign')}</span>}
    </div>
  );
}

/** International mobility and requirements, as the organization set them (all optional). */
function JobRequirements({ job }: { job: PublicJob }) {
  const { t } = useLanguage();
  const f = useFormatters();
  const languages = job.required_languages ?? [];
  const skills = job.skills ?? [];
  const origins = job.origin_country_codes ?? [];
  const rows: Array<[string, React.ReactNode]> = [];
  if (job.accepts_foreign_candidates != null) {
    rows.push([t('talentForeignCandidates'), job.accepts_foreign_candidates
      ? `${t('talentYes')} · ${origins.length ? origins.map((c) => f.country(c)).join(', ') : t('talentAnyCountry')}`
      : t('talentNo')]);
  }
  if (job.min_experience_years != null) {
    rows.push([t('talentMinExperience'), job.min_experience_years === 0 ? t('talentNoExperienceNeeded')
      : t(job.min_experience_years === 1 ? 'talentOneYear' : 'talentYears').replace('{n}', String(job.min_experience_years))]);
  }
  if (job.min_education) rows.push([t('talentMinEducation'), t(`talentEducation_${job.min_education}`)]);
  if (languages.length) {
    rows.push([t('talentLanguages'), languages.map((l) => (l.level ? `${l.language} (${l.level === 'NATIVE' ? t('tpLangNative') : l.level})` : l.language)).join(' · ')]);
  }
  if (!rows.length && !skills.length) return null;
  return (
    <section className="ui-card ui-card--padded" aria-labelledby="talent-requirements">
      <h2 id="talent-requirements" className="ui-section-label">{t('talentRequirements')}</h2>
      {rows.length > 0 && (
        <dl className="mt-3 grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {skills.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5" aria-label={t('talentSkills')}>
          {skills.map((skill) => <li key={skill} className="ui-chip ui-chip--sm">{skill}</li>)}
        </ul>
      )}
    </section>
  );
}

function OrganizationLine({ organization, linked = false }: { organization: PublicJob['organization']; linked?: boolean }) {
  const { t } = useLanguage();
  const content = (
    <>
      <Building2 size={14} className="text-accent" aria-hidden="true" />
      <span className="truncate">{organization.name}</span>
      {organization.verified && <VerifiedBadge size={15} label={t('talentVerified')} />}
    </>
  );
  // On a job's own page the organization opens its page (owner, 2026-10-10). In the list the whole
  // card is the job's button, and a link may not sit inside a button.
  return linked && organization.id ? (
    <Link to={organizationPath(organization.id)} className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-foreground hover:underline">
      {content}
    </Link>
  ) : (
    <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">{content}</p>
  );
}

// ── List ───────────────────────────────────────────────────────────────────────────────

function JobsList() {
  const { t } = useLanguage();
  const { session } = useAuth() as { session: unknown };
  const navigate = useNavigate();
  const f = useFormatters();
  const [searchParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  // `?location=` (Paths deep links) seeds a city/country filter applied to the loaded jobs.
  const [location, setLocation] = useState(() => searchParams.get('location')?.trim() ?? '');
  const [workplace, setWorkplace] = useState<string>('');
  const [jobs, setJobs] = useState<PublicJob[] | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState(false);
  const [more, setMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const request = useRef(0);

  async function load(before: string | null) {
    const mine = ++request.current;
    const { data, error: rpcError } = await supabase.rpc('talent_list_open_jobs', {
      p_query: query.trim() || null, p_workplace: workplace || null, p_before: before, p_limit: PAGE,
    });
    if (mine !== request.current) return;
    if (rpcError) { setError(true); setJobs((current) => current ?? []); return; }
    const payload = (data ?? {}) as { enabled?: boolean; jobs?: PublicJob[] };
    setEnabled(payload.enabled !== false);
    const page = payload.jobs ?? [];
    setJobs((current) => (before ? [...(current ?? []), ...page] : page));
    setMore(page.length === PAGE);
  }

  useEffect(() => {
    setError(false);
    const timer = window.setTimeout(() => { void load(null); }, query ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [query, workplace]);

  // Where a submitted search sends the focus: the results, which puts a phone's keyboard away.
  const jobResults = useRef<HTMLDivElement>(null);
  const term = location.toLowerCase();
  const visible = (jobs ?? []).filter((job) => !term || place(job, f.country).toLowerCase().includes(term));
  // Empty copy: "match your search" only when the member actually filtered; idle board is different.
  const filtering = Boolean(query.trim() || workplace || term);

  return (
    <>
      <div className="ui-shell ui-shell--wide">
        <PageHeader
          title={t('talentJobsTitle')}
          subtitle={t('talentJobsSubtitle')}
          right={session ? <TalentSavedHeaderButton /> : undefined}
          search={{
            open: showSearch,
            value: query,
            onValueChange: setQuery,
            onOpenChange: (open) => {
              setShowSearch(open);
              if (!open) jobResults.current?.focus({ preventScroll: true });
            },
            placeholder: t('talentSearch'),
            label: t('talentSearch'),
            closeLabel: t('close') || 'Close',
          }}
        />
        <TalentTabs signedIn={Boolean(session)} />
        <FilterDialog title={t('filters')} triggerLabel={t('filters')}>
          <input className={`${filterInputClassName} w-full`} value={location} onChange={(e) => setLocation(e.target.value)} placeholder={t('talentLocation')} aria-label={t('talentLocation')} />
          <select className={`${filterSelectClassName} w-full`} value={workplace} onChange={(e) => setWorkplace(e.target.value)} aria-label={t('talentAnyWorkplace')}>
            <option value="">{t('talentAnyWorkplace')}</option>
            {WORKPLACES.map((w) => <option key={w} value={w}>{t(`talentWorkplace${w}`)}</option>)}
          </select>
        </FilterDialog>
      </div>
      <div ref={jobResults} tabIndex={-1} className="ui-shell ui-shell--wide outline-none">
        {jobs === null ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 6 }).map((_, i) => <JobCardSkeleton key={i} />)}</div>
        ) : !enabled ? (
          <UiEmptyState icon={<Briefcase size={28} />} title={t('talentComingSoonTitle')} desc={t('talentComingSoonDesc')} />
        ) : error ? (
          <UiEmptyState icon={<Briefcase size={28} />} title={t('talentError')} />
        ) : visible.length === 0 ? (
          <UiEmptyState
            icon={<Briefcase size={28} />}
            title={t(filtering ? 'talentNoJobs' : 'talentNoJobsIdle')}
            desc={t(filtering ? 'talentNoJobsDesc' : 'talentNoJobsIdleDesc')}
          />
        ) : (
          <>
            <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {visible.map((job) => (
                <li key={job.id}>
                  <button type="button" onClick={() => navigate(`/jobs/${job.id}`)}
                    className="ui-card ui-card--padded flex h-full w-full flex-col gap-3 text-left transition-colors hover:border-accent/50">
                    <OrganizationLine organization={job.organization} />
                    <p className="ui-row-title line-clamp-2">{job.title}</p>
                    <JobFacts job={job} />
                    <p className="mt-auto text-xs text-muted-foreground">
                      <Salary job={job} />{job.published_at ? ` · ${t('talentPosted')} ${f.date(job.published_at)}` : ''}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
            {more && (
              <div className="mt-6 flex justify-center">
                <button type="button" className="ui-pill" disabled={loadingMore}
                  onClick={async () => { setLoadingMore(true); await load(jobs[jobs.length - 1]?.published_at ?? null); setLoadingMore(false); }}>
                  {loadingMore ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null}{t('talentLoadMore')}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}

// ── Save (saved_items.job_id references talent_jobs) ───────────────────────────────────

function SaveJobButton({ jobId }: { jobId: string }) {
  const { t } = useLanguage();
  const { session } = useAuth() as { session: { user: { id: string } } | null };
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const userId = session?.user.id;

  useEffect(() => {
    if (!userId) return;
    let active = true;
    void supabase.from('saved_items').select('id').eq('user_id', userId).eq('item_type', 'job').eq('job_id', jobId).maybeSingle()
      .then(({ data }) => { if (active) setSaved(Boolean(data)); });
    return () => { active = false; };
  }, [userId, jobId]);

  if (!userId) return null;
  async function toggle() {
    setBusy(true);
    try {
      if (saved) {
        const { error } = await supabase.from('saved_items').delete().eq('user_id', userId!).eq('item_type', 'job').eq('job_id', jobId);
        if (error) throw error;
        setSaved(false);
        dismissSavePrompt({ type: 'job', targetId: jobId });
      } else {
        const { error } = await supabase.from('saved_items').insert({ user_id: userId!, item_type: 'job', job_id: jobId });
        if (error) throw error;
        setSaved(true);
        promptSaveToCollection({ type: 'job', targetId: jobId });
      }
    } catch (err) {
      console.error('Error toggling saved job:', err);
    } finally {
      setBusy(false);
    }
  }
  return (
    <button type="button" className="ui-pill" onClick={toggle} disabled={busy} aria-pressed={saved}>
      <Bookmark size={14} aria-hidden="true" fill={saved ? 'currentColor' : 'none'} />{saved ? t('talentSaved') : t('talentSave')}
    </button>
  );
}

// ── Detail + apply ─────────────────────────────────────────────────────────────────────

const CvPreviewDialog = lazy(() => import('../components/talentProfile/CvPreviewDialog'));

/** Opens Panfilo.ai already asking for a CV tailored to this HIMMIH Talent job. */
function CreateCvForJobButton({ job, className }: { job: PublicJob; className?: string }) {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  return (
    <button
      type="button"
      className={className ?? 'inline-flex items-center justify-center gap-2 rounded-full bg-accent px-5 py-3 font-black text-black hover:bg-accent-hover'}
      onClick={() => navigate('/my-journey', {
        state: panfiloStartState(
          talentCvForJobPanfiloMessage({
            jobId: job.id,
            jobTitle: job.title,
            language,
          }),
          { jobId: job.id },
        ),
      })}
    >
      <Sparkles size={16} aria-hidden="true" />{t('tpCreateCvForJob')}
    </button>
  );
}

/**
 * Applying needs the member's Professional Profile: the organization receives a copy of it as it
 * is at that moment (talent_apply takes the snapshot in the database). A PDF CV stays optional.
 */
function ApplyForm({ job, onApplied }: { job: PublicJob; onApplied(): void }) {
  const { t } = useLanguage();
  const [profile, setProfile] = useState<TalentProfile | null | undefined>(undefined);
  const [profileError, setProfileError] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [message, setMessage] = useState('');
  const [cv, setCv] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadProfile() {
    setProfileError(false);
    const { data, error: rpcError } = await supabase.rpc('talent_profile_get_mine');
    if (rpcError) { setProfileError(true); setProfile(null); return; }
    setProfile((data ?? null) as unknown as TalentProfile | null);
  }
  useEffect(() => { void loadProfile(); }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      let cvKey: string | null = null;
      if (cv) {
        if (cv.size > CV_MAX_BYTES || cv.type !== 'application/pdf') throw new Error(t('talentCvTooBig'));
        cvKey = (await uploadToR2('talent-cv', cv, { private: true, filename: 'cv.pdf' })).key;
      }
      const { error: rpcError } = await supabase.rpc('talent_apply', { p_job_id: job.id, p_cover_letter: message.trim() || null, p_cv_key: cvKey });
      if (rpcError) throw new Error(rpcError.message.replace(/^business: /, '') || t('talentError'));
      onApplied();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('talentError'));
    } finally {
      setBusy(false);
    }
  }

  if (profile === undefined) return <JobCardSkeleton />;
  if (profileError) {
    return (
      <section className="ui-card ui-card--padded flex flex-col items-start gap-3">
        <p className="text-sm">{t('talentError')}</p>
        <button type="button" className="ui-pill" onClick={() => void loadProfile()}>{t('tpRetry')}</button>
      </section>
    );
  }
  if (profile === null) {
    return (
      <section className="ui-card ui-card--padded flex flex-col items-start gap-3" aria-labelledby="talent-apply-title">
        <IdCard size={26} className="text-accent" aria-hidden="true" />
        <h2 id="talent-apply-title" className="fs-17 font-bold">{t('tpApplyNeedsProfileTitle')}</h2>
        <p className="text-sm text-muted-foreground">{t('tpApplyNeedsProfileDesc')}</p>
        <p className="text-sm text-muted-foreground">{t('tpCreateCvForJobHint')}</p>
        <CreateCvForJobButton job={job} />
        <Link to="/jobs/profile" state={{ returnJob: job.id }} className="text-sm font-bold text-accent hover:underline">
          {t('tpCreate')}
        </Link>
      </section>
    );
  }

  return (
    <form onSubmit={submit} className="ui-card ui-card--padded flex flex-col gap-4" aria-labelledby="talent-apply-title">
      <h2 id="talent-apply-title" className="ui-section-label">{t('talentApplyTitle')}</h2>
      <div className="flex flex-col gap-3 rounded-2xl border border-border p-3">
        <div className="flex min-w-0 items-center gap-3">
          <IdCard size={22} className="shrink-0 text-accent" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="truncate fs-14 font-semibold">{profile.full_name || t('tpTitle')}</p>
            <p className="truncate text-xs text-muted-foreground">{profile.headline || t('tpApplyWithProfile')}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-bold">
          <button type="button" className="inline-flex items-center gap-1.5 text-accent hover:underline" onClick={() => setPreviewing(true)}>
            <Eye size={15} aria-hidden="true" />{t('tpApplyPreview')}
          </button>
          <Link to="/jobs/profile" state={{ returnJob: job.id }} className="inline-flex items-center gap-1.5 text-accent hover:underline">
            <Pencil size={15} aria-hidden="true" />{t('tpEditProfile')}
          </Link>
          <CreateCvForJobButton
            job={job}
            className="inline-flex items-center gap-1.5 text-accent hover:underline"
          />
        </div>
      </div>
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        {t('talentCoverLetter')}
        <textarea className="ui-input min-h-32" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={5000} />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        {t('talentCv')}
        <input type="file" accept="application/pdf" className="text-sm"
          onChange={(e) => { const file = e.target.files?.[0] ?? null; setCv(file); setError(file && file.size > CV_MAX_BYTES ? t('talentCvTooBig') : null); }} />
      </label>
      <p className="text-xs text-muted-foreground">{t('tpApplyPrivacy')}</p>
      {error && <p role="alert" className="rounded-lg border border-error px-3 py-2 text-sm font-semibold text-error">{error}</p>}
      <button type="submit" disabled={busy}
        className="inline-flex items-center justify-center gap-2 rounded-full bg-accent px-5 py-3 font-black text-black hover:bg-accent-hover disabled:opacity-60">
        {busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Send size={16} aria-hidden="true" />}
        {busy ? t('talentSending') : t('tpApplyWithProfile')}
      </button>
      {previewing && (
        <Suspense fallback={null}>
          <CvPreviewDialog profile={profile} onClose={() => setPreviewing(false)} />
        </Suspense>
      )}
    </form>
  );
}

function JobDetail({ id }: { id: string }) {
  const { t } = useLanguage();
  const { session } = useAuth() as { session: unknown };
  const f = useFormatters();
  const [job, setJob] = useState<PublicJob | null | undefined>(undefined);
  const [justApplied, setJustApplied] = useState(false);
  useEntityView('job', job?.id, 'jobs');
  // The JobPosting block Google for Jobs reads from this public page (src/lib/jobPostingSchema.ts).
  useJsonLd('jobposting', useMemo(() => (job ? buildJobPosting(job, siteUrl(`/jobs/${job.id}`)) : null), [job]));

  async function load() {
    if (session) {
      const { data, error } = await supabase.rpc('talent_get_public_job', { p_job_id: id });
      setJob(error ? null : (data as unknown as PublicJob | null));
    } else {
      setJob((await fetchPublicJob(id)) as unknown as PublicJob | null);
    }
  }

  useEffect(() => { void load(); }, [id, session]);

  if (job === undefined) return <div className="ui-shell"><JobCardSkeleton /></div>;
  if (job === null) {
    return (
      <div className="ui-shell">
        <PageHeader title={t('talentJobsTitle')} backTo="/jobs" />
        <UiEmptyState icon={<Briefcase size={28} />} title={t('talentNotFound')} action={<Link to="/jobs" className="ui-pill">{t('talentBackToJobs')}</Link>} />
      </div>
    );
  }

  const applied = job.my_application;
  return (
    <div className="ui-shell">
      <PageHeader title={job.organization.name} backTo="/jobs" />
      <article className="flex flex-col gap-4">
        <section className="ui-card ui-card--padded flex flex-col gap-3">
          <div className="flex items-start justify-between gap-3">
            <OrganizationLine organization={job.organization} linked />
            <SaveJobButton jobId={job.id} />
          </div>
          <h1 className="text-xl font-bold leading-tight">{job.title}</h1>
          <JobFacts job={job} />
          <p className="text-sm text-muted-foreground">
            <Salary job={job} />
            {job.published_at ? ` · ${t('talentPosted')} ${f.date(job.published_at)}` : ''}
            {job.closes_at ? ` · ${t('talentCloses')} ${f.date(job.closes_at)}` : ''}
          </p>
        </section>
        <JobRequirements job={job} />
        <section className="ui-card ui-card--padded" aria-labelledby="talent-about">
          <h2 id="talent-about" className="ui-section-label">{t('talentAboutJob')}</h2>
          <p className="mt-3 whitespace-pre-line fs-14 leading-relaxed">{job.description}</p>
        </section>
        {!session ? (
          <section className="ui-card ui-card--padded flex flex-col items-start gap-3">
            <p className="text-sm text-muted-foreground">{t('talentOnlyHere')}</p>
            <Link to="/auth" state={{ from: { pathname: `/jobs/${job.id}` } }}
              className="rounded-full bg-accent px-5 py-3 font-bold text-black hover:bg-accent-hover">{t('talentSignInToApply')}</Link>
          </section>
        ) : applied || justApplied ? (
          <section className="ui-card ui-card--padded flex flex-col gap-3" role="status">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm font-semibold">
                {justApplied ? t('talentApplied') : `${t('talentAlreadyApplied')} · ${t(`talentStage${applied!.stage}`)}`}
              </p>
              <Link to="/jobs/applications" className="ui-pill">{t('talentMyApplications')}</Link>
            </div>
            <p className="text-sm text-muted-foreground">{t('tpCreateCvForJobHint')}</p>
            <CreateCvForJobButton job={job} />
          </section>
        ) : (
          <ApplyForm job={job} onApplied={() => { setJustApplied(true); void load(); }} />
        )}
      </article>
    </div>
  );
}

// ── My applications ────────────────────────────────────────────────────────────────────

function MyApplications() {
  const { t } = useLanguage();
  const f = useFormatters();
  const [items, setItems] = useState<MyApplication[] | null>(null);
  const [error, setError] = useState(false);

  async function load() {
    const { data, error: rpcError } = await supabase.rpc('talent_my_applications');
    setError(Boolean(rpcError));
    setItems(rpcError ? [] : ((data ?? []) as unknown as MyApplication[]));
  }
  useEffect(() => { void load(); }, []);

  async function withdraw(id: string) {
    if (!window.confirm(t('talentWithdrawConfirm'))) return;
    const { error: rpcError } = await supabase.rpc('talent_withdraw_application', { p_application_id: id });
    if (rpcError) setError(true);
    await load();
  }

  return (
    <div className="ui-shell">
      <PageHeader title={t('talentMyApplications')} backTo="/jobs" right={<TalentSavedHeaderButton />} />
      <TalentTabs signedIn />
      {items === null ? <JobCardSkeleton /> : error ? (
        <UiEmptyState icon={<FileText size={28} />} title={t('talentError')} />
      ) : items.length === 0 ? (
        <UiEmptyState icon={<FileText size={28} />} title={t('talentNoApplications')} action={<Link to="/jobs" className="ui-pill">{t('talentBackToJobs')}</Link>} />
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((item) => {
            const open = !['HIRED', 'REJECTED', 'WITHDRAWN'].includes(item.stage);
            return (
              <li key={item.id} className="ui-card ui-card--padded flex flex-col gap-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link to={`/jobs/${item.job.id}`} className="ui-row-title hover:underline">{item.job.title}</Link>
                    <p className="text-xs text-muted-foreground">{item.organization.name} · {place(item.job, f.country)}</p>
                  </div>
                  <span className={`ui-chip ui-chip--sm ${['OFFER', 'HIRED'].includes(item.stage) ? 'ui-chip--accent' : ''}`}>{t(`talentStage${item.stage}`)}</span>
                </div>
                {item.interviews.filter((i) => i.status === 'SCHEDULED').map((interview) => (
                  <p key={interview.id} className="flex items-start gap-2 text-sm">
                    <CalendarClock size={16} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
                    <span>
                      {t('talentInterviewOn')}: {f.dateTime(interview.scheduled_at)} · {t(`talentMode${interview.mode}`)}
                      {interview.details ? <span className="block text-muted-foreground">{interview.details}</span> : null}
                    </span>
                  </p>
                ))}
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>{t('talentStageAPPLIED')}: {f.date(item.created_at)}</span>
                  {open && <button type="button" className="ui-pill" onClick={() => withdraw(item.id)}>{t('talentWithdraw')}</button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function JobsPage() {
  const { id } = useParams();
  const { session } = useAuth() as { session: unknown };
  // /jobs/:id is a public route (one job can be shared); a member's applications are not.
  if (id === 'applications') return session ? <MyApplications /> : <Navigate to="/auth" replace />;
  if (id) return <JobDetail id={id} />;
  return <JobsList />;
}
