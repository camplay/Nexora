import "server-only";
import Link from "next/link";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CHANNEL_LABELS, formatCents, formatPercent, formatRoas, ratios, STATUS_LABELS } from "@/lib/marketing/campaigns";
import type { CampaignReport, ChannelReport } from "@/server/services/marketing";
import { CampaignStatusBadge } from "./shared";

const num = "text-right tabular";

export function ChannelTable({ rows }: { rows: ChannelReport[] }) {
  if (rows.length === 0) return <p className="text-label text-muted-foreground">No leads or spend in this period yet.</p>;
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Channel</TableHead>
            <TableHead className={num}>Leads</TableHead>
            <TableHead className={num}>Booked</TableHead>
            <TableHead className={num}>Customers</TableHead>
            <TableHead className={num}>Revenue</TableHead>
            <TableHead className={num}>Spend</TableHead>
            <TableHead className={num}>Cost per lead</TableHead>
            <TableHead className={num}>Return</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            const x = ratios(r);
            return (
              <TableRow key={r.channel}>
                <TableCell className="font-medium">{CHANNEL_LABELS[r.channel as keyof typeof CHANNEL_LABELS] ?? r.channel}</TableCell>
                <TableCell className={num}>{r.leads}</TableCell>
                <TableCell className={num}>{r.booked}</TableCell>
                <TableCell className={num}>{r.won}</TableCell>
                <TableCell className={num}>{formatCents(r.revenue_cents)}</TableCell>
                <TableCell className={num}>{r.spend_cents ? formatCents(r.spend_cents) : "–"}</TableCell>
                <TableCell className={num}>{formatCents(x.cpl)}</TableCell>
                <TableCell className={num}>{formatRoas(x.roas)}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

export function CampaignTable({ rows, slug }: { rows: CampaignReport[]; slug: string }) {
  if (rows.length === 0) return <p className="text-label text-muted-foreground">No active campaigns or campaign leads in this period.</p>;
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Campaign</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className={num}>Leads</TableHead>
            <TableHead className={num}>Booked</TableHead>
            <TableHead className={num}>Customers</TableHead>
            <TableHead className={num}>Revenue</TableHead>
            <TableHead className={num}>Spend</TableHead>
            <TableHead className={num}>Cost per customer</TableHead>
            <TableHead className={num}>Return</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            const x = ratios(r);
            return (
              <TableRow key={r.id}>
                <TableCell className="font-medium">
                  <Link href={`/app/${slug}/marketing/campaigns/${r.id}`} className="hover:underline">{r.name}</Link>
                </TableCell>
                <TableCell><CampaignStatusBadge status={r.status} label={STATUS_LABELS[r.status]} /></TableCell>
                <TableCell className={num}>{r.leads}</TableCell>
                <TableCell className={num}>{r.booked}<span className="sr-only"> ({formatPercent(x.bookedRate)})</span></TableCell>
                <TableCell className={num}>{r.won}</TableCell>
                <TableCell className={num}>{formatCents(r.revenue_cents)}</TableCell>
                <TableCell className={num}>{r.spend_cents ? formatCents(r.spend_cents) : "–"}</TableCell>
                <TableCell className={num}>{formatCents(x.cac)}</TableCell>
                <TableCell className={num}>{formatRoas(x.roas)}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
