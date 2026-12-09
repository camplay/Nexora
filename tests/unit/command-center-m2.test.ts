import { describe, expect, it } from "vitest";
import { parsePage } from "@/lib/crm";
import { NOTIFICATION_KINDS, NOTIFICATION_LABELS, shortAge } from "@/lib/notifications";
import {
  compareTimeline,
  formatTimelineCursor,
  isBefore,
  mergeTimeline,
  parseTimelineCursor,
  parseTimelineFilter,
  textTitle,
  timelineHref,
} from "@/lib/timeline";

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("timeline cursor", () => {
  it("round-trips and rejects junk", () => {
    const c = { at: "2026-12-09T06:58:42.123456+00:00", id: ID(1) };
    expect(parseTimelineCursor(formatTimelineCursor(c))).toEqual(c);
    expect(parseTimelineCursor("nope")).toBeNull();
    expect(parseTimelineCursor(`2026-12-09|${ID(1)}`)).toBeNull();
    expect(parseTimelineCursor(`2026-12-09T06:58:42Z|x"),id.gt.0`)).toBeNull();
    expect(parseTimelineCursor(["a"])).toBeNull();
  });

  it("orders by microseconds then id, newest first", () => {
    const a = { at: "2026-12-09T06:58:42.123456+00:00", id: ID(1) };
    const b = { at: "2026-12-09T06:58:42.123457+00:00", id: ID(1) };
    expect(compareTimeline(b, a)).toBeLessThan(0);
    const c = { at: a.at, id: ID(2) };
    expect(compareTimeline(c, a)).toBeLessThan(0);
    expect(isBefore(a, c)).toBe(true);
    expect(isBefore(c, a)).toBe(false);
    expect(isBefore(a, null)).toBe(true);
    // Same instant written two ways.
    expect(compareTimeline({ at: "2026-12-09T06:00:00Z", id: ID(1) }, { at: "2026-12-09T08:00:00+02:00", id: ID(1) })).toBe(0);
  });
});

describe("mergeTimeline", () => {
  const e = (min: number, n: number) => ({ at: `2026-12-09T10:${String(min).padStart(2, "0")}:00Z`, id: ID(n) });

  it("merges newest first and stops when every source is done", () => {
    const r = mergeTimeline([{ items: [e(50, 1), e(10, 2)], more: false }, { items: [e(30, 3)], more: false }], 10);
    expect(r.items.map((i) => i.id)).toEqual([ID(1), ID(3), ID(2)]);
    expect(r.next).toBeNull();
  });

  it("gives a cursor at the last entry shown when a source may have more", () => {
    const r = mergeTimeline([{ items: [e(50, 1), e(40, 2)], more: true }, { items: [e(45, 3), e(5, 4)], more: false }], 2);
    expect(r.items.map((i) => i.id)).toEqual([ID(1), ID(3)]);
    expect(r.next).toEqual({ at: e(45, 3).at, id: ID(3) });
  });

  it("pages through without gaps or repeats", () => {
    const a = Array.from({ length: 7 }, (_, i) => e(59 - i * 3, 100 + i));
    const b = Array.from({ length: 5 }, (_, i) => e(58 - i * 4, 200 + i));
    const fetch = (src: typeof a, cursor: ReturnType<typeof parseTimelineCursor>, limit: number) => {
      const rows = src.filter((x) => isBefore(x, cursor)).sort(compareTimeline).slice(0, limit);
      return { items: rows, more: rows.length === limit };
    };
    const seen: string[] = [];
    let cursor = null as ReturnType<typeof parseTimelineCursor>;
    for (let guard = 0; guard < 20; guard++) {
      const r = mergeTimeline([fetch(a, cursor, 3), fetch(b, cursor, 3)], 3);
      seen.push(...r.items.map((i) => i.id));
      if (!r.next) break;
      cursor = r.next;
    }
    const expected = [...a, ...b].sort(compareTimeline).map((x) => x.id);
    expect(seen).toEqual(expected);
  });
});

describe("timeline wording and links", () => {
  it("names texts plainly", () => {
    expect(textTitle({ direction: "inbound", kind: "inbound", status: "received" })).toBe("Text received");
    expect(textTitle({ direction: "outbound", kind: "manual", status: "delivered" })).toBe("Text sent");
    expect(textTitle({ direction: "outbound", kind: "reminder", status: "failed" })).toBe("Reminder texted (not delivered)");
  });

  it("keeps the filter and drops defaults", () => {
    expect(timelineHref("/app/x/contacts/1", "all", null)).toBe("/app/x/contacts/1#timeline");
    expect(timelineHref("/app/x/contacts/1", "texts", { at: "2026-12-09T10:00:00Z", id: ID(1) })).toBe(
      `/app/x/contacts/1?show=texts&before=${encodeURIComponent(`2026-12-09T10:00:00Z|${ID(1)}`)}#timeline`,
    );
    expect(parseTimelineFilter("texts")).toBe("texts");
    expect(parseTimelineFilter("drop table")).toBe("all");
  });
});

describe("contacts paging", () => {
  it("reads page numbers safely", () => {
    expect(parsePage("3")).toBe(3);
    expect(parsePage("0")).toBe(1);
    expect(parsePage("-2")).toBe(1);
    expect(parsePage("1e9")).toBe(1);
    expect(parsePage(undefined)).toBe(1);
  });
});

describe("notifications", () => {
  it("labels every kind", () => {
    for (const k of NOTIFICATION_KINDS) expect(NOTIFICATION_LABELS[k].label).toBeTruthy();
  });

  it("shows short ages", () => {
    const now = new Date("2026-12-09T12:00:00Z");
    expect(shortAge("2026-12-09T11:59:45Z", now)).toBe("now");
    expect(shortAge("2026-12-09T11:15:00Z", now)).toBe("45m");
    expect(shortAge("2026-12-09T02:00:00Z", now)).toBe("10h");
    expect(shortAge("2026-12-05T12:00:00Z", now)).toBe("4d");
    expect(shortAge("2026-12-10T12:00:00Z", now)).toBe("now");
  });
});
