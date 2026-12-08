"use client";

import { useActionState, useState } from "react";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormMessage, SubmitButton, type ActionState } from "@/components/forms/form-bits";
import { FONT_CHOICES, PALETTES, type SiteTheme } from "@/site-engine/theme";
import type { SiteSettings, PageSeo } from "@/site-engine/settings";
import { ImageFormField } from "./image-picker";
import {
  addDomainAction,
  checkDomainAction,
  createPageAction,
  createSiteAction,
  deletePageAction,
  movePageAction,
  publishSiteAction,
  removeDomainAction,
  restoreVersionAction,
  saveDesignAction,
  savePageDetailsAction,
  saveSiteSettingsAction,
  setPrimaryDomainAction,
  unpublishSiteAction,
} from "./actions";

export const selectClass =
  "h-9 w-full rounded-md border border-input bg-card px-3 text-body shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25 disabled:opacity-60";

type Action = (s: ActionState, f: FormData) => Promise<ActionState>;

function Hidden({ values }: { values: Record<string, string> }) {
  return <>{Object.entries(values).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}</>;
}

/** A one-button form for small actions (publish, move, delete…), with optional confirmation. */
export function ActionButton({
  action, values, label, pendingText, confirm, variant = "outline", size = "sm", showMessage = true,
}: {
  action: Action;
  values: Record<string, string>;
  label: string;
  pendingText?: string;
  confirm?: string;
  variant?: React.ComponentProps<typeof SubmitButton>["variant"];
  size?: React.ComponentProps<typeof SubmitButton>["size"];
  showMessage?: boolean;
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
      <SubmitButton variant={variant} size={size} pendingText={pendingText}>{label}</SubmitButton>
      {(showMessage || state.error) && <FormMessage state={state} />}
    </form>
  );
}

export function CreateSiteForm({ slug, defaultName, defaultSlug }: { slug: string; defaultName: string; defaultSlug: string }) {
  const [state, action] = useActionState<ActionState, FormData>(createSiteAction, {});
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} className="grid gap-5" noValidate>
      <Hidden values={{ slug }} />
      <div className="grid gap-5 md:grid-cols-3">
        <Field label="Website name" htmlFor="site-name" error={fe.name}>
          <Input id="site-name" name="name" defaultValue={defaultName} required />
        </Field>
        <Field label="Preview address" htmlFor="site-slug" error={fe.siteSlug} hint="Used in the free preview link until a domain is connected.">
          <Input id="site-slug" name="siteSlug" defaultValue={defaultSlug} required />
        </Field>
        <Field label="Starting colors" htmlFor="palette">
          <select id="palette" name="palette" className={selectClass} defaultValue={PALETTES[0].key}>
            {PALETTES.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
        </Field>
      </div>
      <p className="text-label text-muted-foreground">
        You&apos;ll start with a Home and a Contact page filled in from your business details. Nothing is public until you publish.
      </p>
      <FormMessage state={state} />
      <div><SubmitButton pendingText="Creating…">Create website</SubmitButton></div>
    </form>
  );
}

function ColorField({ name, label, value }: { name: string; label: string; value: string }) {
  const [v, setV] = useState(value);
  const id = `color-${name}`;
  return (
    <Field label={label} htmlFor={id}>
      <div className="flex items-center gap-2">
        <input type="color" aria-label={`${label} picker`} value={/^#[0-9a-f]{6}$/i.test(v) ? v : "#000000"} onChange={(e) => setV(e.target.value)} className="h-9 w-11 shrink-0 cursor-pointer rounded-md border border-input bg-card p-1" />
        <Input id={id} name={`color_${name}`} value={v} onChange={(e) => setV(e.target.value)} maxLength={7} className="font-mono" />
      </div>
    </Field>
  );
}

export function DesignForm({ slug, siteId, theme, editable }: { slug: string; siteId: string; theme: SiteTheme; editable: boolean }) {
  const [state, action] = useActionState<ActionState, FormData>(saveDesignAction, {});
  const [key, setKey] = useState(0);
  const [colors, setColors] = useState(theme.colors);
  const colorLabels: [keyof SiteTheme["colors"], string][] = [
    ["primary", "Main color (buttons, links)"],
    ["accent", "Accent"],
    ["background", "Page background"],
    ["surface", "Soft background (alternate sections)"],
    ["text", "Text"],
    ["dark", "Dark sections and footer"],
  ];
  return (
    <form action={action} className="grid gap-6" noValidate>
      <Hidden values={{ slug, siteId }} />
      <fieldset disabled={!editable} className="grid gap-6">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Apply a starter palette" htmlFor="palette-pick" className="min-w-64">
            <select id="palette-pick" className={selectClass} defaultValue="" onChange={(e) => {
              const p = PALETTES.find((x) => x.key === e.target.value);
              if (p) { setColors(p.colors); setKey((k) => k + 1); }
            }}>
              <option value="" disabled>Choose…</option>
              {PALETTES.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
          </Field>
        </div>
        <div key={key} className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {colorLabels.map(([k, label]) => <ColorField key={k} name={k} label={label} value={colors[k]} />)}
        </div>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Heading font" htmlFor="font_heading">
            <select id="font_heading" name="font_heading" className={selectClass} defaultValue={theme.fonts.heading}>
              {Object.entries(FONT_CHOICES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="Body font" htmlFor="font_body">
            <select id="font_body" name="font_body" className={selectClass} defaultValue={theme.fonts.body}>
              {Object.entries(FONT_CHOICES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="Corner style" htmlFor="radius">
            <select id="radius" name="radius" className={selectClass} defaultValue={theme.radius}>
              <option value="none">Square</option><option value="small">Slightly rounded</option><option value="medium">Rounded</option><option value="large">Very rounded</option>
            </select>
          </Field>
          <Field label="Buttons" htmlFor="buttonStyle">
            <select id="buttonStyle" name="buttonStyle" className={selectClass} defaultValue={theme.buttonStyle}>
              <option value="solid">Solid</option><option value="pill">Pill</option><option value="outline">Outline</option>
            </select>
          </Field>
        </div>
        <Field label="Logo" htmlFor="logoUrl" hint="Upload your logo or paste a full https:// link. Leave empty to show your business name.">
          <ImageFormField id="logoUrl" name="logoUrl" defaultValue={theme.logoUrl} slug={slug} disabled={!editable} />
        </Field>
      </fieldset>
      <FormMessage state={state} />
      {editable && <div><SubmitButton pendingText="Saving…">Save design</SubmitButton></div>}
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
      {!first && <ActionButton action={movePageAction} values={{ ...values, direction: "up" }} label="Move up" variant="ghost" showMessage={false} />}
      {!last && <ActionButton action={movePageAction} values={{ ...values, direction: "down" }} label="Move down" variant="ghost" showMessage={false} />}
      {!isHome && (
        <ActionButton
          action={deletePageAction}
          values={values}
          label={`Delete ${title}`}
          pendingText="Deleting…"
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

export function PageDetailsForm({ slug, siteId, pageId, page, editable }: { slug: string; siteId: string; pageId: string; page: { title: string; path: string; seo: PageSeo; noindex: boolean; show_in_nav: boolean }; editable: boolean }) {
  const [state, action] = useActionState<ActionState, FormData>(savePageDetailsAction, {});
  const fe = state.fieldErrors ?? {};
  const isHome = page.path === "";
  return (
    <form action={action} className="grid gap-5" noValidate>
      <Hidden values={{ slug, siteId, pageId }} />
      <fieldset disabled={!editable} className="grid gap-5 md:grid-cols-2">
        <Field label="Page title (menu name)" htmlFor="pd-title" error={fe.title}>
          <Input id="pd-title" name="title" defaultValue={page.title} required maxLength={120} />
        </Field>
        <Field label="Address" htmlFor="pd-path" error={fe.path} hint={isHome ? "The home page always lives at the main address." : "Changing this changes the live link right away."}>
          <div className="flex items-center rounded-md border border-input bg-card shadow-xs focus-within:ring-[3px] focus-within:ring-ring/25">
            <span className="pl-3 text-body text-muted-foreground">/</span>
            <input id="pd-path" name="path" defaultValue={page.path} disabled={isHome} className="h-9 w-full bg-transparent px-1 text-body outline-none disabled:opacity-60" />
          </div>
        </Field>
        <Field label="Title in Google" htmlFor="seo_title" hint="Leave empty to use the page title. Under 60 characters works best.">
          <Input id="seo_title" name="seo_title" defaultValue={page.seo.title} maxLength={70} />
        </Field>
        <Field label="Sharing image" htmlFor="pd-og" hint="Optional. Uses the site's sharing image when empty.">
          <ImageFormField id="pd-og" name="seo_ogImage" defaultValue={page.seo.ogImage} slug={slug} disabled={!editable} />
        </Field>
        <Field label="Description in Google" htmlFor="seo_description" className="md:col-span-2" hint="About 150 characters. Leave empty to use the site default.">
          <Textarea id="seo_description" name="seo_description" defaultValue={page.seo.description} maxLength={300} rows={2} />
        </Field>
        <label className="flex items-center gap-2 text-body">
          <input type="checkbox" name="show_in_nav" defaultChecked={page.show_in_nav} className="size-4" /> Show in the site menu
        </label>
        <label className="flex items-center gap-2 text-body">
          <input type="checkbox" name="noindex" defaultChecked={page.noindex} className="size-4" /> Hide from Google
        </label>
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
      <ActionButton action={removeDomainAction} values={{ slug, siteId, domainId }} label={`Remove ${hostname}`} variant="ghost" confirm={`Disconnect ${hostname}? The site stops loading on it right away.`} showMessage={false} />
    </div>
  );
}
