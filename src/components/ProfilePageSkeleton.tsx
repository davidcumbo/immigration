import { PostSkeleton, SkeletonBar, textBar } from './ui/Skeleton';
import './contactProfile.css';

/** What differs between the two profiles while they load; everything else is the same page. */
const VARIANTS = {
  // Posts · Sobre (phones only — the sidebar shows it on a desktop) · Reposts · Jornada; Mensagem and
  // Partilhar. A member's subtitle (profession or leadership) and details card (in-person
  // community) are both optional, so their places stay empty, as on most profiles.
  member: { metrics: 3, actions: [125, 117], tabs: ['', 'lg:hidden', '', ''], subtitle: false, details: false },
  // Publicações · Shorts · Serviços · Avaliações; Reservar, Mensagem and Partilhar. A specialist
  // always has a category under the name, and an "about" card on a phone.
  specialist: { metrics: 4, actions: [119, 125, 117], tabs: ['', '', '', ''], subtitle: true, details: true },
} as const;

/**
 * A profile page while its data loads: the member's (ProfilePage) and the specialist's
 * (BusinessPage) alike, as the pages themselves are. Drawn with ContactProfileHeader's own pieces
 * and contactProfile.css — the toolbar with its metrics, the avatar dropped 96px, the name, the
 * action pills, the 48px tab bar, the post list under it — so every size is the page's and nothing
 * moves when the profile lands. The shell before it predated the cartaz layout: a short banner, an
 * avatar on the left and "Seguir"/"Mensagem" buttons the page no longer has.
 */
export function ProfilePageSkeleton({ variant }: { variant: keyof typeof VARIANTS }) {
  const shape = VARIANTS[variant];
  return (
    <div data-static-shell="profile" aria-busy="true" className="contact-profile-page min-h-screen overflow-y-auto overflow-x-hidden">
      <div className="contact-profile-layout" aria-hidden="true">
        <div className="contact-profile-columns">
          <main className="min-w-0">
            <section className="contact-profile-header">
              <div className="contact-profile-toolbar">
                <span className="contact-profile-control ui-liquid" />
                <div className="contact-profile-toolbar-content">
                  <div className={variant === 'specialist' ? 'contact-profile-metrics contact-profile-metrics-business contact-profile-toolbar-metrics' : 'contact-profile-metrics contact-profile-toolbar-metrics'}>
                    {Array.from({ length: shape.metrics }, (_, i) => (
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
                <div className="contact-profile-subtitle">{shape.subtitle && textBar('w-32')}</div>
              </div>
              <div className="contact-profile-actions">
                {shape.actions.map((width, i) => (
                  <span key={i} className="contact-profile-action ui-liquid" style={{ width }} />
                ))}
              </div>
              <div className="contact-profile-details">
                {shape.details && (
                  <div className="contact-profile-card ui-liquid space-y-3 lg:hidden">
                    <SkeletonBar className="h-3 w-16" />
                    <SkeletonBar className="h-3.5 w-full" />
                    <SkeletonBar className="h-3.5 w-3/4" />
                  </div>
                )}
              </div>
            </section>
            <nav className="contact-profile-tabs ui-liquid">
              <div className="flex items-center overflow-x-auto scrollbar-hide">
                {shape.tabs.map((visibility, i) => (
                  <button key={i} type="button" disabled tabIndex={-1} className={visibility || undefined}>
                    <SkeletonBar className="h-[18px] w-[18px] rounded-full" />
                    <SkeletonBar className="h-2 w-10" />
                  </button>
                ))}
              </div>
            </nav>
            <div className="mt-6">
              <div className="space-y-6">
                <PostSkeleton />
                <PostSkeleton />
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
