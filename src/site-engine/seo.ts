import type { Metadata } from "next";
import { DAYS, type RenderPage, type RenderSite } from "./types";

/** The public URL of a page: on the primary domain when one is set, otherwise the platform URL. */
export function canonicalUrl(site: RenderSite, path: string) {
  const base = site.primaryDomain ? `https://${site.primaryDomain}` : `${site.origin}${site.basePath}`;
  return path ? `${base}/${path}` : base || "/";
}

export function pageTitle(site: Pick<RenderSite, "name" | "settings">, page: Pick<RenderPage, "path" | "title" | "seo">) {
  const own = page.seo.title || (page.path === "" ? site.name : page.title);
  const suffix = site.settings.seo.titleSuffix || (page.path === "" ? "" : site.name);
  return suffix && !own.includes(suffix) ? `${own} | ${suffix}` : own;
}

function firstText(page: Pick<RenderPage, "sections">) {
  for (const s of page.sections) {
    if (s.hidden) continue;
    if (s.type === "hero" && s.data.subheading) return s.data.subheading;
    if ((s.type === "about" || s.type === "richText") && s.data.body) return s.data.body.split(/\n\s*\n/)[0];
  }
  return "";
}

/** Last-resort description from the business's own details, e.g. "Acme Lawn: lawn care and landscaping in Boise, ID." */
export function businessDescription(b: Pick<RenderSite["business"], "name" | "industry" | "city" | "region" | "service_area" | "phone"> | undefined) {
  if (!b?.name) return "";
  const where = b.city ? ` in ${[b.city, b.region].filter(Boolean).join(", ")}` : b.service_area?.length ? ` serving ${b.service_area.slice(0, 3).join(", ")}` : "";
  const what = b.industry ? `${b.industry.charAt(0).toLowerCase()}${b.industry.slice(1)}${where}` : where.trim();
  const call = b.phone ? ` Call ${b.phone} or contact us online.` : " Contact us online for a quote.";
  return `${b.name}${what ? `: ${what}.` : "."}${call}`;
}

export function pageDescription(site: Pick<RenderSite, "settings"> & { business?: RenderSite["business"] }, page: Pick<RenderPage, "path" | "seo" | "sections">) {
  const d =
    page.seo.description ||
    (page.path === "" ? site.settings.seo.description : "") ||
    firstText(page) ||
    site.settings.seo.description ||
    businessDescription(site.business);
  return d.length > 300 ? `${d.slice(0, 297)}…` : d;
}

export function buildMetadata(site: RenderSite, page: RenderPage): Metadata {
  const url = canonicalUrl(site, page.path);
  const title = pageTitle(site, page);
  const description = pageDescription(site, page) || undefined;
  const ogImage = page.seo.ogImage || site.settings.seo.ogImage || undefined;
  const noindex = site.preview || page.noindex;
  const shareTitle = page.seo.ogTitle || title;
  const shareDescription = page.seo.ogDescription || description;
  const { googleVerification, bingVerification } = site.settings.seo;
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: page.seo.canonical || url },
    robots: noindex ? { index: false, follow: false } : { index: true, follow: true },
    verification:
      googleVerification || bingVerification
        ? { google: googleVerification || undefined, other: bingVerification ? { "msvalidate.01": bingVerification } : undefined }
        : undefined,
    openGraph: { type: "website", url, title: shareTitle, description: shareDescription, siteName: site.name, images: ogImage ? [{ url: ogImage }] : undefined },
    twitter: { card: ogImage ? "summary_large_image" : "summary", title: shareTitle, description: shareDescription, images: ogImage ? [ogImage] : undefined },
    icons: site.theme.logoUrl ? { icon: site.theme.logoUrl } : undefined,
    applicationName: site.name,
    other: { "theme-color": site.theme.colors.primary },
  };
}

/** Maps a business's industry to the most specific schema.org type we know. */
const INDUSTRY_TYPES: Record<string, string> = {
  "Lawn care and landscaping": "LandscapingBusiness",
  "Auto detailing": "AutoWash",
  HVAC: "HVACBusiness",
  Plumbing: "Plumber",
  Roofing: "RoofingContractor",
  Painting: "HousePainter",
};

/** schema.org structured data for a page: the business, its services and any FAQs. */
export function structuredData(site: RenderSite, page: RenderPage) {
  const b = site.business;
  const home = canonicalUrl(site, "");
  const business: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": (b.industry && INDUSTRY_TYPES[b.industry]) || "HomeAndConstructionBusiness",
    "@id": `${home}#business`,
    name: b.name,
    url: home,
  };
  if (b.legal_name) business.legalName = b.legal_name;
  if (b.phone) business.telephone = b.phone;
  if (b.email) business.email = b.email;
  if (site.theme.logoUrl) business.logo = site.theme.logoUrl;
  if (b.city || b.address_line1) {
    business.address = {
      "@type": "PostalAddress",
      streetAddress: [b.address_line1, b.address_line2].filter(Boolean).join(", ") || undefined,
      addressLocality: b.city || undefined,
      addressRegion: b.region || undefined,
      postalCode: b.postal_code || undefined,
      addressCountry: b.country || "US",
    };
  }
  if (b.service_area?.length) business.areaServed = b.service_area.map((name) => ({ "@type": "City", name }));
  const hours = DAYS.filter((d) => b.hours?.[d.key]).map((d) => ({
    "@type": "OpeningHoursSpecification",
    dayOfWeek: d.schema,
    opens: b.hours![d.key]!.open,
    closes: b.hours![d.key]!.close,
  }));
  if (hours.length) business.openingHoursSpecification = hours;
  const social = Object.values(b.social ?? {}).filter((v) => typeof v === "string" && v.startsWith("https://"));
  if (social.length) business.sameAs = social;

  const out: Record<string, unknown>[] = [business];
  const visible = page.sections.filter((s) => !s.hidden);

  for (const s of visible) {
    if (s.type !== "services") continue;
    for (const item of s.data.items.filter((i) => i.name)) {
      out.push({
        "@context": "https://schema.org",
        "@type": "Service",
        name: item.name,
        description: item.description || undefined,
        provider: { "@id": `${home}#business` },
        areaServed: b.service_area?.length ? b.service_area : undefined,
      });
    }
  }

  const faqs = visible.flatMap((s) => (s.type === "faq" ? s.data.items.filter((i) => i.question && i.answer) : []));
  if (faqs.length) {
    out.push({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: faqs.map((q) => ({ "@type": "Question", name: q.question, acceptedAnswer: { "@type": "Answer", text: q.answer } })),
    });
  }
  return out;
}

/** JSON for a <script type="application/ld+json">, with "<" escaped so content can't close the tag. */
export function jsonLdString(data: unknown) {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
