import type { SectionType } from "./registry";

/**
 * Starter content for a newly added section, so it shows up in the preview looking like a
 * real section instead of an empty gap. Everything is plain guidance the owner replaces.
 * Reviews and numbers start empty on purpose: those must be real.
 */
export const SAMPLE: Partial<Record<SectionType, Record<string, unknown>>> = {
  hero: {
    heading: "Say what you do and where, in one line",
    subheading: "One or two sentences on why customers choose you.",
    primary: { label: "Get a free quote", href: "/contact" },
  },
  about: {
    heading: "About us",
    body: "Tell your story: who you are, how long you've been doing this, and what you care about.\n\nCustomers like knowing who will show up at their door.",
  },
  richText: { heading: "Heading", body: "Write your text here. Leave a blank line between paragraphs." },
  services: {
    heading: "Our services",
    items: [
      { name: "First service", description: "What's included and who it's for." },
      { name: "Second service", description: "What's included and who it's for." },
      { name: "Third service", description: "What's included and who it's for." },
    ],
  },
  process: {
    heading: "How it works",
    items: [
      { title: "Get in touch", body: "Call, text or book online." },
      { title: "We do the work", body: "On time, with a clear price up front." },
      { title: "You're all set", body: "We follow up to make sure you're happy." },
    ],
  },
  gallery: { heading: "Our work" },
  serviceArea: { heading: "Areas we serve" },
  testimonials: { heading: "What customers say", items: [{ quote: "", name: "", detail: "", rating: "5" }] },
  features: {
    heading: "Why choose us",
    items: [
      { title: "Licensed and insured", body: "" },
      { title: "Upfront pricing", body: "" },
      { title: "On time, every time", body: "" },
      { title: "Locally owned", body: "" },
    ],
  },
  stats: { items: [{ value: "", label: "" }] },
  faq: {
    heading: "Questions customers ask",
    items: [{ question: "Do you offer free estimates?", answer: "Write your answer here." }],
  },
  cta: { heading: "Ready to get started?", body: "Call or book online today.", primary: { label: "Book now", href: "/contact" } },
  contact: { heading: "Contact us" },
  booking: { heading: "Book online" },
};
