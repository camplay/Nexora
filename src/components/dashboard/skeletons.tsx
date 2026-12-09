import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** Placeholders sized like the Overview parts, so nothing jumps when data arrives. */
export function TilesSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:gap-4" aria-hidden>
      {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[6.5rem] rounded-xl" />)}
    </div>
  );
}

export function CardSkeleton({ className }: { className?: string }) {
  return <Skeleton aria-hidden className={cn("h-72 rounded-xl", className)} />;
}

export function OverviewSkeleton() {
  return (
    <div className="flex flex-col gap-4 lg:gap-6" aria-busy="true" aria-label="Loading overview">
      <TilesSkeleton />
      <div className="grid gap-4 lg:grid-cols-2 lg:gap-6"><CardSkeleton /><CardSkeleton /></div>
      <CardSkeleton className="h-80" />
    </div>
  );
}
