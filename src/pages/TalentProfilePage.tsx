import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Award, Briefcase, Check, ChevronLeft, ChevronRight, Cloud, CloudOff, Copy, Eye, EyeOff, FileText, Globe, GraduationCap,
  IdCard, Languages, Loader2, Lock, Palette, Plane, RefreshCw, Sparkles, Trash2, UserRound, Users, Wrench, Heart, Smile, Info,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { Json } from '../lib/database.types';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { PageHeader } from '../components/ui/PageHeader';
import { UiEmptyState, UiSegmented } from '../components/ui/Surface';
import { Switch } from '../components/ui/Switch';
import { JobCardSkeleton } from '../components/ui/Skeleton';
import { TalentSavedHeaderButton, TalentTabs } from '../components/talentProfile/TalentTabs';
import { useCvLabels } from '../components/talentProfile/useCvLabels';
import {
  JOURNEY_PREFILL_COLUMNS, prefilledParts, prefillFromSocial, SOCIAL_PREFILL_COLUMNS,
  type JourneyProfileFields, type SocialProfileFields,
} from '../components/talentProfile/prefill';
import {
  AdditionalSection, CertificatesSection, DesignSection, EDITOR_SECTIONS, EducationSection, ExperienceSection, HIDEABLE, LanguagesSection,
  MobilitySection, PersonalSection, ReferencesSection, SkillsSection, SummarySection, TagsSection, type EditorSection, type Patch,
} from '../components/talentProfile/sections';
import { CvDocument } from '../talentProfile/CvDocument';
import { CvFrame } from '../talentProfile/CvFrame';
import { ConflictError, createAutosave, headerOf, type Autosave, type SaveStatus } from '../talentProfile/autosave';
import { LIST_SECTIONS, meaningful, profileStrength, STRENGTH_PARTS, type ListSection, type TalentProfile } from '../talentProfile/model';
import { profileIssues, savableSections } from '../talentProfile/validate';
import '../talentProfile/cv.css';
import { siteUrl } from '../lib/platform';
import { panfiloStartState, talentCvPanfiloMessage } from '../lib/panfiloLaunch';

/**
 * immitrip.com/jobs/profile — the member's Professional Profile ("Perfil Profissional"): one
 * structured CV, built once and used to apply to any job on HIMMIH Talent.
 *
 *   - Same HIMMIH account (no Talent login). The profile is read and written only through the
 *     talent_profile_* RPCs, which act on the caller's own row.
 *   - A new profile starts from the member's social profile (prefill.ts), saved only when they
 *     press "Create profile".
 *   - Edits autosave after a pause in typing (autosave.ts), sending only the sections that changed,
 *     with optimistic concurrency. Nothing is written per keystroke.
 *   - One section at a time, beside a live preview of the CV; on a phone, Edit and Preview are tabs.
 *   - Printing / "Save as PDF" uses the browser; no PDF is generated or stored.
 */

type PageState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'closed' }
  | { status: 'empty' }
  | { status: 'ready'; profile: TalentProfile; key: number };

class InvalidProfileError extends Error {}

const SECTION_ICONS: Record<EditorSection, typeof UserRound> = {
  personal: UserRound, summary: FileText, experience: Briefcase, education: GraduationCap, certificates: Award, skills: Wrench,
  languages: Languages, mobility: Plane, characteristics: Smile, interests: Heart, references: Users, additional: Info,
  design: Palette, privacy: Lock,
};

const STRENGTH_SECTION: Record<string, EditorSection> = {
  headline: 'personal', summary: 'summary', experience: 'experience', education: 'education', skills: 'skills',
  languages: 'languages', mobility: 'mobility', photo: 'personal',
};

const notOpen = (message: string | undefined) => /not open yet/i.test(message ?? '');

function listsOf(profile: TalentProfile): Partial<Record<ListSection, unknown[]>> {
  return Object.fromEntries(LIST_SECTIONS.map((key) => [key, profile[key] ?? []]));
}

export function TalentProfilePage() {
  const { t, language } = useLanguage();
  const { user, profile: social } = useAuth() as { user: { id: string; email?: string } | null; profile: { avatar_url?: string | null } | null };
  const location = useLocation();
  const navigate = useNavigate();
  const [state, setState] = useState<PageState>({ status: 'loading' });
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [prefilled, setPrefilled] = useState<string[]>([]);
  const loads = useRef(0);

  /** Opens Panfilo.ai with a Professional Profile request (not a job vacancy) — same hand-over path as Destinos / Home. */
  const createWithAi = useCallback(() => {
    navigate('/my-journey', { state: panfiloStartState(talentCvPanfiloMessage(language)) });
  }, [language, navigate]);

  // A job the member came from to apply ("Create your profile before applying"), to send them back.
  const returnJob = useMemo(() => {
    const value = (location.state as { returnJob?: unknown } | null)?.returnJob;
    return typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value) ? value : null;
  }, [location.state]);

  const load = useCallback(async () => {
    const ticket = ++loads.current;
    setState({ status: 'loading' });
    const { data, error } = await supabase.rpc('talent_profile_get_mine');
    if (ticket !== loads.current) return;
    if (error) setState({ status: 'error' });
    else if (!data) setState({ status: 'empty' });
    else setState({ status: 'ready', profile: data as unknown as TalentProfile, key: ticket });
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function create() {
    if (!user) return;
    setCreating(true);
    setCreateError(null);
    try {
      const [socialRow, journeyRow] = await Promise.all([
        supabase.from('profiles').select(SOCIAL_PREFILL_COLUMNS).eq('id', user.id).maybeSingle(),
        supabase.from('journey_profiles').select(JOURNEY_PREFILL_COLUMNS).eq('id', user.id).maybeSingle(),
      ]);
      const draft = prefillFromSocial({
        social: (socialRow.data ?? null) as SocialProfileFields | null,
        journey: (journeyRow.data ?? null) as JourneyProfileFields | null,
        uiLanguage: language,
        interestLabel: t,
      });
      const { error } = await supabase.rpc('talent_profile_save', {
        p_expected_version: null, p_profile: headerOf(draft) as Json, p_sections: savableSections(listsOf(draft)) as Json,
      });
      if (error) {
        if (notOpen(error.message)) { setState({ status: 'closed' }); return; }
        throw error;
      }
      setPrefilled(prefilledParts(draft));
      await load();
    } catch {
      setCreateError(t('talentError'));
    } finally {
      setCreating(false);
    }
  }

  // The editor confirms and settles its autosave first (see Editor.deleteProfile).
  async function remove() {
    const { error } = await supabase.rpc('talent_profile_delete');
    if (error) { window.alert(t('talentError')); return; }
    setPrefilled([]);
    setState({ status: 'empty' });
  }

  const header = <PageHeader title={t('tpTitle')} backTo="/jobs" right={<TalentSavedHeaderButton />} />;

  if (state.status === 'loading') {
    return <div className="ui-shell ui-shell--wide">{header}<TalentTabs signedIn /><JobCardSkeleton /></div>;
  }
  if (state.status === 'error' || state.status === 'closed') {
    return (
      <div className="ui-shell ui-shell--wide">
        {header}<TalentTabs signedIn />
        {state.status === 'closed'
          ? <UiEmptyState icon={<IdCard size={28} />} title={t('talentComingSoonTitle')} desc={t('talentComingSoonDesc')} />
          : <UiEmptyState icon={<IdCard size={28} />} title={t('talentError')} action={<button type="button" className="ui-pill" onClick={() => void load()}>{t('tpRetry')}</button>} />}
      </div>
    );
  }
  if (state.status === 'empty') {
    return (
      <div className="ui-shell ui-shell--wide">
        {header}<TalentTabs signedIn />
        <UiEmptyState
          icon={<IdCard size={28} />}
          title={t('tpEmptyTitle')}
          desc={t('tpEmptyDesc')}
          action={(
            <div className="flex flex-col items-center gap-3">
              <button type="button" onClick={createWithAi} data-guide="talent-create-ai"
                className="inline-flex items-center gap-2 rounded-full bg-accent px-6 py-3 font-black text-black hover:bg-accent-hover">
                <Sparkles size={16} aria-hidden="true" />
                {t('tpCreateWithAi')}
              </button>
              <button type="button" onClick={() => void create()} disabled={creating} data-guide="talent-create"
                className="inline-flex items-center gap-2 rounded-full border border-border bg-surface-2 px-6 py-3 font-bold text-foreground hover:bg-surface disabled:opacity-60">
                {creating ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <IdCard size={16} aria-hidden="true" />}
                {t('tpCreate')}
              </button>
              <p className="max-w-sm text-center text-xs text-muted-foreground">{t('tpCreateWithAiHint')}</p>
              <p className="max-w-sm text-center text-xs text-muted-foreground">{t('tpCreatePrefillNote')}</p>
              <p className="max-w-sm text-center text-xs text-muted-foreground">{t('tpCreateDiscoverableNote')}</p>
              {createError && <p role="alert" className="text-sm font-semibold text-error">{createError}</p>}
            </div>
          )}
        />
      </div>
    );
  }
  return (
    <Editor key={state.key} initial={state.profile} himmihAvatar={social?.avatar_url ?? null} accountEmail={user?.email ?? null}
      prefilled={prefilled} onDismissPrefill={() => setPrefilled([])} onReload={() => void load()} onDelete={() => void remove()}
      header={header} returnJob={returnJob} onCreateWithAi={createWithAi} />
  );
}

// ── Editor ────────────────────────────────────────────────────────────────────────────────

function Editor({ initial, himmihAvatar, accountEmail, prefilled, onDismissPrefill, onReload, onDelete, header, returnJob, onCreateWithAi }: {
  initial: TalentProfile; himmihAvatar: string | null; accountEmail: string | null; prefilled: string[];
  onDismissPrefill(): void; onReload(): void; onDelete(): void; header: ReactNode; returnJob: string | null;
  onCreateWithAi(): void;
}) {
  const { t } = useLanguage();
  const { labels, locale } = useCvLabels();
  const [profile, setProfile] = useState<TalentProfile>(initial);
  const [status, setStatus] = useState<SaveStatus>('saved');
  const [saveError, setSaveError] = useState<'invalid' | 'server' | null>(null);
  const [active, setActive] = useState<EditorSection | null>(null);
  const [view, setView] = useState<'edit' | 'preview'>('edit');
  const latest = useRef(profile);
  const autosave = useRef<Autosave | null>(null);
  const editorTop = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const instance = createAutosave({
      initial,
      version: initial.version ?? null,
      onStatus: setStatus,
      async save(request) {
        if (profileIssues(latest.current).length) {
          setSaveError('invalid');
          throw new InvalidProfileError();
        }
        const { data, error } = await supabase.rpc('talent_profile_save', {
          p_expected_version: request.expectedVersion, p_profile: request.profile as Json, p_sections: savableSections(request.sections) as Json,
        });
        if (error) {
          setSaveError('server');
          if (error.code === '40001') throw new ConflictError(error.message);
          throw new Error(error.message);
        }
        setSaveError(null);
        return data as unknown as { id: string; version: number };
      },
    });
    autosave.current = instance;
    const flushSoon = () => { if (document.visibilityState === 'hidden') void instance.flush(); };
    document.addEventListener('visibilitychange', flushSoon);
    return () => {
      document.removeEventListener('visibilitychange', flushSoon);
      void instance.flush();
      instance.dispose();
    };
  }, [initial]);

  // Leaving with unsaved edits: save now, and let the browser ask.
  useEffect(() => {
    if (status !== 'dirty' && status !== 'saving') return;
    const warn = (event: BeforeUnloadEvent) => {
      void autosave.current?.flush();
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [status]);

  const patch: Patch = useCallback((update) => {
    const next = { ...latest.current, ...update };
    latest.current = next;
    setProfile(next);
    autosave.current?.update(next);
  }, []);

  // Deleting: let any save in flight finish and stop autosave BEFORE the delete, so no late write
  // reaches the database afterwards (it would be refused anyway: its version no longer exists).
  async function deleteProfile() {
    if (!window.confirm(t('tpDeleteConfirm'))) return;
    const instance = autosave.current;
    if (instance) {
      await instance.flush().catch(() => undefined);
      instance.dispose();
    }
    onDelete();
  }

  const issues = useMemo(() => profileIssues(profile), [profile]);
  const deferred = useDeferredValue(profile);
  const preview = useMemo<TalentProfile>(() => ({
    ...deferred,
    photo: deferred.photo_source === 'himmih' ? himmihAvatar : deferred.photo_source === 'upload' ? deferred.photo_url ?? null : null,
  }), [deferred, himmihAvatar]);
  const strength = profileStrength(profile);

  const open = (section: EditorSection | null) => {
    setActive(section);
    setView('edit');
    editorTop.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  const sectionIndex = active ? EDITOR_SECTIONS.indexOf(active) : -1;
  const props = { profile, patch, issues };
  const body: Record<EditorSection, () => ReactNode> = {
    personal: () => <PersonalSection {...props} himmihAvatar={himmihAvatar} accountEmail={accountEmail} />,
    summary: () => <SummarySection {...props} />,
    experience: () => <ExperienceSection {...props} />,
    education: () => <EducationSection {...props} />,
    certificates: () => <CertificatesSection {...props} />,
    skills: () => <SkillsSection {...props} />,
    languages: () => <LanguagesSection {...props} />,
    mobility: () => <MobilitySection {...props} />,
    characteristics: () => <TagsSection {...props} kind="characteristics" />,
    interests: () => <TagsSection {...props} kind="interests" />,
    references: () => <ReferencesSection {...props} />,
    additional: () => <AdditionalSection {...props} />,
    design: () => <DesignSection {...props} preview={preview} />,
    privacy: () => <PrivacySection profile={profile} patch={patch} onDelete={() => void deleteProfile()} />,
  };

  return (
    <div className="ui-shell ui-shell--wide">
      {header}
      <TalentTabs signedIn />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <SaveIndicator status={status} error={saveError} onRetry={() => void autosave.current?.flush()} onReload={onReload} />
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={onCreateWithAi} data-guide="talent-create-ai"
            className="hidden h-10 items-center gap-2 rounded-full border border-border bg-surface-2 px-4 text-sm font-bold text-foreground hover:bg-surface lg:inline-flex">
            <Sparkles size={15} aria-hidden="true" />{t('tpCreateWithAi')}
          </button>
          {returnJob && (
            <Link to={`/jobs/${returnJob}`} className="inline-flex h-10 items-center gap-2 rounded-full bg-accent px-4 text-sm font-black text-black hover:bg-accent-hover">
              <Briefcase size={15} aria-hidden="true" />{t('tpBackToJob')}
            </Link>
          )}
        </div>
      </div>

      {prefilled.length > 0 && (
        <div role="status" className="mb-4 flex items-start gap-3 rounded-2xl border border-accent/40 bg-accent/10 p-3 text-sm">
          <Sparkles size={18} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
          <p className="flex-1">{t('tpPrefilledNotice')}</p>
          <button type="button" className="text-xs font-bold text-accent hover:underline" onClick={onDismissPrefill}>{t('tpDismiss')}</button>
        </div>
      )}

      {/* A wrapper, not a class on the control: surface.css is unlayered, so `lg:hidden` beside
          `.ui-segmented` would lose to its display rule. "Criar com IA" sits beside Pré-visualizar. */}
      <div className="mb-4 flex flex-wrap items-center gap-2 lg:hidden">
        <div className="min-w-0 flex-1">
          <UiSegmented<'edit' | 'preview'> options={['edit', 'preview']} value={view} onChange={setView}
            renderLabel={(value) => (value === 'edit' ? t('tpEditTab') : t('tpPreviewTab'))} />
        </div>
        <button type="button" onClick={onCreateWithAi} data-guide="talent-create-ai"
          className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-border bg-surface-2 px-3 text-sm font-bold text-foreground hover:bg-surface">
          <Sparkles size={14} aria-hidden="true" />{t('tpCreateWithAi')}
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div ref={editorTop} className={`scroll-mt-24 ${view === 'preview' ? 'hidden lg:block' : ''}`}>
          {active === null ? (
            <Overview profile={profile} strength={strength} onOpen={open} />
          ) : (
            <section className="ui-card ui-card--padded @container flex flex-col gap-5" aria-labelledby="tp-section-title">
              <div className="flex items-center gap-2">
                <button type="button" className="ui-control" onClick={() => open(null)} aria-label={t('tpAllSections')}>
                  <ChevronLeft size={18} aria-hidden="true" />
                </button>
                <h2 id="tp-section-title" className="min-w-0 flex-1 truncate text-lg font-bold">{t(`tpSection_${active}`)}</h2>
                {HIDEABLE[active] && <ShowToggle profile={profile} patch={patch} section={active} />}
              </div>
              {body[active]()}
              <div className="flex items-center justify-between gap-2 border-t border-border pt-4">
                <button type="button" className="ui-pill" disabled={sectionIndex <= 0} onClick={() => open(EDITOR_SECTIONS[sectionIndex - 1])}>
                  <ChevronLeft size={15} aria-hidden="true" /><span className="ui-pill-label">{t('tpPrevious')}</span>
                </button>
                {sectionIndex < EDITOR_SECTIONS.length - 1 ? (
                  <button type="button" onClick={() => open(EDITOR_SECTIONS[sectionIndex + 1])}
                    className="inline-flex h-10 items-center gap-2 rounded-full bg-accent px-5 text-sm font-black text-black hover:bg-accent-hover">
                    {t('tpNext')}<ChevronRight size={15} aria-hidden="true" />
                  </button>
                ) : (
                  <button type="button" onClick={() => open(null)}
                    className="inline-flex h-10 items-center gap-2 rounded-full bg-accent px-5 text-sm font-black text-black hover:bg-accent-hover">
                    <Check size={15} aria-hidden="true" />{t('tpDone')}
                  </button>
                )}
              </div>
            </section>
          )}
        </div>

        <aside aria-label={t('tpPreviewTab')} className={`lg:sticky lg:top-4 lg:self-start ${view === 'edit' ? 'hidden lg:block' : ''}`}>
          <div className="overflow-hidden rounded-2xl border border-border bg-[#e9ecef] p-2 sm:p-3">
            <CvFrame><CvDocument profile={preview} labels={labels} locale={locale} /></CvFrame>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">{t('tpPreviewHint')}</p>
        </aside>
      </div>

    </div>
  );
}

function SaveIndicator({ status, error, onRetry, onReload }: { status: SaveStatus; error: 'invalid' | 'server' | null; onRetry(): void; onReload(): void }) {
  const { t } = useLanguage();
  if (status === 'conflict') {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 text-sm font-semibold text-error">
        <CloudOff size={16} aria-hidden="true" />{t('tpStatusConflict')}
        <button type="button" className="ui-pill" onClick={onReload}><RefreshCw size={14} aria-hidden="true" /><span className="ui-pill-label">{t('tpReload')}</span></button>
      </div>
    );
  }
  if (status === 'error') {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 text-sm font-semibold text-error">
        <CloudOff size={16} aria-hidden="true" />
        {error === 'invalid' ? t('tpStatusInvalid') : t('tpStatusError')}
        {error !== 'invalid' && <button type="button" className="text-xs font-bold text-accent hover:underline" onClick={onRetry}>{t('tpRetry')}</button>}
      </div>
    );
  }
  const text = status === 'saving' ? t('tpStatusSaving') : status === 'dirty' ? t('tpStatusDirty') : t('tpStatusSaved');
  return (
    <p role="status" aria-live="polite" className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
      {status === 'saving' ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Cloud size={16} aria-hidden="true" />}
      {text}
    </p>
  );
}

function ShowToggle({ profile, patch, section }: { profile: TalentProfile; patch: Patch; section: EditorSection }) {
  const { t } = useLanguage();
  const key = HIDEABLE[section]!;
  const hidden = new Set(profile.hidden_sections ?? []);
  const shown = !hidden.has(key);
  return (
    <div className="flex shrink-0 items-center gap-3">
      <span className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
        {shown ? <Eye size={13} aria-hidden="true" /> : <EyeOff size={13} aria-hidden="true" />}
        {shown ? t('tpShown') : t('tpHidden')}
      </span>
      <Switch
        checked={shown}
        label={`${t('tpShowOnCv')}: ${t(`tpSection_${section}`)}`}
        onChange={(next) => patch({ hidden_sections: next ? [...hidden].filter((k) => k !== key) : [...hidden, key] })}
      />
    </div>
  );
}

function sectionSummary(section: EditorSection, profile: TalentProfile, t: (key: string) => string): string {
  const count = (n: number) => (n === 0 ? t('tpNothingYet') : `${n} · ${t(n === 1 ? 'tpOneEntry' : 'tpEntries')}`);
  switch (section) {
    case 'personal': return [profile.full_name, profile.headline].filter(Boolean).join(' · ') || t('tpNothingYet');
    case 'summary': return profile.summary?.trim() ? `${profile.summary.trim().length}/2000` : t('tpNothingYet');
    case 'experience': return count((profile.experiences ?? []).filter(meaningful.experience).length);
    case 'education': return count((profile.education ?? []).filter(meaningful.education).length);
    case 'certificates': return count((profile.certificates ?? []).filter(meaningful.certificate).length);
    case 'skills': return count((profile.skills ?? []).filter(meaningful.skill).length);
    case 'languages': return count((profile.languages ?? []).filter(meaningful.language).length);
    case 'characteristics': return count((profile.characteristics ?? []).filter(meaningful.tag).length);
    case 'interests': return count((profile.interests ?? []).filter(meaningful.tag).length);
    case 'references': return profile.references_on_request && !(profile.references ?? []).length
      ? t('tpReferencesOnRequest') : count((profile.references ?? []).filter(meaningful.reference).length);
    case 'mobility': return (profile.target_country_codes ?? []).length ? count(profile.target_country_codes!.length) : t('tpOptional');
    case 'additional': return t('tpOptional');
    case 'design': return t(`tpTemplate_${profile.template_id ?? 'classic_sidebar'}`);
    case 'privacy': return `${t(`tpVisibility_${profile.visibility ?? 'recruiters'}`)}${profile.discoverable && profile.visibility !== 'private' ? ` · ${t('tpDiscoverableShort')}` : ''}`;
  }
}

function Overview({ profile, strength, onOpen }: { profile: TalentProfile; strength: number; onOpen(section: EditorSection): void }) {
  const { t } = useLanguage();
  const hidden = new Set(profile.hidden_sections ?? []);
  const missing = STRENGTH_PARTS.filter((part) => !part.done(profile));
  return (
    <div className="flex flex-col gap-4">
      <section className="ui-card ui-card--padded flex flex-col gap-3" aria-labelledby="tp-strength">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="tp-strength" className="fs-14 font-bold">{t('tpStrength')}</h2>
          <span className="text-2xl font-black tabular-nums">{strength}%</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={strength} aria-labelledby="tp-strength">
          <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${strength}%` }} />
        </div>
        {missing.length > 0 ? (
          <div className="flex flex-col gap-2">
            <p className="text-xs text-muted-foreground">{t('tpStrengthHint')}</p>
            <div className="flex flex-wrap gap-2">
              {missing.map((part) => (
                <button key={part.key} type="button" className="ui-chip ui-chip--sm" onClick={() => onOpen(STRENGTH_SECTION[part.key])}>
                  + {t(`tpStrength_${part.key}`)}
                </button>
              ))}
            </div>
          </div>
        ) : <p className="text-xs text-muted-foreground">{t('tpStrengthDone')}</p>}
      </section>

      <nav aria-label={t('tpAllSections')} className="ui-card overflow-hidden" data-guide="talent-sections">
        <ul className="divide-y divide-border">
          {EDITOR_SECTIONS.map((section) => {
            const Icon = SECTION_ICONS[section];
            const key = HIDEABLE[section];
            return (
              <li key={section}>
                <button type="button" onClick={() => onOpen(section)} data-guide={`talent-section-${section}`} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface-2 text-accent"><Icon size={17} aria-hidden="true" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block fs-14 font-semibold">{t(`tpSection_${section}`)}</span>
                    <span className="block truncate text-xs text-muted-foreground">{sectionSummary(section, profile, t)}</span>
                  </span>
                  {key && hidden.has(key) && <span className="ui-chip ui-chip--sm"><EyeOff size={12} aria-hidden="true" />{t('tpHidden')}</span>}
                  <ChevronRight size={17} className="shrink-0 text-muted-foreground" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}

// ── Privacy ───────────────────────────────────────────────────────────────────────────────

function PrivacySection({ profile, patch, onDelete }: { profile: TalentProfile; patch: Patch; onDelete(): void }) {
  const { t } = useLanguage();
  const [copied, setCopied] = useState(false);
  const choices = [
    { value: 'private', icon: Lock },
    { value: 'recruiters', icon: Briefcase },
    { value: 'public', icon: Globe },
  ] as const;
  const link = profile.id ? siteUrl(`/jobs/profile/${profile.id}`) : '';
  return (
    <div className="flex flex-col gap-6">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 fs-12 font-semibold text-muted-foreground">{t('tpVisibilityLabel')}</legend>
        {choices.map(({ value, icon: Icon }) => {
          const on = (profile.visibility ?? 'recruiters') === value;
          return (
            <button key={value} type="button" aria-pressed={on} onClick={() => patch({ visibility: value })}
              className={`flex items-start gap-3 rounded-2xl border p-3 text-left ${on ? 'border-accent ring-2 ring-accent' : 'border-border hover:border-muted-foreground'}`}>
              <Icon size={18} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold">{t(`tpVisibility_${value}`)}</span>
                <span className="block text-xs text-muted-foreground">{t(`tpVisibilityDesc_${value}`)}</span>
              </span>
              {on && <Check size={16} className="shrink-0 text-accent" aria-hidden="true" />}
            </button>
          );
        })}
      </fieldset>
      <div className="flex items-start justify-between gap-3 rounded-2xl border border-border p-3">
        <span className="min-w-0">
          <span className="block text-sm font-bold">{t('tpDiscoverable')}</span>
          <span className="block text-xs text-muted-foreground">
            {profile.visibility === 'private' ? t('tpDiscoverablePrivate') : t('tpDiscoverableDesc')}
          </span>
        </span>
        <div className="flex shrink-0 items-center gap-3">
          <span className="text-xs font-semibold text-muted-foreground">
            {profile.discoverable && profile.visibility !== 'private' ? t('tpOn') : t('tpOff')}
          </span>
          <span data-guide="talent-discoverable" className="inline-flex">
          <Switch
            checked={Boolean(profile.discoverable) && profile.visibility !== 'private'}
            label={t('tpDiscoverable')}
            disabled={profile.visibility === 'private'}
            onChange={(next) => patch({ discoverable: next })}
          />
          </span>
        </div>
      </div>
      {profile.visibility === 'public' && link && (
        <div className="flex flex-col gap-2 rounded-2xl border border-border p-3">
          <p className="text-sm font-semibold">{t('tpPublicLink')}</p>
          <div className="flex gap-2">
            <input className="ui-input" readOnly value={link} aria-label={t('tpPublicLink')} onFocus={(e) => e.currentTarget.select()} />
            <button type="button" className="ui-pill shrink-0" onClick={() => { void navigator.clipboard?.writeText(link).then(() => setCopied(true)); }}>
              {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
              <span className="ui-pill-label">{copied ? t('tpCopied') : t('tpCopy')}</span>
            </button>
          </div>
          <p className="text-xs text-muted-foreground">{t('tpPublicLinkHint')}</p>
        </div>
      )}
      <p className="text-xs text-muted-foreground">{t('tpSnapshotNote')}</p>
      <div className="border-t border-border pt-4">
        <button type="button" className="ui-pill" onClick={onDelete}>
          <Trash2 size={15} aria-hidden="true" /><span className="ui-pill-label">{t('tpDelete')}</span>
        </button>
        <p className="mt-2 text-xs text-muted-foreground">{t('tpDeleteHint')}</p>
      </div>
    </div>
  );
}
