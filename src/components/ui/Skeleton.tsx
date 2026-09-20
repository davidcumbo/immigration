import { cn } from "../../lib/utils";
import { Bookmark, CheckCircle2, Languages, MessageCircle, MoreHorizontal, Repeat2, Share2 } from "lucide-react";

interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {}

export function Skeleton({ className, ...props }: SkeletonProps) {
  return (
    <div
      className={cn("animate-pulse rounded-sm bg-surface-2", className)}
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

export function ProfileSkeleton() {
  return (
    <section data-static-shell="profile-card" aria-busy="true" className="space-y-[14px]">
      {/* Same height as the real cover it stands in for (ProfilePage / BusinessPage,
          which in turn track the group banner in ChatGroupPage). */}
      <div className="ui-card ui-card--flush h-32 md:h-48 w-full relative">
        <Skeleton className="w-full h-full" />
        <div className="absolute -bottom-12 left-8">
          <Skeleton className="w-24 h-24 rounded-full border-4 border-surface" />
        </div>
      </div>
      <div className="pt-16 px-8 space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-96" />
        <div className="flex gap-3">
          <button type="button" disabled className="ui-pill ui-pill--primary ui-pill--keep-label disabled:opacity-60">Seguir</button>
          <button type="button" disabled className="ui-pill ui-pill--keep-label disabled:opacity-60">Mensagem</button>
        </div>
      </div>
      <nav aria-label="Seções do perfil" className="flex overflow-x-auto border-y border-border bg-surface px-4">
        {['Publicações', 'Sobre', 'Reposts'].map((label) => <button key={label} type="button" disabled className="min-h-12 px-4 text-sm font-bold text-muted-foreground">{label}</button>)}
      </nav>
    </section>
  );
}

export function StaticRouteShell() {
  return (
    <main data-static-shell="route" aria-busy="true" className="min-h-[70vh] bg-background text-foreground">
      <div className="mx-auto w-full max-w-6xl px-4 py-6">
        <header className="mb-6 flex min-h-14 items-center justify-between border-b border-border pb-4">
          <div className="space-y-2"><Skeleton className="h-6 w-40" /><Skeleton className="h-3 w-64 max-w-[65vw]" /></div>
          <button type="button" disabled className="ui-pill ui-pill--keep-label disabled:opacity-60">Opções</button>
        </header>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="space-y-4 lg:col-span-8"><PostSkeleton /><PostSkeleton /></section>
          <aside className="hidden space-y-4 lg:col-span-4"><div className="ui-card ui-card--flush ui-card--padded min-h-48 space-y-3"><Skeleton className="h-5 w-32" /><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-4/5" /></div></aside>
        </div>
      </div>
    </main>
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

export function JourneySkeleton() {
  return (
    <div data-static-shell="journey" aria-busy="true" className="min-h-screen bg-background">
      <header className="bg-surface dark:bg-background border-b border-border p-4">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Skeleton className="w-12 h-12 rounded-full" />
            <div className="space-y-2">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-3 w-24" />
            </div>
          </div>
          <div className="hidden md:flex gap-4">
            <Skeleton className="h-10 w-48 rounded-sm" />
            <div className="space-y-2 w-48">
              <Skeleton className="h-2 w-full" />
              <Skeleton className="h-4 w-full" />
            </div>
          </div>
        </div>
      </header>
      <div className="max-w-7xl mx-auto p-4 md:p-8 space-y-[14px]">
        <div className="ui-segmented flex gap-1 overflow-hidden">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-12 flex-1 rounded-sm" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="space-y-[14px]">
            <Skeleton className="h-64 rounded-sm border border-border" />
            <Skeleton className="h-48 rounded-sm border border-border" />
          </div>
          <div className="lg:col-span-2 space-y-8">
            <Skeleton className="h-32 rounded-sm border border-border" />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <Skeleton className="h-48 rounded-sm border border-border" />
              <Skeleton className="h-48 rounded-sm border border-border" />
            </div>
            <Skeleton className="h-96 rounded-sm border border-border" />
          </div>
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
