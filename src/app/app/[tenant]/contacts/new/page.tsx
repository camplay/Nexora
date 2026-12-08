import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { getWorkspaceContext } from "@/lib/workspace";
import { roleAtLeast } from "@/server/auth/roles";
import { ContactForm } from "../crm-forms";

export const metadata: Metadata = { title: "Add contact" };

export default async function NewContactPage({ params }: PageProps<"/app/[tenant]/contacts/new">) {
  const { tenant: slug } = await params;
  const ws = await getWorkspaceContext(slug);
  const ctx = ws?.tenant;
  if (!ctx || !roleAtLeast(ctx.role, "staff") || !ctx.canWrite) notFound();
  return (
    <PageContainer className="max-w-3xl">
      <PageHeader
        title="Add contact"
        description="Phone numbers are saved in one format, so the same person is never added twice."
        actions={<Button asChild variant="ghost"><Link href={`/app/${slug}/contacts`}><ArrowLeft className="size-4" aria-hidden /> Contacts</Link></Button>}
      />
      <Card>
        <CardContent>
          <ContactForm slug={slug} />
        </CardContent>
      </Card>
    </PageContainer>
  );
}
