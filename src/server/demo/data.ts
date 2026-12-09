import { newSection, type SectionType } from "@/site-engine/registry";

/**
 * The demo business that platform admins load from /admin/demo: a fictional heating and air
 * company in Boise with a published website, a busy pipeline, bookings, texts, automations and
 * AI suggestions. Dates are worked out from "now" each time it is loaded, so it always looks
 * current. Pure: no database access, so tests can build it.
 *
 * The payload goes to public.admin_demo_load(), which puts every row in the demo business.
 * Placeholders the database fills in: "@me" (the admin loading it), "@pipeline" and
 * "@stage:<name>" (the default pipeline and its stages).
 *
 * Everything here is invented. Phone numbers use the 555-01xx range that is reserved for
 * fiction, emails use example.com, and every page is hidden from search engines.
 */

export const DEMO_TENANT = { name: "Sawtooth Heating & Air", slug: "sawtooth-demo", industry: "HVAC", timezone: "America/Boise" };
export const DEMO_SITE_SLUG = "sawtooth-demo";

const TZ = DEMO_TENANT.timezone;
const ME = "@me";
const stage = (name: StageName) => `@stage:${name}`;
type StageName = "New lead" | "Contacted" | "Estimate sent" | "Booked" | "Won" | "Lost";
const STAGE_ORDER: StageName[] = ["New lead", "Contacted", "Estimate sent", "Booked"];

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** Minutes east of UTC for a time zone at a moment (negative for the Americas). */
function zoneOffsetMin(at: Date, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(at).map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return Math.round((asUtc - at.getTime()) / MIN);
}

/** The local calendar date (y, m, d) of a moment in the business's time zone. */
function localDate(at: Date) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" })
      .formatToParts(at).map((x) => [x.type, x.value]),
  );
  return { y: +p.year, m: +p.month, d: +p.day, weekday: p.weekday as string };
}

/** A local wall-clock time, `dayOffset` days from today, as a Date. */
function localAt(now: Date, dayOffset: number, hhmm: string) {
  const { y, m, d } = localDate(new Date(now.getTime() + dayOffset * DAY));
  const [h, mi] = hhmm.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const off = zoneOffsetMin(new Date(guess), TZ);
  return new Date(guess - off * MIN);
}

function isWeekend(now: Date, dayOffset: number) {
  const w = localDate(new Date(now.getTime() + dayOffset * DAY)).weekday;
  return w === "Sat" || w === "Sun";
}

/** The next `count` weekdays after today (offsets in days). */
function nextWeekdays(now: Date, count: number) {
  const out: number[] = [];
  for (let i = 1; out.length < count && i < 60; i++) if (!isWeekend(now, i)) out.push(i);
  return out;
}

const iso = (d: Date) => d.toISOString();
const id = () => crypto.randomUUID();
const phone = (n: number) => `+1208555${String(100 + n).padStart(4, "0")}`;

// ---------------------------------------------------------------- people

const PEOPLE: { name: string; city: string; street: string; tags: string[] }[] = [
  { name: "Maria Delgado", city: "Boise", street: "1412 N 15th St", tags: ["maintenance-plan"] },
  { name: "James Whitaker", city: "Meridian", street: "2875 W Pine Ave", tags: [] },
  { name: "Priya Raman", city: "Eagle", street: "455 E Riverside Dr", tags: ["new-construction"] },
  { name: "Tom Okafor", city: "Boise", street: "3310 W Kootenai St", tags: [] },
  { name: "Hannah Lindqvist", city: "Nampa", street: "918 12th Ave S", tags: ["referral"] },
  { name: "Derek Chu", city: "Meridian", street: "1640 E Fairview Ave", tags: ["commercial"] },
  { name: "Lauren Mitchell", city: "Boise", street: "5021 W Overland Rd", tags: ["maintenance-plan"] },
  { name: "Carlos Mendoza", city: "Kuna", street: "112 W Main St", tags: [] },
  { name: "Grace Kim", city: "Boise", street: "2208 S Vista Ave", tags: [] },
  { name: "Ben Hollister", city: "Star", street: "77 N Star Rd", tags: ["new-construction"] },
  { name: "Aisha Johnson", city: "Meridian", street: "3901 N Locust Grove Rd", tags: ["maintenance-plan"] },
  { name: "Ryan O'Neill", city: "Boise", street: "814 E Warm Springs Ave", tags: [] },
  { name: "Sofia Petrova", city: "Eagle", street: "1290 S Eagle Rd", tags: [] },
  { name: "Marcus Bell", city: "Nampa", street: "2400 Garrity Blvd", tags: ["commercial"] },
  { name: "Emily Nguyen", city: "Boise", street: "6150 N Glenwood St", tags: ["referral"] },
  { name: "Walt Jensen", city: "Caldwell", street: "509 Cleveland Blvd", tags: [] },
  { name: "Olivia Hart", city: "Boise", street: "1733 W State St", tags: [] },
  { name: "Kevin Brooks", city: "Meridian", street: "880 W Cherry Ln", tags: ["maintenance-plan"] },
  { name: "Nora Castillo", city: "Boise", street: "4100 E ParkCenter Blvd", tags: [] },
  { name: "Sam Patel", city: "Eagle", street: "36 W State St", tags: [] },
  { name: "Jill Andersen", city: "Boise", street: "2702 N 28th St", tags: ["maintenance-plan"] },
  { name: "Luis Romero", city: "Nampa", street: "1515 N Midland Blvd", tags: [] },
  { name: "Beth Carter", city: "Meridian", street: "2210 S Meridian Rd", tags: [] },
  { name: "Andre Wallace", city: "Boise", street: "990 S Capitol Blvd", tags: ["commercial"] },
];

const emailOf = (name: string) =>
  `${name.toLowerCase().replace(/[^a-z ]/g, "").trim().replace(/\s+/g, ".")}@example.com`;

// ---------------------------------------------------------------- services

const SERVICES = [
  { key: "furnace", name: "Furnace tune-up", description: "21-point safety and efficiency check, filter change and carbon monoxide test.", duration_min: 60, price_cents: 12900 },
  { key: "ac", name: "AC tune-up", description: "Coil cleaning, refrigerant check and a full performance test before summer.", duration_min: 60, price_cents: 12900 },
  { key: "repair", name: "Repair diagnostic", description: "A technician finds the problem and gives you an upfront price before any work.", duration_min: 60, price_cents: 8900 },
  { key: "estimate", name: "Free replacement estimate", description: "In-home visit to size a new furnace, AC or heat pump. No cost, no pressure.", duration_min: 45, price_cents: 0 },
  { key: "water", name: "Water heater flush", description: "Drain and flush sediment, check the anode rod and pressure valve.", duration_min: 45, price_cents: 9900 },
  { key: "air", name: "Indoor air quality check", description: "Humidity, filtration and duct inspection with a written report.", duration_min: 45, price_cents: 7900 },
] as const;
type ServiceKey = (typeof SERVICES)[number]["key"];

// ---------------------------------------------------------------- website

function section(type: SectionType, data: Record<string, unknown>) {
  return newSection(type, data);
}

function websitePages() {
  const book = { label: "Book a visit", href: "/book" };
  const call = { label: "Call (208) 555-0100", href: "tel:+12085550100" };
  const footerCta = section("cta", {
    variant: "band",
    heading: "No heat? No AC? We can usually be there today.",
    body: "Same-day service across the Treasure Valley, with upfront prices before any work starts.",
    primary: book,
    secondary: call,
  });
  const reviews = section("testimonials", {
    variant: "cards",
    heading: "What our neighbors say",
    items: [
      { quote: "Our furnace quit on the coldest night of the year. They were here by 8 the next morning and had it running in an hour. Fair price, no upsell.", name: "Maria D.", detail: "Boise", rating: "5" },
      { quote: "They gave us three options for a new heat pump and explained each one without any pressure. The install crew left the place cleaner than they found it.", name: "Priya R.", detail: "Eagle", rating: "5" },
      { quote: "Booked online at 9pm, got a confirmation text right away and a reminder the day before. Easiest service call I've ever made.", name: "Kevin B.", detail: "Meridian", rating: "5" },
    ],
  });
  const services = section("services", {
    variant: "cards",
    heading: "Heating and cooling, done right",
    intro: "From a quick tune-up to a full system replacement, one local team handles it all.",
    items: [
      { name: "Furnace repair & tune-ups", description: "Fast fixes for every major brand, plus yearly tune-ups that cut breakdowns and bills.", price: "Tune-up $129", link: { label: "Book a tune-up", href: "/book" } },
      { name: "AC repair & maintenance", description: "Keep cool through Boise summers with spring check-ups and same-day repairs.", price: "Tune-up $129", link: { label: "Book now", href: "/book" } },
      { name: "Heat pumps & new systems", description: "Right-sized furnaces, AC and heat pumps, with financing and Idaho Power rebates.", price: "Free estimate", link: { label: "Get an estimate", href: "/contact" } },
      { name: "Water heaters", description: "Flushes, repairs and same-week replacements, tank or tankless.", price: "Flush $99", link: { label: "Learn more", href: "/services" } },
      { name: "Indoor air quality", description: "Filters, humidifiers and duct checks for cleaner air during smoke season.", price: "From $79", link: { label: "Learn more", href: "/services" } },
      { name: "Maintenance plan", description: "Two tune-ups a year, priority scheduling and 15% off repairs.", price: "$18 a month", link: { label: "Ask about it", href: "/contact" } },
    ],
  });
  return [
    {
      path: "", title: "Home", position: 0,
      seo: { title: "Heating & Air Conditioning in Boise", description: "Same-day furnace and AC repair, tune-ups and new systems across the Treasure Valley. Upfront pricing and online booking.", focusKeyword: "Boise HVAC" },
      sections: [
        section("hero", {
          variant: "centered",
          eyebrow: "Family owned in Boise since 2009",
          heading: "Comfort you can count on, every season",
          subheading: "Furnace and AC repair, tune-ups and new systems across the Treasure Valley. Upfront prices, tidy technicians and same-day service when you need it most.",
          primary: book,
          secondary: { label: "Get a free estimate", href: "/contact" },
        }),
        section("stats", {
          variant: "band",
          items: [
            { value: "4.9★", label: "Average rating" },
            { value: "Same day", label: "Service most weekdays" },
            { value: "15+", label: "Years serving the valley" },
            { value: "100%", label: "Upfront pricing" },
          ],
        }),
        services,
        section("features", {
          variant: "grid",
          heading: "Why homeowners call us back",
          items: [
            { title: "Upfront pricing", body: "You approve the price before we start. No surprises on the invoice." },
            { title: "On-time arrival", body: "We text when we're on the way and show up in the window we promised." },
            { title: "Licensed and insured", body: "Every technician is licensed, background checked and trained on every major brand." },
            { title: "Work guaranteed", body: "Repairs are covered for a full year, parts and labor." },
          ],
        }),
        section("process", {
          variant: "steps",
          heading: "How it works",
          items: [
            { title: "Book online or call", body: "Pick a time that suits you. You'll get a confirmation text right away." },
            { title: "We diagnose and quote", body: "Your technician explains what's wrong and gives you options with prices." },
            { title: "Fixed and followed up", body: "We finish the job, clean up and check in afterwards to make sure all is well." },
          ],
        }),
        reviews,
        section("serviceArea", { variant: "chips", heading: "Proudly serving the Treasure Valley", intro: "If you're not sure we cover your street, just ask." }),
        footerCta,
      ],
    },
    {
      path: "services", title: "Services", position: 1,
      seo: { title: "HVAC Services", description: "Furnace and AC repair, tune-ups, heat pumps, water heaters and indoor air quality in Boise, Meridian, Eagle and Nampa.", focusKeyword: "furnace repair Boise" },
      sections: [
        section("hero", { variant: "centered", eyebrow: "Services", heading: "Everything your home's comfort needs", subheading: "One team for heating, cooling, water heaters and air quality.", primary: book }),
        services,
        section("faq", {
          variant: "accordion",
          heading: "Common questions",
          items: [
            { question: "How often should I service my furnace?", answer: "Once a year, ideally in early fall. A tune-up catches small problems before they leave you without heat and keeps your warranty valid." },
            { question: "Do you charge extra for evenings or weekends?", answer: "Weekday evenings are the same price. Saturday visits have a small flat fee, and we tell you before booking." },
            { question: "Can you help with Idaho Power rebates?", answer: "Yes. We handle the paperwork for qualifying heat pumps and smart thermostats." },
            { question: "Do you offer financing?", answer: "Yes, on new systems, with approval in minutes and options from 0% for 12 months." },
          ],
        }),
        footerCta,
      ],
    },
    {
      path: "about", title: "About", position: 2,
      seo: { title: "About Us", description: "A family-owned heating and air company serving the Treasure Valley since 2009." },
      sections: [
        section("about", {
          variant: "textOnly",
          heading: "Local, family owned, and here for the long run",
          body: "We started with one truck and a simple idea: treat every home like our own. Fifteen years later we're a team of twelve, but we still answer the phone ourselves and still show up when we say we will.\n\nOur technicians are licensed, background checked and trained on every major brand. We'd rather fix what you have than sell you something new, and when replacement does make sense, we'll show you the numbers.",
          cta: { label: "Meet us on a visit", href: "/book" },
        }),
        reviews,
        footerCta,
      ],
    },
    {
      path: "book", title: "Book online", position: 3,
      seo: { title: "Book a Service Visit Online", description: "Pick a service and an open time. You'll get a confirmation text right away." },
      sections: [
        section("booking", { variant: "card", heading: "Book a visit", intro: "Choose a service and a time that works for you. We'll text a confirmation and a reminder the day before." }),
      ],
    },
    {
      path: "contact", title: "Contact", position: 4,
      seo: { title: "Contact Us", description: "Call, text or send a message for a free estimate or same-day service." },
      sections: [
        section("contact", {
          variant: "split",
          heading: "Talk to a real person",
          intro: "Call or text (208) 555-0100, or send a message and we'll get back to you within the hour during business hours.",
          formHeading: "Request a free estimate",
        }),
      ],
    },
  ].map((p) => ({ id: id(), noindex: true, show_in_nav: true, ...p }));
}

// ---------------------------------------------------------------- the payload

type LeadSpec = {
  person: number;
  stage: StageName;
  title: string;
  service: string;
  value: number | null;
  source: "website" | "phone" | "referral" | "manual";
  daysAgo: number;
  /** Minutes from lead creation to the first reply; null = not reached yet. */
  replyMin: number | null;
  message?: string;
  page?: string;
  utm?: Record<string, string>;
};

const LEADS: LeadSpec[] = [
  // New
  { person: 0, stage: "New lead", title: "Furnace making a banging noise", service: "Repair diagnostic", value: 35000, source: "website", daysAgo: 0.05, replyMin: null, message: "Our furnace bangs loudly every time it kicks on. Still heating, but it's getting worse. Can someone take a look this week?", page: "/contact" },
  { person: 1, stage: "New lead", title: "Heat pump estimate", service: "Free replacement estimate", value: 1450000, source: "website", daysAgo: 0.4, replyMin: 12, message: "Thinking about switching from our old gas furnace to a heat pump. What would it cost for a 2,200 sq ft house?", page: "/services", utm: { utm_source: "google", utm_medium: "cpc", utm_campaign: "heat-pumps" } },
  { person: 2, stage: "New lead", title: "New build, 3 bed, needs full HVAC", service: "Free replacement estimate", value: 1800000, source: "referral", daysAgo: 1.2, replyMin: 25 },
  { person: 3, stage: "New lead", title: "AC not cooling upstairs", service: "Repair diagnostic", value: 45000, source: "phone", daysAgo: 1.6, replyMin: 4 },
  { person: 4, stage: "New lead", title: "Water heater leaking", service: "Water heater flush", value: 210000, source: "website", daysAgo: 2.3, replyMin: 38, message: "Small puddle under the water heater since yesterday. It's about 11 years old.", page: "/" },
  // Contacted
  { person: 5, stage: "Contacted", title: "Office rooftop units, quarterly service", service: "AC tune-up", value: 480000, source: "phone", daysAgo: 4, replyMin: 15 },
  { person: 6, stage: "Contacted", title: "Maintenance plan renewal", service: "Furnace tune-up", value: 21600, source: "manual", daysAgo: 5, replyMin: 60 },
  { person: 7, stage: "Contacted", title: "Thermostat upgrade", service: "Repair diagnostic", value: 42000, source: "website", daysAgo: 6, replyMin: 22, message: "Want to swap our old thermostat for a smart one. Do you install Ecobee?", page: "/services" },
  { person: 8, stage: "Contacted", title: "Smoke season air filtration", service: "Indoor air quality check", value: 95000, source: "website", daysAgo: 9, replyMin: 140, message: "Looking for better filtration before next summer's smoke. What do you recommend?", page: "/services" },
  // Estimate sent
  { person: 9, stage: "Estimate sent", title: "Furnace + AC replacement", service: "Free replacement estimate", value: 1325000, source: "referral", daysAgo: 8, replyMin: 30 },
  { person: 10, stage: "Estimate sent", title: "Ductless mini-split for garage", service: "Free replacement estimate", value: 520000, source: "website", daysAgo: 11, replyMin: 18, message: "We converted our garage to a gym and need heating and cooling out there.", page: "/" },
  { person: 11, stage: "Estimate sent", title: "Replace 20-year-old furnace", service: "Free replacement estimate", value: 690000, source: "phone", daysAgo: 13, replyMin: 9 },
  { person: 12, stage: "Estimate sent", title: "Tankless water heater", service: "Water heater flush", value: 380000, source: "website", daysAgo: 16, replyMin: 45, message: "Interested in going tankless. Can you quote it?", page: "/services" },
  // Booked
  { person: 13, stage: "Booked", title: "Restaurant kitchen exhaust + AC check", service: "AC tune-up", value: 160000, source: "phone", daysAgo: 3, replyMin: 6 },
  { person: 14, stage: "Booked", title: "Furnace tune-up", service: "Furnace tune-up", value: 12900, source: "website", daysAgo: 2, replyMin: 3, message: "Booked online.", page: "/book" },
  { person: 15, stage: "Booked", title: "No heat in back bedroom", service: "Repair diagnostic", value: 30000, source: "website", daysAgo: 1, replyMin: 11, message: "Back bedroom never gets warm. Rest of the house is fine.", page: "/contact" },
  { person: 16, stage: "Booked", title: "Heat pump estimate", service: "Free replacement estimate", value: 1500000, source: "referral", daysAgo: 4, replyMin: 20 },
  // Won
  { person: 17, stage: "Won", title: "Heat pump install", service: "Free replacement estimate", value: 1480000, source: "referral", daysAgo: 24, replyMin: 14 },
  { person: 18, stage: "Won", title: "Furnace repair: ignitor", service: "Repair diagnostic", value: 38500, source: "website", daysAgo: 12, replyMin: 7, message: "Furnace clicks but won't light.", page: "/contact" },
  { person: 19, stage: "Won", title: "AC replacement", service: "Free replacement estimate", value: 760000, source: "website", daysAgo: 27, replyMin: 26, message: "AC is 18 years old and struggling. Time for a new one?", page: "/services" },
  { person: 20, stage: "Won", title: "Two tune-ups (maintenance plan)", service: "Furnace tune-up", value: 21600, source: "manual", daysAgo: 18, replyMin: 40 },
  { person: 21, stage: "Won", title: "Water heater replacement", service: "Water heater flush", value: 245000, source: "phone", daysAgo: 9, replyMin: 5 },
  // Lost
  { person: 22, stage: "Lost", title: "Whole-home humidifier", service: "Indoor air quality check", value: 110000, source: "website", daysAgo: 20, replyMin: 180, message: "Price for a whole-home humidifier?", page: "/services" },
  { person: 23, stage: "Lost", title: "Commercial boiler service", service: "Repair diagnostic", value: 250000, source: "phone", daysAgo: 15, replyMin: 33 },
];

/** Notes, calls and texts logged on a lead's timeline as it moved along. */
const STORY: Partial<Record<StageName, { type: "note" | "call" | "email" | "sms"; body: string }[]>> = {
  Contacted: [{ type: "call", body: "Spoke on the phone. Wants a visit later this week; prefers mornings." }],
  "Estimate sent": [
    { type: "call", body: "Walked through the house, measured for load calc. Two options discussed." },
    { type: "email", body: "Sent good / better / best estimate with financing options and the Idaho Power rebate form." },
  ],
  Booked: [{ type: "sms", body: "Confirmed the visit by text. Gate code is in the notes." }],
  Won: [
    { type: "note", body: "Customer approved the estimate on site. Deposit taken." },
    { type: "note", body: "Job finished. Customer very happy; asked if we could leave a review card." },
  ],
  Lost: [{ type: "note", body: "Went with another company on price. Added to the spring tune-up list." }],
};

export type DemoPayload = ReturnType<typeof buildDemoPayload>;

export function buildDemoPayload(now: Date = new Date()) {
  const ago = (days: number) => new Date(now.getTime() - days * DAY);
  const after = (d: Date, minutes: number) => new Date(d.getTime() + minutes * MIN);

  const services = SERVICES.map((s, i) => ({
    id: id(), key: s.key, name: s.name, description: s.description, duration_min: s.duration_min,
    buffer_before_min: 15, buffer_after_min: 15, price_cents: s.price_cents, is_bookable: true, position: i,
  }));
  const serviceId = (k: ServiceKey) => services.find((s) => s.key === k)!.id;

  const contacts = PEOPLE.map((p, i) => {
    const lead = LEADS.find((l) => l.person === i);
    const created = lead ? ago(lead.daysAgo) : ago(40 + i);
    return {
      id: id(), name: p.name, email: emailOf(p.name), phone: phone(i + 1),
      address: `${p.street}, ${p.city}, ID`, source: lead?.source ?? "manual", tags: p.tags, created_at: iso(created),
    };
  });

  const leads: Record<string, unknown>[] = [];
  const activities: Record<string, unknown>[] = [];
  const tasks: Record<string, unknown>[] = [];
  const formSubmissions: Record<string, unknown>[] = [];
  const leadIds: string[] = [];
  const position: Partial<Record<StageName, number>> = {};

  for (const spec of LEADS) {
    const c = contacts[spec.person];
    const created = ago(spec.daysAgo);
    const leadId = id();
    leadIds.push(leadId);
    const closed = spec.stage === "Won" || spec.stage === "Lost";
    const steps = closed ? [...STAGE_ORDER.slice(1, spec.stage === "Won" ? 4 : 3), spec.stage] : STAGE_ORDER.slice(1, STAGE_ORDER.indexOf(spec.stage) + 1);
    // Spread the stage moves between creation and (almost) now.
    const span = Math.max(spec.daysAgo * DAY * 0.85, 30 * MIN);
    const moveAt = steps.map((_, i) => new Date(created.getTime() + (span * (i + 1)) / (steps.length + 1)));
    const lastMove = moveAt.at(-1) ?? created;
    leads.push({
      id: leadId, contact_id: c.id, stage_id: stage(spec.stage), title: spec.title, service: spec.service,
      value_cents: spec.value, source: spec.source, source_page: spec.page ?? null, utm: spec.utm ?? {},
      assigned_to: ME, position: (position[spec.stage] = (position[spec.stage] ?? 0) + 1),
      created_at: iso(created), updated_at: iso(lastMove), closed_at: closed ? iso(lastMove) : null,
    });
    if (spec.message) {
      formSubmissions.push({
        contact_id: c.id, lead_id: leadId, page: spec.page ?? "/contact", created_at: iso(created),
        payload: { name: c.name, email: c.email, phone: c.phone, message: spec.message, service: spec.service, ...(spec.utm ? { utm: spec.utm } : {}) },
      });
      activities.push({ contact_id: c.id, lead_id: leadId, type: "form", body: spec.message, created_at: iso(created),
        meta: { page: spec.page ?? "/contact", service: spec.service, name: c.name, email: c.email, phone: c.phone } });
    }
    if (spec.replyMin !== null) {
      activities.push({ contact_id: c.id, lead_id: leadId, type: spec.source === "website" ? "sms" : "call",
        body: spec.source === "website" ? "Texted back to say thanks and offer a time." : "Called back and got the details.",
        meta: {}, created_at: iso(after(created, spec.replyMin)) });
    }
    let from: StageName = "New lead";
    steps.forEach((to, i) => {
      const at = moveAt[i];
      const kind = to === "Won" ? "won" : to === "Lost" ? "lost" : "open";
      activities.push({ contact_id: c.id, lead_id: leadId, type: "stage_change", body: spec.title, meta: { from, to, kind }, created_at: iso(at) });
      const story = STORY[to];
      story?.forEach((s, j) => activities.push({ contact_id: c.id, lead_id: leadId, type: s.type, body: s.body, meta: {}, created_at: iso(after(at, 20 + j * 90)) }));
      from = to;
    });
  }

  // Tasks: a few overdue, some due today and this week, and a record of finished ones.
  const taskSpecs: { lead: number; title: string; due: Date; done?: Date }[] = [
    { lead: 0, title: "Call back about the banging furnace", due: after(now, 90) },
    { lead: 1, title: "Send heat pump options and rebate info", due: localAt(now, 0, "16:00") },
    { lead: 2, title: "Get blueprints from the builder", due: ago(1) },
    { lead: 8, title: "Follow up on air filtration quote", due: ago(2) },
    { lead: 9, title: "Check in on the replacement estimate", due: localAt(now, 1, "10:00") },
    { lead: 10, title: "Confirm mini-split model availability", due: localAt(now, 2, "12:00") },
    { lead: 12, title: "Ask if they want to go ahead with tankless", due: localAt(now, 3, "09:00") },
    { lead: 5, title: "Send quarterly service agreement", due: localAt(now, 1, "15:00") },
    { lead: 17, title: "Register heat pump warranty", due: ago(15), done: ago(16) },
    { lead: 18, title: "Ask for a Google review", due: ago(8), done: ago(9) },
    { lead: 19, title: "Submit Idaho Power rebate form", due: ago(14), done: ago(13) },
    { lead: 21, title: "Haul away the old water heater", due: ago(5), done: ago(6) },
    { lead: 6, title: "Renew maintenance plan", due: ago(3), done: ago(3.5) },
  ];
  for (const t of taskSpecs) {
    const spec = LEADS[t.lead];
    tasks.push({
      contact_id: contacts[spec.person].id, lead_id: leadIds[t.lead], title: t.title, due_at: iso(t.due),
      assigned_to: ME, done_at: t.done ? iso(t.done) : null, created_at: iso(new Date(Math.min(ago(spec.daysAgo * 0.5).getTime(), t.due.getTime() - HOUR))),
    });
  }

  // Appointments: finished jobs over the last month, today and the next two weeks.
  const appointments: Record<string, unknown>[] = [];
  const book = (lead: number, k: ServiceKey, start: Date, status: string, createdAt: Date, extra: Record<string, unknown> = {}) => {
    const spec = LEADS[lead];
    const c = contacts[spec.person];
    const svc = services.find((s) => s.id === serviceId(k))!;
    const a = {
      id: id(), contact_id: c.id, lead_id: leadIds[lead], service_id: svc.id, starts_at: iso(start),
      ends_at: iso(after(start, svc.duration_min)), status, source: spec.source === "website" ? "website" : "manual",
      address: c.address, sms_opt_in: true, assigned_to: ME, created_at: iso(createdAt), ...extra,
    };
    appointments.push(a);
    return a;
  };
  // Past (completed, one no-show, one cancelled). Past times can't clash with future ones.
  book(17, "estimate", localAt(now, -22, "10:00"), "completed", ago(23.5));
  book(19, "estimate", localAt(now, -25, "13:00"), "completed", ago(26.5));
  book(20, "furnace", localAt(now, -16, "09:00"), "completed", ago(17.5));
  book(18, "repair", localAt(now, -11, "08:00"), "completed", ago(11.8));
  book(21, "water", localAt(now, -8, "14:00"), "completed", ago(8.8));
  book(9, "estimate", localAt(now, -6, "11:00"), "completed", ago(7.5));
  book(11, "estimate", localAt(now, -10, "15:00"), "completed", ago(12.5));
  book(10, "estimate", localAt(now, -9, "09:30"), "completed", ago(10.5));
  book(22, "air", localAt(now, -18, "10:30"), "no_show", ago(19.5));
  book(23, "repair", localAt(now, -13, "13:00"), "cancelled", ago(14.5), { cancel_reason: "Customer found another company." });
  // Coming up: one appointment per slot, on weekdays, so none overlap.
  const days = nextWeekdays(now, 6);
  const upcoming = [
    book(14, "furnace", localAt(now, days[0], "08:00"), "scheduled", ago(1.9), { customer_notes: "Dog in the backyard, please use the front door." }),
    book(15, "repair", localAt(now, days[0], "10:30"), "scheduled", ago(0.9), { customer_notes: "Back bedroom is the one on the left." }),
    book(13, "ac", localAt(now, days[1], "07:30"), "scheduled", ago(2.8), { notes: "Before opening, kitchen staff arrive at 7." }),
    book(16, "estimate", localAt(now, days[1], "13:00"), "scheduled", ago(3.8)),
    book(6, "furnace", localAt(now, days[2], "09:00"), "scheduled", ago(1.5)),
    book(5, "ac", localAt(now, days[3], "08:30"), "scheduled", ago(2.5), { notes: "Three rooftop units. Bring the tall ladder." }),
    book(3, "repair", localAt(now, days[4], "14:00"), "scheduled", ago(1.4)),
  ];

  // Texts: a few two-way conversations, confirmations and reminders.
  const conversations: Record<string, unknown>[] = [];
  const messages: Record<string, unknown>[] = [];
  const consents: Record<string, unknown>[] = [];
  const convo = (lead: number, unread: number, lines: [dir: "in" | "out", kind: string, body: string, minutesAfterLead: number, appointmentId?: string][]) => {
    const spec = LEADS[lead];
    const c = contacts[spec.person];
    const created = ago(spec.daysAgo);
    const conv = { id: id(), phone: c.phone, contact_id: c.id, unread_count: unread, created_at: iso(after(created, lines[0][3])) };
    conversations.push(conv);
    consents.push({ phone: c.phone, source: spec.source === "website" ? "booking_form" : "inbound_text", captured_at: iso(created) });
    for (const [dir, kind, body, m, appointmentId] of lines) {
      const at = after(created, m);
      if (at > now) continue;
      messages.push({
        conversation_id: conv.id, direction: dir === "in" ? "inbound" : "outbound", kind: dir === "in" ? "inbound" : kind,
        body, status: dir === "in" ? "received" : "delivered", appointment_id: appointmentId ?? null, created_at: iso(at),
      });
    }
  };
  const first = (name: string) => name.split(" ")[0];
  convo(1, 1, [
    ["out", "manual", `Hi ${first(PEOPLE[1].name)}, thanks for reaching out to Sawtooth Heating & Air! Happy to help with a heat pump estimate. Would Thursday or Friday morning work for a quick visit?`, 12],
    ["in", "inbound", "Friday morning works. Is there any cost for the estimate?", 40],
    ["out", "manual", "None at all. The estimate is free, and we'll show you the Idaho Power rebate you'd qualify for too.", 52],
    ["in", "inbound", "Great, thanks! What time?", 70],
  ]);
  convo(14, 0, [
    ["out", "confirmation", `Hi ${first(PEOPLE[14].name)}, you're booked for a Furnace tune-up with Sawtooth Heating & Air. Reply STOP to opt out.`, 3, upcoming[0].id],
    ["in", "inbound", "Thank you! Will the tech need access to the attic?", 30],
    ["out", "manual", "Just the furnace closet and the thermostat. See you then!", 45],
  ]);
  convo(15, 2, [
    ["out", "confirmation", `Hi ${first(PEOPLE[15].name)}, you're booked for a Repair diagnostic with Sawtooth Heating & Air. Reply STOP to opt out.`, 11, upcoming[1].id],
    ["in", "inbound", "Got it. Can the tech text when on the way?", 200],
    ["in", "inbound", "Also the back gate code is 4417", 210],
  ]);
  convo(4, 1, [
    ["out", "automation", `Hi ${first(PEOPLE[4].name)}, thanks for contacting Sawtooth Heating & Air! We got your message and will call you shortly.`, 1],
    ["in", "inbound", "Thanks. It's leaking more now, should I turn the water off?", 38],
  ]);
  convo(18, 0, [
    ["out", "automation", `Hi ${first(PEOPLE[18].name)}, thanks for choosing Sawtooth Heating & Air! If you have a minute, a review helps a lot: https://example.com/review`, 60 * 24 * 1.2],
    ["in", "inbound", "Done! Ryan was great.", 60 * 24 * 1.3],
    ["out", "manual", "Thank you so much, we'll pass that along!", 60 * 24 * 1.32],
  ]);
  convo(7, 0, [
    ["out", "manual", `Hi ${first(PEOPLE[7].name)}, yes we install Ecobee and Nest. Want us to bring one to the visit?`, 22],
    ["in", "inbound", "Ecobee please. The Premium one.", 95],
  ]);

  // Automations (turned on), with a history of runs.
  const autoWelcome = id();
  const autoReview = id();
  const autoBooked = id();
  const automations = [
    {
      id: autoWelcome, name: "Welcome new website leads", trigger: "lead_created", filter: { source: "website" }, enabled: true, created_at: iso(ago(35)),
      steps: [
        { type: "text", body: "Hi {first_name}, thanks for contacting {business}! We got your message and will call you shortly." },
        { type: "task", title: "Call {first_name} back", due_days: 0 },
      ],
    },
    {
      id: autoReview, name: "Ask for a review after the job", trigger: "appointment_completed", filter: {}, enabled: true, created_at: iso(ago(35)),
      steps: [
        { type: "wait", minutes: 1440 },
        { type: "text", body: "Hi {first_name}, thanks for choosing {business}! If you have a minute, a review helps a lot: {review_link}" },
        { type: "tag", tag: "happy-customer" },
      ],
    },
    {
      id: autoBooked, name: "Move booked leads along", trigger: "appointment_booked", filter: {}, enabled: true, created_at: iso(ago(35)),
      steps: [{ type: "stage", stage_id: stage("Booked") }],
    },
    {
      id: id(), name: "Check in on stalled estimates", trigger: "lead_stage_changed", filter: { stage_id: stage("Estimate sent") }, enabled: false, created_at: iso(ago(10)),
      steps: [
        { type: "wait", minutes: 4320 },
        { type: "task", title: "Check in with {first_name} about the estimate", due_days: 0 },
      ],
    },
  ];
  const runs: Record<string, unknown>[] = [];
  for (const [i, spec] of LEADS.entries()) {
    if (spec.source !== "website") continue;
    const created = ago(spec.daysAgo);
    const c = contacts[spec.person];
    runs.push({
      automation_id: autoWelcome, contact_id: c.id, lead_id: leadIds[i], step: 2, status: "done", run_at: iso(after(created, 1)), created_at: iso(created), finished_at: iso(after(created, 1)),
      log: [
        { at: iso(after(created, 1)), step: 0, type: "text", result: "delivered" },
        { at: iso(after(created, 1)), step: 1, type: "task", result: "task added" },
      ],
    });
  }
  for (const a of appointments.filter((x) => x.status === "completed")) {
    const end = new Date(a.ends_at as string);
    const finished = after(end, 1441);
    const done = finished < now;
    runs.push({
      automation_id: autoReview, contact_id: a.contact_id, lead_id: a.lead_id, appointment_id: a.id, step: done ? 3 : 1,
      status: done ? "done" : "waiting", run_at: iso(done ? finished : after(end, 1440)), created_at: iso(end), finished_at: done ? iso(finished) : null,
      log: [
        { at: iso(end), step: 0, type: "wait", result: `waiting until ${iso(after(end, 1440))}` },
        ...(done ? [
          { at: iso(finished), step: 1, type: "text", result: "delivered" },
          { at: iso(finished), step: 2, type: "tag", result: "tag added" },
        ] : []),
      ],
    });
  }
  for (const a of upcoming) {
    if (LEADS[leadIds.indexOf(a.lead_id)].stage !== "Booked") continue;
    runs.push({
      automation_id: autoBooked, contact_id: a.contact_id, lead_id: a.lead_id, appointment_id: a.id, step: 1, status: "done",
      run_at: a.created_at, created_at: a.created_at, finished_at: a.created_at,
      log: [{ at: a.created_at, step: 0, type: "stage", result: "moved to Booked" }],
    });
  }

  // AI: suggestions waiting for approval, and some it already did.
  const lead = (i: number) => ({ contactId: contacts[LEADS[i].person].id, leadId: leadIds[i] });
  const conv1 = conversations[0].id as string;
  const aiActions = [
    {
      action_type: "sms.send", status: "proposed", trigger_type: "inbound_text", created_at: iso(ago(0.3)), expires_at: iso(after(now, 60 * 48)),
      summary: `Reply to ${first(PEOPLE[1].name)} with a time for Friday's estimate`, contact_id: lead(1).contactId, lead_id: lead(1).leadId,
      params: { conversationId: conv1, body: "Friday at 9:00 AM works great. Our estimator Dana will text when on the way. See you then!" },
    },
    {
      action_type: "task.create", status: "proposed", trigger_type: "lead_created", created_at: iso(ago(0.05)), expires_at: iso(after(now, 60 * 48)),
      summary: `Call ${first(PEOPLE[0].name)} today about the banging furnace`, contact_id: lead(0).contactId, lead_id: lead(0).leadId,
      params: { title: `Call ${first(PEOPLE[0].name)} about the banging furnace (possible delayed ignition)`, dueAt: iso(after(now, 120)), ...lead(0) },
    },
    {
      action_type: "lead.move", status: "proposed", trigger_type: "inbound_text", created_at: iso(ago(0.2)), expires_at: iso(after(now, 60 * 48)),
      summary: `Move ${first(PEOPLE[7].name)}'s thermostat lead to Estimate sent`, contact_id: lead(7).contactId, lead_id: lead(7).leadId,
      params: { leadId: lead(7).leadId, stageId: stage("Estimate sent") },
    },
    {
      action_type: "contact.tag", status: "proposed", trigger_type: "lead_created", created_at: iso(ago(1.1)), expires_at: iso(after(now, 60 * 48)),
      summary: `Tag ${first(PEOPLE[2].name)} as new construction`, contact_id: lead(2).contactId, lead_id: lead(2).leadId,
      params: { contactId: lead(2).contactId, tags: ["new-construction", "builder-referral"] },
    },
    {
      action_type: "contact.note", status: "succeeded", approved: true, trigger_type: "inbound_text", created_at: iso(ago(1)), finished_at: iso(ago(0.95)),
      summary: `Note the gate code ${first(PEOPLE[15].name)} texted`, contact_id: lead(15).contactId, lead_id: lead(15).leadId,
      params: { contactId: lead(15).contactId, body: "Back gate code is 4417 (texted by customer)." }, result: { ok: true },
    },
    {
      action_type: "task.create", status: "succeeded", approved: true, trigger_type: "lead_created", created_at: iso(ago(2.3)), finished_at: iso(ago(2.25)),
      summary: `Call ${first(PEOPLE[4].name)} about the leaking water heater`, contact_id: lead(4).contactId, lead_id: lead(4).leadId,
      params: { title: `Call ${first(PEOPLE[4].name)} about the leaking water heater`, ...lead(4) }, result: { ok: true },
    },
    {
      action_type: "sms.send", status: "rejected", trigger_type: "inbound_text", created_at: iso(ago(6)),
      summary: `Reply to ${first(PEOPLE[7].name)} about thermostat brands`, contact_id: lead(7).contactId, lead_id: lead(7).leadId,
      params: { conversationId: conversations[5].id, body: "We install most brands. Which one were you thinking of?" },
    },
  ];

  const thread = id();
  const aiThreads = [{ id: thread, title: "Which estimates need a follow-up?", created_at: iso(ago(0.5)) }];
  const aiMessages = [
    { thread_id: thread, role: "user", body: "Which estimates should I follow up on this week?", created_at: iso(ago(0.5)), links: [] },
    {
      thread_id: thread, role: "assistant", created_at: iso(after(ago(0.5), 1)),
      body: `You have 4 open estimates worth about $29,150 in total. The two to call first:\n\n1. ${PEOPLE[9].name}: furnace + AC replacement ($13,250), sent 8 days ago with no reply since.\n2. ${PEOPLE[12].name}: tankless water heater ($3,800), the oldest at 16 days.\n\n${PEOPLE[10].name}'s mini-split is waiting on model availability, and ${PEOPLE[11].name} asked for time to compare quotes.`,
      links: [
        { label: PEOPLE[9].name, href: `/app/${DEMO_TENANT.slug}/contacts/${contacts[LEADS[9].person].id}` },
        { label: PEOPLE[12].name, href: `/app/${DEMO_TENANT.slug}/contacts/${contacts[LEADS[12].person].id}` },
      ],
    },
  ];

  const insights = {
    days: 7,
    title: "Insights for the last 7 days",
    body: {
      headline: "A busy week: new leads are up, most got a reply within the hour, and the calendar is filling.",
      cards: [
        { title: "Fast replies", detail: "Most new leads this week heard back within an hour, many within 15 minutes. That speed is your best sales tool.", tone: "good", suggestion: "Keep the website welcome text on so every web lead hears back in a minute." },
        { title: "Estimates waiting", detail: "Four estimates are open and two have had no contact for over a week.", tone: "watch", suggestion: "Call the two oldest estimates today, or turn on the stalled-estimate check-in automation." },
        { title: "Online booking is working", detail: "Several of this week's appointments were booked on the website without a phone call.", tone: "good", suggestion: "" },
        { title: "Overdue follow-ups", detail: "Two follow-up tasks are past due.", tone: "problem", suggestion: "Clear the overdue tasks on the Leads page before starting new ones." },
      ],
    },
  };

  const today = localDate(now);
  const xmasYear = today.m === 12 && today.d > 25 ? today.y + 1 : today.y;

  return {
    tenant: DEMO_TENANT,
    profile: {
      legal_name: "Sawtooth Heating & Air LLC (sample business)",
      phone: "+12085550100",
      email: "hello@example.com",
      website_url: null,
      address_line1: "1200 W Main St",
      city: "Boise",
      region: "ID",
      postal_code: "83702",
      service_area: ["Boise", "Meridian", "Eagle", "Nampa", "Kuna", "Star", "Caldwell", "Garden City"],
      hours: { mon: { open: "07:00", close: "18:00" }, tue: { open: "07:00", close: "18:00" }, wed: { open: "07:00", close: "18:00" }, thu: { open: "07:00", close: "18:00" }, fri: { open: "07:00", close: "18:00" }, sat: { open: "09:00", close: "14:00" } },
      social: {},
      review_url: "https://example.com/review",
    },
    site: {
      id: id(),
      name: "Sawtooth Heating & Air",
      slug: DEMO_SITE_SLUG,
      theme: {
        colors: { primary: "#c2410c", accent: "#1e293b", background: "#ffffff", surface: "#faf6f3", text: "#1c1410", dark: "#1c1917" },
        fonts: { heading: "montserrat", body: "inter" },
        radius: "medium",
        buttonStyle: "solid",
        logoUrl: "",
      },
      settings: {
        headerCta: { label: "Book online", href: "/book" },
        showPhoneInHeader: true,
        footerText: "Sample business created to demonstrate Nexora. Not a real company.",
        seo: { titleSuffix: "Sawtooth Heating & Air", description: "Furnace and AC repair, tune-ups and new systems in Boise and the Treasure Valley.", ogImage: "", googleVerification: "", bingVerification: "" },
      },
    },
    pages: websitePages(),
    booking_settings: { slot_interval_min: 30, min_notice_min: 120, max_days_ahead: 45, cancel_notice_min: 1440 },
    services: services.map((s) => ({ id: s.id, name: s.name, description: s.description, duration_min: s.duration_min, buffer_before_min: s.buffer_before_min, buffer_after_min: s.buffer_after_min, price_cents: s.price_cents, is_bookable: s.is_bookable, position: s.position })),
    availability_rules: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, start_time: "07:00", end_time: "17:00" })).concat([{ weekday: 6, start_time: "09:00", end_time: "13:00" }]),
    availability_exceptions: [{ starts_on: `${xmasYear}-12-24`, ends_on: `${xmasYear}-12-25`, reason: "Closed for Christmas" }],
    contacts,
    leads,
    activities,
    tasks,
    appointments,
    form_submissions: formSubmissions,
    sms_consents: consents,
    conversations,
    messages,
    automations,
    automation_runs: runs,
    ai: { autonomy_ceiling: "approval" },
    ai_actions: aiActions,
    ai_threads: aiThreads,
    ai_messages: aiMessages,
    insights,
  };
}
