"use client";

import { useEffect } from "react";

/**
 * Counts one page view on a public client website. No cookies and nothing stored in the
 * browser: it sends the page, plus where the visit came from (utm_source or the referring
 * site), to /api/site-view. Skipped for visitors who ask not to be tracked.
 */
export function ViewBeacon({ siteId, path }: { siteId: string; path: string }) {
  useEffect(() => {
    if (navigator.doNotTrack === "1" || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl) return;
    if (navigator.webdriver) return;
    const q = new URLSearchParams(window.location.search);
    let source = q.get("utm_source") ?? "";
    if (!source && document.referrer) {
      const ref = URL.parse(document.referrer)?.hostname?.replace(/^www\./, "") ?? "";
      if (ref && ref !== window.location.hostname.replace(/^www\./, "")) source = ref;
    }
    const body = JSON.stringify({
      siteId,
      path: `/${path}`.slice(0, 300),
      source: source.slice(0, 100),
      medium: (q.get("utm_medium") ?? "").slice(0, 60),
      campaign: (q.get("utm_campaign") ?? "").slice(0, 100),
    });
    const url = "/api/site-view";
    if (!navigator.sendBeacon?.(url, new Blob([body], { type: "text/plain" }))) {
      fetch(url, { method: "POST", body, keepalive: true, headers: { "Content-Type": "text/plain" } }).catch(() => {});
    }
  }, [siteId, path]);
  return null;
}
