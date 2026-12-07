import type { Metadata } from "next";
import { SectionPlaceholder } from "@/components/shell/section-placeholder";

export const metadata: Metadata = { title: "Settings" };

export default function Page() {
  return <SectionPlaceholder segment="settings" plannedFeatures={["business details", "team and permissions", "notifications", "billing", "integrations"]} />;
}
