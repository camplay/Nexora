import { AiError } from "@/server/integrations/anthropic";
import { formatCredits } from "./credits";

export { AiError };

/** The database refused to hold credits for a request; Claude was not called. */
export class AiRefusedError extends AiError {
  constructor(readonly reason: string, readonly neededUnits?: number, readonly availableUnits?: number) {
    super(refusalMessage(reason, neededUnits, availableUnits));
  }
}

export function refusalMessage(reason: string, needed?: number, available?: number) {
  switch (reason) {
    case "insufficient_credits":
      return needed != null && available != null
        ? `Not enough AI credits: this needs up to ${formatCredits(needed)} and ${formatCredits(available)} are left. Credits refill when your plan renews.`
        : "Not enough AI credits left. Credits refill when your plan renews.";
    case "ai_off":
      return "AI is switched off for this business. An owner can turn it back on in Settings.";
    case "ai_off_platform":
      return "AI is paused by Nexora right now. Please try again later.";
    case "feature_off":
      return "This AI feature is switched off for your business.";
    case "business_inactive":
      return "This account is suspended, so AI is off.";
    case "billing_hold":
      return "AI is paused while a billing question is sorted out.";
    case "rate_limited":
      return "Too many AI requests at once. Please wait a minute and try again.";
    case "daily_limit":
      return "This AI feature has reached its daily limit. Try again tomorrow.";
    case "busy":
      return "Other AI requests are still running for your business. Try again in a moment.";
    case "duplicate":
      return "That request is already running.";
    default:
      return "AI couldn't run just now. Please try again.";
  }
}
