"use server";

import { redirect } from "next/navigation";
import type { ActionState } from "@/components/forms/form-bits";
import { errorMessage } from "@/server/actions";
import { acceptInvitation } from "@/server/services/invitations";

export async function acceptInviteAction(_: ActionState, form: FormData): Promise<ActionState> {
  const token = String(form.get("token") ?? "");
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return { error: "This invitation link is not valid." };
  let slug: string;
  try {
    slug = await acceptInvitation(token);
  } catch (e) {
    return { error: errorMessage(e) };
  }
  redirect(`/app/${slug}`);
}
