import type { Metadata } from "next";
import { SectionPlaceholder } from "@/components/shell/section-placeholder";

export const metadata: Metadata = { title: "Appointments" };

export default function Page() {
  return <SectionPlaceholder segment="appointments" plannedFeatures={["calendar view", "appointment list", "booking details", "availability and buffers"]} />;
}
