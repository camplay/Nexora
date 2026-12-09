"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Button } from "@/components/ui/button";

/** not-found.tsx gets no params, so the link reads the business from the URL. */
export function BackToOverview() {
  const { tenant } = useParams<{ tenant: string }>();
  return <Button variant="outline" asChild><Link href={`/app/${tenant}`}>Go to overview</Link></Button>;
}
