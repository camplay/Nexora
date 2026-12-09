import { Skeleton } from "@/components/ui/skeleton";
import { PageContainer } from "./page-header";

/**
 * Shown inside the app shell the moment a link is clicked, while the next screen's data loads
 * (used by loading.tsx). Shaped like a typical screen: a title, a row of controls, a list.
 */
export function PageSkeleton() {
  return (
    <PageContainer aria-busy="true" aria-label="Loading">
      <div className="mb-6 grid gap-2 lg:mb-8">
        <Skeleton className="h-8 w-48 md:h-9" />
        <Skeleton className="h-4 w-full max-w-sm" />
      </div>
      <div className="grid gap-4">
        <Skeleton className="h-10 w-full max-w-md" />
        <div className="grid gap-px overflow-hidden rounded-xl border">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-14 rounded-none" />
          ))}
        </div>
      </div>
    </PageContainer>
  );
}
