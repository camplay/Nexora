import Link from "next/link";

export const metadata = { title: "Page not found" };

/** Plain on purpose: missing pages on client websites land here too. */
export default function NotFound() {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4">
      <div className="max-w-sm text-center">
        <p className="text-overline text-muted-foreground">404</p>
        <h1 className="mt-1 text-xl font-semibold tracking-tight">Page not found</h1>
        <p className="mt-2 text-sm text-muted-foreground">The page may have moved, or the link has a typo.</p>
        <Link href="/" className="mt-6 inline-block text-sm underline underline-offset-4">Go to the home page</Link>
      </div>
    </main>
  );
}
