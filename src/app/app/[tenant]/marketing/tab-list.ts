/**
 * Marketing tabs, in the order Cameron listed them. Tabs whose phase isn't built yet show what
 * is coming; see the marketing plan (M0-M11).
 */
export const MARKETING_TABS = [
  { segment: "", label: "Overview" },
  { segment: "social", label: "Social Media" },
  { segment: "ads", label: "Advertising" },
  { segment: "email", label: "Email Marketing" },
  { segment: "sms", label: "SMS Marketing" },
  { segment: "campaigns", label: "Campaigns" },
  { segment: "automation", label: "Marketing Automation" },
  { segment: "seo", label: "SEO" },
  { segment: "reputation", label: "Reputation" },
  { segment: "analytics", label: "Analytics" },
  { segment: "integrations", label: "Integrations" },
] as const;

export type ComingSection = {
  title: string;
  description: string;
  planned: string[];
  /** What it waits on, in plain words. */
  needs?: string;
  /** Something that already works today. */
  today?: { label: string; href: string; text: string };
};

export const COMING: Record<"social" | "ads" | "email" | "sms" | "automation" | "seo" | "reputation", ComingSection> = {
  social: {
    title: "Social Media",
    description: "Plan, schedule and publish posts to Facebook and Instagram from one calendar.",
    planned: ["connect Facebook Pages and Instagram business accounts", "write posts with images or video", "content calendar and scheduling", "publish at the set time", "likes, comments and reach for each post", "several accounts per business"],
    needs: "Facebook and Instagram need Meta's approval before customers can connect, which needs the business paperwork.",
    today: { label: "Campaigns", href: "campaigns", text: "Make a tracked link for each post so leads from social media are counted." },
  },
  ads: {
    title: "Advertising",
    description: "See Google and Facebook ad spend next to the leads and customers it brings in.",
    planned: ["connect Google Ads and Meta ad accounts", "spend, impressions, clicks and cost per click", "cost per lead and per customer from real CRM results", "pause, resume and change budgets with your approval", "budget limits you set", "AI-written ad drafts"],
    needs: "Ad spend is always paid by your own ad account. Nexora never pays for or adds to it.",
    today: { label: "Analytics", href: "analytics", text: "Enter your monthly ad spend by hand to see cost per lead and return on spend now." },
  },
  email: {
    title: "Email Marketing",
    description: "Newsletters and promotions to customers who agreed to hear from you.",
    planned: ["email templates and a simple editor", "send to a segment or schedule for later", "opens, clicks, bounces and unsubscribes", "one-click unsubscribe and automatic suppression", "send from your own domain"],
  },
  sms: {
    title: "SMS Marketing",
    description: "Text promotions to customers who opted in to marketing texts.",
    planned: ["send to a segment or schedule for later", "quiet hours in the customer's time zone", "delivery tracking", "STOP opt-outs honored automatically", "monthly limits"],
    needs: "Live texts need the business's phone number and carrier registration for marketing messages.",
  },
  automation: {
    title: "Marketing Automation",
    description: "Follow-ups that start from what customers do: a form, a booking, a review, or going quiet.",
    planned: ["new-lead follow-up", "re-engage customers after 90 days", "ask happy customers for a referral", "follow up when a lead doesn't reply", "email steps and sequences that stop when someone replies"],
    today: { label: "Automations", href: "../automations", text: "Text, task, tag and stage automations already run today." },
  },
  seo: {
    title: "SEO",
    description: "Keywords, search positions, page speed and fixes for your website.",
    planned: ["keywords and positions from Google Search Console", "page speed scores", "sitemap and indexing status", "AI fixes for titles and descriptions"],
    today: { label: "SEO Manager", href: "../seo", text: "Page-by-page SEO scores and AI fixes are in the SEO Manager." },
  },
  reputation: {
    title: "Reputation",
    description: "Watch your Google reviews, reply to them, and ask happy customers for more.",
    planned: ["Google Business Profile connection", "new review alerts", "AI-drafted replies you approve", "automatic review requests after a job"],
    needs: "Reading and replying to Google reviews needs Google's API approval.",
    today: { label: "Automations", href: "../automations", text: "The \"Ask for a review\" recipe already texts customers your review link after a job." },
  },
};
