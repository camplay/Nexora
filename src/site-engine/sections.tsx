/* eslint-disable @next/next/no-img-element -- client photos are arbitrary https URLs; next/image needs a fixed host list. */
import type { ReactNode } from "react";
import { turnstileHostList } from "@/lib/site-form";
import { BookingWidget } from "./booking-widget";
import { SiteContactForm } from "./contact-form";
import { hasLink } from "./fields";
import type { ParsedSection, SectionData, SectionType } from "./registry";
import { DAYS, type RenderSite } from "./types";

/**
 * Section components for client websites. They are plain server components styled with
 * the site's theme variables (see theme.ts), so one component serves every client.
 */

type Props<T extends SectionType> = { data: SectionData<T>; site: RenderSite; first: boolean };

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export function siteHref(site: RenderSite, href: string) {
  if (href.startsWith("/")) return `${site.basePath}${href === "/" ? "" : href}` || "/";
  return href;
}

function Container({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("mx-auto w-full max-w-6xl px-5 sm:px-8", className)}>{children}</div>;
}

function Block({ children, tone = "bg", className, id }: { children: ReactNode; tone?: "bg" | "surface" | "dark" | "primary"; className?: string; id?: string }) {
  const tones = {
    bg: "bg-[var(--site-bg)] text-[var(--site-text)]",
    surface: "bg-[var(--site-surface)] text-[var(--site-text)]",
    dark: "bg-[var(--site-dark)] text-[var(--site-on-dark)]",
    primary: "bg-[var(--site-primary)] text-[var(--site-on-primary)]",
  };
  return <section id={id} className={cx("py-16 sm:py-20", tones[tone], className)}>{children}</section>;
}

function Heading({ children, as: As = "h2", className }: { children: ReactNode; as?: "h1" | "h2" | "h3"; className?: string }) {
  if (!children) return null;
  const size = As === "h1" ? "text-4xl sm:text-5xl lg:text-6xl" : As === "h2" ? "text-3xl sm:text-4xl" : "text-xl";
  return <As className={cx("font-[family-name:var(--site-font-heading)] font-bold tracking-tight text-balance", size, className)}>{children}</As>;
}

function Intro({ children, className }: { children: ReactNode; className?: string }) {
  if (!children) return null;
  return <p className={cx("mt-4 max-w-2xl text-lg leading-relaxed opacity-80 text-pretty", className)}>{children}</p>;
}

export function SiteButton({ site, link, kind = "primary", onDark }: { site: RenderSite; link: { label: string; href: string }; kind?: "primary" | "secondary"; onDark?: boolean }) {
  if (!hasLink(link)) return null;
  const outline = site.theme.buttonStyle === "outline";
  const styles =
    kind === "primary"
      ? outline
        ? "border-2 border-[var(--site-primary)] text-[var(--site-primary)] hover:bg-[var(--site-primary)] hover:text-[var(--site-on-primary)]"
        : onDark
          ? "bg-[var(--site-accent)] text-[var(--site-on-accent)] hover:brightness-95"
          : "bg-[var(--site-primary)] text-[var(--site-on-primary)] hover:brightness-110"
      : onDark
        ? "border-2 border-current hover:bg-white/10"
        : "border-2 border-[var(--site-text)]/15 hover:border-[var(--site-text)]/40";
  return (
    <a
      href={siteHref(site, link.href)}
      className={cx(
        "inline-flex min-h-12 items-center justify-center rounded-[var(--site-button-radius)] px-6 text-base font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--site-accent)]",
        styles,
      )}
    >
      {link.label}
    </a>
  );
}

function Paragraphs({ text, className }: { text: string; className?: string }) {
  const blocks = text.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  return (
    <div className={cx("space-y-4 text-lg leading-relaxed", className)}>
      {blocks.map((b, i) => {
        if (b.startsWith("## ")) return <h3 key={i} className="pt-4 font-[family-name:var(--site-font-heading)] text-2xl font-bold">{b.slice(3)}</h3>;
        const lines = b.split("\n");
        if (lines.every((l) => l.trim().startsWith("- "))) {
          return <ul key={i} className="list-disc space-y-1 pl-6">{lines.map((l, j) => <li key={j}>{l.trim().slice(2)}</li>)}</ul>;
        }
        return <p key={i} className="text-pretty">{lines.map((l, j) => <span key={j}>{j > 0 && <br />}{l}</span>)}</p>;
      })}
    </div>
  );
}

function Photo({ src, alt, className, eager }: { src: string; alt: string; className?: string; eager?: boolean }) {
  if (!src) return null;
  return <img src={src} alt={alt} loading={eager ? "eager" : "lazy"} decoding="async" className={cx("rounded-[var(--site-radius)] object-cover", className)} />;
}

// ---------------------------------------------------------------- sections

function Hero({ data, site, first }: Props<"hero">) {
  const H = first ? "h1" : "h2";
  const buttons = (onDark?: boolean) => (
    <div className="mt-8 flex flex-wrap gap-3">
      <SiteButton site={site} link={data.primary} onDark={onDark} />
      <SiteButton site={site} link={data.secondary} kind="secondary" onDark={onDark} />
    </div>
  );
  const eyebrow = data.eyebrow && <p className="mb-4 text-sm font-semibold uppercase tracking-widest opacity-80">{data.eyebrow}</p>;
  if (data.variant === "photo" && data.image) {
    return (
      <section className="relative isolate overflow-hidden bg-[var(--site-dark)] text-white">
        <img src={data.image} alt={data.imageAlt} className="absolute inset-0 -z-10 size-full object-cover opacity-45" loading="eager" fetchPriority="high" />
        <Container className="py-28 sm:py-36">
          <div className="max-w-2xl">
            {eyebrow}
            <Heading as={H}>{data.heading || site.name}</Heading>
            <Intro className="opacity-90">{data.subheading}</Intro>
            {buttons(true)}
          </div>
        </Container>
      </section>
    );
  }
  if (data.variant === "split") {
    return (
      <Block tone="surface" className="sm:py-24">
        <Container className="grid items-center gap-10 lg:grid-cols-2">
          <div>
            {eyebrow}
            <Heading as={H}>{data.heading || site.name}</Heading>
            <Intro>{data.subheading}</Intro>
            {buttons()}
          </div>
          <Photo src={data.image} alt={data.imageAlt} eager className="aspect-[4/3] w-full shadow-xl" />
        </Container>
      </Block>
    );
  }
  return (
    <Block tone="dark" className="sm:py-28">
      <Container className="flex flex-col items-center text-center">
        {eyebrow}
        <Heading as={H} className="max-w-3xl">{data.heading || site.name}</Heading>
        <Intro className="mx-auto">{data.subheading}</Intro>
        <div className="flex justify-center">{buttons(true)}</div>
      </Container>
    </Block>
  );
}

function Services({ data, site }: Props<"services">) {
  const items = data.items.filter((i) => i.name);
  if (!items.length) return null;
  return (
    <Block id="services">
      <Container>
        <Heading>{data.heading}</Heading>
        <Intro>{data.intro}</Intro>
        {data.variant === "list" ? (
          <ul className="mt-10 divide-y divide-[var(--site-text)]/10 border-y border-[var(--site-text)]/10">
            {items.map((s, i) => (
              <li key={i} className="flex flex-col gap-1 py-5 sm:flex-row sm:items-baseline sm:justify-between">
                <div>
                  <h3 className="text-lg font-semibold">{hasLink(s.link) ? <a className="hover:underline" href={siteHref(site, s.link.href)}>{s.name}</a> : s.name}</h3>
                  {s.description && <p className="mt-1 opacity-75">{s.description}</p>}
                </div>
                {s.price && <span className="font-semibold text-[var(--site-primary)]">{s.price}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((s, i) => (
              <article key={i} className="flex flex-col overflow-hidden rounded-[var(--site-radius)] border border-[var(--site-text)]/10 bg-[var(--site-bg)] shadow-sm">
                {s.image && <img src={s.image} alt="" loading="lazy" className="aspect-[16/10] w-full object-cover" />}
                <div className="flex flex-1 flex-col p-6">
                  <h3 className="font-[family-name:var(--site-font-heading)] text-xl font-bold">{s.name}</h3>
                  {s.description && <p className="mt-2 flex-1 opacity-75">{s.description}</p>}
                  <div className="mt-4 flex items-center justify-between gap-3">
                    {s.price && <span className="font-semibold text-[var(--site-primary)]">{s.price}</span>}
                    {hasLink(s.link) && <a href={siteHref(site, s.link.href)} className="font-semibold text-[var(--site-primary)] hover:underline">{s.link.label} →</a>}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </Container>
    </Block>
  );
}

function About({ data, site }: Props<"about">) {
  const text = (
    <div>
      <Heading>{data.heading}</Heading>
      {data.body && <Paragraphs text={data.body} className="mt-5 opacity-85" />}
      {hasLink(data.cta) && <div className="mt-8"><SiteButton site={site} link={data.cta} /></div>}
    </div>
  );
  if (data.variant === "textOnly" || !data.image) {
    return <Block><Container className="max-w-3xl">{text}</Container></Block>;
  }
  return (
    <Block>
      <Container className="grid items-center gap-12 lg:grid-cols-2">
        <div className={cx(data.variant === "imageLeft" && "lg:order-2")}>{text}</div>
        <Photo src={data.image} alt={data.imageAlt} className="aspect-[4/3] w-full" />
      </Container>
    </Block>
  );
}

function Features({ data }: Props<"features">) {
  const items = data.items.filter((i) => i.title);
  if (!items.length) return null;
  return (
    <Block tone="surface">
      <Container>
        <Heading>{data.heading}</Heading>
        <Intro>{data.intro}</Intro>
        {data.variant === "checklist" ? (
          <ul className="mt-10 grid gap-5 sm:grid-cols-2">
            {items.map((f, i) => (
              <li key={i} className="flex gap-3">
                <span aria-hidden className="mt-1 flex size-6 shrink-0 items-center justify-center rounded-full bg-[var(--site-primary)] text-sm text-[var(--site-on-primary)]">✓</span>
                <div><p className="font-semibold">{f.title}</p>{f.body && <p className="mt-1 opacity-75">{f.body}</p>}</div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((f, i) => (
              <div key={i} className="rounded-[var(--site-radius)] bg-[var(--site-bg)] p-6 shadow-sm">
                <span aria-hidden className="mb-4 block h-1 w-10 rounded-full bg-[var(--site-accent)]" />
                <h3 className="font-[family-name:var(--site-font-heading)] text-lg font-bold">{f.title}</h3>
                {f.body && <p className="mt-2 opacity-75">{f.body}</p>}
              </div>
            ))}
          </div>
        )}
      </Container>
    </Block>
  );
}

function Stats({ data }: Props<"stats">) {
  const items = data.items.filter((i) => i.value && i.label);
  if (!items.length) return null;
  return (
    <Block tone={data.variant === "band" ? "primary" : "bg"} className="py-12 sm:py-14">
      <Container>
        {data.heading && <Heading className="mb-8 text-center">{data.heading}</Heading>}
        <dl className={cx("grid gap-8 text-center", items.length > 2 ? "grid-cols-2 lg:grid-cols-4" : "grid-cols-2")}>
          {items.map((s, i) => (
            <div key={i}>
              <dt className="sr-only">{s.label}</dt>
              <dd className="font-[family-name:var(--site-font-heading)] text-4xl font-bold">{s.value}</dd>
              <dd className="mt-1 opacity-80">{s.label}</dd>
            </div>
          ))}
        </dl>
      </Container>
    </Block>
  );
}

function Process({ data }: Props<"process">) {
  const items = data.items.filter((i) => i.title);
  if (!items.length) return null;
  return (
    <Block>
      <Container>
        <Heading>{data.heading}</Heading>
        <Intro>{data.intro}</Intro>
        <ol className="mt-10 grid gap-8 md:grid-cols-2 lg:grid-cols-4">
          {items.map((s, i) => (
            <li key={i}>
              <span className="flex size-11 items-center justify-center rounded-full bg-[var(--site-primary)] font-bold text-[var(--site-on-primary)]">{i + 1}</span>
              <h3 className="mt-4 text-lg font-semibold">{s.title}</h3>
              {s.body && <p className="mt-1 opacity-75">{s.body}</p>}
            </li>
          ))}
        </ol>
      </Container>
    </Block>
  );
}

function Stars({ n }: { n: string }) {
  if (!n) return null;
  return <p className="mb-3 text-[var(--site-accent)]" aria-label={`${n} out of 5 stars`}>{"★".repeat(Number(n))}<span className="opacity-30">{"★".repeat(5 - Number(n))}</span></p>;
}

function Testimonials({ data }: Props<"testimonials">) {
  const items = data.items.filter((i) => i.quote);
  if (!items.length) return null;
  return (
    <Block tone="surface">
      <Container>
        <Heading className={data.variant === "single" ? "text-center" : undefined}>{data.heading}</Heading>
        <div className={cx("mt-10 grid gap-6", data.variant === "single" ? "mx-auto max-w-3xl" : "md:grid-cols-2 lg:grid-cols-3")}>
          {items.map((t, i) => (
            <figure key={i} className={cx("rounded-[var(--site-radius)] bg-[var(--site-bg)] p-7 shadow-sm", data.variant === "single" && "text-center")}>
              <Stars n={t.rating} />
              <blockquote className={cx("leading-relaxed", data.variant === "single" ? "text-xl" : "text-base")}>“{t.quote}”</blockquote>
              {(t.name || t.detail) && (
                <figcaption className="mt-5 text-sm">
                  <span className="font-semibold">{t.name}</span>
                  {t.detail && <span className="opacity-70">{t.name && " · "}{t.detail}</span>}
                </figcaption>
              )}
            </figure>
          ))}
        </div>
      </Container>
    </Block>
  );
}

function Gallery({ data }: Props<"gallery">) {
  const items = data.items.filter((i) => i.src);
  if (!items.length) return null;
  return (
    <Block>
      <Container>
        <Heading>{data.heading}</Heading>
        {data.variant === "masonry" ? (
          <div className="mt-10 columns-2 gap-4 lg:columns-3 [&>img]:mb-4">
            {items.map((g, i) => <Photo key={i} src={g.src} alt={g.alt} className="w-full break-inside-avoid" />)}
          </div>
        ) : (
          <div className="mt-10 grid grid-cols-2 gap-4 lg:grid-cols-3">
            {items.map((g, i) => <Photo key={i} src={g.src} alt={g.alt} className="aspect-square w-full" />)}
          </div>
        )}
      </Container>
    </Block>
  );
}

function Faq({ data }: Props<"faq">) {
  const items = data.items.filter((i) => i.question && i.answer);
  if (!items.length) return null;
  return (
    <Block>
      <Container className="max-w-3xl">
        <Heading>{data.heading}</Heading>
        <div className="mt-8 divide-y divide-[var(--site-text)]/10 border-y border-[var(--site-text)]/10">
          {items.map((q, i) =>
            data.variant === "open" ? (
              <div key={i} className="py-5">
                <h3 className="text-lg font-semibold">{q.question}</h3>
                <Paragraphs text={q.answer} className="mt-2 text-base opacity-80" />
              </div>
            ) : (
              <details key={i} className="group py-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-lg font-semibold">
                  {q.question}
                  <span aria-hidden className="text-2xl transition group-open:rotate-45">+</span>
                </summary>
                <Paragraphs text={q.answer} className="mt-3 text-base opacity-80" />
              </details>
            ),
          )}
        </div>
      </Container>
    </Block>
  );
}

function ServiceArea({ data, site }: Props<"serviceArea">) {
  const own = data.areas.map((a) => a.name).filter(Boolean);
  const areas = own.length ? own : (site.business.service_area ?? []);
  if (!areas.length) return null;
  return (
    <Block tone="surface">
      <Container>
        <Heading>{data.heading}</Heading>
        <Intro>{data.intro}</Intro>
        <ul className="mt-8 flex flex-wrap gap-3">
          {areas.map((a) => <li key={a} className="rounded-full border border-[var(--site-text)]/15 bg-[var(--site-bg)] px-4 py-2 font-medium">{a}</li>)}
        </ul>
      </Container>
    </Block>
  );
}

function Cta({ data, site }: Props<"cta">) {
  if (!data.heading) return null;
  const inner = (
    <>
      <Heading>{data.heading}</Heading>
      <Intro className="mx-auto">{data.body}</Intro>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <SiteButton site={site} link={data.primary} onDark />
        <SiteButton site={site} link={data.secondary} kind="secondary" onDark />
      </div>
    </>
  );
  if (data.variant === "card") {
    return (
      <Block>
        <Container>
          <div className="rounded-[var(--site-radius)] bg-[var(--site-dark)] px-6 py-14 text-center text-[var(--site-on-dark)] sm:px-12">{inner}</div>
        </Container>
      </Block>
    );
  }
  return <Block tone="primary"><Container className="text-center">{inner}</Container></Block>;
}

export function formatTime(t: string) {
  const [h, m] = t.split(":").map(Number);
  if (Number.isNaN(h)) return t;
  const suffix = h >= 12 ? "PM" : "AM";
  const hr = h % 12 || 12;
  return m ? `${hr}:${String(m).padStart(2, "0")} ${suffix}` : `${hr} ${suffix}`;
}

/** The Nexora app's URL, the same way src/env.ts works it out (kept separate so the renderer needs no env validation). */
function siteUrl() {
  if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL;
  const host = process.env.VERCEL_ENV === "production" ? process.env.VERCEL_PROJECT_PRODUCTION_URL : process.env.VERCEL_BRANCH_URL ?? process.env.VERCEL_URL;
  return host ? `https://${host}` : undefined;
}

function Contact({ data, site }: Props<"contact">) {
  const b = site.business;
  const address = [b.address_line1, b.address_line2, [b.city, b.region].filter(Boolean).join(", "), b.postal_code].filter(Boolean);
  const hours = b.hours ?? {};
  const hasHours = DAYS.some((d) => hours[d.key]);
  const showHours = data.showHours && hasHours;
  const details = (
    <dl className="mt-8 grid gap-5 text-lg">
      {b.phone && <div><dt className="text-sm font-semibold uppercase tracking-wide opacity-60">Phone</dt><dd><a className="font-semibold text-[var(--site-primary)] hover:underline" href={`tel:${b.phone.replace(/[^\d+]/g, "")}`}>{b.phone}</a></dd></div>}
      {b.email && <div><dt className="text-sm font-semibold uppercase tracking-wide opacity-60">Email</dt><dd><a className="font-semibold text-[var(--site-primary)] hover:underline" href={`mailto:${b.email}`}>{b.email}</a></dd></div>}
      {data.showAddress && address.length > 0 && <div><dt className="text-sm font-semibold uppercase tracking-wide opacity-60">Address</dt><dd><address className="not-italic">{address.map((l, i) => <span key={i} className="block">{l}</span>)}</address></dd></div>}
    </dl>
  );
  const hoursTable = showHours && (
    <div>
      <h3 className="font-[family-name:var(--site-font-heading)] text-xl font-bold">Hours</h3>
      <table className="mt-4 w-full max-w-sm text-left">
        <tbody>
          {DAYS.map((d) => {
            const h = hours[d.key];
            return (
              <tr key={d.key} className="border-b border-[var(--site-text)]/10">
                <th scope="row" className="py-2 font-medium">{d.label}</th>
                <td className="py-2 text-right opacity-80">{h ? `${formatTime(h.open)} – ${formatTime(h.close)}` : "Closed"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  if (data.showForm) {
    return (
      <Block tone="surface" id="contact">
        <Container className="grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:grid-rows-[auto_1fr] lg:gap-x-16">
          {/* On phones: details, then the form, then hours. On wide screens the form sits on the right. */}
          <div>
            <Heading>{data.heading || "Contact us"}</Heading>
            <Intro>{data.intro}</Intro>
            {details}
          </div>
          <div className="lg:col-start-2 lg:row-span-2 lg:row-start-1">
            <SiteContactForm
              siteId={site.id}
              basePath={site.basePath}
              heading={data.formHeading || "Send us a message"}
              turnstileSiteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || null}
              turnstileHosts={turnstileHostList(siteUrl(), process.env.TURNSTILE_HOSTNAMES)}
              preview={site.preview}
            />
          </div>
          {data.variant === "split" && hoursTable}
        </Container>
      </Block>
    );
  }

  return (
    <Block tone="surface" id="contact">
      <Container className={cx("grid gap-10", data.variant === "split" && showHours && "lg:grid-cols-2")}>
        <div>
          <Heading>{data.heading || "Contact us"}</Heading>
          <Intro>{data.intro}</Intro>
          {details}
        </div>
        {hoursTable}
      </Container>
    </Block>
  );
}

function Booking({ data, site }: Props<"booking">) {
  const widget = (
    <BookingWidget
      siteId={site.id}
      phone={site.business.phone}
      turnstileSiteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || null}
      turnstileHosts={turnstileHostList(siteUrl(), process.env.TURNSTILE_HOSTNAMES)}
      preview={site.preview}
    />
  );
  return (
    <Block tone={data.variant === "card" ? "surface" : "bg"} id="book">
      <Container className="max-w-3xl">
        <Heading>{data.heading || "Book online"}</Heading>
        <Intro>{data.intro}</Intro>
        <div className="mt-8">{widget}</div>
      </Container>
    </Block>
  );
}

function RichText({ data }: Props<"richText">) {
  if (!data.heading && !data.body) return null;
  return (
    <Block>
      <Container className={data.variant === "narrow" ? "max-w-3xl" : undefined}>
        <Heading>{data.heading}</Heading>
        {data.body && <Paragraphs text={data.body} className="mt-5 opacity-90" />}
      </Container>
    </Block>
  );
}

const COMPONENTS: { [T in SectionType]: (p: Props<T>) => ReactNode } = {
  hero: Hero,
  services: Services,
  about: About,
  features: Features,
  stats: Stats,
  process: Process,
  testimonials: Testimonials,
  gallery: Gallery,
  faq: Faq,
  serviceArea: ServiceArea,
  cta: Cta,
  contact: Contact,
  booking: Booking,
  richText: RichText,
};

export function RenderSection({ section, site, first }: { section: ParsedSection; site: RenderSite; first: boolean }) {
  const Component = COMPONENTS[section.type] as (p: Props<typeof section.type>) => ReactNode;
  return <Component data={section.data} site={site} first={first} />;
}
