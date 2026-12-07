import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { NewTenantForm } from "./new-tenant-form";

export const metadata = { title: "New business" };

export default function NewTenantPage() {
  return (
    <PageContainer>
      <PageHeader title="New business" description="Creates the account and its empty business profile. You can invite the owner now or later." />
      <Card>
        <CardContent className="pt-6">
          <NewTenantForm />
        </CardContent>
      </Card>
    </PageContainer>
  );
}
