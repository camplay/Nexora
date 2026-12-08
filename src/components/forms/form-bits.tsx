"use client";

import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";

export type ActionState = { ok?: boolean; error?: string; message?: string; fieldErrors?: Record<string, string>; link?: string; tenantId?: string };

export function SubmitButton({ children, pendingText, variant, size, disabled, ariaLabel, title }: {
  children: React.ReactNode;
  pendingText?: string;
  variant?: React.ComponentProps<typeof Button>["variant"];
  size?: React.ComponentProps<typeof Button>["size"];
  disabled?: boolean;
  /** For icon-only buttons. */
  ariaLabel?: string;
  title?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={variant} size={size} disabled={pending || disabled} aria-busy={pending} aria-label={ariaLabel} title={title}>
      {pending && pendingText ? pendingText : children}
    </Button>
  );
}

export function FormMessage({ state }: { state: ActionState }) {
  if (state.error) return <p role="alert" className="text-label text-destructive">{state.error}</p>;
  if (state.message) return <p role="status" className="text-label text-success">{state.message}</p>;
  return null;
}
