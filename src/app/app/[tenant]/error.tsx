"use client";

import { useParams } from "next/navigation";
import { ErrorView } from "@/components/shell/error-view";

export default function TenantError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { tenant } = useParams<{ tenant: string }>();
  return <ErrorView error={error} reset={reset} homeHref={`/app/${tenant}`} />;
}
