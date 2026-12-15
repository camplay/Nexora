/**
 * A business's own fields on customers and leads. Values are stored by field id in
 * contacts.custom / leads.custom; the database checks shape and size
 * (app.custom_values_ok), and this module checks each value against its field. Pure.
 */

export const FIELD_KINDS = ["text", "number", "date", "choice", "yes_no"] as const;
export type FieldKind = (typeof FIELD_KINDS)[number];
export const FIELD_KIND_LABELS: Record<FieldKind, string> = {
  text: "Text",
  number: "Number",
  date: "Date",
  choice: "Pick one",
  yes_no: "Yes or no",
};
export const FIELD_ENTITIES = ["contact", "lead"] as const;
export type FieldEntity = (typeof FIELD_ENTITIES)[number];
export const FIELD_ENTITY_LABELS: Record<FieldEntity, string> = { contact: "Customers", lead: "Leads" };
export const MAX_FIELDS = 30;

export type CustomField = { id: string; entity: FieldEntity; label: string; kind: FieldKind; options: string[]; position: number };
export type CustomValues = Record<string, string | number | boolean>;

/** Choices typed one per line or comma-separated: trimmed, deduped, 2 to 20. */
export function parseOptions(raw: string): string[] {
  const seen = new Set<string>();
  return raw.split(/[\n,]/).map((o) => o.trim().slice(0, 60)).filter((o) => o && !seen.has(o.toLowerCase()) && seen.add(o.toLowerCase())).slice(0, 20);
}

/** One submitted value for one field, or undefined to leave it blank. Throws with a plain message. */
export function parseValue(f: CustomField, raw: string | null | undefined): string | number | boolean | undefined {
  const v = (raw ?? "").trim();
  if (f.kind === "yes_no") return v === "yes" ? true : v === "no" ? false : undefined;
  if (!v) return undefined;
  switch (f.kind) {
    case "text":
      if (v.length > 500) throw new Error(`${f.label} is too long (500 characters at most).`);
      return v;
    case "number": {
      const n = Number(v.replace(/,/g, ""));
      if (!Number.isFinite(n) || Math.abs(n) > 1e12) throw new Error(`${f.label} needs a number.`);
      return n;
    }
    case "date":
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`))) throw new Error(`${f.label} needs a date.`);
      return v;
    case "choice":
      if (!f.options.includes(v)) throw new Error(`Pick one of the choices for ${f.label}.`);
      return v;
  }
}

/** All values for a record from a form, keeping values for fields that aren't shown (none are dropped silently). */
export function parseValues(fields: CustomField[], get: (name: string) => string | null, current: CustomValues): CustomValues {
  const next: CustomValues = { ...current };
  for (const f of fields) {
    const v = parseValue(f, get(`field_${f.id}`));
    if (v === undefined) delete next[f.id];
    else next[f.id] = v;
  }
  return next;
}

/** A value for display, or null when empty or no longer valid for its field. */
export function formatValue(f: CustomField, v: unknown): string | null {
  if (v === undefined || v === null || v === "") return null;
  if (f.kind === "yes_no") return typeof v === "boolean" ? (v ? "Yes" : "No") : null;
  if (f.kind === "number") return typeof v === "number" ? v.toLocaleString("en-US") : null;
  if (f.kind === "date" && typeof v === "string") {
    const d = new Date(`${v}T12:00:00Z`);
    return Number.isNaN(d.getTime()) ? null : new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(d);
  }
  return typeof v === "string" ? v : String(v);
}

/** Filled-in fields as "Label: value" lines, for AI context and exports. */
export function valueLines(fields: CustomField[], values: CustomValues | null | undefined): string[] {
  if (!values) return [];
  return fields.flatMap((f) => {
    const s = formatValue(f, values[f.id]);
    return s ? [`${f.label}: ${s}`] : [];
  });
}
