"use client";

import { readStoredTouch } from "@/lib/marketing/touch";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { BookingOptions, BookingResult, BookingService } from "@/lib/booking";
import { loadTurnstile } from "./turnstile";

/**
 * Online booking on client websites: pick a service, a day, a time, then enter contact
 * details. Talks to /api/booking, which re-checks everything in the database. Times are
 * always shown in the business's own time zone. Styled only with the site's theme variables.
 */

const input =
  "w-full rounded-[calc(var(--site-radius)*0.6)] border border-[var(--site-text)]/20 bg-[var(--site-bg)] px-4 py-3 text-base text-[var(--site-text)] outline-none transition focus:border-[var(--site-primary)] focus:ring-4 focus:ring-[var(--site-primary)]/20 aria-[invalid=true]:border-red-600";
const chip =
  "rounded-[calc(var(--site-radius)*0.6)] border border-[var(--site-text)]/20 px-3 py-2.5 text-base font-medium transition hover:border-[var(--site-primary)] aria-pressed:border-[var(--site-primary)] aria-pressed:bg-[var(--site-primary)] aria-pressed:text-[var(--site-on-primary)] disabled:opacity-40";
const primaryButton =
  "rounded-[var(--site-radius)] bg-[var(--site-primary)] px-6 py-3 text-base font-semibold text-[var(--site-on-primary)] transition hover:brightness-110 disabled:opacity-60";
const DAYS_PER_PAGE = 14;

function dayKey(iso: string | Date, tz: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}
function addDays(date: string, n: number) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
function dayLabel(date: string, opts: Intl.DateTimeFormatOptions) {
  const [y, m, d] = date.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...opts }).format(new Date(Date.UTC(y, m - 1, d, 12)));
}
function timeLabel(iso: string, tz: string) {
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}
function zoneName(tz: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "long" }).formatToParts(new Date());
  return parts.find((p) => p.type === "timeZoneName")?.value ?? tz;
}
function duration(min: number) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? (m ? `${h} hr ${m} min` : `${h} hr`) : `${m} min`;
}
function price(cents: number | null) {
  if (cents == null) return null;
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
}

/** Loads open times for a range of days and groups them by the business's calendar day. */
export function useSlots(load: (from: string, days: number) => Promise<string[]>, tz: string | null) {
  const [byDay, setByDay] = useState<Map<string, string[]> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fetchRange = useCallback(
    async (from: string, days: number) => {
      if (!tz) return;
      setByDay(null);
      setError(null);
      try {
        const slots = await load(from, days);
        const m = new Map<string, string[]>();
        for (const s of slots) {
          const k = dayKey(s, tz);
          m.set(k, [...(m.get(k) ?? []), s]);
        }
        setByDay(m);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn't load open times.");
        setByDay(new Map());
      }
    },
    [load, tz],
  );
  return { byDay, error, fetchRange };
}

/** Day buttons then time buttons, shared by booking and rescheduling. */
export function SlotPicker({
  tz,
  start,
  byDay,
  error,
  selected,
  onSelect,
  onPage,
  canGoBack,
  maxDate,
}: {
  tz: string;
  start: string;
  byDay: Map<string, string[]> | null;
  error: string | null;
  selected: string | null;
  onSelect: (iso: string) => void;
  onPage: (from: string) => void;
  canGoBack: boolean;
  maxDate: string;
}) {
  const days = Array.from({ length: DAYS_PER_PAGE }, (_, i) => addDays(start, i)).filter((d) => d <= maxDate);
  const firstOpen = byDay ? days.find((d) => (byDay.get(d)?.length ?? 0) > 0) ?? null : null;
  const [day, setDay] = useState<string | null>(null);
  const activeDay = day && byDay?.get(day)?.length ? day : firstOpen;
  const times = activeDay ? (byDay?.get(activeDay) ?? []) : [];
  const next = addDays(start, DAYS_PER_PAGE);

  return (
    <div className="grid gap-5">
      <div className="flex items-center justify-between gap-3">
        <p className="font-semibold">{dayLabel(start, { month: "long", day: "numeric" })} – {dayLabel(days[days.length - 1] ?? start, { month: "long", day: "numeric" })}</p>
        <div className="flex gap-2">
          <button type="button" className={chip} onClick={() => onPage(addDays(start, -DAYS_PER_PAGE))} disabled={!canGoBack} aria-label="Earlier dates">‹</button>
          <button type="button" className={chip} onClick={() => onPage(next)} disabled={next > maxDate} aria-label="Later dates">›</button>
        </div>
      </div>
      {byDay === null ? (
        <p role="status" className="opacity-70">Finding open times…</p>
      ) : error ? (
        <p role="alert" className="font-medium text-red-700">{error}</p>
      ) : !firstOpen ? (
        <p className="opacity-80">No open times in these two weeks. Try later dates, or call us.</p>
      ) : (
        <>
          <div role="group" aria-label="Day" className="grid grid-cols-4 gap-2 sm:grid-cols-7">
            {days.map((d) => {
              const n = byDay.get(d)?.length ?? 0;
              return (
                <button key={d} type="button" className={`${chip} grid gap-0.5 px-1 text-center`} disabled={n === 0} aria-pressed={d === activeDay} aria-label={dayLabel(d, { weekday: "long", month: "long", day: "numeric" })} onClick={() => setDay(d)}>
                  <span className="text-sm opacity-80">{dayLabel(d, { weekday: "short" })}</span>
                  <span className="text-lg tabular-nums">{dayLabel(d, { day: "numeric" })}</span>
                </button>
              );
            })}
          </div>
          <div role="group" aria-label={`Times on ${activeDay ? dayLabel(activeDay, { weekday: "long", month: "long", day: "numeric" }) : ""}`} className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {times.map((t) => (
              <button key={t} type="button" className={`${chip} tabular-nums`} aria-pressed={t === selected} onClick={() => onSelect(t)}>
                {timeLabel(t, tz)}
              </button>
            ))}
          </div>
          <p className="text-sm opacity-70">Times are in {zoneName(tz)}.</p>
        </>
      )}
    </div>
  );
}

export function BookingWidget({
  siteId,
  phone,
  turnstileSiteKey,
  turnstileHosts,
  preview,
}: {
  siteId: string;
  phone: string | null;
  turnstileSiteKey: string | null;
  turnstileHosts: string[];
  preview: boolean;
}) {
  const id = useId();
  const topRef = useRef<HTMLDivElement>(null);
  const [options, setOptions] = useState<BookingOptions | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [service, setService] = useState<BookingService | null>(null);
  const [start, setStart] = useState<string | null>(null);
  const [slot, setSlot] = useState<string | null>(null);
  const [step, setStep] = useState<"service" | "time" | "details" | "done">("service");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState<Extract<BookingResult, { ok: true }> | null>(null);
  const [token, setToken] = useState("");
  const widgetRef = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const [hostAllowed, setHostAllowed] = useState(false);

  useEffect(() => {
    let live = true;
    fetch(`/api/booking?site=${siteId}`)
      .then(async (r) => (r.ok ? ((await r.json()) as BookingOptions) : null))
      .catch(() => null)
      .then((o) => {
        if (!live) return;
        if (!o || !o.has_hours || o.services.length === 0) setUnavailable(true);
        else {
          setOptions(o);
          setStart(dayKey(new Date(), o.timezone));
          if (o.services.length === 1) {
            setService(o.services[0]);
            setStep("time");
          }
        }
      });
    const h = window.location.hostname.toLowerCase();
    // Reading the hostname needs the browser, so this runs after the first render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHostAllowed(turnstileHosts.some((t) => h === t || h.endsWith(`.${t}`)));
    return () => {
      live = false;
    };
  }, [siteId, turnstileHosts]);

  const tz = options?.timezone ?? null;
  const loadSlots = useCallback(
    async (from: string, days: number) => {
      if (!service) return [];
      const r = await fetch(`/api/booking/slots?site=${siteId}&service=${service.id}&from=${from}&days=${days}`);
      const body = (await r.json()) as { slots?: string[]; error?: string };
      if (!r.ok) throw new Error(body.error ?? "Couldn't load open times.");
      return body.slots ?? [];
    },
    [siteId, service],
  );
  const { byDay, error: slotError, fetchRange } = useSlots(loadSlots, tz);

  useEffect(() => {
    if (step === "time" && service && start) void fetchRange(start, DAYS_PER_PAGE);
  }, [step, service, start, fetchRange]);

  const useTurnstile = !!turnstileSiteKey && hostAllowed && !preview && step === "details";
  useEffect(() => {
    if (!useTurnstile || !turnstileSiteKey) return;
    let cancelled = false;
    loadTurnstile()
      .then(() => {
        if (cancelled || !widgetRef.current || !window.turnstile || widgetId.current) return;
        widgetId.current = window.turnstile.render(widgetRef.current, {
          sitekey: turnstileSiteKey,
          action: "booking",
          appearance: "interaction-only",
          callback: (t: string) => setToken(t),
          "expired-callback": () => setToken(""),
          "error-callback": () => setToken(""),
        });
      })
      .catch(() => setError("The spam check couldn't load. Please call us to book."));
    return () => {
      cancelled = true;
      if (widgetId.current && window.turnstile) window.turnstile.remove(widgetId.current);
      widgetId.current = null;
    };
  }, [useTurnstile, turnstileSiteKey]);

  function go(next: typeof step) {
    setStep(next);
    setError(null);
    topRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (preview || sending || !service || !slot) return;
    const form = new FormData(e.currentTarget);
    setSending(true);
    setError(null);
    setFieldErrors({});
    let result: BookingResult;
    try {
      const res = await fetch("/api/booking", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          siteId,
          serviceId: service.id,
          startsAt: slot,
          name: form.get("name"),
          phone: form.get("phone"),
          email: form.get("email"),
          address: form.get("address"),
          notes: form.get("notes"),
          smsOptIn: form.get("smsOptIn") === "on",
          website: form.get("website"),
          touch: readStoredTouch(),
          turnstileToken: token,
        }),
      });
      result = (await res.json()) as BookingResult;
    } catch {
      result = { ok: false, error: "The booking didn't go through. Check your connection and try again, or call us." };
    }
    setSending(false);
    if (result.ok) {
      setDone(result);
      go("done");
      return;
    }
    if (widgetId.current && window.turnstile) {
      window.turnstile.reset(widgetId.current);
      setToken("");
    }
    if (result.slotTaken) {
      setSlot(null);
      go("time");
      setError(result.error);
      return;
    }
    setError(result.error);
    setFieldErrors(result.fieldErrors ?? {});
  }

  const shell = "grid gap-6 rounded-[var(--site-radius)] border border-[var(--site-text)]/10 bg-[var(--site-bg)] p-6 shadow-sm sm:p-8";

  if (unavailable) {
    return (
      <div className={shell}>
        <p className="text-lg">
          {preview ? "Online booking shows here once you add services and booking hours in Appointments, and the site is published." : "To book a time, please give us a call."}
        </p>
        {!preview && phone && (
          <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className={`${primaryButton} w-fit`}>Call {phone}</a>
        )}
      </div>
    );
  }
  if (!options || !tz || !start) {
    return <div className={shell}><p role="status" className="opacity-70">Loading booking…</p></div>;
  }

  const today = dayKey(new Date(), tz);
  const maxDate = addDays(today, options.max_days_ahead);
  const summary = service && (
    <p className="opacity-80">
      <span className="font-semibold">{service.name}</span> · {duration(service.duration_min)}
      {slot && <> · {dayLabel(dayKey(slot, tz), { weekday: "long", month: "long", day: "numeric" })} at {timeLabel(slot, tz)}</>}
    </p>
  );

  if (step === "done" && done) {
    return (
      <div ref={topRef} role="status" className={`${shell} text-center`}>
        <p className="font-[family-name:var(--site-font-heading)] text-2xl font-bold">You’re booked!</p>
        <p className="text-lg">
          {done.serviceName} on {dayLabel(dayKey(done.startsAt, done.timezone), { weekday: "long", month: "long", day: "numeric" })} at {timeLabel(done.startsAt, done.timezone)}.
        </p>
        <p className="opacity-80">Save this link to change or cancel your appointment:</p>
        <a href={done.manageUrl} className="break-all font-semibold text-[var(--site-primary)] underline underline-offset-4">{done.manageUrl}</a>
      </div>
    );
  }

  const err = (k: string) => fieldErrors[k];
  const describedBy = (k: string) => (err(k) ? `${id}-${k}-error` : undefined);
  const field = (name: string, label: string, el: React.ReactElement, hint?: string) => (
    <div className="grid content-start gap-1.5">
      <label htmlFor={`${id}-${name}`} className="font-semibold">{label}</label>
      {el}
      {err(name) ? <p id={`${id}-${name}-error`} className="text-sm font-medium text-red-700">{err(name)}</p> : hint ? <p className="text-sm opacity-70">{hint}</p> : null}
    </div>
  );

  return (
    <div ref={topRef} className={shell}>
      <ol className="flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold" aria-label="Steps">
        {(["service", "time", "details"] as const).map((s, i) => (
          <li key={s} aria-current={step === s ? "step" : undefined} className="opacity-50 aria-[current=step]:text-[var(--site-primary)] aria-[current=step]:opacity-100">
            {i + 1}. {s === "service" ? "Service" : s === "time" ? "Time" : "Your details"}
          </li>
        ))}
      </ol>

      {error && <p role="alert" className="font-medium text-red-700">{error}</p>}

      {step === "service" && (
        <div role="group" aria-label="Service" className="grid gap-3">
          {options.services.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={service?.id === s.id}
              onClick={() => {
                setService(s);
                setSlot(null);
                go("time");
              }}
              className="grid gap-1 rounded-[calc(var(--site-radius)*0.6)] border border-[var(--site-text)]/15 p-4 text-left transition hover:border-[var(--site-primary)] aria-pressed:border-[var(--site-primary)]"
            >
              <span className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-lg font-semibold">{s.name}</span>
                <span className="opacity-80">{[duration(s.duration_min), price(s.price_cents)].filter(Boolean).join(" · ")}</span>
              </span>
              {s.description && <span className="opacity-80">{s.description}</span>}
            </button>
          ))}
        </div>
      )}

      {step === "time" && service && (
        <>
          {summary}
          <SlotPicker
            tz={tz}
            start={start}
            byDay={byDay}
            error={slotError}
            selected={slot}
            onSelect={(t) => {
              setSlot(t);
              go("details");
            }}
            onPage={(from) => setStart(from < today ? today : from)}
            canGoBack={start > today}
            maxDate={maxDate}
          />
          {options.services.length > 1 && (
            <button type="button" onClick={() => go("service")} className="w-fit font-semibold text-[var(--site-primary)] underline underline-offset-4">
              Change service
            </button>
          )}
        </>
      )}

      {step === "details" && service && slot && (
        <form onSubmit={onSubmit} noValidate aria-label="Your details" className="relative grid gap-5">
          {summary}
          <button type="button" onClick={() => go("time")} className="-mt-3 w-fit text-sm font-semibold text-[var(--site-primary)] underline underline-offset-4">
            Pick a different time
          </button>
          {field("name", "Name", <input id={`${id}-name`} name="name" autoComplete="name" required maxLength={160} className={input} aria-invalid={!!err("name")} aria-describedby={describedBy("name")} />)}
          <div className="grid gap-5 sm:grid-cols-2">
            {field("phone", "Mobile number", <input id={`${id}-phone`} name="phone" type="tel" inputMode="tel" autoComplete="tel" required maxLength={40} className={input} aria-invalid={!!err("phone")} aria-describedby={describedBy("phone")} />)}
            {field("email", "Email", <input id={`${id}-email`} name="email" type="email" autoComplete="email" maxLength={254} className={input} aria-invalid={!!err("email")} aria-describedby={describedBy("email")} />, "Optional")}
          </div>
          {field("address", "Service address", <input id={`${id}-address`} name="address" autoComplete="street-address" maxLength={300} className={input} aria-invalid={!!err("address")} aria-describedby={describedBy("address")} />, "Where should we come?")}
          {field("notes", "Anything we should know?", <textarea id={`${id}-notes`} name="notes" rows={3} maxLength={2000} className={input} aria-invalid={!!err("notes")} aria-describedby={describedBy("notes")} />, "Optional. Gate codes, pets, parking.")}
          <label className="flex items-start gap-3">
            <input type="checkbox" name="smsOptIn" className="mt-1 size-5 shrink-0 accent-[var(--site-primary)]" />
            <span className="text-sm">
              Text me a confirmation and reminders about this appointment. Message and data rates may apply. Reply STOP to opt out.
            </span>
          </label>
          <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
            <label htmlFor={`${id}-website`}>Website</label>
            <input id={`${id}-website`} name="website" tabIndex={-1} autoComplete="off" />
          </div>
          {useTurnstile && <div ref={widgetRef} />}
          <div className="flex flex-wrap items-center gap-4">
            <button type="submit" disabled={preview || sending} className={primaryButton}>
              {sending ? "Booking…" : "Book appointment"}
            </button>
            {preview && <p className="text-sm opacity-70">This is a preview. Booking works once the site is live.</p>}
          </div>
        </form>
      )}
    </div>
  );
}
