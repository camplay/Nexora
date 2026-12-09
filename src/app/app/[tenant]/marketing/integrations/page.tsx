import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import * as marketing from "@/server/services/marketing";
import { DemoPlaceholder, MarketingPage, marketingContext } from "../shared";

export const metadata: Metadata = { title: "Integrations · Marketing" };

const PROVIDERS = [
  { key: "meta", name: "Facebook and Instagram", text: "Publish posts, read post results, and bring in Meta ad spend.", when: "Planned with Social Media and Advertising" },
  { key: "google_ads", name: "Google Ads", text: "Bring in Google ad spend, clicks and conversions, and send won customers back to Google.", when: "Planned with Advertising" },
  { key: "google_business", name: "Google Business Profile", text: "See and reply to your Google reviews, and post updates.", when: "Planned with Reputation" },
  { key: "google_search_console", name: "Google Search Console", text: "Keywords and search positions for your website.", when: "Planned with SEO" },
  { key: "email", name: "Email sending", text: "Send newsletters and promotions from your own domain.", when: "Planned with Email Marketing" },
  { key: "tiktok", name: "TikTok", text: "Post videos to TikTok.", when: "Later" },
] as const;

const STATUS: Record<string, { label: string; tone: StatusTone }> = {
  active: { label: "Connected", tone: "success" },
  needs_reauth: { label: "Sign in again", tone: "warning" },
  revoked: { label: "Disconnected", tone: "neutral" },
  error: { label: "Problem", tone: "danger" },
};

export default async function IntegrationsPage({ params }: PageProps<"/app/[tenant]/marketing/integrations">) {
  const { tenant: slug } = await params;
  const ctx = await marketingContext(slug);
  if (!ctx) return <DemoPlaceholder />;
  const connections = await marketing.listConnections(ctx.tenant.id);

  return (
    <MarketingPage description="Accounts connected to Nexora. Sign-in tokens are encrypted and only used by Nexora's servers, never shown in your browser.">
      <ul className="grid gap-4 md:grid-cols-2">
        {PROVIDERS.map((p) => {
          const mine = connections.filter((c) => c.provider === p.key);
          return (
            <li key={p.key}>
              <Card className="h-full">
                <CardHeader>
                  <CardTitle className="flex flex-wrap items-center gap-2">
                    {p.name}
                    {mine.length === 0 && <StatusBadge tone="neutral">Not connected</StatusBadge>}
                  </CardTitle>
                  <CardDescription>{p.text}</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-2">
                  {mine.map((c) => (
                    <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
                      <span className="font-medium">{c.display_name ?? c.external_id}</span>
                      <StatusBadge tone={STATUS[c.status]?.tone ?? "neutral"}>{STATUS[c.status]?.label ?? c.status}</StatusBadge>
                    </div>
                  ))}
                  {mine.length === 0 && <p className="text-label text-muted-foreground">{p.when}.</p>}
                </CardContent>
              </Card>
            </li>
          );
        })}
      </ul>
    </MarketingPage>
  );
}
