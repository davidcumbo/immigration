import { PostGridSkeleton, SkeletonBar, textBar } from './ui/Skeleton';
import './contactProfile.css';

const METRICS = 3;
const ACTION_WIDTHS = [125, 117];
const TABS = ['', 'lg:hidden', '', ''];

/**
 * A profile page while its data loads — one shape, since there is one profile page: a member's
 * and a specialist's alike (ProfilePage), the specialist's extra tabs joining the row once the
 * page knows it has them. Drawn with ContactProfileHeader's own pieces and contactProfile.css —
 * the toolbar with its metrics, the avatar dropped 96px, the name, the action pills, the 48px
 * tab bar, the grid of post tiles under it — so every size is the page's and nothing moves when
 * the profile lands. The shell before it predated the cartaz layout: a short banner, an avatar
 * on the left and "Seguir"/"Mensagem" buttons the page no longer has.
 *
 * Posts · Sobre (phones only — the sidebar shows it on a desktop) · Reposts · Jornada; Mensagem
 * and Partilhar. A subtitle (profession, category or leadership) and a details card (in-person
 * community) are both optional, so their places stay empty, as on most profiles.
 */
export function ProfilePageSkeleton() {
  return (
    <div data-static-shell="profile" aria-busy="true" className="contact-profile-page min-h-screen">
      <div className="contact-profile-layout" aria-hidden="true">
        <div className="contact-profile-columns">
          <main className="min-w-0">
            <section className="contact-profile-header">
              <div className="contact-profile-toolbar">
                <span className="contact-profile-control ui-liquid" />
                <div className="contact-profile-toolbar-content">
                  <div className="contact-profile-metrics contact-profile-toolbar-metrics">
                    {Array.from({ length: METRICS }, (_, i) => (
                      <div key={i}>
                        <SkeletonBar className="h-3.5 w-6" />
                        <SkeletonBar className="h-2.5 w-12 max-w-full" />
                      </div>
                    ))}
                  </div>
                </div>
                <span className="contact-profile-control-spacer" />
              </div>
              <div className="contact-profile-identity">
                <div className="contact-profile-avatar ui-liquid">
                  <SkeletonBar className="h-full w-full rounded-full" />
                </div>
                <h1>{textBar('w-48')}</h1>
                <div className="contact-profile-subtitle" />
              </div>
              <div className="contact-profile-actions">
                {ACTION_WIDTHS.map((width, i) => (
                  <span key={i} className="contact-profile-action ui-liquid" style={{ width }} />
                ))}
              </div>
              <div className="contact-profile-details" />
            </section>
            <nav className="contact-profile-tabs ui-liquid">
              <div className="flex items-center overflow-x-auto scrollbar-hide">
                {TABS.map((visibility, i) => (
                  <button key={i} type="button" disabled tabIndex={-1} className={visibility || undefined}>
                    <SkeletonBar className="h-[18px] w-[18px] rounded-full" />
                    <SkeletonBar className="h-2 w-10" />
                  </button>
                ))}
              </div>
            </nav>
            <div className="mt-6">
              <div className="space-y-6">
                <PostGridSkeleton />
              </div>
            </div>
          </main>
          <aside className="contact-profile-sidebar hidden lg:block lg:self-start lg:sticky lg:top-4 space-y-4">
            <div className="ui-card ui-card--padded space-y-3">
              <SkeletonBar className="h-4 w-24" />
              <SkeletonBar className="h-3 w-full" />
              <SkeletonBar className="h-3 w-4/5" />
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
