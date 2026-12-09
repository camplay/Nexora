"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { contentToPage } from "./content";
import { isToFrame, type FromFrame } from "./live-protocol";
import { SitePageView } from "./render";
import { parseSettings } from "./settings";
import { parseTheme } from "./theme";
import type { RenderSite } from "./types";

type PageMeta = { path: string; title: string; seo: unknown; noindex: boolean };

/**
 * The website as the editor shows it: rendered by the same components as the live site, from
 * the draft the editor sends over postMessage, so changes appear as the owner types.
 * Clicking a section asks the editor to open it. Links don't navigate inside the frame.
 */
export function LiveFrame({ site, page, sections: initial }: { site: RenderSite; page: PageMeta; sections: unknown[] }) {
  const [sections, setSections] = useState<unknown[]>(initial);
  const [theme, setTheme] = useState(site.theme);
  const [settings, setSettings] = useState(site.settings);
  const [selected, setSelected] = useState<string | null>(null);
  const [scrollTo, setScrollTo] = useState<{ id: string | null; n: number }>({ id: null, n: 0 });

  const post = useCallback((msg: FromFrame) => {
    if (window.parent !== window) window.parent.postMessage(msg, window.location.origin);
  }, []);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== window.parent || !isToFrame(e.data)) return;
      const msg = e.data;
      if (msg.type === "hello") {
        post({ source: "nexora-frame", type: "ready" });
      } else if (msg.type === "draft") {
        if (Array.isArray(msg.sections)) setSections(msg.sections);
        if (msg.theme !== undefined) setTheme(parseTheme(msg.theme));
        if (msg.settings !== undefined) setSettings(parseSettings(msg.settings));
      } else if (msg.type === "focus") {
        setSelected(msg.id);
        if (msg.id) setScrollTo((s) => ({ id: msg.id, n: s.n + 1 }));
      }
    };
    window.addEventListener("message", onMessage);
    post({ source: "nexora-frame", type: "ready" });
    return () => window.removeEventListener("message", onMessage);
  }, [post]);

  useEffect(() => {
    // Keep the owner inside the editor: links in the preview are for show.
    const onClick = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (target?.closest("a[href]")) e.preventDefault();
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // Scroll after rendering, so a section that was just added is already on the page.
  useEffect(() => {
    if (scrollTo.id) document.querySelector(`[data-section-id="${CSS.escape(scrollTo.id)}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [scrollTo]);

  const renderSite = useMemo(() => ({ ...site, theme, settings }), [site, theme, settings]);
  const renderPage = useMemo(() => contentToPage(page.path, { title: page.title, seo: page.seo, noindex: page.noindex, sections }), [page, sections]);

  return (
    <>
      <style>{`
        [data-section-id] { position: relative; cursor: pointer; scroll-margin-top: 4.5rem; }
        [data-section-id]::after { content: ""; position: absolute; inset: 0; pointer-events: none; outline: 2px solid transparent; outline-offset: -2px; transition: outline-color .12s; z-index: 30; }
        [data-section-id]:hover::after { outline-color: rgb(59 130 246 / .6); }
        [data-section-id][data-selected]::after { outline: 3px solid #3b82f6; outline-offset: -3px; }
      `}</style>
      <SitePageView
        site={renderSite}
        page={renderPage}
        wrapSection={(id, node) => (
          <div
            data-section-id={id}
            data-selected={selected === id ? "" : undefined}
            onClick={() => {
              setSelected(id);
              post({ source: "nexora-frame", type: "select", id });
            }}
          >
            {node}
          </div>
        )}
      />
    </>
  );
}
