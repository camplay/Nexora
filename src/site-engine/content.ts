import { parseSections } from "./registry";
import { parsePageSeo } from "./settings";
import type { RenderPage } from "./types";

export function pathFromSegments(segments: string[] | undefined) {
  return (segments ?? []).map((s) => decodeURIComponent(s).toLowerCase()).join("/");
}

/** Turns a stored page snapshot (or a draft) into what the renderer needs. Invalid blocks are skipped. */
export function contentToPage(path: string, content: Record<string, unknown>): RenderPage {
  const raw = Array.isArray(content.sections) ? content.sections : [];
  const parsed = parseSections(raw);
  const sections = parsed.ok
    ? parsed.sections
    : raw.flatMap((s) => {
        const one = parseSections([s]);
        return one.ok ? one.sections : [];
      });
  return {
    path,
    title: typeof content.title === "string" ? content.title : "",
    seo: parsePageSeo(content.seo),
    noindex: content.noindex === true,
    sections,
  };
}
