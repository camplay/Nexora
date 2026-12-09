"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { shellCountsAction } from "./status-actions";

type Counts = { notifications: number; texts: number; approvals: number | null };

type StatusState = { slug: string; counts: Counts | null; refresh: () => void };

const StatusContext = React.createContext<StatusState | null>(null);

/**
 * Live counts for the shell (unread notifications, unread texts, AI approvals). Refreshed when
 * the page changes and when the tab comes back into focus; no timer polling.
 */
export function WorkspaceStatusProvider({ slug, children }: { slug: string; children: React.ReactNode }) {
  const pathname = usePathname();
  const [counts, setCounts] = React.useState<Counts | null>(null);
  const latest = React.useRef(0);

  const refresh = React.useCallback(() => {
    const id = ++latest.current;
    shellCountsAction(slug)
      .then((c) => { if (id === latest.current) setCounts(c); })
      .catch(() => { /* counts are a hint; keep the last ones */ });
  }, [slug]);

  React.useEffect(() => {
    refresh();
  }, [refresh, pathname]);

  React.useEffect(() => {
    const onFocus = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", onFocus);
    return () => document.removeEventListener("visibilitychange", onFocus);
  }, [refresh]);

  const value = React.useMemo(() => ({ slug, counts, refresh }), [slug, counts, refresh]);
  return <StatusContext.Provider value={value}>{children}</StatusContext.Provider>;
}

export function useWorkspaceStatus() {
  return React.useContext(StatusContext);
}

/** Badge number for a sidebar section, or 0. */
export function useNavBadge(segment: string) {
  const s = React.useContext(StatusContext);
  if (!s?.counts) return 0;
  if (segment === "conversations") return s.counts.texts;
  if (segment === "ai") return s.counts.approvals ?? 0;
  return 0;
}
