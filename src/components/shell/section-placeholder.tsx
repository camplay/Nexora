import { navIcons } from "./nav-icons";
import { Hammer } from "lucide-react";
import { findNavItem } from "./nav-config";
import { EmptyState, PageContainer, PageHeader } from "./page-header";

/** Honest placeholder for sections that are designed into the shell but not built yet. */
export function SectionPlaceholder({ segment, plannedFeatures }: { segment: string; plannedFeatures: string[] }) {
  const item = findNavItem(segment);
  const Icon = item ? navIcons[item.icon] : Hammer;
  return (
    <PageContainer>
      <PageHeader title={item?.label ?? segment} description={item?.description} />
      <EmptyState
        icon={Icon}
        title={`${item?.label ?? "This section"} is next on the build plan`}
        description={
          <>
            Planned: {plannedFeatures.join(", ")}.
          </>
        }
      />
    </PageContainer>
  );
}
