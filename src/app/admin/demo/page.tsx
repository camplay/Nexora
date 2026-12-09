import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DEMO_TENANT } from "@/server/demo/data";
import { getDemoStatus } from "@/server/services/demo";
import { formatDateTime } from "../status";
import { LoadDemoForm, RemoveDemoForm } from "./forms";

export const metadata = { title: "Demo data" };

export default async function DemoPage() {
  const demo = await getDemoStatus();
  const t = demo.tenant;
  const stats = [
    { label: "Contacts", value: demo.counts.contacts },
    { label: "Leads", value: demo.counts.leads },
    { label: "Appointments", value: demo.counts.appointments },
    { label: "Text conversations", value: demo.counts.conversations },
    { label: "Automations", value: demo.counts.automations },
    { label: "AI approvals waiting", value: demo.counts.approvals },
  ];
  return (
    <PageContainer>
      <PageHeader
        title="Demo data"
        description="A sample business with a live website and a busy CRM, for showing Nexora to prospects. It is kept apart from real businesses."
      />
      <div className="grid gap-6">
        <Card>
          <CardHeader>
            <CardTitle>{t ? t.name : DEMO_TENANT.name}</CardTitle>
            <CardDescription>
              {t
                ? `Loaded ${formatDateTime(t.created_at)}. You are its owner, so it appears in your business switcher.`
                : "A fictional heating and air company in Boise: a published 5-page website with online booking, 24 customers and leads across every pipeline stage, appointments, text conversations, automations, AI approvals and insights. Dates are set around today."}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-5">
            {t && (
              <>
                <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                  {stats.map((s) => (
                    <div key={s.label}>
                      <dt className="text-caption text-muted-foreground">{s.label}</dt>
                      <dd className="text-title tabular-nums">{s.value}</dd>
                    </div>
                  ))}
                </dl>
                <div className="flex flex-wrap gap-2">
                  <Button asChild>
                    <Link href={`/app/${t.slug}`}>Open the dashboard</Link>
                  </Button>
                  {demo.site?.status === "live" && (
                    <Button asChild variant="outline">
                      <a href={`/sites/${demo.site.slug}`} target="_blank" rel="noreferrer">
                        View the website <ExternalLink />
                      </a>
                    </Button>
                  )}
                </div>
              </>
            )}
            <div className="grid gap-2">
              <p className="text-body text-muted-foreground">
                {t
                  ? "Reset after a demo to undo anything you changed. It replaces the whole demo business with a fresh copy, with dates moved to around today."
                  : "Loading takes a few seconds. You can reset or remove it at any time."}
              </p>
              <LoadDemoForm loaded={Boolean(t)} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Safe to show</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="grid list-disc gap-1 pl-5 text-body text-muted-foreground">
              <li>It never texts anyone: no texting number is connected, so sends are blocked. Phone numbers are fictional 555-01xx numbers and emails use example.com.</li>
              <li>Its website pages are hidden from Google, and the footer says it is a sample business.</li>
              <li>Approving an AI suggestion really runs it, inside the demo business only. Asking AI for something new uses the demo business&apos;s credits, which start at zero.</li>
              <li>Load, reset and remove only ever touch the business marked as the demo. Each one is recorded in the audit log.</li>
            </ul>
          </CardContent>
        </Card>

        {t && (
          <Card className="border-destructive/40">
            <CardHeader>
              <CardTitle>Remove the demo business</CardTitle>
              <CardDescription>Deletes it and everything in it, including its website and any photos uploaded to it.</CardDescription>
            </CardHeader>
            <CardContent>
              <RemoveDemoForm slug={t.slug} />
            </CardContent>
          </Card>
        )}
      </div>
    </PageContainer>
  );
}
