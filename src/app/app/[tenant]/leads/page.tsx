import type { Metadata } from "next";
import { SectionPlaceholder } from "@/components/shell/section-placeholder";

export const metadata: Metadata = { title: "Leads" };

export default function Page() {
  return <SectionPlaceholder segment="leads" plannedFeatures={["pipeline board", "custom stages", "lead source tracking", "follow-up reminders"]} />;
}
