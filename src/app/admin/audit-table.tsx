import Link from "next/link";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { listAuditLog } from "@/server/services/tenants";
import { describeAction, formatDateTime } from "./status";

type Rows = Awaited<ReturnType<typeof listAuditLog>>;

function details(meta: Record<string, unknown>) {
  return Object.entries(meta)
    .filter(([, v]) => v !== null && v !== "")
    .map(([k, v]) => `${k}: ${String(v)}`)
    .join(" · ");
}

export function AuditTable({ rows, showTenant = true }: { rows: Rows; showTenant?: boolean }) {
  if (rows.length === 0) return <p className="text-body text-muted-foreground">No activity recorded yet.</p>;
  return (
    <Table stack>
      <TableHeader>
        <TableRow>
          <TableHead>When</TableHead>
          <TableHead>Action</TableHead>
          {showTenant && <TableHead>Business</TableHead>}
          <TableHead>By</TableHead>
          <TableHead>Details</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.id}>
            <TableCell className="whitespace-nowrap tabular-nums">{formatDateTime(r.created_at)}</TableCell>
            <TableCell>
              {describeAction(r.action)}
              {r.impersonation_id && r.action !== "impersonation.started" && r.action !== "impersonation.ended" && (
                <span className="ml-1 text-caption text-warning">(as admin)</span>
              )}
            </TableCell>
            {showTenant && (
              <TableCell>{r.tenant ? <Link className="underline-offset-4 hover:underline" href={`/admin/tenants/${r.tenant_id}`}>{r.tenant.name}</Link> : "—"}</TableCell>
            )}
            <TableCell>{r.actor?.email ?? "System"}</TableCell>
            <TableCell className="max-w-md truncate text-muted-foreground">{details(r.metadata)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
