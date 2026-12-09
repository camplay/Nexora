import type { Metadata } from "next";
import { COMING } from "../tab-list";
import { ComingSoon, DemoPlaceholder, MarketingPage, marketingContext } from "../shared";

export const metadata: Metadata = { title: `${COMING.automation.title} · Marketing` };

export default async function Page({ params }: PageProps<"/app/[tenant]/marketing/automation">) {
  const { tenant: slug } = await params;
  if (!(await marketingContext(slug))) return <DemoPlaceholder />;
  return (
    <MarketingPage description={COMING.automation.description}>
      <ComingSoon slug={slug} section={COMING.automation} />
    </MarketingPage>
  );
}
