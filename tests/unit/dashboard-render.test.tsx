import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ActivityCard, AttentionCard, PerformanceCard, PipelineCard, ScheduleCard, SetupCard, TodayTiles,
} from "@/components/dashboard/overview";
import type { Attention, Performance } from "@/server/services/dashboard";

const base = "/app/acme";
const tz = "America/Boise";
const empty: Attention = {
  appointmentsToday: { count: 0, items: [] },
  unread: { count: 0, items: [] },
  overdue: { count: 0, items: [] },
  approvals: null,
};

describe("Overview parts", () => {
  it("shows an empty business as zeros and next steps, never sample data", () => {
    const html = renderToStaticMarkup(
      <>
        <TodayTiles data={empty} basePath={base} />
        <ScheduleCard data={empty} basePath={base} timeZone={tz} />
        <AttentionCard data={empty} basePath={base} timeZone={tz} />
        <PipelineCard data={null} basePath={base} />
        <ActivityCard items={[]} basePath={base} timeZone={tz} />
      </>,
    );
    expect(html).toContain("No appointments today.");
    expect(html).toContain("You&#x27;re all caught up.");
    expect(html).toContain("No open leads right now.");
    // Viewers (approvals null) get no AI tile.
    expect(html).not.toContain("AI waiting for you");
  });

  it("links each item to the real record", () => {
    const data: Attention = {
      appointmentsToday: { count: 1, items: [{ id: "ap1", service_name: "Furnace tune-up", starts_at: "2026-12-09T17:00:00Z", status: "scheduled", contact: { id: "c1", name: "Dana Lee" } }] },
      unread: { count: 3, items: [{ id: "cv1", phone: "+12085550100", last_message_at: "2026-12-09T16:00:00Z", last_message_preview: "Are you coming?", unread_count: 2, contact: null }] },
      overdue: { count: 1, items: [{ id: "t1", title: "Call back", due_at: "2026-12-07T16:00:00Z", contact: { id: "c2", name: "Sam" } }] },
      approvals: 2,
    };
    const html = renderToStaticMarkup(
      <>
        <TodayTiles data={data} basePath={base} />
        <ScheduleCard data={data} basePath={base} timeZone={tz} />
        <AttentionCard data={data} basePath={base} timeZone={tz} />
      </>,
    );
    expect(html).toContain(`href="${base}/appointments/ap1"`);
    expect(html).toContain(`href="${base}/conversations?c=cv1"`);
    expect(html).toContain(`href="${base}/contacts/c2"`);
    expect(html).toContain(`href="${base}/ai/approvals"`);
    expect(html).toContain("10:00 AM");
    expect(html).toContain("(208) 555-0100");
    expect(html).toContain("And 2 more.");
  });

  it("shows numbers only to people who may see them", () => {
    const perf: Performance = { days: 30, kpis: null, visitsByDay: [], visits: 0, previousVisits: 0 };
    const staffHtml = renderToStaticMarkup(<PerformanceCard data={perf} basePath={base} />);
    expect(staffHtml).not.toContain("Value won");
    expect(staffHtml).toContain("No visits recorded yet");
    const adminHtml = renderToStaticMarkup(
      <PerformanceCard basePath={base} data={{ ...perf, kpis: [{ key: "won_value", label: "Value won", value: 250000, previous: 100000, format: "money" }] }} />,
    );
    expect(adminHtml).toContain("$2,500");
    expect(adminHtml).toContain("+$1,500 vs the 30 days before");
  });

  it("hides the set-up card once everything is done", () => {
    const step = { key: "site" as const, label: "Publish your website", detail: "", segment: "websites" };
    expect(renderToStaticMarkup(<SetupCard steps={[{ ...step, done: true }]} basePath={base} />)).toBe("");
    expect(renderToStaticMarkup(<SetupCard steps={[{ ...step, done: false }]} basePath={base} />)).toContain("0 of 1 done");
  });
});
