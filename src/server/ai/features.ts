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
  assistant: { label: "AI assistant", tier: "standard", maxOutputTokens: 2500, timeoutSeconds: 50, promptVersion: "assistant@3", minRole: "viewer", typicalCredits: 15 },
  sales_assist: { label: "Lead next step", tier: "standard", maxOutputTokens: 1500, timeoutSeconds: 45, promptVersion: "sales_assist@1", minRole: "staff", typicalCredits: 4 },
  reply_draft: { label: "Reply drafts", tier: "fast", maxOutputTokens: 800, timeoutSeconds: 30, promptVersion: "reply_draft@1", minRole: "staff", typicalCredits: 0.5 },
  lead_response: { label: "New lead response", tier: "standard", maxOutputTokens: 1500, timeoutSeconds: 45, promptVersion: "lead_response@1", minRole: "staff", typicalCredits: 3 },
  insights: { label: "Business insights", tier: "standard", maxOutputTokens: 2000, timeoutSeconds: 50, promptVersion: "insights@1", minRole: "admin", typicalCredits: 5 },
  report: { label: "Business report", tier: "standard", maxOutputTokens: 4000, timeoutSeconds: 55, promptVersion: "report@1", minRole: "admin", typicalCredits: 10 },
  automation_ai: { label: "AI step in automations", tier: "fast", maxOutputTokens: 1200, timeoutSeconds: 25, promptVersion: "automation_ai@1", minRole: "staff", typicalCredits: 0.5 },
  ops_plan: { label: "Plan my day", tier: "fast", maxOutputTokens: 1500, timeoutSeconds: 30, promptVersion: "ops_plan@1", minRole: "staff", typicalCredits: 1 },
  briefing: { label: "Morning briefing", tier: "fast", maxOutputTokens: 1200, timeoutSeconds: 30, promptVersion: "briefing@1", minRole: "admin", typicalCredits: 1 },
} as const satisfies Record<string, FeatureDef>;

export type FeatureKey = keyof typeof FEATURES;
