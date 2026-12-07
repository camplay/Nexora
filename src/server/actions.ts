import "server-only";
import type { z } from "zod";
import type { ActionState } from "@/components/forms/form-bits";

/** Turns a Zod error into the first message per field, for forms. */
export function fieldErrors(error: z.ZodError): ActionState {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    out[key] ??= issue.message;
  }
  return { error: "Check the highlighted fields.", fieldErrors: out };
}

export function formToObject(form: FormData, keys: readonly string[]) {
  return Object.fromEntries(keys.map((k) => [k, (form.get(k) as string | null) ?? undefined]));
}

export function errorMessage(e: unknown) {
  return e instanceof Error ? e.message : "Something went wrong. Please try again.";
}
