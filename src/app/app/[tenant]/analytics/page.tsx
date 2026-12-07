import type { Metadata } from "next";
import { SectionPlaceholder } from "@/components/shell/section-placeholder";

export const metadata: Metadata = { title: "Analytics" };

export default function Page() {
  return <SectionPlaceholder segment="analytics" plannedFeatures={["traffic", "conversion funnels", "lead sources", "revenue trends"]} />;
}
