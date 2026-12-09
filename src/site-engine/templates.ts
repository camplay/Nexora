import { newSection, type StoredSection } from "./registry";
import type { FontKey } from "./theme";
import type { Business } from "./types";

/**
 * Starting websites for common trades. Each one lays out sensible pages and fills them from
 * the business profile plus plain starter text the owner replaces. Reviews and numbers are
 * left empty on purpose: they must be real.
 */
export type TradeTemplate = {
  key: string;
  label: string;
  description: string;
  palette: string;
  fonts: { heading: FontKey; body: FontKey };
  tagline: string;
  services: { name: string; description: string }[];
  reasons: string[];
  steps: [string, string][];
  faq: [string, string][];
};

export const TEMPLATES: TradeTemplate[] = [
  {
    key: "home-services",
    label: "Home services",
    description: "Handyman, remodeling, painting, general contracting.",
    palette: "slate",
    fonts: { heading: "manrope", body: "inter" },
    tagline: "Quality work, honest prices, and a crew that shows up on time.",
    services: [
      { name: "Repairs", description: "Small fixes and odd jobs around the house, done right the first time." },
      { name: "Remodeling", description: "Kitchens, bathrooms and basements, planned with you from start to finish." },
      { name: "Painting", description: "Interior and exterior painting with careful prep and clean-up." },
    ],
    reasons: ["Licensed and insured", "Upfront written quotes", "On time, every time", "Locally owned"],
    steps: [["Tell us about the job", "Call, text or send a message with a few photos."], ["Get a clear quote", "We visit, measure and give you a written price."], ["We get it done", "Tidy work, finished on schedule."]],
    faq: [["Do you offer free estimates?", "Yes. Tell us about your project and we'll set up a time to look."], ["Are you licensed and insured?", "Yes, fully licensed and insured."]],
  },
  {
    key: "lawn",
    label: "Lawn & landscaping",
    description: "Mowing, yard care, landscaping, snow removal.",
    palette: "evergreen",
    fonts: { heading: "montserrat", body: "inter" },
    tagline: "A yard you're proud of, without giving up your weekends.",
    services: [
      { name: "Weekly mowing", description: "Mow, edge and blow, on the same day every week." },
      { name: "Spring and fall cleanup", description: "Leaves, beds and branches cleared so your yard is ready for the season." },
      { name: "Landscaping", description: "Plants, mulch, rock and design for beds and borders." },
    ],
    reasons: ["Same crew every visit", "Text reminders before we come", "No long contracts", "Locally owned"],
    steps: [["Request a quote", "Tell us your address and what you need."], ["Pick a schedule", "Weekly, every other week, or one time."], ["Enjoy your yard", "We take care of the rest."]],
    faq: [["Do I need to be home?", "No. Just make sure gates are unlocked and pets are inside."], ["What if it rains?", "We move your visit to the next dry day and let you know."]],
  },
  {
    key: "cleaning",
    label: "Cleaning",
    description: "House cleaning, move-out, carpet, windows, pressure washing.",
    palette: "harbor",
    fonts: { heading: "poppins", body: "inter" },
    tagline: "Come home to a clean house, with a team you can trust.",
    services: [
      { name: "Regular cleaning", description: "Weekly or every-other-week cleaning, room by room." },
      { name: "Deep cleaning", description: "Top to bottom, including the spots that get skipped." },
      { name: "Move-in and move-out", description: "Empty-home cleaning so you get your deposit back." },
    ],
    reasons: ["Background-checked cleaners", "Supplies included", "Happiness guarantee", "Easy online booking"],
    steps: [["Book online", "Pick a time that suits you."], ["We clean", "A friendly, trained team arrives on time."], ["Relax", "Not happy with something? We'll come back and fix it."]],
    faq: [["Do I need to provide supplies?", "No, we bring everything we need."], ["Can I keep the same cleaner?", "Yes, we schedule the same team whenever we can."]],
  },
  {
    key: "trades",
    label: "HVAC, plumbing & electrical",
    description: "Heating, cooling, plumbing, electrical, roofing.",
    palette: "ember",
    fonts: { heading: "montserrat", body: "inter" },
    tagline: "Fast, friendly service with upfront prices and no surprises.",
    services: [
      { name: "Repairs", description: "Same-day service for most repairs, with the price agreed before we start." },
      { name: "Maintenance", description: "Yearly check-ups that prevent breakdowns and keep bills down." },
      { name: "New installs", description: "Right-sized equipment, installed cleanly and explained clearly." },
    ],
    reasons: ["Licensed technicians", "Upfront pricing", "Same-day service", "Work guaranteed"],
    steps: [["Call or book online", "Tell us what's going on."], ["We diagnose and quote", "You approve the price before any work starts."], ["Fixed and tested", "We clean up and make sure everything works."]],
    faq: [["Do you offer emergency service?", "Call us and we'll get someone out as fast as we can."], ["Is there a service call fee?", "Tell customers how you charge here."]],
  },
  {
    key: "salon",
    label: "Salon & beauty",
    description: "Hair, nails, lashes, spa, barbers.",
    palette: "orchid",
    fonts: { heading: "playfair", body: "lora" },
    tagline: "Look and feel your best, in a space made for you.",
    services: [
      { name: "Haircuts and styling", description: "Cuts, blowouts and styling for every hair type." },
      { name: "Color", description: "Highlights, balayage, all-over color and touch-ups." },
      { name: "Treatments", description: "Conditioning and care treatments for healthy hair." },
    ],
    reasons: ["Experienced stylists", "Easy online booking", "Quality products", "Relaxing space"],
    steps: [["Book online", "Choose a service and a time."], ["Your visit", "We talk through what you want first."], ["Leave happy", "Book your next visit before you go."]],
    faq: [["What is your cancellation policy?", "Tell customers your policy here."], ["Do you take walk-ins?", "Tell customers whether you take walk-ins."]],
  },
  {
    key: "auto",
    label: "Auto & detailing",
    description: "Detailing, repair, tires, mobile mechanics.",
    palette: "glacier",
    fonts: { heading: "oswald", body: "inter" },
    tagline: "Honest work on your vehicle, done right and done on time.",
    services: [
      { name: "Detailing", description: "Interior and exterior detailing packages." },
      { name: "Maintenance", description: "Oil changes, brakes, tires and inspections." },
      { name: "Repairs", description: "Clear diagnosis and a price before we start." },
    ],
    reasons: ["Certified technicians", "Upfront pricing", "Warranty on work", "Locally owned"],
    steps: [["Book a time", "Online or by phone."], ["Drop off or we come to you", "Whatever is easiest."], ["Back on the road", "We walk you through what we did."]],
    faq: [["How long will it take?", "Tell customers typical times here."], ["Do you offer mobile service?", "Tell customers if you come to them."]],
  },
];

export const BLANK_TEMPLATE = "blank";

const tel = (phone: string | null) => (phone ? `tel:${phone.replace(/[^\d+]/g, "")}` : "");

/** The pages a new website starts with. Unknown keys give the simple Home + Contact site. */
export function templatePages(key: string, business: Business): { path: string; title: string; position: number; sections: StoredSection[] }[] {
  const t = TEMPLATES.find((x) => x.key === key);
  const phoneHref = tel(business.phone);
  const contactLink = { label: "Get a free quote", href: "/contact" };
  const callLink = phoneHref ? { label: `Call ${business.phone}`, href: phoneHref } : { label: "", href: "" };
  const place = [business.city, business.region].filter(Boolean).join(", ");
  const name = business.name;

  if (!t) {
    const primary = phoneHref ? callLink : { label: "Contact us", href: "/contact" };
    return [
      {
        path: "", title: "Home", position: 0,
        sections: [
          newSection("hero", { variant: "centered", eyebrow: place ? `Serving ${place}` : "", heading: name, primary, secondary: phoneHref ? { label: "Contact us", href: "/contact" } : { label: "", href: "" } }),
          newSection("services", { heading: "Our services" }),
          newSection("features", { heading: `Why choose ${name}` }),
          newSection("testimonials", { heading: "What our customers say" }),
          newSection("serviceArea", { heading: "Areas we serve" }),
          newSection("cta", { heading: "Ready to get started?", primary }),
        ],
      },
      { path: "contact", title: "Contact", position: 10, sections: [newSection("contact", { heading: "Get in touch" })] },
    ];
  }

  const services = t.services.map((s) => ({ ...s, price: "", link: { label: "", href: "" }, image: "" }));
  const reasons = t.reasons.map((title) => ({ title, body: "" }));
  return [
    {
      path: "", title: "Home", position: 0,
      sections: [
        newSection("hero", { variant: "centered", eyebrow: place ? `Proudly serving ${place}` : "", heading: name, subheading: t.tagline, primary: contactLink, secondary: callLink }),
        newSection("services", { variant: "cards", heading: "What we do", items: services.map((s) => ({ ...s, link: { label: "Learn more", href: "/services" } })) }),
        newSection("features", { variant: "checklist", heading: `Why choose ${name}`, items: reasons }),
        newSection("process", { heading: "How it works", items: t.steps.map(([title, body]) => ({ title, body })) }),
        newSection("testimonials", { heading: "What our customers say" }),
        newSection("serviceArea", { heading: "Areas we serve" }),
        newSection("cta", { heading: "Ready to get started?", body: phoneHref ? `Call ${business.phone} or send us a message.` : "Send us a message and we'll get back to you.", primary: contactLink, secondary: callLink }),
      ],
    },
    {
      path: "services", title: "Services", position: 10,
      sections: [
        newSection("hero", { variant: "centered", heading: "Our services", subheading: t.tagline, primary: contactLink }),
        newSection("services", { variant: "list", heading: "", items: services }),
        newSection("faq", { heading: "Common questions", items: t.faq.map(([question, answer]) => ({ question, answer })) }),
        newSection("cta", { heading: "Have a question?", primary: contactLink, secondary: callLink }),
      ],
    },
    {
      path: "about", title: "About", position: 20,
      sections: [
        newSection("about", { variant: "imageRight", heading: `About ${name}`, body: "Tell your story here: who you are, how you got started, and what you care about.\n\nCustomers like knowing who they're hiring." }),
        newSection("features", { variant: "grid", heading: "What you can expect", items: reasons }),
        newSection("cta", { heading: "Let's talk about your project", primary: contactLink }),
      ],
    },
    { path: "contact", title: "Contact", position: 30, sections: [newSection("contact", { heading: "Get in touch", formHeading: "Send us a message" })] },
  ];
}

const KEYWORDS: [string, RegExp][] = [
  ["lawn", /lawn|landscap|yard|garden|snow|tree|irrigat|sprinkler/i],
  ["cleaning", /clean|maid|janitor|carpet|window|pressure|wash/i],
  ["salon", /salon|hair|nail|beauty|\bspa\b|lash|barber|brow|esthetic|massage/i],
  ["trades", /hvac|heat|\bair\b|cool|plumb|electric|roof|solar|furnace/i],
  ["auto", /auto|\bcars?\b|detail|mechanic|tire|truck|vehicle/i],
  ["home-services", /handyman|remodel|paint|contract|construct|carpent|floor|fenc|home/i],
];

/** The template that best matches a business's industry, if any. */
export function suggestTemplate(industry: string | null | undefined): string | undefined {
  if (!industry) return undefined;
  return KEYWORDS.find(([, re]) => re.test(industry))?.[0];
}
