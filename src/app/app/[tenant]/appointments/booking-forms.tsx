"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormMessage, SubmitButton, type ActionState } from "@/components/forms/form-bits";
import { formatDuration, formatTimeInZone, isoToTimeInZone, SLOT_INTERVALS, WEEKDAYS, type BookingSettings } from "@/lib/booking";
import { cn } from "@/lib/utils";
import {
  addBlockedAction,
  addHoursAction,
  createAppointmentAction,
  createServiceAction,
  deleteAppointmentAction,
  deleteBlockedAction,
  deleteHoursAction,
  deleteServiceAction,
  moveServiceAction,
  openTimesAction,
  saveSettingsAction,
  setStatusAction,
  setWeekHoursAction,
  updateAppointmentAction,
  updateServiceAction,
} from "./actions";

export const selectClass =
  "h-10 w-full rounded-xl border border-input bg-card px-3 text-body shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25 disabled:opacity-60";

type Option = { id: string; name: string };

function useResetOnSuccess(state: ActionState) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) ref.current?.reset();
  }, [state]);
  return ref;
}

function Hidden({ values }: { values: Record<string, string> }) {
  return (
    <>
      {Object.entries(values).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
    </>
  );
}

// ---------------------------------------------------------------- services

type ServiceValues = {
  id: string;
  name: string;
  description: string | null;
  duration_min: number;
  buffer_before_min: number;
  buffer_after_min: number;
  price_cents: number | null;
  is_bookable: boolean;
};

export function ServiceForm({ slug, service }: { slug: string; service?: ServiceValues }) {
  const [state, action] = useActionState<ActionState, FormData>(service ? updateServiceAction : createServiceAction, {});
  const ref = useResetOnSuccess(service ? {} : state);
  const fe = state.fieldErrors ?? {};
  const p = service ? `svc-${service.id}` : "svc-new";
  return (
    <form ref={ref} action={action} className="grid gap-4" noValidate>
      <Hidden values={{ slug, ...(service ? { serviceId: service.id } : {}) }} />
      <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
        <Field label="Service name" htmlFor={`${p}-name`} error={fe.name}>
          <Input id={`${p}-name`} name="name" defaultValue={service?.name} autoComplete="off" aria-invalid={!!fe.name} />
        </Field>
        <Field label="Price" htmlFor={`${p}-price`} error={fe.price} hint="Optional, in dollars">
          <Input id={`${p}-price`} name="price" inputMode="decimal" defaultValue={service?.price_cents != null ? (service.price_cents / 100).toFixed(2) : ""} autoComplete="off" aria-invalid={!!fe.price} />
        </Field>
      </div>
      <Field label="Description" htmlFor={`${p}-description`} error={fe.description} hint="Shown to customers when they book">
        <Textarea id={`${p}-description`} name="description" rows={2} defaultValue={service?.description ?? ""} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Length (minutes)" htmlFor={`${p}-duration`} error={fe.duration_min}>
          <Input id={`${p}-duration`} name="duration_min" type="number" min={5} max={1440} step={5} defaultValue={service?.duration_min ?? 60} aria-invalid={!!fe.duration_min} />
        </Field>
        <Field label="Time before (minutes)" htmlFor={`${p}-before`} error={fe.buffer_before_min} hint="Travel or setup">
          <Input id={`${p}-before`} name="buffer_before_min" type="number" min={0} max={240} step={5} defaultValue={service?.buffer_before_min ?? 0} />
        </Field>
        <Field label="Time after (minutes)" htmlFor={`${p}-after`} error={fe.buffer_after_min} hint="Cleanup or travel">
          <Input id={`${p}-after`} name="buffer_after_min" type="number" min={0} max={240} step={5} defaultValue={service?.buffer_after_min ?? 0} />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-label font-medium">
        <input type="checkbox" name="is_bookable" defaultChecked={service?.is_bookable ?? true} className="size-4 accent-primary" />
        Customers can book this online
      </label>
      <FormMessage state={state} />
      <div>
        <SubmitButton pendingText="Saving…">{service ? "Save service" : "Add service"}</SubmitButton>
      </div>
    </form>
  );
}

export function ServiceRowActions({ slug, service, first, last }: { slug: string; service: { id: string; name: string }; first: boolean; last: boolean }) {
  const [moveState, moveAction] = useActionState<ActionState, FormData>(moveServiceAction, {});
  const [delState, delAction] = useActionState<ActionState, FormData>(deleteServiceAction, {});
  const err = moveState.error || delState.error;
  return (
    <div className="flex items-center gap-1">
      <form action={moveAction}>
        <Hidden values={{ slug, serviceId: service.id, direction: "up" }} />
        <SubmitButton variant="ghost" size="icon-sm" disabled={first} ariaLabel={`Move ${service.name} up`} title="Move up">
          <ArrowUp className="size-4" aria-hidden />
        </SubmitButton>
      </form>
      <form action={moveAction}>
        <Hidden values={{ slug, serviceId: service.id, direction: "down" }} />
        <SubmitButton variant="ghost" size="icon-sm" disabled={last} ariaLabel={`Move ${service.name} down`} title="Move down">
          <ArrowDown className="size-4" aria-hidden />
        </SubmitButton>
      </form>
      <form
        action={delAction}
        onSubmit={(e) => {
          if (!window.confirm(`Delete ${service.name}? Past appointments keep its name.`)) e.preventDefault();
        }}
      >
        <Hidden values={{ slug, serviceId: service.id }} />
        <SubmitButton variant="ghost" size="icon-sm" ariaLabel={`Delete ${service.name}`} title="Delete service">
          <Trash2 className="size-4" aria-hidden />
        </SubmitButton>
      </form>
      {err && <span role="alert" className="text-caption text-destructive">{err}</span>}
    </div>
  );
}

// ---------------------------------------------------------------- hours

export function WeekHoursForm({ slug, days, start, end }: { slug: string; days: number[]; start: string; end: string }) {
  const [state, action] = useActionState<ActionState, FormData>(setWeekHoursAction, {});
  const fe = state.fieldErrors ?? {};
  return (
    <form
      action={action}
      className="grid gap-4"
      onSubmit={(e) => {
        if (!window.confirm("Replace all your booking hours with these?")) e.preventDefault();
      }}
    >
      <Hidden values={{ slug }} />
      <fieldset className="grid gap-2">
        <legend className="mb-2 text-label font-medium">Days you take bookings</legend>
        <div className="flex flex-wrap gap-2">
          {WEEKDAYS.map((d) => (
            <label key={d.n} className="flex items-center gap-2 rounded-md border px-3 py-2 text-label has-[:checked]:border-primary has-[:checked]:bg-primary/5">
              <input type="checkbox" name={`day${d.n}`} defaultChecked={days.includes(d.n)} className="size-4 accent-primary" />
              {d.short}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid max-w-md grid-cols-2 gap-4">
        <Field label="From" htmlFor="week-start" error={fe.start}>
          <Input id="week-start" name="start" type="time" step={900} defaultValue={start} />
        </Field>
        <Field label="Until" htmlFor="week-end" error={fe.end}>
          <Input id="week-end" name="end" type="time" step={900} defaultValue={end} />
        </Field>
      </div>
      <FormMessage state={state} />
      <div>
        <SubmitButton variant="outline" pendingText="Saving…">Set these hours</SubmitButton>
      </div>
    </form>
  );
}

export function AddHoursForm({ slug }: { slug: string }) {
  const [state, action] = useActionState<ActionState, FormData>(addHoursAction, {});
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} className="grid gap-3">
      <Hidden values={{ slug }} />
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
        <Field label="Day" htmlFor="add-weekday">
          <select id="add-weekday" name="weekday" className={selectClass} defaultValue="1">
            {WEEKDAYS.map((d) => (
              <option key={d.n} value={d.n}>{d.label}</option>
            ))}
          </select>
        </Field>
        <Field label="From" htmlFor="add-start" error={fe.start}>
          <Input id="add-start" name="start" type="time" step={900} defaultValue="09:00" />
        </Field>
        <Field label="Until" htmlFor="add-end" error={fe.end}>
          <Input id="add-end" name="end" type="time" step={900} defaultValue="17:00" />
        </Field>
        <SubmitButton variant="outline" pendingText="Adding…">Add hours</SubmitButton>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function DeleteHoursButton({ slug, hoursId, label }: { slug: string; hoursId: string; label: string }) {
  const [state, action] = useActionState<ActionState, FormData>(deleteHoursAction, {});
  return (
    <form action={action} className="flex items-center">
      <Hidden values={{ slug, hoursId }} />
      <SubmitButton variant="ghost" size="icon-sm" ariaLabel={`Remove ${label}`} title="Remove these hours">
        <Trash2 className="size-4" aria-hidden />
      </SubmitButton>
      {state.error && <span role="alert" className="text-caption text-destructive">{state.error}</span>}
    </form>
  );
}

export function BlockedForm({ slug }: { slug: string }) {
  const [state, action] = useActionState<ActionState, FormData>(addBlockedAction, {});
  const ref = useResetOnSuccess(state);
  const fe = state.fieldErrors ?? {};
  return (
    <form ref={ref} action={action} className="grid gap-3" noValidate>
      <Hidden values={{ slug }} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="From" htmlFor="blk-start" error={fe.starts_on}>
          <Input id="blk-start" name="starts_on" type="date" aria-invalid={!!fe.starts_on} />
        </Field>
        <Field label="Until" htmlFor="blk-end" error={fe.ends_on} hint="Leave empty for one day">
          <Input id="blk-end" name="ends_on" type="date" aria-invalid={!!fe.ends_on} />
        </Field>
        <Field label="Reason" htmlFor="blk-reason" hint="Only your team sees this">
          <Input id="blk-reason" name="reason" autoComplete="off" />
        </Field>
      </div>
      <FormMessage state={state} />
      <div>
        <SubmitButton variant="outline" pendingText="Saving…">Block these dates</SubmitButton>
      </div>
    </form>
  );
}

export function DeleteBlockedButton({ slug, blockedId, label }: { slug: string; blockedId: string; label: string }) {
  const [state, action] = useActionState<ActionState, FormData>(deleteBlockedAction, {});
  return (
    <form action={action} className="flex items-center">
      <Hidden values={{ slug, blockedId }} />
      <SubmitButton variant="ghost" size="icon-sm" ariaLabel={`Unblock ${label}`} title="Unblock">
        <Trash2 className="size-4" aria-hidden />
      </SubmitButton>
      {state.error && <span role="alert" className="text-caption text-destructive">{state.error}</span>}
    </form>
  );
}

export function SettingsForm({ slug, settings }: { slug: string; settings: BookingSettings }) {
  const [state, action] = useActionState<ActionState, FormData>(saveSettingsAction, {});
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} className="grid gap-4" noValidate>
      <Hidden values={{ slug }} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Start times every" htmlFor="set-step" error={fe.slot_interval_min}>
          <select id="set-step" name="slot_interval_min" defaultValue={String(settings.slot_interval_min)} className={selectClass}>
            {SLOT_INTERVALS.map((n) => (
              <option key={n} value={n}>{formatDuration(n)}</option>
            ))}
          </select>
        </Field>
        <Field label="Book up to (days ahead)" htmlFor="set-ahead" error={fe.max_days_ahead}>
          <Input id="set-ahead" name="max_days_ahead" type="number" min={1} max={365} defaultValue={settings.max_days_ahead} />
        </Field>
        <Field label="Minimum notice (hours)" htmlFor="set-notice" error={fe.min_notice_hours} hint="How soon a customer can book">
          <Input id="set-notice" name="min_notice_hours" type="number" min={0} max={336} step={0.5} defaultValue={settings.min_notice_min / 60} />
        </Field>
        <Field label="Changes allowed until (hours before)" htmlFor="set-cancel" error={fe.cancel_notice_hours} hint="After this, customers must call you">
          <Input id="set-cancel" name="cancel_notice_hours" type="number" min={0} max={336} step={0.5} defaultValue={settings.cancel_notice_min / 60} />
        </Field>
      </div>
      <FormMessage state={state} />
      <div>
        <SubmitButton pendingText="Saving…">Save booking rules</SubmitButton>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- appointments

type ServiceOption = { id: string; name: string; duration_min: number };
type AppointmentValues = {
  id: string;
  contact_id: string;
  service_id: string | null;
  service_name: string;
  starts_at: string;
  ends_at: string;
  address: string | null;
  notes: string | null;
  assigned_to: string | null;
};

export function AppointmentForm({
  slug,
  timeZone,
  contacts,
  services,
  members,
  appointment,
  defaultContactId,
  defaultDate,
}: {
  slug: string;
  timeZone: string;
  contacts: Option[];
  services: ServiceOption[];
  members: Option[];
  appointment?: AppointmentValues;
  defaultContactId?: string;
  defaultDate: string;
}) {
  const [state, action] = useActionState<ActionState, FormData>(appointment ? updateAppointmentAction : createAppointmentAction, {});
  const fe = state.fieldErrors ?? {};
  const initialService = appointment ? (appointment.service_id ?? "") : (services[0]?.id ?? "");
  const [serviceId, setServiceId] = useState(initialService);
  const [date, setDate] = useState(appointment ? isoDate(appointment.starts_at, timeZone) : defaultDate);
  const [time, setTime] = useState(appointment ? isoToTimeInZone(appointment.starts_at, timeZone) : "09:00");
  const [duration, setDuration] = useState(
    appointment
      ? String(Math.round((new Date(appointment.ends_at).getTime() - new Date(appointment.starts_at).getTime()) / 60_000))
      : String(services[0]?.duration_min ?? 60),
  );
  const [openFor, setOpenFor] = useState<{ key: string; times: string[] | null } | null>(null);
  const openKey = serviceId && date ? `${serviceId}|${date}` : null;

  // Suggest open times for the chosen service and day.
  useEffect(() => {
    if (!openKey) return;
    const [sid, day] = openKey.split("|");
    let live = true;
    openTimesAction(slug, sid, day)
      .then((r) => {
        if (live) setOpenFor({ key: openKey, times: "times" in r ? r.times : null });
      })
      .catch(() => {
        if (live) setOpenFor({ key: openKey, times: null });
      });
    return () => {
      live = false;
    };
  }, [slug, openKey]);
  const loading = !!openKey && openFor?.key !== openKey;
  const open = !loading && openFor ? openFor.times : null;

  const p = appointment ? `ap-${appointment.id}` : "ap-new";
  return (
    <form action={action} className="grid gap-5" noValidate>
      <Hidden values={{ slug, ...(appointment ? { appointmentId: appointment.id, contactId: appointment.contact_id } : {}) }} />
      {!appointment && (
        <Field label="Customer" htmlFor={`${p}-contact`} error={fe.contactId}>
          <select id={`${p}-contact`} name="contactId" defaultValue={defaultContactId ?? ""} className={selectClass} aria-invalid={!!fe.contactId}>
            <option value="" disabled>Pick a customer…</option>
            {contacts.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </Field>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Service" htmlFor={`${p}-service`} error={fe.serviceId}>
          <select
            id={`${p}-service`}
            name="serviceId"
            value={serviceId}
            onChange={(e) => {
              setServiceId(e.target.value);
              const s = services.find((x) => x.id === e.target.value);
              if (s) setDuration(String(s.duration_min));
            }}
            className={selectClass}
          >
            {services.map((s) => (
              <option key={s.id} value={s.id}>{s.name} ({formatDuration(s.duration_min)})</option>
            ))}
            <option value="">Something else…</option>
          </select>
        </Field>
        {serviceId === "" ? (
          <Field label="What's the job?" htmlFor={`${p}-sname`} error={fe.serviceName}>
            <Input id={`${p}-sname`} name="serviceName" defaultValue={appointment && !appointment.service_id ? appointment.service_name : ""} autoComplete="off" aria-invalid={!!fe.serviceName} />
          </Field>
        ) : (
          <input type="hidden" name="serviceName" value="" />
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Date" htmlFor={`${p}-date`} error={fe.date}>
          <Input id={`${p}-date`} name="date" type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-invalid={!!fe.date} />
        </Field>
        <Field label="Start time" htmlFor={`${p}-time`} error={fe.time}>
          <Input id={`${p}-time`} name="time" type="time" step={300} value={time} onChange={(e) => setTime(e.target.value)} aria-invalid={!!fe.time} />
        </Field>
        <Field label="Length (minutes)" htmlFor={`${p}-duration`} error={fe.duration}>
          <Input id={`${p}-duration`} name="duration" type="number" min={5} max={1440} step={5} value={duration} onChange={(e) => setDuration(e.target.value)} />
        </Field>
      </div>
      {serviceId && (
        <div className="grid gap-2 empty:hidden" aria-live="polite">
          {(loading || open) && (
            <p className="text-caption text-muted-foreground">
              {loading ? "Checking open times…" : open && open.length ? "Open times that day (tap to use one):" : "No open times inside your booking hours that day. You can still pick any free time."}
            </p>
          )}
          {open && open.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {open.map((s) => {
                const t = isoToTimeInZone(s, timeZone);
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setTime(t)}
                    aria-pressed={t === time}
                    className={cn(
                      "rounded-md border px-2.5 py-1 text-label tabular-nums transition-colors hover:bg-muted",
                      t === time && "border-primary bg-primary text-primary-foreground hover:bg-primary/90",
                    )}
                  >
                    {formatTimeInZone(s, timeZone)}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
      <Field label="Address" htmlFor={`${p}-address`} hint="Leave empty to use the customer's address">
        <Input id={`${p}-address`} name="address" defaultValue={appointment?.address ?? ""} autoComplete="off" />
      </Field>
      {members.length > 0 && (
        <Field label="Assigned to" htmlFor={`${p}-assigned`} error={fe.assignedTo}>
          <select id={`${p}-assigned`} name="assignedTo" defaultValue={appointment?.assigned_to ?? ""} className={selectClass}>
            <option value="">Nobody yet</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>{m.name}</option>
            ))}
          </select>
        </Field>
      )}
      <Field label="Notes for your team" htmlFor={`${p}-notes`} error={fe.notes}>
        <Textarea id={`${p}-notes`} name="notes" rows={3} defaultValue={appointment?.notes ?? ""} />
      </Field>
      <FormMessage state={state} />
      <div>
        <SubmitButton pendingText="Saving…">{appointment ? "Save changes" : "Book appointment"}</SubmitButton>
      </div>
    </form>
  );
}

function isoDate(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

export function StatusActions({ slug, appointmentId, contactId, status }: { slug: string; appointmentId: string; contactId: string; status: string }) {
  const [state, action] = useActionState<ActionState, FormData>(setStatusAction, {});
  const [cancelling, setCancelling] = useState(false);
  const hidden = { slug, appointmentId, contactId };
  if (status !== "scheduled") {
    return (
      <form action={action} className="grid gap-2">
        <Hidden values={{ ...hidden, status: "scheduled" }} />
        <div>
          <SubmitButton variant="outline" pendingText="Saving…">Mark as scheduled again</SubmitButton>
        </div>
        <FormMessage state={state} />
      </form>
    );
  }
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-2">
        <form action={action}>
          <Hidden values={{ ...hidden, status: "completed" }} />
          <SubmitButton pendingText="Saving…">Mark completed</SubmitButton>
        </form>
        <form action={action}>
          <Hidden values={{ ...hidden, status: "no_show" }} />
          <SubmitButton variant="outline" pendingText="Saving…">Mark no-show</SubmitButton>
        </form>
        {!cancelling && <Button variant="outline" onClick={() => setCancelling(true)}>Cancel appointment</Button>}
      </div>
      {cancelling && (
        <form action={action} className="grid gap-3 rounded-lg border p-3">
          <Hidden values={{ ...hidden, status: "cancelled" }} />
          <Field label="Reason" htmlFor={`cancel-${appointmentId}`} hint="Optional, for your records">
            <Input id={`cancel-${appointmentId}`} name="reason" autoComplete="off" />
          </Field>
          <div className="flex flex-wrap gap-2">
            <SubmitButton variant="destructive" pendingText="Cancelling…">Cancel appointment</SubmitButton>
            <Button variant="ghost" onClick={() => setCancelling(false)}>Keep it</Button>
          </div>
        </form>
      )}
      <FormMessage state={state} />
    </div>
  );
}

export function DeleteAppointmentButton({ slug, appointmentId, contactId }: { slug: string; appointmentId: string; contactId: string }) {
  const [state, action] = useActionState<ActionState, FormData>(deleteAppointmentAction, {});
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!window.confirm("Delete this appointment? It disappears from the calendar. To keep a record, cancel it instead.")) e.preventDefault();
      }}
      className="grid gap-2"
    >
      <Hidden values={{ slug, appointmentId, contactId }} />
      <div>
        <SubmitButton variant="outline" pendingText="Deleting…">
          <Trash2 className="size-4" aria-hidden /> Delete appointment
        </SubmitButton>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
