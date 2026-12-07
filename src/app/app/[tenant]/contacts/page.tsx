import type { Metadata } from "next";
import { SectionPlaceholder } from "@/components/shell/section-placeholder";

export const metadata: Metadata = { title: "Contacts" };

export default function Page() {
  return <SectionPlaceholder segment="contacts" plannedFeatures={["contact database", "customer profiles", "notes", "tags", "activity timeline", "follow-up reminders"]} />;
}
