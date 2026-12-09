import { SearchX } from "lucide-react";
import { BackToOverview } from "@/components/shell/back-to-overview";
import { EmptyState, PageContainer } from "@/components/shell/page-header";

/**
 * A record that no longer exists (or was never this business's) shows here, inside the shell,
 * so the sidebar stays. Businesses the person can't open are still a plain 404 from the layout.
 */
export default function TenantNotFound() {
  return (
    <PageContainer>
      <EmptyState
        icon={SearchX}
        title="We couldn't find that"
        description="It may have been deleted, or the link is out of date."
        action={<BackToOverview />}
      />
    </PageContainer>
  );
}
