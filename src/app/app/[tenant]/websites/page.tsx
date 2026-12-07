import type { Metadata } from "next";
import { SectionPlaceholder } from "@/components/shell/section-placeholder";

export const metadata: Metadata = { title: "Websites" };

export default function Page() {
  return <SectionPlaceholder segment="websites" plannedFeatures={["live preview", "page management", "image library", "content editing", "domains", "publishing"]} />;
}
