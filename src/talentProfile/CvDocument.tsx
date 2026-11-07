import { memo, useState, type ReactNode } from 'react';
import { Briefcase, Car, GraduationCap, Globe2, Link2, Mail, MapPin, Phone, Award } from 'lucide-react';
import { safeExternalHref, safeHttpsHref } from '../lib/safeUrl';
import type { CvLabels } from './labels';
import { countryName, fullDate, linkText, period, place } from './format';
import {
  safeImageSrc, visibleContent, type Certificate, type Education, type Experience, type Language, type Reference,
  type Skill, type Tag, type TalentProfile,
} from './model';
import { styleById } from './styles';
import './cv.css';
import './cv-styles.css';
import { mediaSrc } from '../lib/platform';

/**
 * A Professional Profile drawn as a CV. Four original HIMMIH templates read the SAME structured
 * data; switching template never changes or loses content.
 *
 * Every value is user-generated and is rendered as React text (escaped) — there is no HTML path,
 * no user CSS and no user-controlled attribute except links, which pass safeHttpsHref, and the
 * photo, which passes safeImageSrc. Empty fields and empty sections render nothing.
 */

interface Props {
  profile: TalentProfile;
  labels: CvLabels;
  locale: string;
}

type Content = ReturnType<typeof visibleContent>;

function Section({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={`tp-section ${className}`}>
      <h2 className="tp-section-title">{title}</h2>
      {children}
    </section>
  );
}

function Paragraphs({ text }: { text: string | null | undefined }) {
  if (!text?.trim()) return null;
  return <p className="tp-text">{text.trim()}</p>;
}

function ExternalLink({ url }: { url: string | null | undefined }) {
  const href = safeHttpsHref(url ?? '');
  if (!href) return null;
  // https only (safeHttpsHref above), then the gate's approved external-link helper at the sink.
  return <a href={safeExternalHref(href)} target="_blank" rel="noopener noreferrer nofollow" className="tp-link">{linkText(href)}</a>;
}

const ExperienceItem = memo(function ExperienceItem({ e, locale, labels }: { e: Experience; locale: string; labels: CvLabels }) {
  const when = period(locale, labels.present, e);
  const where = [e.company?.trim(), place(locale, e.city, e.country_code)].filter(Boolean).join(' · ');
  return (
    <li className="tp-entry">
      <div className="tp-entry-head">
        <h3 className="tp-entry-title">{e.job_title?.trim() || e.company?.trim()}</h3>
        {when && <span className="tp-entry-when">{when}</span>}
      </div>
      {where && e.job_title?.trim() && <p className="tp-entry-sub">{where}</p>}
      <Paragraphs text={e.description} />
      <Paragraphs text={e.achievements} />
    </li>
  );
});

const EducationItem = memo(function EducationItem({ e, locale, labels }: { e: Education; locale: string; labels: CvLabels }) {
  const when = period(locale, labels.present, e);
  const title = [e.qualification?.trim(), e.field_of_study?.trim()].filter(Boolean).join(' — ') || e.institution?.trim();
  const where = [e.qualification?.trim() ? e.institution?.trim() : '', place(locale, e.city, e.country_code)].filter(Boolean).join(' · ');
  return (
    <li className="tp-entry">
      <div className="tp-entry-head">
        <h3 className="tp-entry-title">{title}</h3>
        {when && <span className="tp-entry-when">{when}</span>}
      </div>
      {where && <p className="tp-entry-sub">{where}</p>}
      <Paragraphs text={e.description} />
    </li>
  );
});

function CertificateItem({ c, locale, labels }: { c: Certificate; locale: string; labels: CvLabels }) {
  const issued = [c.issuer?.trim(), period(locale, '', { start_month: c.issue_month, start_year: c.issue_year })].filter(Boolean).join(' · ');
  const expires = period(locale, '', { start_month: c.expires_month, start_year: c.expires_year });
  return (
    <li className="tp-entry tp-entry--compact">
      <h3 className="tp-entry-title">{c.name?.trim()}</h3>
      {(issued || expires) && <p className="tp-entry-sub">{issued}{expires ? `${issued ? ' · ' : ''}${labels.expires} ${expires}` : ''}</p>}
      {c.credential_id?.trim() && <p className="tp-entry-sub">{labels.credential}: {c.credential_id.trim()}</p>}
      <ExternalLink url={c.credential_url} />
      <Paragraphs text={c.description} />
    </li>
  );
}

/** Skill levels drawn as five dots (classic/modern/executive) or as words (minimal). */
function SkillList({ skills, labels, style }: { skills: Skill[]; labels: CvLabels; style: 'dots' | 'bars' | 'text' }) {
  return (
    <ul className="tp-levels">
      {skills.map((s, i) => {
        const level = s.level && s.level >= 1 && s.level <= 5 ? (s.level as 1 | 2 | 3 | 4 | 5) : null;
        return (
          <li key={i} className="tp-level-row">
            <span className="tp-level-name">{s.name?.trim()}</span>
            {level && style === 'text' && <span className="tp-level-text">{labels.skillLevels[level]}</span>}
            {level && style === 'dots' && (
              <span className="tp-dots" role="img" aria-label={labels.skillLevels[level]}>
                {[1, 2, 3, 4, 5].map((d) => <span key={d} className={d <= level ? 'tp-dot tp-dot--on' : 'tp-dot'} />)}
              </span>
            )}
            {level && style === 'bars' && (
              <span className="tp-bar" role="img" aria-label={labels.skillLevels[level]}><span style={{ width: `${level * 20}%` }} /></span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const LANGUAGE_RANK: Record<string, number> = { A1: 1, A2: 2, B1: 3, B2: 4, C1: 5, C2: 6, NATIVE: 7 };

function LanguageList({ languages, labels, style }: { languages: Language[]; labels: CvLabels; style: 'bars' | 'text' }) {
  return (
    <ul className="tp-levels">
      {languages.map((l, i) => (
        <li key={i} className="tp-level-row">
          <span className="tp-level-name">{l.language?.trim()}</span>
          {l.level && style === 'text' && <span className="tp-level-text">{labels.languageLevels[l.level]}</span>}
          {l.level && style === 'bars' && (
            <span className="tp-level-stack">
              <span className="tp-bar" role="img" aria-label={labels.languageLevels[l.level]}>
                <span style={{ width: `${Math.round((LANGUAGE_RANK[l.level] / 7) * 100)}%` }} />
              </span>
              <span className="tp-level-caption">{labels.languageLevels[l.level]}</span>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function TagList({ tags }: { tags: Tag[] }) {
  return <ul className="tp-tags">{tags.map((t, i) => <li key={i} className="tp-tag">{t.label?.trim()}</li>)}</ul>;
}

function ReferenceList({ references }: { references: Reference[] }) {
  return (
    <ul className="tp-refs">
      {references.map((r, i) => (
        <li key={i} className="tp-entry tp-entry--compact">
          <h3 className="tp-entry-title">{r.name?.trim()}</h3>
          {(r.position?.trim() || r.company?.trim()) && <p className="tp-entry-sub">{[r.position?.trim(), r.company?.trim()].filter(Boolean).join(' · ')}</p>}
          {[r.phone?.trim(), r.email?.trim()].filter(Boolean).map((v) => <p key={v} className="tp-entry-sub">{v}</p>)}
          {r.note?.trim() && <p className="tp-text">{r.note.trim()}</p>}
        </li>
      ))}
    </ul>
  );
}

function hasContact(profile: TalentProfile): boolean {
  return Boolean(profile.phone?.trim() || profile.professional_email?.trim() || profile.address?.trim() || profile.city?.trim()
    || profile.country_code || safeHttpsHref(profile.linkedin_url ?? '') || safeHttpsHref(profile.portfolio_url ?? ''));
}

function ContactList({ profile, locale, icons }: { profile: TalentProfile; locale: string; icons: boolean }) {
  const rows: Array<{ key: string; icon: typeof Phone; node: ReactNode }> = [];
  if (profile.phone?.trim()) rows.push({ key: 'phone', icon: Phone, node: profile.phone.trim() });
  if (profile.professional_email?.trim()) rows.push({ key: 'email', icon: Mail, node: profile.professional_email.trim() });
  const location = [profile.address?.trim(), place(locale, profile.city, profile.country_code)].filter(Boolean).join(', ');
  if (location) rows.push({ key: 'place', icon: MapPin, node: location });
  if (safeHttpsHref(profile.linkedin_url ?? '')) rows.push({ key: 'professionalProfile', icon: Link2, node: <ExternalLink url={profile.linkedin_url} /> });
  if (safeHttpsHref(profile.portfolio_url ?? '')) rows.push({ key: 'web', icon: Globe2, node: <ExternalLink url={profile.portfolio_url} /> });
  if (!rows.length) return null;
  return (
    <ul className="tp-contact">
      {rows.map(({ key, icon: Icon, node }) => (
        <li key={key} className="tp-contact-row">{icons && <Icon className="tp-icon" aria-hidden="true" />}<span>{node}</span></li>
      ))}
    </ul>
  );
}

function MobilityList({ profile, labels, locale }: { profile: TalentProfile; labels: CvLabels; locale: string }) {
  const rows: string[] = [];
  if (profile.target_country_codes?.length) rows.push(`${labels.targetCountries}: ${profile.target_country_codes.map((c) => countryName(locale, c)).join(', ')}`);
  if (profile.open_to_relocation != null) rows.push(profile.open_to_relocation ? labels.openToRelocation : labels.notOpenToRelocation);
  if (profile.remote_availability) rows.push(labels.remote[profile.remote_availability]);
  if (profile.needs_visa_sponsorship != null) rows.push(profile.needs_visa_sponsorship ? labels.needsVisa : labels.noVisaNeeded);
  if (profile.work_authorization_country_codes?.length) rows.push(`${labels.workAuthorization}: ${profile.work_authorization_country_codes.map((c) => countryName(locale, c)).join(', ')}`);
  return <ul className="tp-plain">{rows.map((r) => <li key={r}>{r}</li>)}</ul>;
}

function AdditionalList({ profile, labels, locale }: { profile: TalentProfile; labels: CvLabels; locale: string }) {
  return (
    <ul className="tp-plain">
      {profile.availability_date && <li>{labels.availableFrom} {fullDate(locale, profile.availability_date)}</li>}
      {profile.driving_license?.trim() && <li><Car className="tp-icon tp-icon--inline" aria-hidden="true" />{labels.drivingLicense}: {profile.driving_license.trim()}</li>}
    </ul>
  );
}

/**
 * The member's photo. A photo that no longer loads (e.g. a HIMMIH avatar replaced after the
 * application was sent) is left out rather than drawn as a broken image. Loaded eagerly: the
 * printed copy sits in a hidden container, where a lazy image would never load.
 */
function Photo({ profile, labels }: { profile: TalentProfile; labels: CvLabels }) {
  const src = safeImageSrc(profile.photo);
  const [failed, setFailed] = useState<string | null>(null);
  if (!src || profile.photo_source === 'none' || failed === src) return null;
  return (
    <img src={mediaSrc(src)} alt={labels.photoAlt} className={`tp-photo tp-photo--${profile.photo_shape ?? 'circle'}`}
      decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(src)} />
  );
}

function Name({ profile }: { profile: TalentProfile }) {
  return (
    <>
      {profile.full_name?.trim() && <h1 className="tp-name">{profile.full_name.trim()}</h1>}
      {profile.headline?.trim() && <p className="tp-headline">{profile.headline.trim()}</p>}
    </>
  );
}

/** The main column: summary, experience, education, certificates, references. */
function MainSections({ profile, labels, locale, c, timeline, icons }: { profile: TalentProfile; labels: CvLabels; locale: string; c: Content; timeline: boolean; icons: boolean }) {
  const list = timeline ? 'tp-list tp-list--timeline' : 'tp-list';
  return (
    <>
      {c.summary && <Section title={labels.profile}><p className="tp-text">{c.summary}</p></Section>}
      {c.experiences.length > 0 && (
        <Section title={labels.experience} className={icons ? 'tp-section--icon' : ''}>
          {icons && <Briefcase className="tp-section-icon" aria-hidden="true" />}
          <ol className={list}>{c.experiences.map((e, i) => <ExperienceItem key={i} e={e} locale={locale} labels={labels} />)}</ol>
        </Section>
      )}
      {c.education.length > 0 && (
        <Section title={labels.education} className={icons ? 'tp-section--icon' : ''}>
          {icons && <GraduationCap className="tp-section-icon" aria-hidden="true" />}
          <ol className={list}>{c.education.map((e, i) => <EducationItem key={i} e={e} locale={locale} labels={labels} />)}</ol>
        </Section>
      )}
      {c.certificates.length > 0 && (
        <Section title={labels.certificates} className={icons ? 'tp-section--icon' : ''}>
          {icons && <Award className="tp-section-icon" aria-hidden="true" />}
          <ul className="tp-list">{c.certificates.map((cert, i) => <CertificateItem key={i} c={cert} locale={locale} labels={labels} />)}</ul>
        </Section>
      )}
      {(c.references.length > 0 || c.referencesOnRequest) && (
        <Section title={labels.references}>
          {c.references.length > 0 ? <ReferenceList references={c.references} /> : <p className="tp-text">{labels.referencesOnRequest}</p>}
        </Section>
      )}
    </>
  );
}

function ClassicSidebar({ profile, labels, locale }: Props) {
  const c = visibleContent(profile);
  return (
    <div className="tp-classic">
      <aside className="tp-side">
        <Photo profile={profile} labels={labels} />
        {hasContact(profile) && <Section title={labels.contact}><ContactList profile={profile} locale={locale} icons /></Section>}
        {c.skills.length > 0 && <Section title={labels.skills}><SkillList skills={c.skills} labels={labels} style="dots" /></Section>}
        {c.languages.length > 0 && <Section title={labels.languages}><LanguageList languages={c.languages} labels={labels} style="bars" /></Section>}
        {c.mobility && <Section title={labels.mobility}><MobilityList profile={profile} labels={labels} locale={locale} /></Section>}
        {c.characteristics.length > 0 && <Section title={labels.characteristics}><TagList tags={c.characteristics} /></Section>}
        {c.interests.length > 0 && <Section title={labels.interests}><TagList tags={c.interests} /></Section>}
        {c.additional && <Section title={labels.additional}><AdditionalList profile={profile} labels={labels} locale={locale} /></Section>}
      </aside>
      <div className="tp-main">
        <header className="tp-head"><Name profile={profile} /></header>
        <MainSections profile={profile} labels={labels} locale={locale} c={c} timeline icons={false} />
      </div>
    </div>
  );
}

function Modern({ profile, labels, locale }: Props) {
  const c = visibleContent(profile);
  return (
    <div className="tp-modern">
      <header className="tp-band">
        <Photo profile={profile} labels={labels} />
        <div className="tp-band-text"><Name profile={profile} /></div>
        <ContactList profile={profile} locale={locale} icons />
      </header>
      <div className="tp-body">
        <MainSections profile={profile} labels={labels} locale={locale} c={c} timeline={false} icons />
        <div className="tp-grid-2">
          {c.skills.length > 0 && <Section title={labels.skills}><SkillList skills={c.skills} labels={labels} style="bars" /></Section>}
          {c.languages.length > 0 && <Section title={labels.languages}><LanguageList languages={c.languages} labels={labels} style="bars" /></Section>}
          {c.mobility && <Section title={labels.mobility}><MobilityList profile={profile} labels={labels} locale={locale} /></Section>}
          {c.characteristics.length > 0 && <Section title={labels.characteristics}><TagList tags={c.characteristics} /></Section>}
          {c.interests.length > 0 && <Section title={labels.interests}><TagList tags={c.interests} /></Section>}
          {c.additional && <Section title={labels.additional}><AdditionalList profile={profile} labels={labels} locale={locale} /></Section>}
        </div>
      </div>
    </div>
  );
}

function Minimal({ profile, labels, locale }: Props) {
  const c = visibleContent(profile);
  return (
    <div className="tp-minimal">
      <header className="tp-head"><Name profile={profile} /><ContactList profile={profile} locale={locale} icons={false} /></header>
      <MainSections profile={profile} labels={labels} locale={locale} c={c} timeline={false} icons={false} />
      {c.skills.length > 0 && <Section title={labels.skills}><SkillList skills={c.skills} labels={labels} style="text" /></Section>}
      {c.languages.length > 0 && <Section title={labels.languages}><LanguageList languages={c.languages} labels={labels} style="text" /></Section>}
      {c.mobility && <Section title={labels.mobility}><MobilityList profile={profile} labels={labels} locale={locale} /></Section>}
      {c.characteristics.length > 0 && <Section title={labels.characteristics}><TagList tags={c.characteristics} /></Section>}
      {c.interests.length > 0 && <Section title={labels.interests}><TagList tags={c.interests} /></Section>}
      {c.additional && <Section title={labels.additional}><AdditionalList profile={profile} labels={labels} locale={locale} /></Section>}
    </div>
  );
}

function Executive({ profile, labels, locale }: Props) {
  const c = visibleContent(profile);
  return (
    <div className="tp-executive">
      <header className="tp-exec-head">
        <Photo profile={profile} labels={labels} />
        <Name profile={profile} />
        <ContactList profile={profile} locale={locale} icons={false} />
      </header>
      <MainSections profile={profile} labels={labels} locale={locale} c={c} timeline={false} icons={false} />
      <div className="tp-grid-3">
        {c.skills.length > 0 && <Section title={labels.skills}><SkillList skills={c.skills} labels={labels} style="dots" /></Section>}
        {c.languages.length > 0 && <Section title={labels.languages}><LanguageList languages={c.languages} labels={labels} style="text" /></Section>}
        {c.mobility && <Section title={labels.mobility}><MobilityList profile={profile} labels={labels} locale={locale} /></Section>}
        {c.characteristics.length > 0 && <Section title={labels.characteristics}><TagList tags={c.characteristics} /></Section>}
        {c.interests.length > 0 && <Section title={labels.interests}><TagList tags={c.interests} /></Section>}
        {c.additional && <Section title={labels.additional}><AdditionalList profile={profile} labels={labels} locale={locale} /></Section>}
      </div>
    </div>
  );
}

const LAYOUT_COMPONENTS = { classic_sidebar: ClassicSidebar, modern: Modern, minimal: Minimal, executive: Executive } as const;

/**
 * The CV page itself: white, A4 proportions, print-ready. The style (styles.ts) picks one of the
 * four layouts and a `.tp-style--<id>` class; two empty ornament elements give the decorated
 * styles corners to draw on without touching the text.
 */
export const CvDocument = memo(function CvDocument({ profile, labels, locale }: Props) {
  const style = styleById(profile.template_id);
  const Layout = LAYOUT_COMPONENTS[style.layout];
  return (
    <article
      className={`tp-page tp-style--${style.id} tp-layout--${style.layout}${style.framed ? ' tp-framed' : ''} tp-accent--${profile.accent ?? style.accent}`}
      lang={locale.split('-')[0]} data-template={style.id}>
      <Layout profile={profile} labels={labels} locale={locale} />
      <span className="tp-orn tp-orn--a" aria-hidden="true" />
      <span className="tp-orn tp-orn--b" aria-hidden="true" />
    </article>
  );
});
