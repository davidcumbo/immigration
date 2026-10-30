import type { CSSProperties } from "react";
import { cn } from "../../lib/utils";
import { Bookmark, CheckCircle2, Languages, MessageCircle, MoreHorizontal, Repeat2, Share2 } from "lucide-react";

interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {}

export function Skeleton({ className, ...props }: SkeletonProps) {
  return (
    <div
      className={cn("animate-pulse platform-skeleton rounded-sm bg-surface-2", className)}
      {...props}
    />
  );
}

/** Matches the post's external author/actions rows and its 4:5 media card. */
export function PostSkeleton() {
  return (
    <article data-static-shell="post-card" aria-busy="true" className="w-full min-w-0">
      <div className="mx-auto mb-0.5 flex w-fit max-w-full items-center justify-center gap-2 px-2">
        <Skeleton className="h-6 w-6 shrink-0 rounded-full" />
        <Skeleton className="h-3 w-24 sm:w-32" />
        <Skeleton className="h-2.5 w-8" />
        <button type="button" disabled aria-label="Mais opções" className="grid h-6 w-[38px] shrink-0 place-items-center rounded-full text-muted-foreground"><MoreHorizontal size={18} /></button>
      </div>

      <div className="ui-card ui-card--flush relative aspect-[4/5] w-full">
        <Skeleton className="absolute inset-0 h-full w-full rounded-none" />
      </div>

      <div className="mt-0.5 flex min-h-6 flex-wrap items-center justify-center gap-0.5 px-1 text-muted-foreground sm:px-2" aria-label="Ações da publicação">
        <button type="button" disabled aria-label="Curtir" className="inline-flex h-6 items-center gap-1.5 rounded-full px-1.5 sm:px-2"><CheckCircle2 size={18} /><Skeleton className="h-3 w-3" /></button>
        <button type="button" disabled aria-label="Comentar" className="inline-flex h-6 items-center gap-1.5 rounded-full px-1.5 sm:px-2"><MessageCircle size={18} /><Skeleton className="h-3 w-3" /></button>
        <button type="button" disabled aria-label="Repostar" className="inline-flex h-6 items-center gap-1.5 rounded-full px-1.5 sm:px-2"><Repeat2 size={18} /><Skeleton className="h-3 w-3" /></button>
        <button type="button" disabled aria-label="Traduzir" className="inline-flex h-6 w-[38px] items-center justify-center rounded-full"><Languages size={18} /></button>
        <button type="button" disabled aria-label="Compartilhar" className="inline-flex h-6 w-[38px] items-center justify-center rounded-full"><Share2 size={18} /></button>
        <button type="button" disabled aria-label="Guardar" className="inline-flex h-6 w-[38px] items-center justify-center rounded-full"><Bookmark size={18} /></button>
      </div>
    </article>
  );
}

/**
 * The Home Feed's list while its first page is on the way: three post cards, in the very
 * container the loaded list uses, so the first real card lands exactly where the first
 * skeleton was.
 */
export function FeedListSkeleton() {
  return (
    <>
      <PostSkeleton />
      <PostSkeleton />
      <PostSkeleton />
    </>
  );
}

/**
 * The rows of one Home sidebar section while it loads, in that section's own shape:
 *   - `media`  — a 56px thumbnail beside a label and a two-line title (news, articles, stays);
 *   - `text`   — a title, a meta line and a footer, no thumbnail (jobs);
 *   - `person` — a 36px avatar beside a name and a category (specialists).
 */
export function RailRowsSkeleton({ variant, rows = 2 }: { variant: 'media' | 'text' | 'person'; rows?: number }) {
  return (
    <div aria-busy="true" className="divide-y divide-border/50">
      {Array.from({ length: rows }, (_, i) => (
        variant === 'person' ? (
          <div key={i} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
            <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <Skeleton className="h-3.5 w-3/4" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          </div>
        ) : variant === 'text' ? (
          <div key={i} className="space-y-2 py-3 first:pt-0 last:pb-0">
            <Skeleton className="h-3.5 w-4/5" />
            <Skeleton className="h-3 w-1/3" />
            <div className="flex items-center justify-between border-t border-border/30 pt-2">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-5 w-16 rounded-full" />
            </div>
          </div>
        ) : (
          <div key={i} className="flex gap-3 py-3 first:pt-0 last:pb-0">
            <Skeleton className="h-14 w-14 shrink-0 rounded-sm" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-4 w-20 rounded-full" />
              <Skeleton className="h-3.5 w-full" />
              <Skeleton className="h-3.5 w-2/3" />
            </div>
          </div>
        )
      ))}
    </div>
  );
}

/**
 * Stands in for the comment sheet's thread, so it is a comment's shape: the avatar,
 * a name-and-text block, a line of meta. It replaces a lone spinner in the middle of a
 * sheet that is otherwise made of rows.
 */
export function CommentSkeleton() {
  return (
    <div aria-busy="true" className="divide-y divide-border">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex gap-3 py-[14px] first:pt-0 last:pb-0">
          <Skeleton className="h-8 w-8 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3.5 w-2/3" />
            <Skeleton className="h-3 w-24" />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Any page while its code downloads, when RouteShell (RouteShell.tsx) has no shape of its own for
 * it: the bar most pages draw (PageHeader — a control and the title, on the same line as theirs)
 * and two cards. It holds nothing a page might not have: it used to show a disabled "Opções" button
 * and two posts on every route, a feed's shapes on screens that have neither.
 */
export function StaticRouteShell() {
  return (
    <div data-static-shell="route" aria-busy="true" className="ui-page">
      <div className="ui-shell ui-shell--wide">
        <header className="ui-bar">
          <div className="ui-bar-side"><SkeletonBar className="h-[38px] w-[38px] rounded-full" /></div>
          <h1>{textBar("w-32")}</h1>
          <div className="ui-bar-side" />
        </header>
        <section className="ui-card ui-card--padded space-y-3">
          <SkeletonBar className="h-4 w-1/2" />
          <SkeletonBar className="h-3 w-full" />
          <SkeletonBar className="h-3 w-4/5" />
        </section>
        <section className="ui-card ui-card--padded space-y-3">
          <SkeletonBar className="h-4 w-2/5" />
          <SkeletonBar className="h-3 w-full" />
          <SkeletonBar className="h-3 w-3/5" />
        </section>
      </div>
    </div>
  );
}

export function CardSkeleton() {
  return (
    <div className="ui-card ui-card--flush">
      <Skeleton className="h-40 w-full rounded-none" />
      <div className="p-4 space-y-3">
        <Skeleton className="h-5 w-3/4" />
        <Skeleton className="h-4 w-1/2" />
        <div className="flex justify-between pt-2">
          <Skeleton className="h-8 w-20 rounded-sm" />
          <Skeleton className="h-8 w-8 rounded-sm" />
        </div>
      </div>
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div data-static-shell="dashboard" aria-busy="true" className="max-w-6xl mx-auto space-y-8">
      <div className="flex items-center gap-4 mb-10">
        <Skeleton className="h-12 w-48" />
        <div className="ml-auto flex gap-2">
          <Skeleton className="h-10 w-24 rounded-sm" />
          <Skeleton className="h-10 w-24 rounded-sm" />
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Skeleton className="h-32 rounded-sm border border-border" />
        <Skeleton className="h-32 rounded-sm border border-border" />
        <Skeleton className="h-32 rounded-sm border border-border" />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 mt-12">
        <div className="lg:col-span-2">
          <Skeleton className="h-96 rounded-sm border border-border" />
        </div>
        <div className="space-y-[14px]">
          <Skeleton className="h-64 rounded-sm border border-border" />
          <Skeleton className="h-64 rounded-sm border border-border" />
        </div>
      </div>
    </div>
  );
}

export function ConversationSkeleton() {
  return (
    <div data-static-shell="conversation" aria-busy="true" className="w-full px-4 py-3 flex items-center gap-3 border-b border-border">
      <Skeleton className="w-14 h-14 rounded-full" />
      <div className="flex-1 space-y-2">
        <div className="flex justify-between items-center">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-3 w-12" />
        </div>
        <Skeleton className="h-3 w-48" />
      </div>
    </div>
  );
}

export function MessageSkeleton() {
  return (
    <div data-static-shell="messages" aria-busy="true" className="space-y-[14px]">
      {[1, 2, 3, 4].map((i) => (
        <div key={i} className={cn("flex", i % 2 === 0 ? "justify-end" : "justify-start")}>
          <div className={cn("max-w-[70%] space-y-2", i % 2 === 0 ? "items-end" : "items-start")}>
            <Skeleton className={cn("h-10 rounded-sm", i % 2 === 0 ? "w-48 ml-auto" : "w-64")} />
            <Skeleton className="h-2 w-12" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function JobCardSkeleton() {
  return (
    <article data-static-shell="job-card" aria-busy="true" className="ui-card ui-card--flush ui-card--padded space-y-[14px]">
      <div className="flex gap-6">
        <Skeleton className="w-16 h-16 rounded-sm" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-5 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      </div>
      <div className="flex gap-4">
        <Skeleton className="h-6 w-24 rounded-sm" />
        <Skeleton className="h-6 w-24 rounded-sm" />
      </div>
    </article>
  );
}

export function SearchResultSkeleton() {
  return (
    <div data-static-shell="search-result" aria-busy="true" className="ui-card ui-card--flush ui-card--padded space-y-4">
      <div className="flex items-center gap-4">
        <Skeleton className="w-12 h-12 rounded-sm" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-3 w-32" />
          <Skeleton className="h-4 w-64" />
        </div>
      </div>
    </div>
  );
}

export function AccommodationCardSkeleton() {
  return (
    <article data-static-shell="accommodation-card" aria-busy="true" className="ui-card ui-card--flush space-y-[14px]">
      <Skeleton className="h-64 w-full rounded-none" />
      <div className="p-4 space-y-4">
        <Skeleton className="h-3 w-1/3" />
        <Skeleton className="h-5 w-3/4" />
        <div className="flex justify-between items-center bg-surface-2 p-4 rounded-[14px]">
          <Skeleton className="h-10 w-10 rounded-sm" />
          <Skeleton className="h-10 w-10 rounded-sm" />
          <Skeleton className="h-10 w-10 rounded-sm" />
        </div>
        <div className="flex justify-between items-center">
            <div className="flex items-center gap-2">
                <Skeleton className="h-8 w-8 rounded-sm" />
                <Skeleton className="h-3 w-20" />
            </div>
            <Skeleton className="h-8 w-24 rounded-sm" />
        </div>
      </div>
    </article>
  );
}

export function ScholarshipCardSkeleton() {
  return (
    <article data-static-shell="scholarship-card" aria-busy="true" className="ui-card ui-card--flush ui-card--padded space-y-[14px] flex flex-col">
      <div className="flex items-center justify-between mb-8">
        <Skeleton className="w-14 h-14 rounded-sm" />
        <Skeleton className="h-8 w-24 rounded-sm" />
      </div>
      <div className="space-y-4">
        <Skeleton className="h-6 w-3/4" />
        <Skeleton className="h-3 w-1/4" />
      </div>
      <div className="grid grid-cols-2 gap-4 mt-8">
        <Skeleton className="h-16 rounded-sm border border-border" />
        <Skeleton className="h-16 rounded-sm border border-border" />
      </div>
      <div className="pt-6 border-t border-border mt-auto space-y-4">
        <Skeleton className="h-20 w-full rounded-sm" />
        <div className="flex justify-between items-center">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-10 w-32 rounded-sm" />
        </div>
      </div>
    </article>
  );
}

export function TurismoGridSkeleton() {
  return (
    <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 xl:grid-cols-10 gap-[1.5px] bg-border">
      {Array.from({ length: 40 }).map((_, i) => (
        <Skeleton key={i} className="aspect-square w-full rounded-none" />
      ))}
    </div>
  );
}

export function AdminDashboardSkeleton() {
  return (
    <div data-static-shell="admin-dashboard" aria-busy="true" className="space-y-[14px]">
      <div className="grid grid-cols-2 md:grid-cols-6 gap-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="bg-surface-2 p-6 rounded-2xl border border-border h-32 flex flex-col justify-between">
            <Skeleton className="w-10 h-10 rounded-xl" />
            <div className="space-y-2">
              <Skeleton className="h-2 w-16" />
              <Skeleton className="h-6 w-12" />
            </div>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <div className="bg-surface-2 p-8 rounded-2xl border border-border h-[400px]">
          <Skeleton className="h-6 w-48 mb-6" />
          <Skeleton className="h-[300px] w-full" />
        </div>
        <div className="bg-surface-2 p-8 rounded-2xl border border-border h-[400px]">
          <Skeleton className="h-6 w-48 mb-6" />
          <Skeleton className="h-[300px] w-full" />
        </div>
      </div>
    </div>
  );
}

export function SettingsSkeleton() {
  return (
    <div data-static-shell="settings" aria-busy="true" className="min-h-screen bg-surface text-foreground">
      <div className="max-w-6xl mx-auto px-4 py-8">
        <header className="mb-8 space-y-2">
          <Skeleton className="h-10 w-64" />
          <Skeleton className="h-4 w-48" />
        </header>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-4 space-y-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-14 w-full rounded-xl" />
            ))}
          </div>
          <div className="lg:col-span-8">
            <div className="bg-surface-2 border border-border rounded-2xl p-8 space-y-8">
              <div className="flex items-center gap-6">
                <Skeleton className="w-24 h-24 rounded-full" />
                <div className="space-y-2">
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-4 w-48" />
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className="space-y-2">
                        <Skeleton className="h-3 w-24" />
                        <Skeleton className="h-12 w-full rounded-xl" />
                    </div>
                ))}
              </div>
              <Skeleton className="h-14 w-full rounded-xl mt-8" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ServiceCardSkeleton() {
  return (
    <article data-static-shell="service-card" aria-busy="true" className="ui-card ui-card--flush ui-card--padded flex flex-col lg:flex-row gap-8">
      <div className="lg:w-1/4 flex flex-col items-center lg:items-start border-b lg:border-b-0 lg:border-r border-border pb-8 lg:pb-0 lg:pr-8">
        <Skeleton className="w-20 h-20 rounded-lg mb-4" />
        <Skeleton className="h-4 w-32 mb-2" />
        <Skeleton className="h-3 w-20" />
      </div>
      <div className="flex-1 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-4">
            <div className="flex items-center gap-4">
              <Skeleton className="h-6 w-24 rounded-md" />
              <Skeleton className="h-6 w-12 rounded-lg" />
            </div>
            <Skeleton className="h-8 w-64" />
          </div>
          <Skeleton className="h-20 w-32 rounded-lg" />
        </div>
        <div className="flex gap-6 pt-6 border-t border-border">
          <Skeleton className="h-10 w-32 rounded-md" />
          <Skeleton className="h-4 w-40" />
        </div>
      </div>
      <div className="lg:w-1/4 flex flex-col gap-4 justify-center">
        <Skeleton className="h-16 w-full rounded-lg" />
        <Skeleton className="h-12 w-full rounded-lg" />
      </div>
    </article>
  );
}

export function CommunityGroupSkeleton() {
  return (
    <article data-static-shell="community-card" aria-busy="true" className="ui-card ui-card--flush ui-card--padded flex flex-col h-full">
      <div className="flex items-center gap-6 mb-6">
        <Skeleton className="w-16 h-16 rounded-sm border border-border" />
        <div className="space-y-2">
          <Skeleton className="h-6 w-32" />
          <Skeleton className="h-3 w-20" />
        </div>
      </div>
      <div className="space-y-2 flex-1 mb-8">
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-3/4" />
      </div>
      <div className="flex items-center justify-between pt-6 border-t border-border">
        <div className="flex gap-4">
          <Skeleton className="h-4 w-16" />
          <Skeleton className="h-4 w-16" />
        </div>
        <Skeleton className="h-4 w-24" />
      </div>
    </article>
  );
}

/** A skeleton shape that may sit inside text: a span, so it is valid in a `p` or a heading. */
export function SkeletonBar({ className, style }: { className?: string; style?: CSSProperties }) {
  return <span className={cn("block animate-pulse platform-skeleton rounded-sm bg-surface-2", className)} style={style} />;
}

/** A bar standing in for one line of text, inside the element that would hold that text. */
export const textBar = (width: string) => <SkeletonBar className={cn("inline-block h-[0.7em] align-middle", width)} />;

/**
 * A profile's posts while they load, in the grid the profile draws them in (ProfilePage's
 * renderProfilePostGrid): three columns of square tiles, 2px apart, in the card that frames them.
 */
export function PostGridSkeleton() {
  return (
    <div className="ui-card ui-card--flush grid grid-cols-3 gap-[2px] sm:gap-1">
      {Array.from({ length: 9 }, (_, index) => (
        <SkeletonBar key={index} className="aspect-square rounded-none" />
      ))}
    </div>
  );
}

/** The Journey tabs' widths in Portuguese (Início, Relocação … Mais), so the row slides and wraps like the real one. */
const JOURNEY_TAB_WIDTHS = [86, 118, 141, 133, 180, 226, 108, 121, 81];

/**
 * The Journey page while its data loads, drawn with the page's own pieces (MyJourneyPage): its bar,
 * the name card, the "your process" card, the row of tabs and the first card under them. Each line
 * of text is a bar inside the same element and class the page uses (`p.ui-row-title`, the card's
 * `h1`…), so the line boxes, margins and wrapping are the page's own and nothing moves when the data
 * lands. The shell before this one was a dashboard from before the redesign: on a phone it drew a
 * 30px pill where the eight tabs go.
 */
export function JourneySkeleton() {
  return (
    <div data-static-shell="journey" aria-busy="true" className="ui-page min-h-screen bg-background text-foreground pb-20 relative overflow-hidden font-sans">
      <div className="ui-shell ui-shell--wide" aria-hidden="true">
        <header className="ui-bar">
          <div className="ui-bar-side"><SkeletonBar className="h-[38px] w-[38px] rounded-full" /></div>
          <h1>{textBar("w-32")}</h1>
          <div className="ui-bar-side"><SkeletonBar className="h-[38px] w-[38px] rounded-full" /></div>
        </header>

        <section className="ui-card">
          <div className="ui-row">
            <div className="min-w-0">
              <p className="ui-row-title">{textBar("w-36")}</p>
              <p className="ui-row-desc">{textBar("w-44")}</p>
            </div>
            <span />
          </div>
        </section>

        <section className="ui-card ui-card--padded mb-4">
          <div>
            <div className="flex min-w-0 items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2">
                <SkeletonBar className="h-[26px] w-[74px] shrink-0 rounded-full" />
                <SkeletonBar className="h-2.5 w-24" />
              </div>
              <SkeletonBar className="h-2.5 w-20 shrink-0" />
            </div>
            <h1 className="mt-3 text-base font-bold tracking-tight text-foreground sm:text-lg">
              {textBar("w-full")}
              {textBar("w-2/3 sm:hidden")}
            </h1>
            <p className="mt-1 hidden text-sm text-muted-foreground md:block">{textBar("w-3/4")}</p>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-background" />
            <div className="mt-4 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="ui-section-label" style={{ margin: 0 }}>{textBar("w-28")}</p>
                <p className="ui-row-title mt-1 truncate">{textBar("w-56")}</p>
                <p className="mt-0.5 hidden truncate text-xs text-muted-foreground sm:block">{textBar("w-64")}</p>
              </div>
              <SkeletonBar className="h-[38px] w-[118px] shrink-0 self-start rounded-full sm:self-auto" />
            </div>
          </div>
        </section>

        <div className="ui-tabstrip mb-8">
          {JOURNEY_TAB_WIDTHS.map((width) => (
            <SkeletonBar key={width} className="h-[34px] shrink-0 rounded-full" style={{ width }} />
          ))}
        </div>

        <div className="space-y-8">
          <section className="ui-card ui-card--padded">
            <div className="mx-auto max-w-4xl">
              <div className="flex items-start gap-3">
                <SkeletonBar className="h-8 w-8 shrink-0 rounded-full" />
                <div className="min-w-0 flex-1">
                  <h2 className="ui-section-label">{textBar("w-56")}</h2>
                  <p className="mt-1 text-sm leading-6 text-muted-foreground">{textBar("w-full")}{textBar("w-4/5")}</p>
                </div>
              </div>
              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                <SkeletonBar className="h-[88px] rounded-xl" />
                <SkeletonBar className="h-[88px] rounded-xl" />
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

export function BookingCardSkeleton() {
  return (
    <article data-static-shell="booking-card" aria-busy="true" className="ui-card ui-card--flush ui-card--padded flex flex-col gap-[14px]">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <Skeleton className="w-16 h-16 rounded-sm border border-border" />
          <div className="space-y-2">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-4 w-32" />
            <div className="flex gap-2">
              <Skeleton className="h-4 w-16 rounded-sm" />
              <Skeleton className="h-4 w-20" />
            </div>
          </div>
        </div>
        <div className="flex flex-col md:items-end gap-4">
          <Skeleton className="h-10 w-48 rounded-sm" />
          <div className="flex gap-2 w-full md:w-auto">
            <Skeleton className="h-8 w-24 rounded-sm flex-1 md:flex-none" />
            <Skeleton className="h-8 w-24 rounded-sm flex-1 md:flex-none" />
          </div>
        </div>
      </div>
    </article>
  );
}
