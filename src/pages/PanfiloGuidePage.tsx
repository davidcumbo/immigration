import { Link } from 'react-router-dom';
import { PageHeader } from '../components/ui/PageHeader';
import { PANFILO_GUIDE, type GuideLang } from '../content/panfiloGuide';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import './screenLists.css';

const LANGS = new Set<string>(['pt', 'en', 'fr', 'es', 'sw']);

/** PANFILO.ai: what it is, the problems it takes on, and how usage is counted. */
export function PanfiloGuidePage() {
  const { language } = useLanguage();
  const { session } = useAuth();
  const guide = PANFILO_GUIDE[LANGS.has(language) ? (language as GuideLang) : 'pt'];
  const start = session ? '/my-journey' : '/auth';

  return (
    <div className="ui-page min-h-screen bg-background text-foreground">
      <div className="ui-shell settings-shell screen-list pb-16">
        <PageHeader showOnMobile backTo="/" title="PANFILO.ai" titleAs="p" />
        <article className="ui-list-page">
          <p className="text-xs font-bold uppercase tracking-wide text-accent">{guide.kicker}</p>
          <h1 className="mt-2 text-3xl font-black text-foreground">PANFILO.ai</h1>
          <p className="mt-3 max-w-2xl text-sm font-semibold leading-6 text-muted-foreground">{guide.intro}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link to={start} className="ui-pill ui-pill--primary ui-pill--keep-label">{guide.start}</Link>
            <Link to="/credits" className="ui-pill ui-pill--keep-label">{guide.credits}</Link>
          </div>
          {guide.sections.map((section) => (
            <section key={section.id} id={section.id} className="mt-8">
              <h2 className="ui-list-heading">{section.heading}</h2>
              <div className="ui-card ui-card--padded">
                {section.paragraphs.map((paragraph) => (
                  <p key={paragraph} className="mb-3 text-sm font-semibold leading-6 text-foreground last:mb-0">{paragraph}</p>
                ))}
                {section.items && (
                  <ul className="mt-3 space-y-2">
                    {section.items.map((item) => (
                      <li key={item} className="text-sm font-semibold leading-6 text-muted-foreground">{item}</li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          ))}
        </article>
      </div>
    </div>
  );
}
