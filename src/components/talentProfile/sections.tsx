import { useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Camera, Check, Eye, EyeOff, ImageOff, Loader2, Pencil, Plus, Trash2, UserRound } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { uploadToR2 } from '../../lib/storage';
import { useImageCropper } from '../useImageCropper';
import {
  ACCENTS, LANGUAGE_LEVELS, LIMITS, PHOTO_SHAPES, REMOTE_OPTIONS, safeImageSrc,
  type Certificate, type Education, type Experience, type ListSection, type Reference, type SectionKey, type TalentProfile,
} from '../../talentProfile/model';
import { period } from '../../talentProfile/format';
import { CvDocument } from '../../talentProfile/CvDocument';
import { CvFrame } from '../../talentProfile/CvFrame';
import { OFFERED_STYLES, REGIONS, styleById, type Region } from '../../talentProfile/styles';
import { useCvLabels } from './useCvLabels';
import { Switch } from '../ui/Switch';
import { isUnsavedDraft, type Issue } from '../../talentProfile/validate';
import './editor.css';
import {
  CountryMulti, CountrySelect, Field, issueFor, MonthYear, SelectInput, TagInput, TextArea, TextInput, TriState, VisibilityChoice,
} from './fields';
import { mediaSrc } from '../../lib/platform';

/**
 * One editor per section of the Professional Profile. The editor page shows one section at a
 * time (never one huge form); each section edits the local profile through `patch`, and the
 * page's autosave decides when to write.
 */

export type Patch = (update: Partial<TalentProfile>) => void;
export interface SectionProps { profile: TalentProfile; patch: Patch; issues: Issue[] }

export const EDITOR_SECTIONS = [
  'personal', 'summary', 'experience', 'education', 'certificates', 'skills', 'languages', 'mobility',
  'characteristics', 'interests', 'references', 'additional', 'design', 'privacy',
] as const;
export type EditorSection = typeof EDITOR_SECTIONS[number];

/** The CV section an editor section feeds, when the member can hide it. */
export const HIDEABLE: Partial<Record<EditorSection, SectionKey>> = {
  summary: 'summary', experience: 'experience', education: 'education', certificates: 'certificates', skills: 'skills',
  languages: 'languages', mobility: 'mobility', characteristics: 'characteristics', interests: 'interests',
  references: 'references', additional: 'additional',
};

const list = <T,>(value: T[] | undefined): T[] => value ?? [];

function move<T>(items: T[], index: number, delta: number): T[] {
  const target = index + delta;
  if (target < 0 || target >= items.length) return items;
  const next = items.slice();
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

function RowControls({ index, count, onMove, onRemove, label }: {
  index: number; count: number; onMove(delta: number): void; onRemove(): void; label: string;
}) {
  const { t } = useLanguage();
  return (
    <div className="flex shrink-0 items-center gap-1">
      <button type="button" className="ui-control !h-8 !w-8" onClick={() => onMove(-1)} disabled={index === 0} aria-label={`${t('tpMoveUp')}: ${label}`}>
        <ArrowUp size={15} aria-hidden="true" />
      </button>
      <button type="button" className="ui-control !h-8 !w-8" onClick={() => onMove(1)} disabled={index === count - 1} aria-label={`${t('tpMoveDown')}: ${label}`}>
        <ArrowDown size={15} aria-hidden="true" />
      </button>
      <button type="button" className="ui-control !h-8 !w-8" onClick={onRemove} aria-label={`${t('tpRemove')}: ${label}`}>
        <Trash2 size={15} aria-hidden="true" />
      </button>
    </div>
  );
}

function AddButton({ onClick, children, disabled }: { onClick(): void; children: ReactNode; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      className="inline-flex h-10 items-center justify-center gap-2 self-start rounded-full bg-[#1d9bf0] px-5 text-sm font-black text-black hover:bg-[#1a8cd8] disabled:opacity-50">
      <Plus size={16} aria-hidden="true" />{children}
    </button>
  );
}

function DraftHint({ section, entry }: { section: ListSection; entry: object }) {
  const { t } = useLanguage();
  if (!isUnsavedDraft(section, entry as Record<string, unknown>)) return null;
  return <p className="text-xs font-semibold text-muted-foreground">{t(`tpDraft_${section}`)}</p>;
}

/**
 * Entries shown as a compact list; one opens for editing at a time. New entries open straight away.
 */
function EntryList<T extends object>({ section, items, onChange, summary, form, addLabel, max }: {
  section: ListSection; items: T[]; onChange(items: T[]): void; summary(item: T): { title: string; detail: string };
  form(item: T, update: (patch: Partial<T>) => void, index: number): ReactNode; addLabel: string; max: number;
}) {
  const { t } = useLanguage();
  const [open, setOpen] = useState<number | null>(null);
  const update = (index: number, patch: Partial<T>) => onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  return (
    <div className="flex flex-col gap-3">
      {items.length > 0 && (
        <ol className="flex flex-col gap-2">
          {items.map((item, index) => {
            const { title, detail } = summary(item);
            const label = title || t('tpUntitled');
            return (
              <li key={index} className="rounded-2xl border border-border bg-surface-2/60">
                <div className="flex items-center gap-2 p-3">
                  <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpen(open === index ? null : index)} aria-expanded={open === index}>
                    <span className="block truncate text-[15px] font-semibold">{label}</span>
                    {detail && <span className="block truncate text-xs text-muted-foreground">{detail}</span>}
                  </button>
                  <button type="button" className="ui-control !h-8 !w-8" onClick={() => setOpen(open === index ? null : index)}
                    aria-label={`${open === index ? t('tpDone') : t('tpEdit')}: ${label}`}>
                    {open === index ? <Check size={15} aria-hidden="true" /> : <Pencil size={15} aria-hidden="true" />}
                  </button>
                  <RowControls index={index} count={items.length} label={label}
                    onMove={(delta) => { onChange(move(items, index, delta)); setOpen(open === index ? index + delta : open); }}
                    onRemove={() => { if (window.confirm(t('tpRemoveConfirm'))) { onChange(items.filter((_, i) => i !== index)); setOpen(null); } }} />
                </div>
                {open === index && (
                  <div className="flex flex-col gap-4 border-t border-border p-3 sm:p-4">
                    {form(item, (patch) => update(index, patch), index)}
                    <DraftHint section={section} entry={item} />
                    <button type="button" className="ui-pill self-end" onClick={() => setOpen(null)}>{t('tpDone')}</button>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
      <AddButton disabled={items.length >= max} onClick={() => { onChange([...items, {} as T]); setOpen(items.length); }}>{addLabel}</AddButton>
      {items.length >= max && <p className="text-xs text-muted-foreground">{t('tpListFull')}</p>}
    </div>
  );
}

// Two columns only when the FORM has room (container query), not the window: beside the live
// preview on a laptop the editor column is narrow.
const grid2 = 'grid grid-cols-1 gap-4 @lg:grid-cols-2';

// ── Personal details ───────────────────────────────────────────────────────────────────────

function PhotoPicker({ profile, patch, himmihAvatar }: SectionProps & { himmihAvatar: string | null }) {
  const { t } = useLanguage();
  const { requestCrop, cropper } = useImageCropper();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setError(t('tpPhotoType'));
      return;
    }
    const cropped = await requestCrop(file, 'avatar');
    if (!cropped) return;
    setBusy(true);
    try {
      const { url } = await uploadToR2('talent-photos', cropped, { filename: cropped.name || 'photo.jpg' });
      patch({ photo_source: 'upload', photo_url: url });
    } catch {
      setError(t('tpPhotoFailed'));
    } finally {
      setBusy(false);
    }
  }

  const choice = profile.photo_source ?? 'none';
  const option = (value: 'himmih' | 'upload' | 'none', icon: ReactNode, text: string, onClick: () => void, disabled = false) => (
    <button type="button" disabled={disabled} aria-pressed={choice === value} onClick={onClick} className="tp-choice">
      {icon}{text}
    </button>
  );
  const shown = choice === 'himmih' ? safeImageSrc(himmihAvatar) : choice === 'upload' ? safeImageSrc(profile.photo_url) : undefined;
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1.5 text-[13px] font-semibold text-muted-foreground">{t('tpPhoto')}</legend>
      <div className="flex items-center gap-3">
        <span className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-full bg-[rgba(127,127,127,0.12)] text-muted-foreground">
          {shown ? <img src={mediaSrc(shown)} alt={t('tpCvPhotoAlt')} className="h-full w-full object-cover" decoding="async" referrerPolicy="no-referrer" />
            : <ImageOff size={20} aria-hidden="true" />}
        </span>
        <p className="text-xs text-muted-foreground">{shown ? t('tpPhotoOnCv') : t('tpPhotoNotOnCv')}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {option('himmih', <UserRound size={15} aria-hidden="true" />, t('tpPhotoHimmih'), () => patch({ photo_source: 'himmih' }), !himmihAvatar)}
        {option('upload', busy ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Camera size={15} aria-hidden="true" />,
          profile.photo_url ? t('tpPhotoChange') : t('tpPhotoUpload'), () => {
            if (profile.photo_url && choice !== 'upload') patch({ photo_source: 'upload' });
            else input.current?.click();
          }, busy)}
        {option('none', <ImageOff size={15} aria-hidden="true" />, t('tpPhotoNone'), () => patch({ photo_source: 'none' }))}
      </div>
      {choice === 'upload' && profile.photo_url && (
        <button type="button" className="self-start text-xs font-semibold text-[#1d9bf0] hover:underline" onClick={() => input.current?.click()}>{t('tpPhotoReplace')}</button>
      )}
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-hidden="true"
        onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
      <p className="text-xs text-muted-foreground">{t('tpPhotoHint')}</p>
      {error && <p role="alert" className="text-xs font-semibold text-error">{error}</p>}
      {cropper}
    </fieldset>
  );
}

export function PersonalSection(props: SectionProps & { himmihAvatar: string | null; accountEmail: string | null }) {
  const { profile, patch, issues, accountEmail } = props;
  const { t } = useLanguage();
  const contact = (field: 'phone' | 'professional_email' | 'address', visibility: 'phone_visibility' | 'email_visibility' | 'address_visibility',
    label: string, max: number, type: 'tel' | 'email' | 'text', extra?: ReactNode) => (
    <div className="flex flex-col gap-2">
      <TextInput label={label} value={profile[field]} max={max} type={type} issue={issueFor(issues, field)}
        inputMode={type === 'tel' ? 'tel' : type === 'email' ? 'email' : undefined}
        onChange={(value) => patch({ [field]: value } as Partial<TalentProfile>)} />
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span>{t('tpWhoSees')}</span>
        <VisibilityChoice label={`${t('tpWhoSees')} ${label}`} value={profile[visibility]} onChange={(value) => patch({ [visibility]: value } as Partial<TalentProfile>)} />
        {extra}
      </div>
    </div>
  );
  return (
    <div className="flex flex-col gap-5">
      <div className={grid2}>
        <TextInput label={t('tpFullName')} value={profile.full_name} max={LIMITS.full_name} issue={issueFor(issues, 'full_name')} autoComplete="name"
          onChange={(full_name) => patch({ full_name })} />
        <TextInput label={t('tpHeadline')} value={profile.headline} max={LIMITS.headline} placeholder={t('tpHeadlinePlaceholder')}
          issue={issueFor(issues, 'headline')} onChange={(headline) => patch({ headline })} />
      </div>
      <PhotoPicker {...props} />
      <div className={grid2}>
        <TextInput label={t('tpCity')} value={profile.city} max={LIMITS.city} onChange={(city) => patch({ city })} />
        <CountrySelect label={t('tpCountry')} value={profile.country_code} onChange={(country_code) => patch({ country_code })} />
      </div>
      <div className="rounded-2xl border border-border p-3 sm:p-4">
        <p className="mb-3 text-sm font-semibold">{t('tpContactTitle')}</p>
        <p className="mb-4 text-xs text-muted-foreground">{t('tpContactHint')}</p>
        <div className="flex flex-col gap-4">
          {contact('phone', 'phone_visibility', t('tpPhone'), LIMITS.phone, 'tel')}
          {contact('professional_email', 'email_visibility', t('tpEmail'), LIMITS.email, 'email',
            accountEmail && !profile.professional_email ? (
              <button type="button" className="font-semibold text-[#1d9bf0] hover:underline" onClick={() => patch({ professional_email: accountEmail })}>
                {t('tpUseAccountEmail')}
              </button>
            ) : null)}
          {contact('address', 'address_visibility', t('tpAddress'), LIMITS.address, 'text')}
        </div>
      </div>
      <div className={grid2}>
        <TextInput label={t('tpLinkedin')} value={profile.linkedin_url} max={LIMITS.url} type="url" inputMode="url" placeholder="https://www.linkedin.com/in/…"
          issue={issueFor(issues, 'linkedin_url')} onChange={(linkedin_url) => patch({ linkedin_url })} />
        <TextInput label={t('tpPortfolio')} value={profile.portfolio_url} max={LIMITS.url} type="url" inputMode="url" placeholder="https://…"
          issue={issueFor(issues, 'portfolio_url')} onChange={(portfolio_url) => patch({ portfolio_url })} />
      </div>
    </div>
  );
}

export function SummarySection({ profile, patch, issues }: SectionProps) {
  const { t } = useLanguage();
  return (
    <TextArea label={t('tpSummary')} value={profile.summary} max={LIMITS.summary} rows={8} placeholder={t('tpSummaryPlaceholder')}
      issue={issueFor(issues, 'summary')} onChange={(summary) => patch({ summary })} />
  );
}

// ── Experience, education, certificates, references ─────────────────────────────────────────

function DatesFields({ entry, update, issues, prefix, currentLabel }: {
  entry: { start_month?: number | null; start_year?: number | null; end_month?: number | null; end_year?: number | null; is_current?: boolean };
  update(patch: Record<string, unknown>): void; issues: Issue[]; prefix: string; currentLabel: string;
}) {
  const { t } = useLanguage();
  return (
    <>
      <div className={grid2}>
        <MonthYear label={t('tpStart')} month={entry.start_month} year={entry.start_year} issue={issueFor(issues, `${prefix}.start_year`)}
          onChange={({ month, year }) => update({ start_month: month, start_year: year })} />
        <MonthYear label={t('tpEnd')} month={entry.end_month} year={entry.end_year} issue={issueFor(issues, `${prefix}.end_year`)}
          disabled={entry.is_current} onChange={({ month, year }) => update({ end_month: month, end_year: year })} />
      </div>
      <label className="flex items-center gap-2 text-sm font-semibold">
        <input type="checkbox" className="h-4 w-4 accent-[#1d9bf0]" checked={Boolean(entry.is_current)}
          onChange={(e) => update({ is_current: e.target.checked, ...(e.target.checked ? { end_month: null, end_year: null } : {}) })} />
        {currentLabel}
      </label>
    </>
  );
}

export function ExperienceSection({ profile, patch, issues }: SectionProps) {
  const { t, language } = useLanguage();
  return (
    <EntryList<Experience> section="experiences" items={list(profile.experiences)} max={LIMITS.experiences} addLabel={t('tpAddExperience')}
      onChange={(experiences) => patch({ experiences })}
      summary={(e) => ({ title: [e.job_title, e.company].filter(Boolean).join(' · '), detail: period(language, t('tpCvPresent'), e) })}
      form={(e, update, i) => (
        <>
          <div className={grid2}>
            <TextInput label={t('tpJobTitle')} value={e.job_title} max={120} issue={issueFor(issues, `experiences.${i}.job_title`)} onChange={(job_title) => update({ job_title })} />
            <TextInput label={t('tpCompany')} value={e.company} max={120} issue={issueFor(issues, `experiences.${i}.company`)} onChange={(company) => update({ company })} />
            <TextInput label={t('tpCity')} value={e.city} max={120} onChange={(city) => update({ city })} />
            <CountrySelect label={t('tpCountry')} value={e.country_code} onChange={(country_code) => update({ country_code })} />
          </div>
          <DatesFields entry={e} update={update} issues={issues} prefix={`experiences.${i}`} currentLabel={t('tpCurrentJob')} />
          <TextArea label={t('tpDescription')} value={e.description} max={2000} issue={issueFor(issues, `experiences.${i}.description`)} onChange={(description) => update({ description })} />
          <TextArea label={t('tpAchievements')} value={e.achievements} max={2000} rows={3} hint={t('tpAchievementsHint')}
            issue={issueFor(issues, `experiences.${i}.achievements`)} onChange={(achievements) => update({ achievements })} />
        </>
      )} />
  );
}

export function EducationSection({ profile, patch, issues }: SectionProps) {
  const { t, language } = useLanguage();
  return (
    <EntryList<Education> section="education" items={list(profile.education)} max={LIMITS.education} addLabel={t('tpAddEducation')}
      onChange={(education) => patch({ education })}
      summary={(e) => ({ title: [e.qualification, e.institution].filter(Boolean).join(' · '), detail: period(language, t('tpCvPresent'), e) })}
      form={(e, update, i) => (
        <>
          <div className={grid2}>
            <TextInput label={t('tpQualification')} value={e.qualification} max={150} onChange={(qualification) => update({ qualification })} />
            <TextInput label={t('tpFieldOfStudy')} value={e.field_of_study} max={150} onChange={(field_of_study) => update({ field_of_study })} />
            <TextInput label={t('tpInstitution')} value={e.institution} max={150} onChange={(institution) => update({ institution })} />
            <TextInput label={t('tpCity')} value={e.city} max={120} onChange={(city) => update({ city })} />
            <CountrySelect label={t('tpCountry')} value={e.country_code} onChange={(country_code) => update({ country_code })} />
          </div>
          <DatesFields entry={e} update={update} issues={issues} prefix={`education.${i}`} currentLabel={t('tpCurrentStudy')} />
          <TextArea label={t('tpDescription')} value={e.description} max={1500} rows={3} issue={issueFor(issues, `education.${i}.description`)} onChange={(description) => update({ description })} />
        </>
      )} />
  );
}

export function CertificatesSection({ profile, patch, issues }: SectionProps) {
  const { t } = useLanguage();
  return (
    <EntryList<Certificate> section="certificates" items={list(profile.certificates)} max={LIMITS.certificates} addLabel={t('tpAddCertificate')}
      onChange={(certificates) => patch({ certificates })}
      summary={(c) => ({ title: c.name ?? '', detail: [c.issuer, c.issue_year].filter(Boolean).join(' · ') })}
      form={(c, update, i) => (
        <>
          <div className={grid2}>
            <TextInput label={t('tpCertificateName')} value={c.name} max={150} onChange={(name) => update({ name })} />
            <TextInput label={t('tpIssuer')} value={c.issuer} max={150} onChange={(issuer) => update({ issuer })} />
            <MonthYear label={t('tpIssued')} month={c.issue_month} year={c.issue_year} issue={issueFor(issues, `certificates.${i}.issue_year`)}
              onChange={({ month, year }) => update({ issue_month: month, issue_year: year })} />
            <MonthYear label={t('tpExpires')} month={c.expires_month} year={c.expires_year} issue={issueFor(issues, `certificates.${i}.expires_year`)}
              onChange={({ month, year }) => update({ expires_month: month, expires_year: year })} />
            <TextInput label={t('tpCredentialId')} value={c.credential_id} max={100} onChange={(credential_id) => update({ credential_id })} />
            <TextInput label={t('tpCredentialUrl')} value={c.credential_url} max={500} type="url" inputMode="url" placeholder="https://…"
              issue={issueFor(issues, `certificates.${i}.credential_url`)} onChange={(credential_url) => update({ credential_url })} />
          </div>
          <TextArea label={t('tpDescription')} value={c.description} max={1000} rows={3} onChange={(description) => update({ description })} />
        </>
      )} />
  );
}

export function ReferencesSection({ profile, patch, issues }: SectionProps) {
  const { t } = useLanguage();
  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted-foreground">{t('tpReferencesHint')}</p>
      <label className="flex items-center gap-2 text-sm font-semibold">
        <input type="checkbox" className="h-4 w-4 accent-[#1d9bf0]" checked={Boolean(profile.references_on_request)}
          onChange={(e) => patch({ references_on_request: e.target.checked })} />
        {t('tpReferencesOnRequest')}
      </label>
      <EntryList<Reference> section="references" items={list(profile.references)} max={LIMITS.references} addLabel={t('tpAddReference')}
        onChange={(references) => patch({ references })}
        summary={(r) => ({ title: r.name ?? '', detail: [r.position, r.company].filter(Boolean).join(' · ') })}
        form={(r, update, i) => (
          <>
            <div className={grid2}>
              <TextInput label={t('tpRefName')} value={r.name} max={120} onChange={(name) => update({ name })} />
              <TextInput label={t('tpRefPosition')} value={r.position} max={120} onChange={(position) => update({ position })} />
              <TextInput label={t('tpCompany')} value={r.company} max={120} onChange={(company) => update({ company })} />
              <TextInput label={t('tpPhone')} value={r.phone} max={30} type="tel" inputMode="tel" issue={issueFor(issues, `references.${i}.phone`)} onChange={(phone) => update({ phone })} />
              <TextInput label={t('tpEmail')} value={r.email} max={254} type="email" inputMode="email" issue={issueFor(issues, `references.${i}.email`)} onChange={(email) => update({ email })} />
            </div>
            <TextArea label={t('tpRefNote')} value={r.note} max={300} rows={2} onChange={(note) => update({ note })} />
          </>
        )} />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold">{t('tpReferencesWhoSees')}</span>
        <VisibilityChoice label={t('tpReferencesWhoSees')} allowPublic={false} value={profile.references_visibility}
          onChange={(value) => patch({ references_visibility: value === 'public' ? 'recruiters' : value })} />
      </div>
      <p className="text-xs text-muted-foreground">{t('tpReferencesConsent')}</p>
    </div>
  );
}

// ── Skills, languages, tags ──────────────────────────────────────────────────────────────────

export function SkillsSection({ profile, patch }: SectionProps) {
  const { t } = useLanguage();
  const skills = list(profile.skills);
  const [draft, setDraft] = useState('');
  const add = () => {
    const name = draft.trim().slice(0, LIMITS.skillName);
    if (!name || skills.length >= LIMITS.skills || skills.some((s) => s.name?.toLowerCase() === name.toLowerCase())) return;
    patch({ skills: [...skills, { name, level: null }] });
    setDraft('');
  };
  return (
    <div className="flex flex-col gap-4">
      {skills.length > 0 && (
        <ol className="flex flex-col gap-2">
          {skills.map((skill, index) => (
            <li key={index} className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-surface-2/60 p-2 @md:flex-nowrap">
              <input className="ui-input min-w-0 flex-1" value={skill.name ?? ''} maxLength={LIMITS.skillName} aria-label={t('tpSkillName')}
                onChange={(e) => patch({ skills: skills.map((s, i) => (i === index ? { ...s, name: e.target.value } : s)) })} />
              <select className="ui-input !w-40" value={skill.level ?? ''} aria-label={t('tpSkillLevel')}
                onChange={(e) => patch({ skills: skills.map((s, i) => (i === index ? { ...s, level: e.target.value ? Number(e.target.value) : null } : s)) })}>
                <option value="">{t('tpNoLevel')}</option>
                {[1, 2, 3, 4, 5].map((level) => <option key={level} value={level}>{t(`tpSkill${level}`)}</option>)}
              </select>
              <RowControls index={index} count={skills.length} label={skill.name || t('tpUntitled')}
                onMove={(delta) => patch({ skills: move(skills, index, delta) })}
                onRemove={() => patch({ skills: skills.filter((_, i) => i !== index) })} />
            </li>
          ))}
        </ol>
      )}
      {skills.length < LIMITS.skills ? (
        <Field label={t('tpAddSkill')} hint={`${skills.length}/${LIMITS.skills}`}>
          {(id, describedBy) => (
            <div className="flex gap-2">
              <input id={id} className="ui-input" value={draft} maxLength={LIMITS.skillName} placeholder={t('tpSkillPlaceholder')} aria-describedby={describedBy}
                onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
              <AddButton onClick={add} disabled={!draft.trim()}>{t('tpAdd')}</AddButton>
            </div>
          )}
        </Field>
      ) : <p className="text-xs text-muted-foreground">{t('tpListFull')}</p>}
    </div>
  );
}

export function LanguagesSection({ profile, patch }: SectionProps) {
  const { t } = useLanguage();
  const languages = list(profile.languages);
  return (
    <div className="flex flex-col gap-4">
      {languages.length > 0 && (
        <ol className="flex flex-col gap-2">
          {languages.map((entry, index) => (
            <li key={index} className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-surface-2/60 p-2 @md:flex-nowrap">
              <input className="ui-input min-w-0 flex-1" value={entry.language ?? ''} maxLength={60} aria-label={t('tpLanguage')} placeholder={t('tpLanguage')}
                onChange={(e) => patch({ languages: languages.map((l, i) => (i === index ? { ...l, language: e.target.value } : l)) })} />
              <select className="ui-input !w-40" value={entry.level ?? ''} aria-label={t('tpLanguageLevel')}
                onChange={(e) => patch({ languages: languages.map((l, i) => (i === index ? { ...l, level: (e.target.value || null) as typeof l.level } : l)) })}>
                <option value="">{t('tpNoLevel')}</option>
                {LANGUAGE_LEVELS.map((level) => <option key={level} value={level}>{level === 'NATIVE' ? t('tpLangNative') : `${level} · ${t(`tpLang${level}`)}`}</option>)}
              </select>
              <RowControls index={index} count={languages.length} label={entry.language || t('tpUntitled')}
                onMove={(delta) => patch({ languages: move(languages, index, delta) })}
                onRemove={() => patch({ languages: languages.filter((_, i) => i !== index) })} />
            </li>
          ))}
        </ol>
      )}
      <AddButton disabled={languages.length >= LIMITS.languages} onClick={() => patch({ languages: [...languages, { language: '', level: null }] })}>{t('tpAddLanguage')}</AddButton>
      <p className="text-xs text-muted-foreground">{t('tpLanguageLevelsHint')}</p>
    </div>
  );
}

const CHARACTERISTIC_SUGGESTIONS = ['tpTraitTeamwork', 'tpTraitReliable', 'tpTraitAdaptable', 'tpTraitCommunication', 'tpTraitOrganised', 'tpTraitProblemSolving'];

export function TagsSection({ profile, patch, kind }: SectionProps & { kind: 'characteristics' | 'interests' }) {
  const { t } = useLanguage();
  const values = list(profile[kind]).map((tag) => tag.label ?? '').filter(Boolean);
  return (
    <TagInput label={kind === 'characteristics' ? t('tpCharacteristicsLabel') : t('tpInterestsLabel')} values={values} max={LIMITS.tags} maxLength={LIMITS.tagLabel}
      suggestions={kind === 'characteristics' ? CHARACTERISTIC_SUGGESTIONS.map((key) => t(key)) : []}
      placeholder={kind === 'characteristics' ? t('tpCharacteristicsPlaceholder') : t('tpInterestsPlaceholder')}
      onChange={(next) => patch({ [kind]: next.map((label) => ({ label })) } as Partial<TalentProfile>)} />
  );
}

// ── Mobility, additional ───────────────────────────────────────────────────────────────────

export function MobilitySection({ profile, patch }: SectionProps) {
  const { t } = useLanguage();
  return (
    <div className="flex flex-col gap-5">
      <CountryMulti label={t('tpTargetCountries')} values={profile.target_country_codes} max={LIMITS.countries}
        onChange={(target_country_codes) => patch({ target_country_codes })} />
      <TriState label={t('tpOpenToRelocation')} value={profile.open_to_relocation} yes={t('tpYes')} no={t('tpNo')}
        onChange={(open_to_relocation) => patch({ open_to_relocation })} />
      <SelectInput label={t('tpRemoteLabel')} value={profile.remote_availability ?? null} options={REMOTE_OPTIONS} empty={t('tpNotSaid')}
        renderLabel={(option) => t(`tpRemote${option.charAt(0).toUpperCase()}${option.slice(1)}`)}
        onChange={(remote_availability) => patch({ remote_availability })} />
      <TriState label={t('tpNeedsVisa')} value={profile.needs_visa_sponsorship} yes={t('tpYes')} no={t('tpNo')}
        onChange={(needs_visa_sponsorship) => patch({ needs_visa_sponsorship })} />
      <CountryMulti label={t('tpWorkAuthorization')} values={profile.work_authorization_country_codes} max={LIMITS.countries} hint={t('tpWorkAuthorizationHint')}
        onChange={(work_authorization_country_codes) => patch({ work_authorization_country_codes })} />
    </div>
  );
}

export function AdditionalSection({ profile, patch, issues }: SectionProps) {
  const { t } = useLanguage();
  return (
    <div className={grid2}>
      <TextInput label={t('tpAvailableFrom')} type="date" value={profile.availability_date ?? ''} max={10}
        onChange={(value) => patch({ availability_date: value || null })} />
      <TextInput label={t('tpDrivingLicense')} value={profile.driving_license} max={LIMITS.driving_license} placeholder={t('tpDrivingLicensePlaceholder')}
        issue={issueFor(issues, 'driving_license')} onChange={(driving_license) => patch({ driving_license })} />
    </div>
  );
}

// ── Design ─────────────────────────────────────────────────────────────────────────────────

const ACCENT_SWATCH: Record<string, string> = {
  blue: '#0a6aad', graphite: '#3f4a55', navy: '#1f3a5f', teal: '#0f6466', indigo: '#33489a', forest: '#1f6b4a', earth: '#7a5332',
};

/**
 * The member's own CV, cut down to what fits the top of a thumbnail — so every style is shown
 * with their name, photo and first entries, and drawing a whole region stays cheap.
 */
function thumbnailProfile(profile: TalentProfile): TalentProfile {
  return {
    ...profile,
    summary: profile.summary ? profile.summary.slice(0, 240) : profile.summary,
    experiences: list(profile.experiences).slice(0, 2),
    education: list(profile.education).slice(0, 1),
    certificates: [], references: [], characteristics: [], interests: [],
    skills: list(profile.skills).slice(0, 6),
    languages: list(profile.languages).slice(0, 3),
  };
}

export function DesignSection({ profile, patch, preview }: SectionProps & { preview: TalentProfile }) {
  const { t } = useLanguage();
  const { labels, locale } = useCvLabels();
  const current = styleById(profile.template_id);
  const [region, setRegion] = useState<Region>(current.region);
  const sample = useMemo(() => thumbnailProfile(preview), [preview]);
  const hidden = new Set(profile.hidden_sections ?? []);
  return (
    <div className="flex flex-col gap-6">
      <fieldset>
        <legend className="mb-1 text-[13px] font-semibold text-muted-foreground">{t('tpTemplate')}</legend>
        <p className="mb-3 text-xs text-muted-foreground">{t('tpTemplateHint').replace('{n}', String(OFFERED_STYLES.length))}</p>
        <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label={t('tpRegion')}>
          {REGIONS.map((id) => (
            <button key={id} type="button" aria-pressed={region === id} onClick={() => setRegion(id)} className="tp-choice tp-choice--sm">
              {t(`tpRegion_${id}`)}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          {OFFERED_STYLES.filter((style) => style.region === region).map((style) => {
            const selected = current.id === style.id;
            // The thumbnail is a real (inert) CV, so it sits beside the button rather than inside
            // it; the button's hit area covers the whole card.
            return (
              <div key={style.id} className={`tp-style-card ${selected ? 'border-[#1d9bf0] ring-2 ring-[#1d9bf0]' : 'border-border hover:border-muted-foreground'}`}>
                <div className="tp-style-thumb" aria-hidden="true" inert>
                  <CvFrame><CvDocument profile={{ ...sample, template_id: style.id, accent: selected ? profile.accent : style.accent }} labels={labels} locale={locale} /></CvFrame>
                </div>
                <button type="button" aria-pressed={selected} onClick={() => patch({ template_id: style.id, accent: style.accent })} className="tp-style-pick">
                  <span className="block text-sm font-bold">{t(`tpTemplate_${style.id}`)}</span>
                  <span className="block text-xs text-muted-foreground">{t(`tpTemplateDesc_${style.id}`)}</span>
                </button>
              </div>
            );
          })}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-[13px] font-semibold text-muted-foreground">{t('tpAccent')}</legend>
        <div className="flex flex-wrap gap-2">
          {ACCENTS.map((accent) => (
            <button key={accent} type="button" aria-pressed={profile.accent === accent} onClick={() => patch({ accent })} className="tp-choice">
              <span className="h-4 w-4 rounded-full border border-white/40" style={{ background: ACCENT_SWATCH[accent] }} aria-hidden="true" />
              {t(`tpAccent_${accent}`)}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-[13px] font-semibold text-muted-foreground">{t('tpPhotoShape')}</legend>
        <div className="flex flex-wrap gap-2">
          {PHOTO_SHAPES.map((shape) => (
            <button key={shape} type="button" aria-pressed={profile.photo_shape === shape} onClick={() => patch({ photo_shape: shape })} className="tp-choice">
              {t(`tpShape_${shape}`)}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-1 text-[13px] font-semibold text-muted-foreground">{t('tpShownSections')}</legend>
        <p className="mb-3 text-xs text-muted-foreground">{t('tpShownSectionsHint')}</p>
        <ul className="flex flex-col divide-y divide-border rounded-2xl border border-border">
          {(Object.entries(HIDEABLE) as Array<[EditorSection, SectionKey]>).map(([editor, key]) => {
            const shown = !hidden.has(key);
            return (
              <li key={key} className="flex items-center justify-between gap-3 px-3 py-2.5">
                <span className="text-sm font-semibold">{t(`tpSection_${editor}`)}</span>
                <div className="flex items-center gap-3">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                    {shown ? <Eye size={14} aria-hidden="true" /> : <EyeOff size={14} aria-hidden="true" />}
                    {shown ? t('tpShown') : t('tpHidden')}
                  </span>
                  <Switch
                    checked={shown}
                    label={`${t('tpShowOnCv')}: ${t(`tpSection_${editor}`)}`}
                    onChange={(next) => patch({ hidden_sections: next ? [...hidden].filter((k) => k !== key) : [...hidden, key] })}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      </fieldset>
    </div>
  );
}

