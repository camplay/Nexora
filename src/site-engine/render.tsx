/* eslint-disable @next/next/no-img-element -- logo is an arbitrary https URL chosen by the business. */
import { Fragment } from "react";
import { FONT_FAMILIES } from "./fonts";
import { jsonLdString, structuredData } from "./seo";
import { RenderSection, SiteButton, siteHref } from "./sections";
import { themeVars } from "./theme";
import type { RenderPage, RenderSite } from "./types";

/**
 * A complete client web page: header, sections, footer and structured data. Pass children
 * to show app content (like a customer's appointment) inside the site's own header and footer.
 */
export function SitePageView({
  site,
  page,
  children,
  wrapSection,
}: {
  site: RenderSite;
  page: RenderPage;
  children?: React.ReactNode;
  /** The editor's live preview wraps each section so it can be picked by clicking. */
  wrapSection?: (id: string, node: React.ReactNode) => React.ReactNode;
}) {
  const style = {
    ...themeVars(site.theme),
    "--site-font-heading": FONT_FAMILIES[site.theme.fonts.heading],
    "--site-font-body": FONT_FAMILIES[site.theme.fonts.body],
  } as React.CSSProperties;
  const visible = page.sections.filter((s) => !s.hidden);
  const ld = children ? [] : structuredData(site, page);

  return (
    <div style={style} className="flex min-h-dvh flex-col bg-[var(--site-bg)] font-[family-name:var(--site-font-body)] text-[var(--site-text)] antialiased">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-white focus:px-4 focus:py-2 focus:text-black">
        Skip to content
      </a>
      <SiteHeader site={site} currentPath={page.path} />
      <main id="main" className="flex-1">
        {children ? (
          children
        ) : visible.length === 0 ? (
          <div className="mx-auto max-w-3xl px-5 py-24 text-center">
            <h1 className="font-[family-name:var(--site-font-heading)] text-4xl font-bold">{page.title}</h1>
          </div>
        ) : (
          <>
            {/* Every page needs one main heading. Only a hero at the top provides one. */}
            {visible[0].type !== "hero" && <h1 className="sr-only">{page.seo.title || page.title}</h1>}
            {visible.map((s, i) => {
              const node = <RenderSection key={s.id} section={s} site={site} first={i === 0} />;
              return wrapSection ? <Fragment key={s.id}>{wrapSection(s.id, node)}</Fragment> : node;
            })}
          </>
        )}
      </main>
      <SiteFooter site={site} />
      {ld.map((d, i) => (
        <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(d) }} />
      ))}
    </div>
  );
}

function Brand({ site }: { site: RenderSite }) {
  return (
    <a href={siteHref(site, "/")} className="flex min-h-11 items-center gap-3 font-[family-name:var(--site-font-heading)] text-xl font-bold">
      {site.theme.logoUrl ? <img src={site.theme.logoUrl} alt={site.name} className="h-10 w-auto max-w-[12rem] object-contain" /> : site.name}
    </a>
  );
}

function SiteHeader({ site, currentPath }: { site: RenderSite; currentPath: string }) {
  const nav = site.pages.filter((p) => p.show_in_nav && p.path !== "");
  const phone = site.settings.showPhoneInHeader ? site.business.phone : null;
  const links = nav.map((p) => (
    <a
      key={p.path}
      href={siteHref(site, `/${p.path}`)}
      aria-current={p.path === currentPath ? "page" : undefined}
      className="flex min-h-11 items-center rounded px-3 font-medium hover:text-[var(--site-primary)] aria-[current=page]:text-[var(--site-primary)]"
    >
      {p.title}
    </a>
  ));
  return (
    <header className="sticky top-0 z-40 border-b border-[var(--site-text)]/10 bg-[var(--site-bg)]/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3 sm:px-8">
        <Brand site={site} />
        <nav aria-label="Main" className="hidden items-center lg:flex">{links}</nav>
        <div className="flex items-center gap-3">
          {phone && (
            <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className="hidden min-h-11 items-center font-semibold text-[var(--site-primary)] sm:flex">
              {phone}
            </a>
          )}
          <span className="hidden sm:block"><SiteButton site={site} link={site.settings.headerCta} /></span>
          {nav.length > 0 && (
            <details className="relative lg:hidden">
              <summary className="flex min-h-11 cursor-pointer list-none items-center rounded border border-[var(--site-text)]/15 px-4 font-medium">Menu</summary>
              <nav aria-label="Main" className="absolute right-0 mt-2 grid min-w-56 rounded-[var(--site-radius)] border border-[var(--site-text)]/10 bg-[var(--site-bg)] p-2 shadow-xl">
                {links}
                {phone && <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className="flex min-h-11 items-center px-3 font-semibold text-[var(--site-primary)]">Call {phone}</a>}
              </nav>
            </details>
          )}
        </div>
      </div>
    </header>
  );
}

function SiteFooter({ site }: { site: RenderSite }) {
  const b = site.business;
  const nav = site.pages.filter((p) => p.show_in_nav);
  const year = site.copyrightYear;
  return (
    <footer className="bg-[var(--site-dark)] text-[var(--site-on-dark)]">
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-14 sm:px-8 md:grid-cols-3">
        <div>
          <p className="font-[family-name:var(--site-font-heading)] text-xl font-bold">{site.name}</p>
          {site.settings.footerText && <p className="mt-3 max-w-xs opacity-75">{site.settings.footerText}</p>}
        </div>
        {nav.length > 0 && (
          <nav aria-label="Footer">
            <ul className="grid gap-1">
              {nav.map((p) => (
                <li key={p.path}><a href={siteHref(site, p.path ? `/${p.path}` : "/")} className="inline-flex min-h-11 items-center opacity-80 hover:opacity-100">{p.title}</a></li>
              ))}
            </ul>
          </nav>
        )}
        <div className="grid content-start gap-1 opacity-85">
          {b.phone && <a href={`tel:${b.phone.replace(/[^\d+]/g, "")}`} className="inline-flex min-h-11 items-center hover:underline">{b.phone}</a>}
          {b.email && <a href={`mailto:${b.email}`} className="inline-flex min-h-11 items-center hover:underline">{b.email}</a>}
          {b.city && <p>{[b.city, b.region].filter(Boolean).join(", ")}</p>}
        </div>
      </div>
      <div className="border-t border-white/10">
        <p className="mx-auto max-w-6xl px-5 py-5 text-sm opacity-60 sm:px-8">
          {year ? `© ${year} ` : "© "}{b.legal_name || site.name}
        </p>
      </div>
    </footer>
  );
}
