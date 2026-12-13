/**
 * Credits as people see them. The database counts units: 1 credit = 1,000 units = $0.01 of
 * Nexora AI value. Pure functions, safe for client components.
 */
export const UNITS_PER_CREDIT = 1000;

export function unitsToCredits(units: number) {
  return units / UNITS_PER_CREDIT;
}

/** "1,240", "12.5", "0.1": whole credits once there are 100 or more, else one decimal. */
export function formatCredits(units: number) {
  const credits = unitsToCredits(Math.max(0, units));
  const rounded = credits >= 100 ? Math.floor(credits) : Math.floor(credits * 10) / 10;
  return rounded.toLocaleString("en-US", { maximumFractionDigits: 1 });
}

export type AiBalance = {
  enabled: boolean;
  switchedOffByBusiness: boolean;
  availableUnits: number;
  /** The rest are only filled in for owners and admins. */
  allowanceUnits: number | null;
  periodGrantedUnits: number | null;
  lotUnits: number | null;
  heldUnits: number | null;
  plan: string | null;
  periodEnd: string | null;
  nextLotExpiry: string | null;
};

/** "Under 1 credit", "About 1 credit", "About 15 credits": for hints next to AI buttons. */
export function creditHint(typicalCredits: number) {
  if (typicalCredits < 1) return "Under 1 credit";
  const n = Math.round(typicalCredits);
  return n === 1 ? "About 1 credit" : `About ${n.toLocaleString("en-US")} credits`;
}

/** Whether AI can run for a business right now, and why not, for the shell and AI buttons. */
export type AiStatus = { state: "ready" | "not_connected" | "off" | "no_credits"; units: number };

export function aiStatus(available: boolean, balance: Pick<AiBalance, "enabled" | "availableUnits"> | null): AiStatus {
  if (!available) return { state: "not_connected", units: 0 };
  if (!balance || !balance.enabled) return { state: "off", units: balance?.availableUnits ?? 0 };
  if (balance.availableUnits < UNITS_PER_CREDIT) return { state: "no_credits", units: balance.availableUnits };
  return { state: "ready", units: balance.availableUnits };
}

export const AI_STATUS_TEXT: Record<Exclude<AiStatus["state"], "ready">, string> = {
  not_connected: "AI isn't connected on Nexora yet.",
  off: "AI is switched off for your business. An owner can turn it on under AI settings.",
  no_credits: "Your business is out of AI credits. Credits refill when your plan renews.",
};
