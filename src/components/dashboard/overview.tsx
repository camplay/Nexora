import { ActivityFeed } from "./activity-feed";
import { BookingsCard } from "./bookings-card";
import { MessagesCard } from "./messages-card";
import { PipelineCard } from "./pipeline-card";
import { StatCard } from "./stat-card";
import { TrafficChart } from "./traffic-chart";
import type { DashboardOverview } from "./types";

export function OverviewDashboard({ data, basePath }: { data: DashboardOverview; basePath: string }) {
  return (
    <div className="flex flex-col gap-4 lg:gap-6">
      <section aria-label="Key metrics" className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:gap-4 xl:grid-cols-5">
        {data.metrics.map((m, i) => (
          <StatCard key={m.key} metric={m} className={i === 0 ? "col-span-2 md:col-span-1" : undefined} />
        ))}
      </section>

      <div className="grid grid-cols-1 gap-4 lg:gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <TrafficChart data={data.daily} />
        </div>
        <PipelineCard stages={data.pipeline} href={`${basePath}/leads`} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:gap-6 lg:grid-cols-2 xl:grid-cols-3">
        <ActivityFeed items={data.activity} href={`${basePath}/contacts`} />
        <BookingsCard bookings={data.bookings} href={`${basePath}/appointments`} />
        <MessagesCard messages={data.messages} href={`${basePath}/conversations`} />
      </div>
    </div>
  );
}
