import { Skeleton } from "@/components/ui/skeleton";

export function OverviewSkeleton() {
  return (
    <div className="flex flex-col gap-4 lg:gap-6" aria-busy="true" aria-label="Loading overview">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:gap-4 xl:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-[7.5rem] rounded-xl" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:gap-6 xl:grid-cols-3">
        <Skeleton className="h-[22rem] rounded-xl xl:col-span-2" />
        <Skeleton className="h-[22rem] rounded-xl" />
      </div>
    </div>
  );
}
