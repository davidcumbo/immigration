import { Link } from 'react-router-dom';
import { PageHeader } from '../components/ui/PageHeader';
import {
  CREATOR_EDUCATION,
  type CreatorEducationLang,
} from '../content/creatorEducation';
import { useLanguage } from '../lib/LanguageContext';
import './screenLists.css';

const LANGS = new Set<string>(['pt', 'en', 'fr', 'es', 'sw']);

/**
 * Specialist / creator training from the hub “Formação de criador” tool.
 * Static content only — no database calls.
 */
export function CreatorEducationPage() {
  const { language, t } = useLanguage();
  const guide = CREATOR_EDUCATION[LANGS.has(language) ? (language as CreatorEducationLang) : 'pt'];

  return (
    <div className="ui-page min-h-screen bg-background text-foreground">
      <div className="ui-shell settings-shell screen-list pb-16">
        <PageHeader
          showOnMobile
          backTo="/dashboard?section=overview"
          title={t('hubCreatorEducation')}
          titleAs="p"
        />
        <article className="ui-list-page">
          <p className="text-xs font-bold uppercase tracking-wide text-accent">{guide.kicker}</p>
          <h1 className="mt-2 text-3xl font-black text-foreground">{guide.title}</h1>
          <p className="mt-3 max-w-2xl text-sm font-semibold leading-6 text-muted-foreground">{guide.intro}</p>

          <nav aria-label={guide.title} className="mt-6 flex flex-wrap gap-2">
            {guide.sections.map((section) => (
              <a
                key={section.id}
                href={`#${section.id}`}
                className="rounded-xl border border-border bg-surface-2 px-3 py-1.5 text-xs font-bold text-foreground hover:bg-surface"
              >
                {section.heading}
              </a>
            ))}
          </nav>

          {guide.sections.map((section) => (
            <section key={section.id} id={section.id} className="mt-8 scroll-mt-24">
              <h2 className="ui-list-heading">{section.heading}</h2>
              <div className="ui-card ui-card--padded">
                {section.paragraphs.map((paragraph) => (
                  <p key={paragraph} className="mb-3 text-sm font-semibold leading-6 text-foreground last:mb-0">
                    {paragraph}
                  </p>
                ))}
                {section.items && (
                  <ul className="mt-3 list-disc space-y-2 pl-5">
                    {section.items.map((item) => (
                      <li key={item} className="text-sm font-semibold leading-6 text-muted-foreground">
                        {item}
                      </li>
                    ))}
                  </ul>
                )}

                {section.id === 'panfilo' && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Link to="/panfilo" className="ui-pill ui-pill--primary ui-pill--keep-label">
                      {guide.ctaPanfilo}
                    </Link>
                    <Link to="/dashboard?section=panfilo" className="ui-pill ui-pill--keep-label">
                      {t('hubNavPanfilo')}
                    </Link>
                  </div>
                )}

                {section.id === 'services' && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Link to="/dashboard?section=services" className="ui-pill ui-pill--primary ui-pill--keep-label">
                      {guide.ctaServices}
                    </Link>
                    <Link to="/dashboard?section=availability" className="ui-pill ui-pill--keep-label">
                      {guide.ctaSchedule}
                    </Link>
                  </div>
                )}

                {section.id === 'business' && (
                  <div className="mt-4">
                    <Link to="/business-sso" className="ui-pill ui-pill--primary ui-pill--keep-label">
                      {guide.ctaBusiness}
                    </Link>
                  </div>
                )}

                {section.id === 'ads' && (
                  <div className="mt-4">
                    <Link to="/ads-sso" className="ui-pill ui-pill--primary ui-pill--keep-label">
                      {guide.ctaAds}
                    </Link>
                  </div>
                )}
              </div>
            </section>
          ))}
        </article>
      </div>
    </div>
  );
}
