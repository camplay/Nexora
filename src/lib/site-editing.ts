/**
 * Who may change what on a website (Phase 5, customer editor). The database enforces the
 * same rules (supabase/migrations/20261209100000_customer_editor.sql); this copy lets the
 * editor show only the controls a person can use and give a clear message first.
 *
 *  - "full": everything, including pages, block order, layouts and design.
 *  - "content": words, photos, links and SEO of existing blocks; publish if owner/admin.
 *  - "none": read only.
 */
export type SiteEditing = "full" | "content";
export type EditAccess = "full" | "content" | "none";

const RANK = { owner: 4, admin: 3, staff: 2, viewer: 1 } as const;

export function editAccess(opts: {
  role: keyof typeof RANK;
  isPlatformAdmin: boolean;
  canWrite: boolean;
  siteEditing: SiteEditing;
}): EditAccess {
  if (!opts.canWrite) return "none";
  if (opts.isPlatformAdmin) return "full";
  if (RANK[opts.role] >= RANK.admin) return opts.siteEditing === "full" ? "full" : "content";
  if (RANK[opts.role] >= RANK.staff) return "content";
  return "none";
}

/** Owners and admins publish and restore; staff save drafts only. */
export function canPublish(opts: { role: keyof typeof RANK; isPlatformAdmin: boolean; canWrite: boolean }) {
  return opts.canWrite && (opts.isPlatformAdmin || RANK[opts.role] >= RANK.admin);
}

type Shaped = { id?: unknown; type?: unknown; hidden?: unknown; data?: unknown };

const variantOf = (s: Shaped) => (s.data as { variant?: unknown } | undefined)?.variant ?? null;

/**
 * True when two block lists differ only in their words, photos and links: same blocks in the
 * same order, same hidden flags and the same layouts. A block saved before it had a layout
 * may gain the default one.
 */
export function sameStructure(before: readonly Shaped[], after: readonly Shaped[]) {
  if (before.length !== after.length) return false;
  return before.every((b, i) => {
    const a = after[i];
    return b.id === a.id && b.type === a.type && Boolean(b.hidden) === Boolean(a.hidden) && (variantOf(b) === null || variantOf(b) === variantOf(a));
  });
}

export const CONTENT_ONLY_MESSAGE =
  "You can change the words and photos in each block, but not add, remove, move, hide or restyle blocks on this website. Ask Nexora for layout changes.";
