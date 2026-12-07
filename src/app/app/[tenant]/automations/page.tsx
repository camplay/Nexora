import type { Metadata } from "next";
import { SectionPlaceholder } from "@/components/shell/section-placeholder";

export const metadata: Metadata = { title: "Automations" };

export default function Page() {
  return <SectionPlaceholder segment="automations" plannedFeatures={["booking confirmations", "reminders", "review requests", "missed-call text-back"]} />;
}
