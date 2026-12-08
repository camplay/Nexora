import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { NexoraLogo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { DEMO_TENANT_SLUG, isDemoEnabled } from "@/lib/demo";

/** Placeholder home until the marketing site lands in src/app/(marketing). */
export default function Home() {
  const demo = isDemoEnabled();
  return (
    <main className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden bg-brand-navy px-6 text-brand-cloud">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:radial-gradient(var(--brand-cloud)_1px,transparent_1px)] [background-size:28px_28px]"
      />
      <div className="relative flex max-w-xl flex-col items-center text-center">
        <NexoraLogo className="h-10 text-brand-cloud" />
        <h1 className="mt-10 text-display md:text-[3rem] md:leading-[3.25rem]">Your Business. Better Connected.</h1>
        <p className="mt-4 text-body text-brand-cloud/65 md:text-[1rem] md:leading-7">
          Websites, CRM, scheduling and messaging in one place for growing local businesses.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          {demo && (
            <Button asChild variant="highlight" size="lg">
              <Link href={`/app/${DEMO_TENANT_SLUG}`}>
                Open demo workspace <ArrowRight />
              </Link>
            </Button>
          )}
          <Button asChild size="lg" variant={demo ? "ghost" : "highlight"} className={demo ? "text-brand-cloud hover:bg-white/10 hover:text-brand-cloud" : undefined}>
            <Link href="/sign-in">Sign in {!demo && <ArrowRight />}</Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
