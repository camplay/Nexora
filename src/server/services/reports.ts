import "server-only";
import { createUserClient } from "@/server/db/server";
import type { TrafficReport, TrendsReport } from "@/lib/reports";

/**
 * Analytics reports, built only from the business's own records. Both run as the signed-in
 * user: website traffic is open to every member, trends (leads, bookings, money) only to
 * owners and admins. Dates are YYYY-MM-DD in the business's time zone, both ends included.
 */

function fail(message: string): never {
  if (message.includes("not authorized")) throw new Error("Only owners and admins can see these numbers.");
  throw new Error(message);
}

export async function getTraffic(tenantId: string, from: string, to: string): Promise<TrafficReport> {
  const supabase = await createUserClient();
  const { data, error } = await supabase.rpc("report_traffic", { p_tenant: tenantId, p_from: from, p_to: to });
  if (error) fail(error.message);
  return data as TrafficReport;
}

export async function getTrends(tenantId: string, from: string, to: string): Promise<TrendsReport> {
  const supabase = await createUserClient();
  const { data, error } = await supabase.rpc("report_trends", { p_tenant: tenantId, p_from: from, p_to: to });
  if (error) fail(error.message);
  return data as TrendsReport;
}
