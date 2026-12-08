"use client";

import { useEffect, useId, useRef, useState } from "react";
import { UTM_KEYS, type SiteFormResult } from "@/lib/site-form";

/**
 * The contact form on client websites. Sends to /api/site-form, which saves the message
 * into the business's CRM and emails the owner. Styled only with the site's theme variables.
 */

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      reset: (id?: string) => void;
      remove: (id?: string) => void;
    };
  }
}

const TURNSTILE_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

function loadTurnstile(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  return new Promise((resolve, reject) => {
    let script = document.querySelector<HTMLScriptElement>(`script[src="${TURNSTILE_SRC}"]`);
    if (!script) {
      script = document.createElement("script");
      script.src = TURNSTILE_SRC;
      script.async = true;
      document.head.appendChild(script);
    }
    script.addEventListener("load", () => resolve());
    script.addEventListener("error", () => reject(new Error("turnstile")));
  });
}

const input =
  "w-full rounded-[calc(var(--site-radius)*0.6)] border border-[var(--site-text)]/20 bg-[var(--site-bg)] px-4 py-3 text-base text-[var(--site-text)] outline-none transition focus:border-[var(--site-primary)] focus:ring-4 focus:ring-[var(--site-primary)]/20 aria-[invalid=true]:border-red-600";

export function SiteContactForm({
  siteId,
  basePath,
  heading,
  turnstileSiteKey,
  turnstileHosts,
  preview,
}: {
  siteId: string;
  basePath: string;
  heading: string;
  /** Site key plus the hostnames it is registered for; elsewhere the widget is skipped. */
  turnstileSiteKey: string | null;
  turnstileHosts: string[];
  preview: boolean;
}) {
  const id = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const widgetRef = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const [token, setToken] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [hostAllowed, setHostAllowed] = useState(false);
  useEffect(() => {
    const h = window.location.hostname.toLowerCase();
    // Reading the hostname needs the browser, so this runs after the first render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHostAllowed(turnstileHosts.some((t) => h === t || h.endsWith(`.${t}`)));
  }, [turnstileHosts]);
  const useTurnstile = !!turnstileSiteKey && hostAllowed && !preview;

  useEffect(() => {
    if (!useTurnstile || !turnstileSiteKey || status === "sent") return;
    let cancelled = false;
    loadTurnstile()
      .then(() => {
        if (cancelled || !widgetRef.current || !window.turnstile || widgetId.current) return;
        widgetId.current = window.turnstile.render(widgetRef.current, {
          sitekey: turnstileSiteKey,
          action: "contact",
          appearance: "interaction-only",
          callback: (t: string) => setToken(t),
          "expired-callback": () => setToken(""),
          "error-callback": () => setToken(""),
        });
      })
      .catch(() => setError("The spam check couldn't load. Please call us instead, or try again later."));
    return () => {
      cancelled = true;
      if (widgetId.current && window.turnstile) window.turnstile.remove(widgetId.current);
      widgetId.current = null;
    };
  }, [useTurnstile, turnstileSiteKey, status]);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (preview || status === "sending") return;
    const form = new FormData(e.currentTarget);
    const params = new URLSearchParams(window.location.search);
    const utm: Record<string, string> = {};
    for (const k of UTM_KEYS) {
      const v = params.get(k);
      if (v) utm[k] = v.slice(0, 300);
    }
    if (document.referrer && !document.referrer.startsWith(window.location.origin)) utm.referrer = document.referrer.slice(0, 300);
    const path = window.location.pathname;
    const page = basePath && path.startsWith(basePath) ? path.slice(basePath.length) || "/" : path;

    setStatus("sending");
    setError(null);
    setFieldErrors({});
    let result: SiteFormResult;
    try {
      const res = await fetch("/api/site-form", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          siteId,
          name: form.get("name"),
          email: form.get("email"),
          phone: form.get("phone"),
          message: form.get("message"),
          website: form.get("website"),
          page,
          utm,
          turnstileToken: token,
        }),
      });
      result = (await res.json()) as SiteFormResult;
    } catch {
      result = { ok: false, error: "Your message didn't go through. Check your connection and try again, or call us." };
    }
    if (result.ok) {
      setStatus("sent");
      formRef.current?.reset();
      return;
    }
    setStatus("idle");
    setError(result.error);
    setFieldErrors(result.fieldErrors ?? {});
    if (widgetId.current && window.turnstile) {
      window.turnstile.reset(widgetId.current);
      setToken("");
    }
  }

  if (status === "sent") {
    return (
      <div role="status" className="rounded-[var(--site-radius)] border border-[var(--site-text)]/10 bg-[var(--site-bg)] p-8 text-center">
        <p className="font-[family-name:var(--site-font-heading)] text-2xl font-bold">Thanks! We got your message.</p>
        <p className="mt-2 opacity-80">We&rsquo;ll get back to you soon.</p>
        <button type="button" onClick={() => setStatus("idle")} className="mt-6 font-semibold text-[var(--site-primary)] underline underline-offset-4">
          Send another message
        </button>
      </div>
    );
  }

  const err = (k: string) => fieldErrors[k];
  const field = (name: string, label: string, el: React.ReactElement, hint?: string) => (
    <div className="grid content-start gap-1.5">
      <label htmlFor={`${id}-${name}`} className="font-semibold">{label}</label>
      {el}
      {err(name) ? (
        <p id={`${id}-${name}-error`} className="text-sm font-medium text-red-700">{err(name)}</p>
      ) : hint ? (
        <p className="text-sm opacity-70">{hint}</p>
      ) : null}
    </div>
  );
  const describedBy = (name: string) => (err(name) ? `${id}-${name}-error` : undefined);

  return (
    <form
      ref={formRef}
      onSubmit={onSubmit}
      noValidate
      aria-label={heading}
      className="relative grid gap-5 rounded-[var(--site-radius)] border border-[var(--site-text)]/10 bg-[var(--site-bg)] p-6 shadow-sm sm:p-8"
    >
      <p className="font-[family-name:var(--site-font-heading)] text-2xl font-bold">{heading}</p>
      {field("name", "Name", <input id={`${id}-name`} name="name" autoComplete="name" required maxLength={160} className={input} aria-invalid={!!err("name")} aria-describedby={describedBy("name")} />)}
      <div className="grid gap-5 sm:grid-cols-2">
        {field("phone", "Phone", <input id={`${id}-phone`} name="phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={40} className={input} aria-invalid={!!err("phone")} aria-describedby={describedBy("phone")} />)}
        {field("email", "Email", <input id={`${id}-email`} name="email" type="email" autoComplete="email" maxLength={254} className={input} aria-invalid={!!err("email")} aria-describedby={describedBy("email")} />)}
      </div>
      {field(
        "message",
        "How can we help?",
        <textarea id={`${id}-message`} name="message" rows={5} required maxLength={5000} className={input} aria-invalid={!!err("message")} aria-describedby={describedBy("message")} />,
      )}
      {/* Honeypot: hidden from people and screen readers; bots tend to fill it. */}
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label htmlFor={`${id}-website`}>Website</label>
        <input id={`${id}-website`} name="website" tabIndex={-1} autoComplete="off" />
      </div>
      {useTurnstile && <div ref={widgetRef} />}
      {error && <p role="alert" className="font-medium text-red-700">{error}</p>}
      <div className="flex flex-wrap items-center gap-4">
        <button
          type="submit"
          disabled={preview || status === "sending"}
          className="rounded-[var(--site-radius)] bg-[var(--site-primary)] px-6 py-3 text-base font-semibold text-[var(--site-on-primary)] transition hover:brightness-110 disabled:opacity-60"
        >
          {status === "sending" ? "Sending…" : "Send message"}
        </button>
        {preview && <p className="text-sm opacity-70">This is a preview. The form sends once the site is live.</p>}
      </div>
    </form>
  );
}
