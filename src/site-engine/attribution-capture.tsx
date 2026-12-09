"use client";

import { useEffect } from "react";
import { readStoredTouch, TOUCH_STORAGE_KEY, touchForPageView } from "@/lib/marketing/touch";

/**
 * Remembers where this visitor came from (campaign tags, ad click ids, referring site) for
 * the rest of the visit, so a form or booking sent from another page still carries it.
 * No cookies, nothing sent anywhere until the visitor sends a form.
 */
export function AttributionCapture({ basePath = "" }: { basePath?: string }) {
  useEffect(() => {
    try {
      const next = touchForPageView(window.location.href, document.referrer, readStoredTouch(), new Date(), basePath);
      if (next) window.sessionStorage.setItem(TOUCH_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Private browsing or storage turned off: forms still work, just without attribution.
    }
  }, [basePath]);
  return null;
}
