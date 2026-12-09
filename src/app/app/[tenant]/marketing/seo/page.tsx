import type { Metadata } from "next";
import { COMING } from "../tab-list";
import { ComingSoon, DemoPlaceholder, MarketingPage, marketingContext } from "../shared";

export const metadata: Metadata = { title: `${COMING.seo.title} · Marketing` };

export default async function Page({ params }: PageProps<"/app/[tenant]/marketing/seo">) {
  const { tenant: slug } = await params;
  if (!(await marketingContext(slug))) return <DemoPlaceholder />;
  return (
    <MarketingPage description={COMING.seo.description}>
      <ComingSoon slug={slug} section={COMING.seo} />
    </MarketingPage>
  );
}
