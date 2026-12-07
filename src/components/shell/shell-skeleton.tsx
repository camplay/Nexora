import { Skeleton } from "@/components/ui/skeleton";

export function ShellSkeleton() {
  return (
    <div className="min-h-dvh md:pl-16 lg:pl-64" aria-busy="true">
      <div className="fixed inset-y-0 left-0 hidden w-16 border-r border-sidebar-border bg-sidebar md:block lg:w-64" />
      <div className="h-14 border-b" />
      <div className="mx-auto grid max-w-[90rem] grid-cols-2 gap-4 px-4 py-8 md:px-6 lg:px-8 xl:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-28 rounded-xl" />
        ))}
      </div>
    </div>
  );
}
