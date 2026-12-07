import type { Metadata } from "next";
import { SectionPlaceholder } from "@/components/shell/section-placeholder";

export const metadata: Metadata = { title: "SEO Manager" };

export default function Page() {
  return <SectionPlaceholder segment="seo" plannedFeatures={["page titles", "meta descriptions", "schema markup", "sitemaps", "indexing controls"]} />;
}
