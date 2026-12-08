"use client";

import { useCallback, useEffect, useState } from "react";
import { SlotPicker, useSlots } from "./booking-widget";

/**
 * The page behind a customer's "change or cancel" link. Every action posts the link's
 * secret to /api/booking/manage; the database decides whether it's still allowed.
 */

const button =
  "rounded-[var(--site-radius)] bg-[var(--site-primary)] px-6 py-3 text-base font-semibold text-[var(--site-on-primary)] transition hover:brightness-110 disabled:opacity-60";
const secondary =
  "rounded-[var(--site-radius)] border border-[var(--site-text)]/20 px-6 py-3 text-base font-semibold transition hover:border-[var(--site-primary)] disabled:opacity-60";

type Props = {
  token: string;
  serviceName: string;
  startsAt: string;
  status: string;
  timezone: string;
  businessName: string;
  businessPhone: string | null;
  canChange: boolean;
  canReschedule: boolean;
  cancelNoticeHours: number;
};

function dayKey(iso: string | Date, tz: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}
function when(iso: string, tz: string) {
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "long", month: "long", day: "numeric" }).format(d);
  const time = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(d);
  return `${day} at ${time}`;
}
function addDays(date: string, n: number) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

async function post(body: Record<string, unknown>) {
  const res = await fetch("/api/booking/manage", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return (await res.json()) as { ok: boolean; error?: string; slots?: string[]; startsAt?: string; slotTaken?: boolean };
}

export function ManageAppointment(p: Props) {
  const [startsAt, setStartsAt] = useState(p.startsAt);
  const [status, setStatus] = useState(p.status);
  const [mode, setMode] = useState<"view" | "reschedule" | "cancel">("view");
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const today = dayKey(new Date(), p.timezone);
  const [start, setStart] = useState(today);

  const load = useCallback(async (from: string, days: number) => {
    const r = await post({ action: "slots", token: p.token, from, days });
    if (!r.ok) throw new Error(r.error ?? "Couldn't load open times.");
    return r.slots ?? [];
  }, [p.token]);
  const { byDay, error: slotError, fetchRange } = useSlots(load, p.timezone);
  useEffect(() => {
    if (mode === "reschedule") void fetchRange(start, 14);
  }, [mode, start, fetchRange]);

  const phoneLink = p.businessPhone && (
    <a href={`tel:${p.businessPhone.replace(/[^\d+]/g, "")}`} className="font-semibold text-[var(--site-primary)] underline underline-offset-4">{p.businessPhone}</a>
  );

  async function reschedule() {
    if (!selected) return;
    setBusy(true);
    setError(null);
    const r = await post({ action: "reschedule", token: p.token, startsAt: selected }).catch(() => ({ ok: false, error: "That didn't go through. Please try again." }) as const);
    setBusy(false);
    if (r.ok && "startsAt" in r && r.startsAt) {
      setStartsAt(r.startsAt);
      setMode("view");
      setSelected(null);
      setNotice("Done! Your appointment has moved.");
      return;
    }
    setError(r.error ?? "That didn't go through.");
    if ("slotTaken" in r && r.slotTaken) {
      setSelected(null);
      void fetchRange(start, 14);
    }
  }

  async function cancel(form: FormData) {
    setBusy(true);
    setError(null);
    const r = await post({ action: "cancel", token: p.token, reason: String(form.get("reason") ?? "") || undefined }).catch(
      () => ({ ok: false, error: "That didn't go through. Please try again." }) as const,
    );
    setBusy(false);
    if (r.ok) {
      setStatus("cancelled");
      setMode("view");
      setNotice("Your appointment is cancelled.");
      return;
    }
    setError(r.error ?? "That didn't go through.");
  }

  const changeable = p.canChange && status === "scheduled";
  return (
    <div className="grid gap-6 rounded-[var(--site-radius)] border border-[var(--site-text)]/10 bg-[var(--site-bg)] p-6 shadow-sm sm:p-8">
      <div className="grid gap-1">
        <p className="text-sm font-semibold uppercase tracking-wide opacity-60">{status === "cancelled" ? "Cancelled" : status === "scheduled" ? "Booked" : "Appointment"}</p>
        <p className={`font-[family-name:var(--site-font-heading)] text-2xl font-bold ${status === "cancelled" ? "line-through opacity-60" : ""}`}>{p.serviceName}</p>
        <p className="text-lg">{when(startsAt, p.timezone)}</p>
      </div>
      {notice && <p role="status" className="font-medium">{notice}</p>}
      {error && <p role="alert" className="font-medium text-red-700">{error}</p>}

      {mode === "view" && changeable && (
        <div className="flex flex-wrap gap-3">
          {p.canReschedule && <button type="button" className={button} onClick={() => { setNotice(null); setMode("reschedule"); }}>Change time</button>}
          <button type="button" className={secondary} onClick={() => { setNotice(null); setMode("cancel"); }}>Cancel appointment</button>
        </div>
      )}
      {mode === "view" && !changeable && status === "scheduled" && (
        <p className="opacity-80">
          Changes online close {p.cancelNoticeHours} {p.cancelNoticeHours === 1 ? "hour" : "hours"} before the appointment.{phoneLink && <> Please call {p.businessName} at {phoneLink}.</>}
        </p>
      )}

      {mode === "reschedule" && (
        <div className="grid gap-5">
          <SlotPicker
            tz={p.timezone}
            start={start}
            byDay={byDay}
            error={slotError}
            selected={selected}
            onSelect={setSelected}
            onPage={(from) => setStart(from < today ? today : from)}
            canGoBack={start > today}
            maxDate={addDays(today, 365)}
          />
          <div className="flex flex-wrap gap-3">
            <button type="button" className={button} disabled={!selected || busy} onClick={reschedule}>
              {busy ? "Saving…" : selected ? `Move to ${when(selected, p.timezone)}` : "Pick a new time"}
            </button>
            <button type="button" className={secondary} onClick={() => setMode("view")}>Keep current time</button>
          </div>
        </div>
      )}

      {mode === "cancel" && (
        <form action={cancel} className="grid gap-4">
          <div className="grid gap-1.5">
            <label htmlFor="cancel-reason" className="font-semibold">Reason (optional)</label>
            <input id="cancel-reason" name="reason" maxLength={500} className="w-full rounded-[calc(var(--site-radius)*0.6)] border border-[var(--site-text)]/20 bg-[var(--site-bg)] px-4 py-3 text-base outline-none focus:border-[var(--site-primary)]" />
          </div>
          <div className="flex flex-wrap gap-3">
            <button type="submit" className={button} disabled={busy}>{busy ? "Cancelling…" : "Yes, cancel it"}</button>
            <button type="button" className={secondary} onClick={() => setMode("view")}>Keep appointment</button>
          </div>
        </form>
      )}
      {phoneLink && mode === "view" && changeable && <p className="text-sm opacity-70">Questions? Call {p.businessName} at {phoneLink}.</p>}
    </div>
  );
}
