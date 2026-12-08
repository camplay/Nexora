import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Search, Users } from "lucide-react";
import { EmptyState, PageContainer, PageHeader } from "@/components/shell/page-header";
import { SectionPlaceholder } from "@/components/shell/section-placeholder";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDay, formatPhone, SOURCE_LABELS, type ContactSource } from "@/lib/crm";
import { cn } from "@/lib/utils";
import { getWorkspaceContext } from "@/lib/workspace";
import { roleAtLeast } from "@/server/auth/roles";
import { listContacts, listTags } from "@/server/services/crm";

export const metadata: Metadata = { title: "Contacts" };

export default async function ContactsPage({ params, searchParams }: PageProps<"/app/[tenant]/contacts">) {
  const { tenant: slug } = await params;
  const ws = await getWorkspaceContext(slug);
  const ctx = ws?.tenant;
  if (!ctx) {
    return <SectionPlaceholder segment="contacts" plannedFeatures={["contact database", "customer profiles", "notes", "tags", "activity timeline", "follow-up reminders"]} />;
  }
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const tag = typeof sp.tag === "string" ? sp.tag : "";
  const canAdd = roleAtLeast(ctx.role, "staff") && ctx.canWrite;
  const [{ contacts, total }, tags] = await Promise.all([listContacts(ctx.tenant.id, { q, tag }), listTags(ctx.tenant.id)]);
  const base = `/app/${slug}/contacts`;
  const filtered = !!(q || tag);
  const tagHref = (t: string) => {
    const s = new URLSearchParams();
    if (q) s.set("q", q);
    if (t !== tag) s.set("tag", t);
    const qs = s.toString();
    return qs ? `${base}?${qs}` : base;
  };

  return (
    <PageContainer>
      <PageHeader
        title="Contacts"
        description="Everyone who has called, written or booked with you."
        actions={canAdd ? <Button asChild><Link href={`${base}/new`}><Plus className="size-4" aria-hidden /> Add contact</Link></Button> : undefined}
      />

      {total === 0 && !filtered ? (
        <EmptyState
          icon={Users}
          title="No contacts yet"
          description="Add your customers here. Website form messages will land here automatically once the contact form is connected."
          action={canAdd ? <Button asChild><Link href={`${base}/new`}>Add your first contact</Link></Button> : undefined}
        />
      ) : (
        <div className="grid gap-4">
          <form role="search" action={base} className="flex flex-wrap items-center gap-2">
            {tag && <input type="hidden" name="tag" value={tag} />}
            <label htmlFor="contact-search" className="sr-only">Search contacts</label>
            <div className="relative min-w-0 flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input id="contact-search" name="q" type="search" defaultValue={q} placeholder="Name, email or phone" className="pl-9" />
            </div>
            <Button type="submit" variant="outline">Search</Button>
            {filtered && <Button asChild variant="ghost"><Link href={base}>Clear</Link></Button>}
          </form>

          {tags.length > 0 && (
            <nav aria-label="Filter by tag" className="flex flex-wrap gap-1.5">
              {tags.slice(0, 30).map((t) => (
                <Link
                  key={t}
                  href={tagHref(t)}
                  aria-current={t === tag ? "true" : undefined}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-caption font-medium transition-colors hover:bg-muted",
                    t === tag && "border-transparent bg-primary text-primary-foreground hover:bg-primary/90",
                  )}
                >
                  {t}
                </Link>
              ))}
            </nav>
          )}

          <p className="text-caption text-muted-foreground" role="status">
            {filtered ? `${total} ${total === 1 ? "match" : "matches"}` : `${total} ${total === 1 ? "contact" : "contacts"}`}
            {contacts.length < total && `, showing the newest ${contacts.length}`}
          </p>

          {contacts.length === 0 ? (
            <EmptyState icon={Search} title="No matches" description="Try a different name, email or phone number." action={<Button asChild variant="outline"><Link href={base}>Show everyone</Link></Button>} />
          ) : (
            <Card className="py-0">
              <Table stack>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Phone</TableHead>
                    <TableHead>Tags</TableHead>
                    <TableHead>Source</TableHead>
                    <TableHead>Added</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {contacts.map((c) => (
                    <TableRow key={c.id} className="relative">
                      <TableCell>
                        <Link href={`${base}/${c.id}`} className="font-medium after:absolute after:inset-0 hover:underline">{c.name}</Link>
                        {c.email && <span className="block text-caption text-muted-foreground break-all">{c.email}</span>}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{formatPhone(c.phone) || <span className="text-muted-foreground max-md:hidden">None</span>}</TableCell>
                      <TableCell>
                        <span className="flex flex-wrap gap-1">
                          {c.tags.slice(0, 4).map((t) => <Badge key={t} variant="muted">{t}</Badge>)}
                          {c.tags.length > 4 && <Badge variant="muted">+{c.tags.length - 4}</Badge>}
                        </span>
                      </TableCell>
                      <TableCell className="text-muted-foreground max-md:text-caption">{SOURCE_LABELS[c.source as ContactSource] ?? c.source}</TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground max-md:text-caption">{formatDay(c.created_at, ctx.tenant.timezone)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          )}
        </div>
      )}
    </PageContainer>
  );
}
