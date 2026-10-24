import { Skeleton } from '../ui/Skeleton';
import './relocation.css';

/**
 * The dashboard's grid of cards while its data (or, on /my-journey, its code) loads. It lives apart
 * from RelocationDashboardView so the journey page can draw it as the Suspense fallback without
 * pulling the whole dashboard into its own chunk; the stylesheet comes with it, so the skeleton and
 * the finished cards sit in the same grid and nothing jumps when they replace it.
 */
export function RelocationDashboardSkeleton() {
  return (
    <div className="reloc-grid" aria-busy="true">
      {Array.from({ length: 6 }, (_, index) => (
        <div key={index} className={`ui-card reloc-card${index === 0 ? ' reloc-card--wide' : ''}`}>
          <Skeleton className="h-5 w-40 rounded" />
          <Skeleton className="h-3 w-full rounded" />
          <Skeleton className="h-3 w-5/6 rounded" />
          <Skeleton className="h-10 w-full rounded-xl" />
        </div>
      ))}
    </div>
  );
}
