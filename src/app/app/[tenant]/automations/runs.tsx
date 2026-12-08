import Link from "next/link";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { RunRow } from "@/server/services/automations";
import { StopRunButton } from "./builder";

const STATUS: Record<RunRow["status"], { label: string; tone: StatusTone }> = {
  waiting: { label: "Waiting", tone: "info" },
  running: { label: "Running", tone: "active" },
  done: { label: "Done", tone: "success" },
  stopped: { label: "Stopped", tone: "neutral" },
  failed: { label: "Failed", tone: "danger" },
};

/** Recent runs: who, what happened, and what's next. */
export function RunsTable({ slug, runs, names, timeZone, canStop }: { slug: string; runs: RunRow[]; names?: Record<string, string>; timeZone: string; canStop: boolean }) {
  const fmt = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone });
  if (runs.length === 0) return <p className="text-body text-muted-foreground">Nothing has run yet. Runs appear here as soon as a matching event happens.</p>;
  return (
    <Table stack>
      <TableHeader>
        <TableRow>
          <TableHead>Customer</TableHead>
          {names && <TableHead>Automation</TableHead>}
          <TableHead>Status</TableHead>
          <TableHead>What happened</TableHead>
          <TableHead><span className="sr-only">Actions</span></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {runs.map((r) => {
          const s = STATUS[r.status];
          const last = r.log.at(-1);
          return (
            <TableRow key={r.id}>
              <TableCell>
                <Link href={`/app/${slug}/contacts/${r.contact_id}`} className="font-medium hover:underline">{r.contacts?.name ?? "Contact"}</Link>
                <span className="block text-caption text-muted-foreground">Started {fmt.format(new Date(r.created_at))}</span>
              </TableCell>
              {names && <TableCell><Link href={`/app/${slug}/automations/${r.automation_id}`} className="hover:underline">{names[r.automation_id] ?? "Automation"}</Link></TableCell>}
              <TableCell><StatusBadge tone={s.tone}>{s.label}</StatusBadge></TableCell>
              <TableCell className="whitespace-normal text-label">
                {r.status === "waiting" && <span className="block">Next step {fmt.format(new Date(r.run_at))}</span>}
                {last?.result && <span className="block text-muted-foreground">Step {last.step + 1}: {last.result}</span>}
                {r.last_error && (r.status === "stopped" || r.status === "failed") && <span className="block text-muted-foreground">{r.last_error}</span>}
              </TableCell>
              <TableCell>{canStop && r.status === "waiting" && <StopRunButton slug={slug} runId={r.id} />}</TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
