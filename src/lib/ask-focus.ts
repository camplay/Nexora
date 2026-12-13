/**
 * Which record a screen is about, so "Ask Nexora" can answer questions like "what's the
 * latest with this customer?". Pure: used by the launcher (client) and checked again by the
 * server, which only reads the record as the signed-in person.
 */

export type AskFocusKind = "contact" | "conversation" | "appointment";
export type AskFocus = { kind: AskFocusKind; id: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const FOCUS_LABELS: Record<AskFocusKind, string> = {
  contact: "this customer",
  conversation: "this conversation",
  appointment: "this appointment",
};

/** The record behind a dashboard URL, or null. `search` is the query string, with or without "?". */
export function focusFromLocation(pathname: string, search = ""): AskFocus | null {
  const m = /^\/app\/[a-z0-9-]+\/(contacts|appointments)\/([^/?#]+)\/?$/.exec(pathname);
  if (m && UUID.test(m[2])) return { kind: m[1] === "contacts" ? "contact" : "appointment", id: m[2].toLowerCase() };
  if (/^\/app\/[a-z0-9-]+\/conversations\/?$/.test(pathname)) {
    const c = new URLSearchParams(search).get("c");
    if (c && UUID.test(c)) return { kind: "conversation", id: c.toLowerCase() };
  }
  return null;
}

/** Validates a focus sent by the browser. */
export function parseFocus(value: unknown): AskFocus | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if ((v.kind !== "contact" && v.kind !== "conversation" && v.kind !== "appointment") || typeof v.id !== "string" || !UUID.test(v.id)) return null;
  return { kind: v.kind, id: v.id.toLowerCase() };
}
