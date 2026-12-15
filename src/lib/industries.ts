import { RECIPES, type AutomationInput } from "./automations";
import type { INDUSTRIES } from "./options";

/**
 * Industry starter setups: services with typical lengths, ready-made automations (added
 * switched off), suggested custom fields and starter notes for AI, per trade. Adding one
 * only creates what the business doesn't have yet (matched by name), through the same
 * permissions as adding them by hand. Prices are left empty: they must be the owner's.
 * Pure, so the preview and the apply step can't disagree.
 */

export type Industry = (typeof INDUSTRIES)[number];

export type StarterField = { entity: "contact" | "lead"; label: string; kind: "text" | "number" | "date" | "choice" | "yes_no"; options?: string[] };

export type IndustryProfile = {
  services: { name: string; duration_min: number; description: string }[];
  /** Keys from RECIPES, plus any trade-specific automations. */
  recipes: string[];
  extra: AutomationInput[];
  fields: StarterField[];
  aiNotes: string;
};

const NO_FILTER = {} as AutomationInput["filter"];

const checkIn = (name: string, body: string, days: number): AutomationInput => ({
  name, trigger: "appointment_completed", filter: NO_FILTER,
  steps: [{ type: "wait", minutes: days * 1440 }, { type: "text", body }],
});

const COMMON_NOTES = "Never quote a firm price by text; offer to book an estimate instead. Be friendly and brief.";

export const INDUSTRY_PROFILES: Record<Industry, IndustryProfile> = {
  "Lawn care and landscaping": {
    services: [
      { name: "Lawn mowing", duration_min: 60, description: "Mow, edge and blow off walks and drives." },
      { name: "Yard cleanup", duration_min: 180, description: "Leaves, branches and beds cleared out." },
      { name: "Aeration", duration_min: 90, description: "Core aeration to help the lawn breathe and grow." },
      { name: "Free estimate", duration_min: 30, description: "We look at the property and give you a written price." },
    ],
    recipes: ["speed", "review", "winback"],
    extra: [checkIn("Seasonal check-in", "Hi {first_name}, it's {business}. Want us to put you on the schedule again this season? Just reply to this text.", 60)],
    fields: [
      { entity: "contact", label: "Gate code", kind: "text" },
      { entity: "contact", label: "Lot size", kind: "choice", options: ["Small", "Medium", "Large", "Acreage"] },
      { entity: "contact", label: "Dog in yard", kind: "yes_no" },
    ],
    aiNotes: `${COMMON_NOTES} Weather can move jobs; if a customer asks about rain, say we'll text them if the day changes.`,
  },
  "Auto detailing": {
    services: [
      { name: "Interior detail", duration_min: 150, description: "Vacuum, shampoo, wipe-down and windows." },
      { name: "Exterior wash and wax", duration_min: 120, description: "Hand wash, clay and wax." },
      { name: "Full detail", duration_min: 240, description: "Inside and out." },
    ],
    recipes: ["speed", "review", "winback"],
    extra: [checkIn("Time for another detail", "Hi {first_name}, it's been a while since your detail with {business}. Want to book another? Reply and we'll find a time.", 90)],
    fields: [
      { entity: "contact", label: "Vehicle", kind: "text" },
      { entity: "contact", label: "Vehicle size", kind: "choice", options: ["Car", "SUV", "Truck", "Van"] },
    ],
    aiNotes: `${COMMON_NOTES} Ask for the vehicle make and model before booking.`,
  },
  "Pressure washing": {
    services: [
      { name: "House wash", duration_min: 180, description: "Soft wash of siding, eaves and trim." },
      { name: "Driveway and walks", duration_min: 120, description: "Concrete cleaned and rinsed." },
      { name: "Deck or fence", duration_min: 150, description: "Wood cleaned and brightened." },
      { name: "Free estimate", duration_min: 30, description: "We look at the job and give you a written price." },
    ],
    recipes: ["speed", "review", "winback"],
    extra: [],
    fields: [
      { entity: "contact", label: "Outdoor water spigot", kind: "yes_no" },
      { entity: "lead", label: "Square feet", kind: "number" },
    ],
    aiNotes: `${COMMON_NOTES} We need an outdoor water spigot on site.`,
  },
  "Window cleaning": {
    services: [
      { name: "Exterior windows", duration_min: 120, description: "Outside glass, frames and sills." },
      { name: "Inside and out", duration_min: 180, description: "Both sides of every window, screens wiped." },
      { name: "Gutter cleaning", duration_min: 90, description: "Gutters cleared and downspouts checked." },
    ],
    recipes: ["speed", "review", "winback"],
    extra: [checkIn("Time for clean windows", "Hi {first_name}, it's {business}. Ready for your next window cleaning? Reply and we'll set it up.", 90)],
    fields: [
      { entity: "contact", label: "Stories", kind: "choice", options: ["1", "2", "3+"] },
      { entity: "contact", label: "Window count", kind: "number" },
    ],
    aiNotes: `${COMMON_NOTES} Ask how many stories the home has before quoting a visit.`,
  },
  HVAC: {
    services: [
      { name: "Furnace tune-up", duration_min: 60, description: "Clean, test and safety-check your furnace." },
      { name: "AC tune-up", duration_min: 60, description: "Clean coils, check refrigerant and test cooling." },
      { name: "Repair visit", duration_min: 90, description: "Diagnose and fix heating or cooling problems." },
      { name: "Replacement estimate", duration_min: 60, description: "Size and price a new system." },
    ],
    recipes: ["speed", "review", "thanks"],
    extra: [checkIn("Tune-up reminder", "Hi {first_name}, it's {business}. It's about time for your next tune-up. Reply and we'll get you scheduled.", 90)],
    fields: [
      { entity: "contact", label: "System type", kind: "choice", options: ["Furnace", "Heat pump", "Boiler", "AC only", "Mini-split"] },
      { entity: "contact", label: "System age (years)", kind: "number" },
      { entity: "contact", label: "Filter size", kind: "text" },
    ],
    aiNotes: `${COMMON_NOTES} No heat or no cooling in extreme weather is urgent: suggest the soonest repair visit and flag it for a call.`,
  },
  Plumbing: {
    services: [
      { name: "Service call", duration_min: 90, description: "Diagnose and fix leaks, clogs and fixtures." },
      { name: "Drain cleaning", duration_min: 60, description: "Clear slow or blocked drains." },
      { name: "Water heater estimate", duration_min: 45, description: "Repair or replacement options with a written price." },
    ],
    recipes: ["speed", "review", "thanks"],
    extra: [],
    fields: [
      { entity: "contact", label: "Water heater age (years)", kind: "number" },
      { entity: "lead", label: "Emergency", kind: "yes_no" },
    ],
    aiNotes: `${COMMON_NOTES} An active leak or no water is urgent: tell them to shut off the main valve if they can and flag it for a call.`,
  },
  Roofing: {
    services: [
      { name: "Roof inspection", duration_min: 60, description: "Full inspection with photos." },
      { name: "Repair visit", duration_min: 180, description: "Fix leaks, flashing and missing shingles." },
      { name: "Replacement estimate", duration_min: 60, description: "Measure and price a new roof." },
    ],
    recipes: ["speed", "review"],
    extra: [],
    fields: [
      { entity: "lead", label: "Insurance claim", kind: "yes_no" },
      { entity: "contact", label: "Roof type", kind: "choice", options: ["Asphalt shingle", "Metal", "Tile", "Flat"] },
      { entity: "contact", label: "Roof age (years)", kind: "number" },
    ],
    aiNotes: `${COMMON_NOTES} For storm damage, offer an inspection and ask whether they are filing an insurance claim.`,
  },
  Painting: {
    services: [
      { name: "Interior estimate", duration_min: 45, description: "Walk through the rooms and give a written price." },
      { name: "Exterior estimate", duration_min: 60, description: "Look at siding and trim and give a written price." },
      { name: "Touch-up visit", duration_min: 120, description: "Small areas and repairs." },
    ],
    recipes: ["speed", "review", "winback"],
    extra: [],
    fields: [
      { entity: "lead", label: "Rooms", kind: "number" },
      { entity: "lead", label: "Interior or exterior", kind: "choice", options: ["Interior", "Exterior", "Both"] },
    ],
    aiNotes: `${COMMON_NOTES} Ask which rooms or surfaces and roughly when they'd like it done.`,
  },
  "Other home service": {
    services: [
      { name: "Service visit", duration_min: 90, description: "We come out and take care of it." },
      { name: "Free estimate", duration_min: 30, description: "We look at the job and give you a written price." },
    ],
    recipes: ["speed", "review", "winback"],
    extra: [],
    fields: [{ entity: "contact", label: "Gate or access code", kind: "text" }],
    aiNotes: COMMON_NOTES,
  },
};

export function industryProfile(industry: string | null | undefined): IndustryProfile | null {
  return industry && industry in INDUSTRY_PROFILES ? INDUSTRY_PROFILES[industry as Industry] : null;
}

/** Every automation the profile would add, with the shared recipes filled in. */
export function profileAutomations(p: IndustryProfile): AutomationInput[] {
  const fromRecipes = p.recipes.flatMap((key) => {
    const r = RECIPES.find((x) => x.key === key);
    return r ? [{ ...r.input, filter: r.input.filter ?? NO_FILTER }] : [];
  });
  return [...fromRecipes, ...p.extra];
}

const norm = (s: string) => s.trim().toLowerCase();

export type StarterPlan = {
  services: IndustryProfile["services"];
  automations: AutomationInput[];
  fields: StarterField[];
  aiNotes: string | null;
};

/** What adding the starter setup would create, given what the business already has. */
export function planStarter(
  p: IndustryProfile,
  have: { services: string[]; automations: string[]; fields: { entity: string; label: string }[]; aiNotes: string | null },
): StarterPlan {
  const svc = new Set(have.services.map(norm));
  const auto = new Set(have.automations.map(norm));
  const fld = new Set(have.fields.map((f) => `${f.entity}:${norm(f.label)}`));
  return {
    services: p.services.filter((s) => !svc.has(norm(s.name))),
    automations: profileAutomations(p).filter((a) => !auto.has(norm(a.name))),
    fields: p.fields.filter((f) => !fld.has(`${f.entity}:${norm(f.label)}`)),
    aiNotes: have.aiNotes?.trim() ? null : p.aiNotes,
  };
}

export function planIsEmpty(plan: StarterPlan) {
  return !plan.services.length && !plan.automations.length && !plan.fields.length && !plan.aiNotes;
}
