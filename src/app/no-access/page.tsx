export const metadata = { title: "No business yet" };

export default function NoAccessPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-muted/40 px-4">
      <div className="w-full max-w-sm rounded-xl border bg-background p-8 text-center shadow-sm">
        <h1 className="text-xl font-semibold tracking-tight">You&apos;re not part of a business yet</h1>
        <p className="mt-2 text-sm text-muted-foreground">Ask the business owner, or Nexora support, to send you an invitation link.</p>
        <form action="/auth/sign-out" method="post" className="mt-6">
          <button type="submit" className="text-sm underline underline-offset-4">Sign out</button>
        </form>
      </div>
    </main>
  );
}
