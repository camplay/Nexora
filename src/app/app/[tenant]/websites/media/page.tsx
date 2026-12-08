import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { getWorkspaceContext } from "@/lib/workspace";
import { roleAtLeast } from "@/server/auth/roles";
import { listMedia } from "@/server/services/media";
import { MediaLibrary } from "./library";

export const metadata: Metadata = { title: "Image library" };

export default async function MediaPage({ params }: PageProps<"/app/[tenant]/websites/media">) {
  const { tenant: slug } = await params;
  const ws = await getWorkspaceContext(slug);
  const ctx = ws?.tenant;
  if (!ctx || !roleAtLeast(ctx.role, "admin")) notFound();
  const items = await listMedia(ctx.tenant.id);
  return (
    <PageContainer>
      <PageHeader
        title="Image library"
        description="Photos and logos for your website. Large photos are shrunk automatically so pages load fast."
        actions={<Button asChild variant="ghost"><Link href={`/app/${slug}/websites`}><ArrowLeft className="size-4" aria-hidden /> Websites</Link></Button>}
      />
      <MediaLibrary slug={slug} items={items} editable={ctx.canWrite} />
    </PageContainer>
  );
}
