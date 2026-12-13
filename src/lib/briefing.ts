/**
 * Pure helpers for the morning briefing (agenda text the AI reads, date math). Unit-tested.
 * Appointments go to the AI with first names, services and times only.
 */

export type AgendaRow = { starts_at: string; ends_at: string; service: string; name: string | null };

/** The calendar day after YYYY-MM-DD. */
export function nextDay(day: string) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export function firstName(name: string | null) {
  const first = (name ?? "").trim().split(/\s+/)[0];
  return first ? first.slice(0, 40) : "a customer";
}

/** One line per appointment, in the business's time, with gaps under 15 minutes flagged. */
export function briefingAgendaText(rows: AgendaRow[], timeZone: string) {
  if (!rows.length) return "No appointments today.";
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" });
  const sorted = [...rows].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  return [`${sorted.length} appointment${sorted.length === 1 ? "" : "s"} today:`, ...sorted.map((a, i) => {
    const prev = sorted[i - 1];
    const gap = prev ? (Date.parse(a.starts_at) - Date.parse(prev.ends_at)) / 60_000 : null;
    const tight = gap !== null && gap < 15 ? (gap < 0 ? " (overlaps the one before)" : ` (only ${Math.round(gap)} min after the one before)`) : "";
    return `- ${fmt.format(new Date(a.starts_at))}–${fmt.format(new Date(a.ends_at))} ${a.service.slice(0, 80)} for ${firstName(a.name)}${tight}`;
  })].join("\n");
}
