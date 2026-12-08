import { CircleAlert, CircleCheck, CircleX } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { SeoCheck } from "@/site-engine/seo-checks";

const ICON = {
  good: { Icon: CircleCheck, className: "text-success", label: "Good" },
  warn: { Icon: CircleAlert, className: "text-warning", label: "Could be better" },
  bad: { Icon: CircleX, className: "text-destructive", label: "Problem" },
} as const;

/** Plain-English SEO checklist for one page, based on the saved draft. */
export function SeoChecklist({ checks, score }: { checks: SeoCheck[]; score: number }) {
  const tone = score >= 80 ? "text-success" : score >= 50 ? "text-warning" : "text-destructive";
  const order = { bad: 0, warn: 1, good: 2 } as const;
  const sorted = [...checks].sort((a, b) => order[a.status] - order[b.status]);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2">
          SEO checklist
          <span className={`text-heading tabular-nums ${tone}`} aria-label={`SEO score ${score} out of 100`}>{score}</span>
        </CardTitle>
        <CardDescription>Based on your saved draft. Save to update. Set a focus keyword under Advanced SEO for more checks.</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="grid gap-2.5">
          {sorted.map((c) => {
            const { Icon, className, label } = ICON[c.status];
            return (
              <li key={c.id} className="flex gap-2 text-label">
                <Icon className={`mt-0.5 size-4 shrink-0 ${className}`} aria-label={label} />
                <span>{c.message}</span>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
