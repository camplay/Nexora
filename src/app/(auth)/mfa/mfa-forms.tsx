"use client";

import { useActionState, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { startEnrollment, verifyCode, type CodeState, type EnrollResult } from "./actions";

export function CodeForm({ factorId, next, submitLabel = "Continue" }: { factorId: string; next?: string; submitLabel?: string }) {
  const [state, action, pending] = useActionState<CodeState, FormData>(verifyCode, {});
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="factorId" value={factorId} />
      <input type="hidden" name="next" value={next ?? ""} />
      <div className="space-y-2">
        <Label htmlFor="code">6-digit code</Label>
        <Input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus />
      </div>
      {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
      <Button type="submit" className="w-full" disabled={pending}>{submitLabel}</Button>
    </form>
  );
}

export function EnrollForm({ next }: { next?: string }) {
  const [setup, setSetup] = useState<EnrollResult | null>(null);
  const [pending, start] = useTransition();
  if (!setup?.factorId) {
    return (
      <div className="space-y-4">
        {setup?.error && <p role="alert" className="text-sm text-destructive">{setup.error}</p>}
        <Button className="w-full" disabled={pending} onClick={() => start(async () => setSetup(await startEnrollment()))}>
          Set up authenticator app
        </Button>
      </div>
    );
  }
  return (
    <div className="space-y-5">
      <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
        <li>Open Google Authenticator, 1Password, Authy or a similar app.</li>
        <li>Scan this code, or type the setup key.</li>
        <li>Enter the 6-digit code the app shows.</li>
      </ol>
      {/* eslint-disable-next-line @next/next/no-img-element -- Supabase returns the QR code as an inline SVG data URL */}
      <img src={setup.qrCode} alt="QR code for your authenticator app" width={180} height={180} className="mx-auto rounded-md border bg-white p-2" />
      <p className="break-all text-center font-mono text-xs text-muted-foreground">{setup.secret}</p>
      <CodeForm factorId={setup.factorId} next={next} submitLabel="Turn on two-step sign-in" />
    </div>
  );
}
