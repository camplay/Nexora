import type { MemberRole } from "@/server/auth/roles";
import type { ModelTier } from "@/server/integrations/anthropic";

/**
 * Every AI feature in Nexora. Each one names its model tier, output limit, timeout and
 * prompt version; the gateway uses these for the worst-case credit hold. The keys and
 * minimum roles must match the ai_features table (the database enforces the role again).
 */
export type FeatureDef = {
  label: string;
  tier: ModelTier;
  maxOutputTokens: number;
  /** Must stay under the calling route's maxDuration. */
  timeoutSeconds: number;
  promptVersion: string;
  minRole: MemberRole;
  /** A typical charge, in credits, for "about N credits" hints. Real charges use real tokens. */
  typicalCredits: number;
};

export const FEATURES = {
  site_generate: { label: "Build a website with AI", tier: "best", maxOutputTokens: 32000, timeoutSeconds: 270, promptVersion: "site_generate@2", minRole: "admin", typicalCredits: 140 },
  field_rewrite: { label: "Rewrite with AI", tier: "standard", maxOutputTokens: 2000, timeoutSeconds: 45, promptVersion: "field_rewrite@2", minRole: "admin", typicalCredits: 2 },
  seo_suggest: { label: "SEO suggestions", tier: "standard", maxOutputTokens: 1500, timeoutSeconds: 45, promptVersion: "seo_suggest@2", minRole: "admin", typicalCredits: 3 },
  alt_text: { label: "Photo descriptions", tier: "fast", maxOutputTokens: 500, timeoutSeconds: 30, promptVersion: "alt_text@2", minRole: "admin", typicalCredits: 0.1 },
} as const satisfies Record<string, FeatureDef>;

export type FeatureKey = keyof typeof FEATURES;
