"use client";

import { useActionState, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormMessage, SubmitButton, type ActionState } from "@/components/forms/form-bits";
import { PALETTES } from "@/site-engine/theme";
import { BLANK_TEMPLATE, TEMPLATES } from "@/site-engine/templates";
import type { SiteSettings, PageSeo } from "@/site-engine/settings";
import { ImageFormField } from "./image-picker";
import { SuggestSeoButton, type SeoFill } from "./ai-tools";
import {
  addDomainAction,
  checkDomainAction,
  createPageAction,
  createSiteAction,
  deletePageAction,
  deleteSiteAction,
  movePageAction,
  publishSiteAction,
  removeDomainAction,
  restoreVersionAction,
  savePageDetailsAction,
  saveSiteSettingsAction,
  setPrimaryDomainAction,
  unpublishSiteAction,
  setSiteEditingAction,
  saveCustomDesignAction,
} from "./actions";

export const selectClass =
  "h-10 w-full rounded-xl border border-input bg-card px-3 text-body shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25 disabled:opacity-60";

type Action = (s: ActionState, f: FormData) => Promise<ActionState>;

function Hidden({ values }: { values: Record<string, string> }) {
  return <>{Object.entries(values).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}</>;
}

/** A one-button form for small actions (publish, move, delete…), with optional confirmation. */
export function ActionButton({
  action, values, label, pendingText, confirm, variant = "outline", size = "sm", showMessage = true, icon, disabled,
}: {
  /** Show only this icon; `label` becomes the accessible name and tooltip. */
  icon?: React.ReactNode;
  action: Action;
  values: Record<string, string>;
  label: string;
  pendingText?: string;
  confirm?: string;
  variant?: React.ComponentProps<typeof SubmitButton>["variant"];
  size?: React.ComponentProps<typeof SubmitButton>["size"];
  showMessage?: boolean;
  disabled?: boolean;
}) {
  const [state, formAction] = useActionState<ActionState, FormData>(action, {});
  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
      className="flex flex-wrap items-center gap-2"
    >
      <Hidden values={values} />
      {icon ? (
        <SubmitButton variant={variant} size="icon" ariaLabel={label} title={label} disabled={disabled}>{icon}</SubmitButton>
      ) : (
        <SubmitButton variant={variant} size={size} pendingText={pendingText} disabled={disabled}>{label}</SubmitButton>
      )}
      {(showMessage || state.error) && <FormMessage state={state} />}
    </form>
  );
}

export function CreateSiteForm({ slug, defaultName, defaultSlug, suggested }: { slug: string; defaultName: string; defaultSlug: string; /** Template that matches the business's industry. */ suggested?: string }) {
  const [state, action] = useActionState<ActionState, FormData>(createSiteAction, {});
  const [template, setTemplate] = useState(suggested ?? TEMPLATES[0].key);
  const fe = state.fieldErrors ?? {};
  const choices = [...TEMPLATES.map((t) => ({ key: t.key, label: t.label, description: t.description, colors: PALETTES.find((p) => p.key === t.palette)?.colors })), { key: BLANK_TEMPLATE, label: "Start simple", description: "Just a Home and a Contact page. Add the rest yourself.", colors: undefined }];
  return (
    <form action={action} className="grid gap-6" noValidate>
      <Hidden values={{ slug, template }} />
      <fieldset className="grid gap-3">
        <legend className="mb-1 text-label font-medium">What kind of business is it?</legend>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {choices.map((c) => (
            <label
              key={c.key}
              className="relative grid cursor-pointer content-start gap-2 rounded-lg border bg-card p-3 transition-colors hover:border-info has-[:checked]:border-info has-[:checked]:ring-1 has-[:checked]:ring-info has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring"
            >
              <input type="radio" name="template-choice" value={c.key} checked={template === c.key} onChange={() => setTemplate(c.key)} className="sr-only" />
              <span className="flex h-6 overflow-hidden rounded border" aria-hidden>
                {c.colors ? (
                  <>
                    <span className="flex-[3]" style={{ background: c.colors.primary }} />
                    <span className="flex-[2]" style={{ background: c.colors.accent }} />
                    <span className="flex-[2]" style={{ background: c.colors.surface }} />
                    <span className="flex-[2]" style={{ background: c.colors.dark }} />
                  </>
                ) : <span className="flex-1 bg-muted" />}
              </span>
              <span className="font-medium">{c.label}</span>
              <span className="text-caption text-muted-foreground">{c.description}</span>
            </label>
          ))}
        </div>
        <p className="text-caption text-muted-foreground">
          {template === BLANK_TEMPLATE
            ? "You'll start with a Home and a Contact page filled in from your business details."
            : "You'll start with Home, Services, About and Contact pages, filled in from your business details with starter text to change. Colors and fonts can be changed any time."}
        </p>
      </fieldset>
      <Field label="Website name" htmlFor="site-name" error={fe.name} className="max-w-md">
        <Input id="site-name" name="name" defaultValue={defaultName} required />
      </Field>
      <details className="max-w-md rounded-md border" open={Boolean(fe.siteSlug)}>
        <summary className="flex min-h-10 cursor-pointer list-none items-center px-3 text-label font-medium [&::-webkit-details-marker]:hidden">Free web address</summary>
        <div className="border-t p-3">
          <Field label="Address on Nexora" htmlFor="site-slug" error={fe.siteSlug} hint="Your site lives at nexora…/sites/this-name until you connect your own domain.">
            <Input id="site-slug" name="siteSlug" defaultValue={defaultSlug} required />
          </Field>
        </div>
      </details>
      <p className="text-label text-muted-foreground">Nothing is public until you publish.</p>
      <FormMessage state={state} />
      <div><SubmitButton pendingText="Creating your website…">Create website</SubmitButton></div>
    </form>
  );
}

export function SiteSettingsForm({ slug, siteId, name, settings, editable }: { slug: string; siteId: string; name: string; settings: SiteSettings; editable: boolean }) {
  const [state, action] = useActionState<ActionState, FormData>(saveSiteSettingsAction, {});
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} className="grid gap-5" noValidate>
      <Hidden values={{ slug, siteId }} />
      <fieldset disabled={!editable} className="grid gap-5 md:grid-cols-2">
        <Field label="Website name" htmlFor="set-name" error={fe.name}>
          <Input id="set-name" name="name" defaultValue={name} required />
        </Field>
        <Field label="Text after every page title" htmlFor="seo_titleSuffix" hint="Shown in Google results, e.g. “Acme Lawn Care · Boise”.">
          <Input id="seo_titleSuffix" name="seo_titleSuffix" defaultValue={settings.seo.titleSuffix} maxLength={60} />
        </Field>
        <Field label="Header button text" htmlFor="cta_label">
          <Input id="cta_label" name="cta_label" defaultValue={settings.headerCta.label} maxLength={60} />
        </Field>
        <Field label="Header button link" htmlFor="cta_href" hint="A page like /contact, tel:+12085550100 or a full https:// link.">
          <Input id="cta_href" name="cta_href" defaultValue={settings.headerCta.href} />
        </Field>
        <Field label="Default description for Google" htmlFor="seo_description" className="md:col-span-2" hint="Used when a page has no description of its own. About 150 characters works best.">
          <Textarea id="seo_description" name="seo_description" defaultValue={settings.seo.description} maxLength={300} rows={2} />
        </Field>
        <Field label="Sharing image" htmlFor="seo_ogImage" hint="Shown when a page is shared on social media or in texts. A wide photo works best.">
          <ImageFormField id="seo_ogImage" name="seo_ogImage" defaultValue={settings.seo.ogImage} slug={slug} disabled={!editable} />
        </Field>
        <details className="group rounded-md border md:col-span-2" open={Boolean(settings.seo.googleVerification || settings.seo.bingVerification) || undefined}>
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 text-label font-medium [&::-webkit-details-marker]:hidden">
            Advanced SEO
            <span className="text-caption text-muted-foreground group-open:hidden">Google Search Console, Bing</span>
          </summary>
          <div className="grid gap-5 border-t p-3 md:grid-cols-2">
            <Field label="Google Search Console code" htmlFor="seo_googleVerification" hint="In Search Console, add the site with the “HTML tag” method and paste the tag or just its code here. Publish, then click Verify.">
              <Input id="seo_googleVerification" name="seo_googleVerification" defaultValue={settings.seo.googleVerification} maxLength={400} autoComplete="off" />
            </Field>
            <Field label="Bing Webmaster code" htmlFor="seo_bingVerification" hint="Same idea for Bing: paste the msvalidate.01 tag or its code.">
              <Input id="seo_bingVerification" name="seo_bingVerification" defaultValue={settings.seo.bingVerification} maxLength={400} autoComplete="off" />
            </Field>
          </div>
        </details>
        <Field label="Footer text" htmlFor="footerText">
          <Input id="footerText" name="footerText" defaultValue={settings.footerText} maxLength={400} />
        </Field>
        <label className="flex items-center gap-2 text-body md:col-span-2">
          <input type="checkbox" name="showPhoneInHeader" defaultChecked={settings.showPhoneInHeader} className="size-4" />
          Show the business phone number in the header
        </label>
      </fieldset>
      <FormMessage state={state} />
      {editable && <div><SubmitButton pendingText="Saving…">Save settings</SubmitButton></div>}
    </form>
  );
}

export function AddPageForm({ slug, siteId }: { slug: string; siteId: string }) {
  const [state, action] = useActionState<ActionState, FormData>(createPageAction, {});
  const fe = state.fieldErrors ?? {};
  const [title, setTitle] = useState("");
  const [path, setPath] = useState("");
  const [touched, setTouched] = useState(false);
  const auto = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return (
    <form action={action} className="grid gap-4" noValidate>
      <Hidden values={{ slug, siteId }} />
      <div className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-start">
        <Field label="New page title" htmlFor="page-title" error={fe.title}>
          <Input id="page-title" name="title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Lawn mowing" />
        </Field>
        <Field label="Address" htmlFor="page-path" error={fe.path} hint="Lowercase words with dashes.">
          <div className="flex items-center rounded-md border border-input bg-card shadow-xs focus-within:ring-[3px] focus-within:ring-ring/25">
            <span className="pl-3 text-body text-muted-foreground">/</span>
            <input id="page-path" name="path" value={touched ? path : auto} onChange={(e) => { setTouched(true); setPath(e.target.value); }} className="h-9 w-full bg-transparent px-1 text-body outline-none" />
          </div>
        </Field>
        <div className="sm:pt-6"><SubmitButton pendingText="Adding…">Add page</SubmitButton></div>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function PageRowActions({ slug, siteId, pageId, title, first, last, isHome, editable }: { slug: string; siteId: string; pageId: string; title: string; first: boolean; last: boolean; isHome: boolean; editable: boolean }) {
  if (!editable) return null;
  const values = { slug, siteId, pageId };
  return (
    <div className="flex flex-wrap items-center justify-end gap-1">
      <ActionButton action={movePageAction} values={{ ...values, direction: "up" }} label={`Move ${title} up`} icon={<ArrowUp className="size-4" />} variant="ghost" showMessage={false} disabled={first} />
      <ActionButton action={movePageAction} values={{ ...values, direction: "down" }} label={`Move ${title} down`} icon={<ArrowDown className="size-4" />} variant="ghost" showMessage={false} disabled={last} />
      {!isHome && (
        <ActionButton
          action={deletePageAction}
          values={values}
          label={`Delete ${title}`}
          icon={<Trash2 className="size-4" />}
          variant="ghost"
          confirm={`Delete the page “${title}”? It disappears from the live site right away and can't be restored.`}
          showMessage={false}
        />
      )}
    </div>
  );
}

export function PublishControls({ slug, siteId, status, editable }: { slug: string; siteId: string; status: string; editable: boolean }) {
  if (!editable) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <ActionButton action={publishSiteAction} values={{ slug, siteId }} label={status === "live" ? "Publish changes" : "Publish site"} pendingText="Publishing…" variant="default" size="default" />
      {status === "live" && (
        <ActionButton action={unpublishSiteAction} values={{ slug, siteId }} label="Take offline" pendingText="Working…" confirm="Take the whole website offline? Visitors will see a not-found page until you publish again." showMessage={false} />
      )}
    </div>
  );
}

export type SeoPreviewContext = { siteName: string; titleSuffix: string; pageUrl: string; fallbackDescription: string };

/** The title Google shows, built the same way as the live site (site-engine/seo.ts pageTitle). */
function googleTitle(ctx: SeoPreviewContext, isHome: boolean, pageTitle: string, seoTitle: string) {
  const own = seoTitle || (isHome ? ctx.siteName : pageTitle);
  const suffix = ctx.titleSuffix || (isHome ? "" : ctx.siteName);
  return suffix && !own.includes(suffix) ? `${own} | ${suffix}` : own;
}

function CharCount({ value, good, max }: { value: string; good: [number, number]; max: number }) {
  const n = value.length;
  const tone = n === 0 ? "text-muted-foreground" : n >= good[0] && n <= good[1] ? "text-success" : "text-warning";
  return <span className={`text-caption tabular-nums ${tone}`} aria-live="polite">{n}/{max}</span>;
}

function GooglePreview({ title, url, description }: { title: string; url: string; description: string }) {
  const shown = title.length > 60 ? `${title.slice(0, 57)}…` : title;
  const desc = description.length > 160 ? `${description.slice(0, 157)}…` : description;
  return (
    <figure className="grid gap-1 rounded-md border bg-card p-3">
      <figcaption className="text-caption font-medium text-muted-foreground">Google preview</figcaption>
      <span className="truncate text-caption text-muted-foreground">{url.replace(/^https?:\/\//, "")}</span>
      <span className="text-[1.0625rem] leading-snug text-[#1a0dab] dark:text-[#8ab4f8]">{shown || "Page title"}</span>
      <span className="line-clamp-2 text-label text-muted-foreground">{desc || "Google will pick text from the page."}</span>
    </figure>
  );
}

export function PageDetailsForm({ slug, siteId, pageId, page, editable, structure = true, seoContext, ai = false }: { slug: string; siteId: string; pageId: string; page: { title: string; path: string; seo: PageSeo; noindex: boolean; show_in_nav: boolean }; editable: boolean; /** May change the address, menu and Google visibility. */ structure?: boolean; seoContext: SeoPreviewContext; /** Show "Suggest with AI". */ ai?: boolean }) {
  const [state, action] = useActionState<ActionState, FormData>(savePageDetailsAction, {});
  const fe = state.fieldErrors ?? {};
  const isHome = page.path === "";
  const [title, setTitle] = useState(page.title);
  const [seoTitle, setSeoTitle] = useState(page.seo.title);
  const [seoDescription, setSeoDescription] = useState(page.seo.description);
  const hasAdvanced = Boolean(page.seo.ogTitle || page.seo.ogDescription || page.seo.canonical || page.seo.focusKeyword);
  const advancedError = Boolean(fe.seo_canonical || fe.seo_ogTitle || fe.seo_ogDescription || fe.seo_focusKeyword);
  const formRef = useRef<HTMLFormElement>(null);
  const applySuggestion = (s: SeoFill) => {
    setSeoTitle(s.title);
    setSeoDescription(s.description);
    // The advanced fields are plain inputs: fill them in place and open the section so they're seen.
    const form = formRef.current;
    if (!form) return;
    for (const [name, value] of [["seo_focusKeyword", s.focusKeyword], ["seo_ogTitle", s.ogTitle], ["seo_ogDescription", s.ogDescription]] as const) {
      const el = form.elements.namedItem(name);
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) el.value = value;
    }
    form.querySelector("details")?.setAttribute("open", "");
  };
  return (
    <form ref={formRef} action={action} className="grid gap-5" noValidate>
      <Hidden values={{ slug, siteId, pageId }} />
      <fieldset disabled={!editable} className="grid gap-5">
        <Field label="Page title (menu name)" htmlFor="pd-title" error={fe.title}>
          <Input id="pd-title" name="title" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={120} />
        </Field>
        <Field label="Address" htmlFor="pd-path" error={fe.path} hint={isHome ? "The home page always lives at the main address." : structure ? "Changing this changes the live link right away." : "Managed by Nexora on this website."}>
          <div className="flex items-center rounded-md border border-input bg-card shadow-xs focus-within:ring-[3px] focus-within:ring-ring/25">
            <span className="pl-3 text-body text-muted-foreground">/</span>
            <input id="pd-path" name="path" defaultValue={page.path} disabled={isHome || !structure} className="h-9 w-full bg-transparent px-1 text-body outline-none disabled:opacity-60" />
          </div>
        </Field>
        {editable && ai && <SuggestSeoButton slug={slug} siteId={siteId} pageId={pageId} onSuggest={applySuggestion} />}
        <Field label="Title in Google" htmlFor="seo_title" error={fe.seo_title} hint="Leave empty to use the page title. 30 to 60 characters works best.">
          <div className="grid gap-1">
            <Input id="seo_title" name="seo_title" value={seoTitle} onChange={(e) => setSeoTitle(e.target.value)} maxLength={70} />
            <span className="justify-self-end"><CharCount value={googleTitle(seoContext, isHome, title, seoTitle)} good={[30, 60]} max={60} /></span>
          </div>
        </Field>
        <Field label="Description in Google" htmlFor="seo_description" error={fe.seo_description} hint="70 to 160 characters works best. Leave empty to use the site default.">
          <div className="grid gap-1">
            <Textarea id="seo_description" name="seo_description" value={seoDescription} onChange={(e) => setSeoDescription(e.target.value)} maxLength={300} rows={3} />
            <span className="justify-self-end"><CharCount value={seoDescription} good={[70, 160]} max={160} /></span>
          </div>
        </Field>
        <GooglePreview title={googleTitle(seoContext, isHome, title, seoTitle)} url={seoContext.pageUrl} description={seoDescription || seoContext.fallbackDescription} />
        <Field label="Sharing image" htmlFor="pd-og" hint="Optional. Uses the site's sharing image when empty.">
          <ImageFormField id="pd-og" name="seo_ogImage" defaultValue={page.seo.ogImage} slug={slug} disabled={!editable} />
        </Field>
        {structure && (
          <>
            <label className="flex items-center gap-2 text-body">
              <input type="checkbox" name="show_in_nav" defaultChecked={page.show_in_nav} className="size-4" /> Show in the site menu
            </label>
            <label className="flex items-center gap-2 text-body">
              <input type="checkbox" name="noindex" defaultChecked={page.noindex} className="size-4" /> Hide from Google
            </label>
          </>
        )}

        <details className="group rounded-md border" open={hasAdvanced || advancedError || undefined}>
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 text-label font-medium [&::-webkit-details-marker]:hidden">
            Advanced SEO
            <span className="text-caption text-muted-foreground group-open:hidden">Keyword, social text, canonical</span>
          </summary>
          <div className="grid gap-5 border-t p-3">
            <Field label="Focus keyword" htmlFor="seo_focusKeyword" error={fe.seo_focusKeyword} hint="The phrase people search for that this page should rank for, like “lawn aeration boise”. The SEO checklist checks it.">
              <Input id="seo_focusKeyword" name="seo_focusKeyword" defaultValue={page.seo.focusKeyword} maxLength={60} />
            </Field>
            <Field label="Title when shared" htmlFor="seo_ogTitle" error={fe.seo_ogTitle} hint="Shown on Facebook, iMessage and other apps. Leave empty to use the Google title.">
              <Input id="seo_ogTitle" name="seo_ogTitle" defaultValue={page.seo.ogTitle} maxLength={90} />
            </Field>
            <Field label="Description when shared" htmlFor="seo_ogDescription" error={fe.seo_ogDescription} hint="Leave empty to use the Google description.">
              <Textarea id="seo_ogDescription" name="seo_ogDescription" defaultValue={page.seo.ogDescription} maxLength={200} rows={2} />
            </Field>
            <Field label="Canonical address" htmlFor="seo_canonical" error={fe.seo_canonical} hint="Only if this page copies another page and Google should credit that one. Leave empty in almost all cases.">
              <Input id="seo_canonical" name="seo_canonical" type="url" defaultValue={page.seo.canonical} placeholder="https://" />
            </Field>
          </div>
        </details>
      </fieldset>
      <FormMessage state={state} />
      {editable && <div><SubmitButton pendingText="Saving…">Save page details</SubmitButton></div>}
    </form>
  );
}

export function RestoreVersionButton({ slug, siteId, versionId }: { slug: string; siteId: string; versionId: string }) {
  return (
    <ActionButton
      action={restoreVersionAction}
      values={{ slug, siteId, versionId }}
      label="Restore to draft"
      pendingText="Restoring…"
      variant="ghost"
      confirm="Replace the current draft of this page with this published version? Unpublished edits will be lost."
    />
  );
}

export function AddDomainForm({ slug, siteId }: { slug: string; siteId: string }) {
  const [state, action] = useActionState<ActionState, FormData>(addDomainAction, {});
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} className="grid gap-4" noValidate>
      <Hidden values={{ slug, siteId }} />
      <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-start">
        <Field label="Domain" htmlFor="hostname" error={fe.form ?? fe.hostname}>
          <Input id="hostname" name="hostname" placeholder="www.acmelawn.com" autoComplete="off" />
        </Field>
        <div className="sm:pt-6"><SubmitButton pendingText="Adding…">Add domain</SubmitButton></div>
      </div>
      <label className="flex items-center gap-2 text-body">
        <input type="checkbox" name="primary" className="size-4" /> Make this the main address (used in Google and links)
      </label>
      <FormMessage state={state} />
    </form>
  );
}

export function DomainActions({ slug, siteId, domainId, hostname, isPrimary }: { slug: string; siteId: string; domainId: string; hostname: string; isPrimary: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-1">
      <ActionButton action={checkDomainAction} values={{ slug, siteId, domainId }} label="Check now" pendingText="Checking…" variant="ghost" showMessage={false} />
      {!isPrimary && <ActionButton action={setPrimaryDomainAction} values={{ slug, siteId, domainId }} label="Make main" variant="ghost" showMessage={false} />}
      <ActionButton action={removeDomainAction} values={{ slug, siteId, domainId }} label={`Remove ${hostname}`} icon={<Trash2 className="size-4" />} variant="ghost" confirm={`Disconnect ${hostname}? The site stops loading on it right away.`} showMessage={false} />
    </div>
  );
}

/** Nexora staff only: lock a site so the business changes words and photos only, or unlock it. */
export function SiteEditingControl({ slug, siteId, editing }: { slug: string; siteId: string; editing: "full" | "content" }) {
  const locked = editing === "content";
  return (
    <div className="grid gap-3">
      <p className="text-body">
        {locked
          ? "Locked: the business can change the words, photos, links and SEO on each page, then publish. Pages, section order, layouts and design are yours."
          : "Unlocked: owners and admins can change everything, including pages, sections and design. Staff can always change words and photos only."}
      </p>
      <div>
        <ActionButton
          action={setSiteEditingAction}
          values={{ slug, siteId, editing: locked ? "full" : "content" }}
          label={locked ? "Unlock full editing" : "Lock to words and photos"}
          pendingText="Saving…"
        />
      </div>
    </div>
  );
}

/** Owners only: delete the whole website after typing its name. */
export function DeleteSiteForm({ slug, siteId, name, domains }: { slug: string; siteId: string; name: string; domains: string[] }) {
  const [state, formAction] = useActionState<ActionState, FormData>(deleteSiteAction, {});
  const [typed, setTyped] = useState("");
  const matches = typed.trim().toLowerCase() === name.trim().toLowerCase();
  return (
    <form action={formAction} className="grid max-w-md gap-4">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="siteId" value={siteId} />
      <p className="text-body">
        This takes the site offline and deletes its pages, saved versions{domains.length ? `, and its domain${domains.length === 1 ? "" : "s"} (${domains.join(", ")})` : ""} for good.
        Website enquiries, contacts, leads and your image library are kept. This can&apos;t be undone.
      </p>
      <Field label={`Type ${name} to confirm`} htmlFor="confirmName" error={state.fieldErrors?.confirmName}>
        <Input id="confirmName" name="confirmName" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton variant="destructive" pendingText="Deleting…" disabled={!matches}>Delete website</SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

/**
 * Nexora staff only: put a complete hand-built HTML page on one of the site's pages in
 * place of its blocks (for example a business's existing design), or take it off again.
 */
export function CustomDesignForm({
  slug, siteId, pages,
}: {
  slug: string;
  siteId: string;
  pages: { id: string; title: string; path: string; custom: boolean }[];
}) {
  const [state, action] = useActionState<ActionState, FormData>(saveCustomDesignAction, {});
  const fe = state.fieldErrors ?? {};
  const [pageId, setPageId] = useState(pages.find((p) => p.path === "")?.id ?? pages[0]?.id ?? "");
  const current = pages.find((p) => p.id === pageId);
  return (
    <div className="grid gap-4">
      <form action={action} className="grid gap-4" noValidate>
        <Hidden values={{ slug, siteId }} />
        <Field label="Page" htmlFor="custom-page" error={fe.pageId}>
          <select
            id="custom-page"
            name="pageId"
            value={pageId}
            onChange={(e) => setPageId(e.target.value)}
            className="h-10 w-full rounded-xl border border-input bg-background px-3 text-body sm:max-w-sm"
          >
            {pages.map((p) => (
              <option key={p.id} value={p.id}>{p.title} (/{p.path}){p.custom ? " · custom design" : ""}</option>
            ))}
          </select>
        </Field>
        <Field label="HTML file" htmlFor="custom-file" error={fe.file} hint="A complete page (.html), with its styles and scripts inside.">
          <Input id="custom-file" name="file" type="file" accept=".html,.htm,text/html" />
        </Field>
        <Field label="Or paste the HTML" htmlFor="custom-html" error={fe.html}>
          <Textarea id="custom-html" name="html" rows={6} className="font-mono text-caption" placeholder="<!DOCTYPE html>…" />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <SubmitButton pendingText="Saving…">{current?.custom ? "Replace custom design" : "Use this design"}</SubmitButton>
          {current?.custom && (
            <a href={`/preview-doc/${current.id}`} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center rounded-xl border px-4 text-label font-medium hover:bg-accent">
              Preview custom design
            </a>
          )}
        </div>
        <FormMessage state={state} />
      </form>
      {current?.custom && (
        <ActionButton
          action={saveCustomDesignAction}
          values={{ slug, siteId, pageId: current.id, remove: "true" }}
          label="Remove custom design from this page"
          pendingText="Removing…"
          confirm={`Remove the custom design from "${current.title}"? After you publish, the page shows its blocks again.`}
        />
      )}
    </div>
  );
}
