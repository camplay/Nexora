import type { Metadata } from "next";
import { SectionPlaceholder } from "@/components/shell/section-placeholder";

export const metadata: Metadata = { title: "Conversations" };

export default function Page() {
  return <SectionPlaceholder segment="conversations" plannedFeatures={["two-way SMS inbox", "email history", "automated notification settings"]} />;
}
