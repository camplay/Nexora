"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormMessage, SubmitButton, type ActionState } from "@/components/forms/form-bits";
import { OPTIONAL_PAGES, TONES } from "@/lib/ai/site-brief";
import { generateSiteAction } from "./ai-actions";
import { selectClass } from "./forms";

/** The questionnaire for "Build my site with AI". Generation takes a minute or two. */
export function AiSiteForm({ slug, defaultName, defaultSlug, serviceArea }: { slug: string; defaultName: string; defaultSlug: string; serviceArea: string }) {
  const [state, action] = useActionState<ActionState, FormData>(generateSiteAction, {});
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} className="grid gap-5" noValidate>
      <input type="hidden" name="slug" value={slug} />
      <div className="grid gap-5 md:grid-cols-2">
        <Field label="Website name" htmlFor="ai-name" error={fe.name}>
          <Input id="ai-name" name="name" defaultValue={defaultName} required maxLength={120} />
        </Field>
        <Field label="Preview address" htmlFor="ai-slug" error={fe.siteSlug} hint="Used in the free preview link until a domain is connected.">
          <Input id="ai-slug" name="siteSlug" defaultValue={defaultSlug} required />
        </Field>
      </div>
      <Field label="What does the business do?" htmlFor="ai-about" error={fe.about} hint="A few sentences, in your own words. Who you help and how.">
        <Textarea id="ai-about" name="about" rows={3} maxLength={1500} required />
      </Field>
      <Field label="Services" htmlFor="ai-services" error={fe.services} hint="One per line. Add a short note after a dash if you like, e.g. “Weekly mowing – edging and cleanup included”.">
        <Textarea id="ai-services" name="services" rows={5} maxLength={3000} required />
      </Field>
      <div className="grid gap-5 md:grid-cols-2">
        <Field label="Towns and areas you serve" htmlFor="ai-area" error={fe.serviceArea}>
          <Textarea id="ai-area" name="serviceArea" rows={2} maxLength={600} defaultValue={serviceArea} />
        </Field>
        <Field label="What makes you different? (optional)" htmlFor="ai-different" error={fe.different}>
          <Textarea id="ai-different" name="different" rows={2} maxLength={1000} />
        </Field>
      </div>
      <Field
        label="Facts you're happy to publish (optional)"
        htmlFor="ai-facts" error={fe.facts}
        hint="Years in business, licensed and insured, guarantees, family owned… The AI only uses facts you give it and never makes up reviews or prices."
      >
        <Textarea id="ai-facts" name="facts" rows={2} maxLength={800} />
      </Field>
      <div className="grid gap-5 md:grid-cols-2">
        <Field label="Tone" htmlFor="ai-tone">
          <select id="ai-tone" name="tone" className={selectClass} defaultValue="friendly">
            {Object.entries(TONES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <fieldset className="grid gap-2">
          <legend className="mb-1.5 text-label font-medium">Pages besides Home</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {Object.entries(OPTIONAL_PAGES).map(([k, v]) => (
              <label key={k} className="flex items-center gap-2 text-body">
                <input type="checkbox" name="pages" value={k} defaultChecked={k !== "faq"} className="size-4" /> {v}
              </label>
            ))}
          </div>
        </fieldset>
      </div>
      <p className="text-label text-muted-foreground">
        The AI uses photos from your image library and the details in your business settings. Everything lands as a draft for you to check and edit. Nothing is public until you publish.
      </p>
      <FormMessage state={state} />
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton pendingText="Writing your site…">Build my site with AI</SubmitButton>
        <span className="text-caption text-muted-foreground">About 140 credits</span>
        <PendingNote />
      </div>
    </form>
  );
}

function PendingNote() {
  const { pending } = useFormStatus();
  return pending ? <span role="status" className="text-label text-muted-foreground">This usually takes one to two minutes. Keep this page open.</span> : null;
}
