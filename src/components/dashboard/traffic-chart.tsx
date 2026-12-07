"use client";

import * as React from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { DailyPoint } from "./types";

type SeriesKey = "visitors" | "leads";
const SERIES: Record<SeriesKey, { label: string; color: string }> = {
  visitors: { label: "Website visitors", color: "var(--chart-1)" },
  leads: { label: "Leads", color: "var(--chart-2)" },
};

function ChartTooltip({
  active,
  payload,
  series,
}: {
  active?: boolean;
  payload?: Array<{ value: number; payload: DailyPoint }>;
  series: SeriesKey;
}) {
  if (!active || !payload?.length) return null;
  const p = payload[0];
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 text-caption shadow-popover">
      <p className="text-muted-foreground">{p.payload.label}</p>
      <p className="mt-0.5 flex items-center gap-1.5 font-medium text-foreground">
        <span className="size-2 rounded-full" style={{ background: SERIES[series].color }} aria-hidden />
        <span className="tabular">{p.value.toLocaleString()}</span> {SERIES[series].label.toLowerCase()}
      </p>
    </div>
  );
}

/** One measure at a time (no dual axis): tabs switch between visitors and leads. */
export function TrafficChart({ data }: { data: DailyPoint[] }) {
  const [series, setSeries] = React.useState<SeriesKey>("visitors");
  const total = data.reduce((s, d) => s + d[series], 0);
  const color = SERIES[series].color;
  const gradientId = React.useId().replace(/:/g, "");

  return (
    <Card className="gap-0">
      <CardHeader>
        <CardTitle>Website performance</CardTitle>
        <CardDescription>
          <span className="font-medium text-foreground tabular">{total.toLocaleString()}</span>{" "}
          {SERIES[series].label.toLowerCase()} in the last 30 days
        </CardDescription>
        <CardAction>
          <Tabs value={series} onValueChange={(v) => setSeries(v as SeriesKey)}>
            <TabsList className="h-8">
              <TabsTrigger value="visitors" className="text-caption">
                Visitors
              </TabsTrigger>
              <TabsTrigger value="leads" className="text-caption">
                Leads
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </CardAction>
      </CardHeader>
      <CardContent className="pl-1 pr-4 pt-4">
        <div className="h-64 w-full" role="img" aria-label={`${SERIES[series].label} per day, last 30 days`}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={color} stopOpacity={0.18} />
                  <stop offset="100%" stopColor={color} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
              <XAxis
                dataKey="label"
                tickLine={false}
                axisLine={false}
                tickMargin={10}
                minTickGap={28}
                tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                width={44}
                tickMargin={4}
                allowDecimals={false}
                tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
              />
              <Tooltip
                cursor={{ stroke: "var(--border-strong)", strokeWidth: 1 }}
                content={<ChartTooltip series={series} />}
              />
              <Area
                type="monotone"
                dataKey={series}
                stroke={color}
                strokeWidth={2}
                fill={`url(#${gradientId})`}
                activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  );
}
