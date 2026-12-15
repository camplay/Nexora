import type { Metadata } from "next";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { SectionPlaceholder } from "@/components/shell/section-placeholder";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FIELD_ENTITIES, FIELD_ENTITY_LABELS, FIELD_KIND_LABELS, MAX_FIELDS } from "@/lib/custom-fields";
import { planIsEmpty } from "@/lib/industries";
import { getWorkspaceContext } from "@/lib/workspace";
import { roleAtLeast } from "@/server/auth/roles";
import { getAiNotes, listCustomFields, starterPlan } from "@/server/services/customize";
import { SettingsTabs } from "../tabs";
import { AddFieldForm, AiNotesForm, ApplyStarterButton, DeleteFieldButton, IndustryForm } from "./forms";

export const metadata: Metadata = { title: "Customize" };

export default async function CustomizePage({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant: slug } = await params;
  const ws = await getWorkspaceContext(slug);
  const ctx = ws?.tenant;
  if (!ctx) return <SectionPlaceholder segment="settings" plannedFeatures={["industry setup", "custom fields", "notes for AI"]} />;

  const canEdit = roleAtLeast(ctx.role, "admin") && ctx.canWrite;
  const [{ industry, plan }, fields, notes] = await Promise.all([starterPlan(ctx), listCustomFields(ctx.tenant.id), getAiNotes(ctx.tenant.id)]);

  return (
    <PageContainer>
      <PageHeader title="Settings" description="Fit Nexora to your trade: starter services and automations, your own fields, and notes for AI." />
      <SettingsTabs slug={slug} current="customize" />
      <div className="grid gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Starter setup for your trade</CardTitle>
            <CardDescription>
              Adds common services, ready-made automations (switched off until you turn them on), useful fields and notes for AI.
              Nothing you already have is changed, and prices stay blank for you to fill in.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-5">
            {canEdit ? <IndustryForm slug={slug} industry={industry} /> : <p className="text-body">Industry: {industry ?? "not set"}</p>}
            {plan && (planIsEmpty(plan) ? (
              <p className="text-label text-muted-foreground">Everything in the {industry} starter setup is already in place.</p>
            ) : (
              <div className="grid gap-4">
                <div className="grid gap-4 text-label sm:grid-cols-3">
                  {plan.services.length > 0 && (
                    <section><h3 className="mb-1 font-semibold">Services</h3>
                      <ul className="grid gap-0.5">{plan.services.map((s) => <li key={s.name}>{s.name} <span className="text-muted-foreground">· {s.duration_min} min</span></li>)}</ul>
                    </section>
                  )}
                  {plan.automations.length > 0 && (
                    <section><h3 className="mb-1 font-semibold">Automations (off)</h3>
                      <ul className="grid gap-0.5">{plan.automations.map((a) => <li key={a.name}>{a.name}</li>)}</ul>
                    </section>
                  )}
                  {(plan.fields.length > 0 || plan.aiNotes) && (
                    <section><h3 className="mb-1 font-semibold">Fields and AI</h3>
                      <ul className="grid gap-0.5">
                        {plan.fields.map((f) => <li key={`${f.entity}:${f.label}`}>{f.label} <span className="text-muted-foreground">· {FIELD_ENTITY_LABELS[f.entity].toLowerCase()}</span></li>)}
                        {plan.aiNotes && <li>Starter notes for AI</li>}
                      </ul>
                    </section>
                  )}
                </div>
                {canEdit && <ApplyStarterButton slug={slug} />}
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Notes for AI</CardTitle>
            <CardDescription>AI reads these with your business details every time it writes a reply, a suggestion or a briefing.</CardDescription>
          </CardHeader>
          <CardContent>
            <AiNotesForm slug={slug} notes={notes} editable={canEdit} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Custom fields</CardTitle>
            <CardDescription>Your own details on customers and leads, like a gate code or the age of their system. Anyone who can edit a customer can fill them in. Up to {MAX_FIELDS} of each.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-5">
            {FIELD_ENTITIES.map((entity) => {
              const list = fields.filter((f) => f.entity === entity);
              return (
                <section key={entity} className="grid gap-2">
                  <h3 className="text-label font-semibold">{FIELD_ENTITY_LABELS[entity]}</h3>
                  {list.length === 0 ? (
                    <p className="text-label text-muted-foreground">No fields yet.</p>
                  ) : (
                    <ul className="divide-y rounded-md border">
                      {list.map((f) => (
                        <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-label">
                          <span className="min-w-0">{f.label} <span className="text-muted-foreground">· {FIELD_KIND_LABELS[f.kind]}{f.kind === "choice" ? `: ${f.options.join(", ")}` : ""}</span></span>
                          {canEdit && <DeleteFieldButton slug={slug} field={f} />}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
            {canEdit && <AddFieldForm slug={slug} />}
          </CardContent>
        </Card>
      </div>
    </PageContainer>
  );
}
