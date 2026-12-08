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
