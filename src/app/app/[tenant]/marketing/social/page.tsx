import type { Metadata } from "next";
import { COMING } from "../tab-list";
import { ComingSoon, DemoPlaceholder, MarketingPage, marketingContext } from "../shared";

export const metadata: Metadata = { title: `${COMING.social.title} · Marketing` };

export default async function Page({ params }: PageProps<"/app/[tenant]/marketing/social">) {
  const { tenant: slug } = await params;
  if (!(await marketingContext(slug))) return <DemoPlaceholder />;
  return (
    <MarketingPage description={COMING.social.description}>
      <ComingSoon slug={slug} section={COMING.social} />
    </MarketingPage>
  );
}
