import { cn } from "../../lib/utils";

interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {}

export function Skeleton({ className, ...props }: SkeletonProps) {
  return (
    <div
      className={cn("animate-pulse rounded-sm bg-[#272729]", className)}
      {...props}
    />
  );
}

export function PostSkeleton() {
  return (
    <div className="bg-[#1A1A1B] border border-[#343536] rounded-sm p-4 space-y-4">
      <div className="flex items-center gap-3">
        <Skeleton className="h-10 w-10 rounded-full" />
        <div className="space-y-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-3 w-20" />
        </div>
      </div>
      <Skeleton className="h-40 w-full rounded-sm" />
      <div className="flex gap-4">
        <Skeleton className="h-8 w-20 rounded-sm" />
        <Skeleton className="h-8 w-20 rounded-sm" />
      </div>
    </div>
  );
}

export function ProfileSkeleton() {
  return (
    <div className="space-y-6">
      <div className="h-48 w-full rounded-sm bg-[#1A1A1B] overflow-hidden relative border border-[#343536]">
        <Skeleton className="w-full h-full" />
        <div className="absolute -bottom-12 left-8">
          <Skeleton className="w-24 h-24 rounded-full border-4 border-[#1A1A1B]" />
        </div>
      </div>
      <div className="pt-16 px-8 space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-96" />
        <div className="flex gap-4">
          <Skeleton className="h-10 w-32 rounded-sm" />
          <Skeleton className="h-10 w-32 rounded-sm" />
        </div>
      </div>
    </div>
  );
}

export function CardSkeleton() {
  return (
    <div className="bg-[#1A1A1B] border border-[#343536] rounded-sm overflow-hidden">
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
    <div className="max-w-6xl mx-auto space-y-8 animate-pulse">
      <div className="flex items-center gap-4 mb-10">
        <Skeleton className="h-12 w-48" />
        <div className="ml-auto flex gap-2">
          <Skeleton className="h-10 w-24 rounded-sm" />
          <Skeleton className="h-10 w-24 rounded-sm" />
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Skeleton className="h-32 rounded-sm border border-[#343536]" />
        <Skeleton className="h-32 rounded-sm border border-[#343536]" />
        <Skeleton className="h-32 rounded-sm border border-[#343536]" />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 mt-12">
        <div className="lg:col-span-2">
          <Skeleton className="h-96 rounded-sm border border-[#343536]" />
        </div>
        <div className="space-y-6">
          <Skeleton className="h-64 rounded-sm border border-[#343536]" />
          <Skeleton className="h-64 rounded-sm border border-[#343536]" />
        </div>
      </div>
    </div>
  );
}

export function ConversationSkeleton() {
  return (
    <div className="w-full px-4 py-3 flex items-center gap-3 animate-pulse border-b border-[#343536]">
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
    <div className="space-y-6 animate-pulse">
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
    <div className="p-8 rounded-sm border border-[#343536] bg-[#1a1a1b] space-y-6 animate-pulse">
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
    </div>
  );
}

export function SearchResultSkeleton() {
  return (
    <div className="p-4 bg-[#1a1a1b] border border-[#343536] rounded-sm space-y-4 animate-pulse">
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
    <div className="bg-[#1a1a1b] rounded-sm overflow-hidden border border-[#343536] space-y-6 animate-pulse">
      <Skeleton className="h-64 w-full rounded-none" />
      <div className="p-6 space-y-4">
        <Skeleton className="h-3 w-1/3" />
        <Skeleton className="h-5 w-3/4" />
        <div className="flex justify-between items-center bg-[#272729] p-4 rounded-sm border border-[#343536]">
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
    </div>
  );
}

export function ScholarshipCardSkeleton() {
  return (
    <div className="bg-[#1a1a1b] rounded-sm overflow-hidden border border-[#343536] space-y-8 animate-pulse p-8 flex flex-col">
      <div className="flex items-center justify-between mb-8">
        <Skeleton className="w-14 h-14 rounded-sm" />
        <Skeleton className="h-8 w-24 rounded-sm" />
      </div>
      <div className="space-y-4">
        <Skeleton className="h-6 w-3/4" />
        <Skeleton className="h-3 w-1/4" />
      </div>
      <div className="grid grid-cols-2 gap-4 mt-8">
        <Skeleton className="h-16 rounded-sm border border-[#343536]" />
        <Skeleton className="h-16 rounded-sm border border-[#343536]" />
      </div>
      <div className="pt-6 border-t border-[#343536] mt-auto space-y-4">
        <Skeleton className="h-20 w-full rounded-sm" />
        <div className="flex justify-between items-center">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-10 w-32 rounded-sm" />
        </div>
      </div>
    </div>
  );
}

export function TurismoGridSkeleton() {
  return (
    <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 xl:grid-cols-10 gap-[1.5px] bg-white/5">
      {Array.from({ length: 40 }).map((_, i) => (
        <Skeleton key={i} className="aspect-square w-full rounded-none" />
      ))}
    </div>
  );
}

export function AdminDashboardSkeleton() {
  return (
    <div className="space-y-8 animate-pulse">
      <div className="grid grid-cols-2 md:grid-cols-6 gap-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="bg-[#242526] p-6 rounded-2xl border border-white/5 h-32 flex flex-col justify-between">
            <Skeleton className="w-10 h-10 rounded-xl" />
            <div className="space-y-2">
              <Skeleton className="h-2 w-16" />
              <Skeleton className="h-6 w-12" />
            </div>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <div className="bg-[#242526] p-8 rounded-2xl border border-white/5 h-[400px]">
          <Skeleton className="h-6 w-48 mb-6" />
          <Skeleton className="h-[300px] w-full" />
        </div>
        <div className="bg-[#242526] p-8 rounded-2xl border border-white/5 h-[400px]">
          <Skeleton className="h-6 w-48 mb-6" />
          <Skeleton className="h-[300px] w-full" />
        </div>
      </div>
    </div>
  );
}

export function SettingsSkeleton() {
  return (
    <div className="min-h-screen bg-[#18191a] text-white animate-pulse">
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
            <div className="bg-[#242526] border border-white/5 rounded-2xl p-8 space-y-8">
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
    <div className="bg-[#242526] border border-white/5 rounded-lg p-8 flex flex-col lg:flex-row gap-8 animate-pulse">
      <div className="lg:w-1/4 flex flex-col items-center lg:items-start border-b lg:border-b-0 lg:border-r border-white/5 pb-8 lg:pb-0 lg:pr-8">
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
        <div className="flex gap-6 pt-6 border-t border-white/5">
          <Skeleton className="h-10 w-32 rounded-md" />
          <Skeleton className="h-4 w-40" />
        </div>
      </div>
      <div className="lg:w-1/4 flex flex-col gap-4 justify-center">
        <Skeleton className="h-16 w-full rounded-lg" />
        <Skeleton className="h-12 w-full rounded-lg" />
      </div>
    </div>
  );
}

export function CommunityGroupSkeleton() {
  return (
    <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-8 flex flex-col h-full animate-pulse">
      <div className="flex items-center gap-6 mb-6">
        <Skeleton className="w-16 h-16 rounded-sm border border-[#343536]" />
        <div className="space-y-2">
          <Skeleton className="h-6 w-32" />
          <Skeleton className="h-3 w-20" />
        </div>
      </div>
      <div className="space-y-2 flex-1 mb-8">
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-3/4" />
      </div>
      <div className="flex items-center justify-between pt-6 border-t border-[#343536]">
        <div className="flex gap-4">
          <Skeleton className="h-4 w-16" />
          <Skeleton className="h-4 w-16" />
        </div>
        <Skeleton className="h-4 w-24" />
      </div>
    </div>
  );
}

export function JourneySkeleton() {
  return (
    <div className="min-h-screen bg-[#030303] animate-pulse">
      <header className="bg-[#1a1a1b] border-b border-[#343536] p-4">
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
      <div className="max-w-7xl mx-auto p-4 md:p-8 space-y-8">
        <div className="flex gap-1 overflow-hidden bg-[#1a1a1b] p-1 rounded-sm border border-[#343536]">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-12 flex-1 rounded-sm" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="space-y-8">
            <Skeleton className="h-64 rounded-sm border border-[#343536]" />
            <Skeleton className="h-48 rounded-sm border border-[#343536]" />
          </div>
          <div className="lg:col-span-2 space-y-8">
            <Skeleton className="h-32 rounded-sm border border-[#343536]" />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <Skeleton className="h-48 rounded-sm border border-[#343536]" />
              <Skeleton className="h-48 rounded-sm border border-[#343536]" />
            </div>
            <Skeleton className="h-96 rounded-sm border border-[#343536]" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function BookingCardSkeleton() {
  return (
    <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 flex flex-col gap-6 animate-pulse">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <Skeleton className="w-16 h-16 rounded-sm border border-[#343536]" />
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
    </div>
  );
}
