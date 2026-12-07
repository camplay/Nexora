"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sendMagicLink, signInWithPassword, type AuthFormState } from "./actions";

export function SignInForm({ next, allowCreate = false, defaultEmail = "" }: { next?: string; allowCreate?: boolean; defaultEmail?: string }) {
  const [mode, setMode] = useState<"password" | "link">(allowCreate ? "link" : "password");
  const [pwState, pwAction, pwPending] = useActionState<AuthFormState, FormData>(signInWithPassword, {});
  const [linkState, linkAction, linkPending] = useActionState<AuthFormState, FormData>(sendMagicLink, {});
  const state = mode === "password" ? pwState : linkState;

  return (
    <div className="space-y-6">
      <form action={mode === "password" ? pwAction : linkAction} className="space-y-4" noValidate>
        <input type="hidden" name="next" value={next ?? ""} />
        {allowCreate && <input type="hidden" name="allowCreate" value="1" />}
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" autoComplete="email" required defaultValue={defaultEmail} />
        </div>
        {mode === "password" && (
          <div className="space-y-2">
            <Label htmlFor="password">Password</Label>
            <Input id="password" name="password" type="password" autoComplete="current-password" required />
          </div>
        )}
        {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
        {state.message && <p role="status" className="text-sm text-muted-foreground">{state.message}</p>}
        <Button type="submit" className="w-full" disabled={pwPending || linkPending}>
          {mode === "password" ? "Sign in" : "Email me a sign-in link"}
        </Button>
      </form>
      {!allowCreate && (
        <button
          type="button"
          className="w-full text-center text-sm text-muted-foreground underline-offset-4 hover:underline"
          onClick={() => setMode(mode === "password" ? "link" : "password")}
        >
          {mode === "password" ? "Email me a sign-in link instead" : "Sign in with a password instead"}
        </button>
      )}
    </div>
  );
}
