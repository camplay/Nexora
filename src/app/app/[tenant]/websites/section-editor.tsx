"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, Copy, Eye, EyeOff, GripVertical, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { FieldDef } from "@/site-engine/fields";
import { SECTIONS, newSection, newSectionId, parseSection, type SectionType, type StoredSection } from "@/site-engine/registry";
import { SAMPLE } from "@/site-engine/samples";
import { AddSectionButton, BlockPicker, InsertHere } from "./block-picker";
import { savePageSectionsAction } from "./actions";
import { selectClass } from "./forms";
import { ImagePicker, MediaProvider } from "./image-picker";
import { useAutosave, useLiveEditor, type SaveStatus } from "./live-preview";
import { AiEditorProvider, AiRewriteButton, AiSectionProvider, DescribePhotosButton } from "./ai-tools";

type Data = Record<string, unknown>;

function moveTo<T>(list: T[], from: number, to: number) {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

function move<T>(list: T[], i: number, j: number) {
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/** Editor for the ordered list of blocks on one page. Saves a draft automatically; publishing is separate. */
export function SectionEditor({ slug, siteId, pageId, initial, editable, structure = true, ai = false }: { slug: string; siteId: string; pageId: string; initial: StoredSection[]; editable: boolean; /** May add, remove, move, hide and restyle blocks. Off for content-only editors. */ structure?: boolean; /** Show the AI helpers. */ ai?: boolean }) {
  const live = useLiveEditor();
  const [sections, setSections] = useState<StoredSection[]>(initial);
  const [open, setOpenState] = useState<string | null>(initial[0]?.id ?? null);
  const [picker, setPicker] = useState<{ open: boolean; at: number }>({ open: false, at: 0 });
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const saveSections = useCallback((list: StoredSection[]) => {
    const form = new FormData();
    form.set("slug", slug);
    form.set("siteId", siteId);
    form.set("pageId", pageId);
    form.set("sections", JSON.stringify(list));
    return savePageSectionsAction({}, form);
  }, [slug, siteId, pageId]);
  const { status, touch, saveNow } = useAutosave({ key: `page:${pageId}`, value: sections, save: saveSections, enabled: editable });
  const latest = useRef(sections);

  // Keep the live preview in step with every keystroke.
  const setDraft = live?.setDraft;
  useEffect(() => { setDraft?.({ sections }); }, [sections, setDraft]);

  // A click on the preview opens that block here.
  const selection = live?.selection;
  // Which block to scroll into view in this list after the next render.
  const [reveal, setReveal] = useState<{ id: string | null; n: number }>({ id: null, n: 0 });
  const [seenSelection, setSeenSelection] = useState(selection?.n ?? 0);
  if (selection && selection.n !== seenSelection) {
    setSeenSelection(selection.n);
    if (selection.from === "frame" && selection.id) {
      setOpenState(selection.id);
      setReveal((r) => ({ id: selection.id, n: r.n + 1 }));
    }
  }
  useEffect(() => {
    const el = reveal.id ? listRef.current?.querySelector(`[data-block="${CSS.escape(reveal.id)}"]`) : null;
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    el.querySelector<HTMLButtonElement>("button[aria-expanded]")?.focus({ preventScroll: true });
  }, [reveal]);

  const setOpen = (id: string | null, scroll = false) => {
    setOpenState(id);
    if (id) live?.select(id, "editor");
    if (id && scroll) setReveal((r) => ({ id, n: r.n + 1 }));
  };

  const update = (next: StoredSection[]) => {
    setSections(next);
    latest.current = next;
    touch(next);
  };
  const patch = (id: string, fn: (s: StoredSection) => StoredSection) => update(sections.map((s) => (s.id === id ? fn(s) : s)));

  return (
    <MediaProvider value={slug}>
    <AiEditorProvider value={{ slug, siteId, enabled: editable && ai }}>
    <div className="@container grid gap-4">
      <div className="flex justify-end empty:hidden"><DescribePhotosButton sections={sections} onChange={update} /></div>
      {sections.length === 0 && <p className="rounded-lg border border-dashed p-6 text-center text-body text-muted-foreground">{structure ? "This page has no sections yet. Add one below." : "This page has no sections yet. Ask Nexora to add some."}</p>}
      <ol ref={listRef} className="grid gap-3">
        {sections.map((s, i) => {
          const def = SECTIONS[s.type as SectionType];
          const check = parseSection(s);
          const isOpen = open === s.id;
          return (
            <li
              key={s.id}
              data-block={s.id}
              className="scroll-mt-32"
              onDragOver={(e) => { if (dragFrom === null) return; e.preventDefault(); setDragOver(i); }}
              onDrop={(e) => { e.preventDefault(); if (dragFrom !== null && dragFrom !== i) update(moveTo(sections, dragFrom, i)); setDragFrom(null); setDragOver(null); }}
            >
              {editable && structure && <InsertHere label={`Add a section before ${def?.label ?? "this section"}`} onClick={() => setPicker({ open: true, at: i })} />}
              <div className={cn("rounded-lg border bg-card shadow-xs transition-shadow", isOpen && "border-info/60 ring-1 ring-info/30", dragFrom === i && "opacity-50", dragOver === i && dragFrom !== null && dragFrom !== i && "ring-2 ring-info")}>
              <div className="flex flex-wrap items-center gap-1 p-2 pl-1">
                {editable && structure && (
                  <span
                    draggable
                    onDragStart={(e) => { setDragFrom(i); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", s.id); }}
                    onDragEnd={() => { setDragFrom(null); setDragOver(null); }}
                    title="Drag to move"
                    aria-hidden
                    className="flex h-9 w-5 shrink-0 cursor-grab items-center justify-center rounded text-muted-foreground hover:bg-muted active:cursor-grabbing max-md:hidden"
                  >
                    <GripVertical className="size-4" />
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(isOpen ? null : s.id)}
                  aria-expanded={isOpen}
                  className="flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded px-1 text-left focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <ChevronDown className={`size-4 shrink-0 transition ${isOpen ? "" : "-rotate-90"}`} aria-hidden />
                  <span className="grid min-w-0">
                    <span className="truncate font-medium">{def?.label ?? s.type}</span>
                    {String(s.data.heading ?? "") && <span className="truncate text-caption text-muted-foreground">{String(s.data.heading)}</span>}
                  </span>
                  {s.hidden && <span className="shrink-0 rounded bg-muted px-1.5 text-caption text-muted-foreground">Hidden</span>}
                  {!check.ok && <span className="shrink-0 rounded bg-destructive-subtle px-1.5 text-caption text-destructive">Needs fixing</span>}
                </button>
                {editable && structure && (
                  <div className="flex items-center">
                    <Button type="button" size="icon-sm" variant="ghost" aria-label={`Move ${def?.label} up`} title="Move up" disabled={i === 0} onClick={() => update(move(sections, i, i - 1))}><ArrowUp className="size-4" /></Button>
                    <Button type="button" size="icon-sm" variant="ghost" aria-label={`Move ${def?.label} down`} title="Move down" disabled={i === sections.length - 1} onClick={() => update(move(sections, i, i + 1))}><ArrowDown className="size-4" /></Button>
                    <Button type="button" size="icon-sm" variant="ghost" aria-label={`Duplicate ${def?.label}`} title="Duplicate" disabled={sections.length >= 40} onClick={() => { const copy = { ...structuredClone(s), id: newSectionId() }; update([...sections.slice(0, i + 1), copy, ...sections.slice(i + 1)]); setOpen(copy.id, true); }}><Copy className="size-4" /></Button>
                    <Button type="button" size="icon-sm" variant="ghost" aria-label={s.hidden ? `Show ${def?.label}` : `Hide ${def?.label}`} title={s.hidden ? "Show on the page" : "Hide from the page"} onClick={() => patch(s.id, (x) => ({ ...x, hidden: !x.hidden }))}>
                      {s.hidden ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </Button>
                    <Button
                      type="button" size="icon-sm" variant="ghost" aria-label={`Delete ${def?.label}`} title="Delete"
                      onClick={() => {
                        update(sections.filter((x) => x.id !== s.id));
                        toast(`${def?.label ?? "Section"} deleted`, {
                          action: {
                            label: "Undo",
                            onClick: () => {
                              const now = latest.current.filter((x) => x.id !== s.id);
                              update([...now.slice(0, i), s, ...now.slice(i)]);
                            },
                          },
                        });
                      }}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                )}
              </div>
              {isOpen && def && (
                <fieldset disabled={!editable} className="grid gap-4 border-t p-4">
                  <p className="text-label text-muted-foreground">{def.description}</p>
                  {!check.ok && <p role="alert" className="text-label text-destructive">{check.error}</p>}
                  {structure && Object.keys(def.variants).length > 1 && (
                    <div className="grid gap-1.5">
                      <Label htmlFor={`${s.id}-variant`}>Layout</Label>
                      <select id={`${s.id}-variant`} className={selectClass} value={String(s.data.variant ?? "")} onChange={(e) => patch(s.id, (x) => ({ ...x, data: { ...x.data, variant: e.target.value } }))}>
                        {Object.entries(def.variants).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                    </div>
                  )}
                  <AiSectionProvider value={{ type: s.type, data: s.data }}>
                    <Fields fields={def.fields} data={s.data} onChange={(data) => patch(s.id, (x) => ({ ...x, data }))} idPrefix={s.id} />
                  </AiSectionProvider>
                </fieldset>
              )}
              </div>
            </li>
          );
        })}
      </ol>

      {editable && structure && (
        <>
          <AddSectionButton onClick={() => setPicker({ open: true, at: sections.length })} />
          <BlockPicker
            open={picker.open}
            onOpenChange={(o) => setPicker((p) => ({ ...p, open: o }))}
            onPick={(type) => {
              const added = newSection(type, SAMPLE[type] ?? {});
              update([...sections.slice(0, picker.at), added, ...sections.slice(picker.at)]);
              setPicker({ open: false, at: 0 });
              setOpen(added.id, true);
            }}
          />
        </>
      )}

      {editable && !live && (
        <div className="flex flex-wrap items-center gap-3 border-t pt-3">
          <SaveStatusText status={status} />
        </div>
      )}
      {editable && live && status.state === "error" && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-destructive/40 bg-destructive-subtle p-3 text-label text-destructive">
          {status.message}
          <Button type="button" size="sm" variant="outline" onClick={() => void saveNow()}>Try again</Button>
        </div>
      )}
    </div>
    </AiEditorProvider>
    </MediaProvider>
  );
}

function SaveStatusText({ status }: { status: SaveStatus }) {
  const text = { saved: "Draft saved", dirty: "Unsaved changes", saving: "Saving…", error: status.message ?? "Couldn't save" }[status.state];
  return <span role="status" className={`text-label ${status.state === "error" ? "text-destructive" : "text-muted-foreground"}`}>{text}</span>;
}

function Fields({ fields, data, onChange, idPrefix }: { fields: FieldDef[]; data: Data; onChange: (d: Data) => void; idPrefix: string }) {
  return (
    <div className="grid gap-4 @xl:grid-cols-2">
      {fields.map((f) => (
        <FieldInput key={f.name} field={f} value={data[f.name]} onChange={(v) => onChange({ ...data, [f.name]: v })} id={`${idPrefix}-${f.name}`} />
      ))}
    </div>
  );
}

function FieldInput({ field, value, onChange, id }: { field: FieldDef; value: unknown; onChange: (v: unknown) => void; id: string }) {
  const hint = field.help && <p className="text-caption text-muted-foreground">{field.help}</p>;
  switch (field.kind) {
    case "text":
      return (
        <div className="grid gap-1.5">
          <FieldLabel id={id} field={field} value={value} onChange={onChange} />
          <Input id={id} value={String(value ?? "")} maxLength={field.max} placeholder={field.placeholder} onChange={(e) => onChange(e.target.value)} />
          {hint}
        </div>
      );
    case "textarea":
      return (
        <div className="grid gap-1.5 @xl:col-span-2">
          <FieldLabel id={id} field={field} value={value} onChange={onChange} />
          <Textarea id={id} value={String(value ?? "")} maxLength={field.max} rows={field.rows ?? 3} onChange={(e) => onChange(e.target.value)} />
          {hint}
        </div>
      );
    case "image":
      return (
        <div className="grid gap-1.5">
          <Label htmlFor={id}>{field.label}</Label>
          <ImagePicker id={id} value={String(value ?? "")} onChange={onChange} />
          <p className="text-caption text-muted-foreground">{field.help ?? "Upload a photo, pick one from your library, or paste a full https:// link."}</p>
        </div>
      );
    case "link": {
      const v = (value ?? { label: "", href: "" }) as { label: string; href: string };
      return (
        <fieldset className="grid gap-2 rounded-md border p-3">
          <legend className="px-1 text-label font-medium">{field.label}</legend>
          <div className="grid gap-2 @md:grid-cols-2">
            <div className="grid gap-1"><Label htmlFor={`${id}-label`} className="text-caption">Text</Label><Input id={`${id}-label`} value={v.label} maxLength={60} onChange={(e) => onChange({ ...v, label: e.target.value })} /></div>
            <div className="grid gap-1"><Label htmlFor={`${id}-href`} className="text-caption">Goes to</Label><Input id={`${id}-href`} value={v.href} placeholder="/contact or tel:" onChange={(e) => onChange({ ...v, href: e.target.value })} /></div>
          </div>
          {hint}
        </fieldset>
      );
    }
    case "select":
      return (
        <div className="grid gap-1.5">
          <Label htmlFor={id}>{field.label}</Label>
          <select id={id} className={selectClass} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)}>
            {field.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          {hint}
        </div>
      );
    case "toggle":
      return (
        <div className="grid gap-1">
          <label className="flex items-center gap-2 text-body"><input id={id} type="checkbox" className="size-4" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} />{field.label}</label>
          {hint}
        </div>
      );
    case "list":
      return <ListInput field={field} value={Array.isArray(value) ? (value as Data[]) : []} onChange={onChange} id={id} />;
  }
}

/** A text field's label, with the "Rewrite with AI" menu beside it when AI is on. */
function FieldLabel({ id, field, value, onChange }: { id: string; field: FieldDef; value: unknown; onChange: (v: unknown) => void }) {
  return (
    <div className="flex min-h-7 items-center justify-between gap-2">
      <Label htmlFor={id}>{field.label}</Label>
      <AiRewriteButton fieldName={field.name} label={field.label} value={String(value ?? "")} onChange={onChange} />
    </div>
  );
}

function emptyItem(fields: FieldDef[]): Data {
  return Object.fromEntries(fields.map((f) => [f.name, f.kind === "link" ? { label: "", href: "" } : f.kind === "toggle" ? false : f.kind === "list" ? [] : ""]));
}

function ListInput({ field, value, onChange, id }: { field: Extract<FieldDef, { kind: "list" }>; value: Data[]; onChange: (v: unknown) => void; id: string }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="grid gap-3 @xl:col-span-2">
      <div className="flex items-center justify-between">
        <h4 id={headingId} className="text-label font-medium">{field.label} <span className="text-muted-foreground">({value.length}/{field.max})</span></h4>
      </div>
      {field.help && <p className="text-caption text-muted-foreground">{field.help}</p>}
      {value.map((item, i) => (
        <div key={i} className="grid gap-3 rounded-md border bg-muted/30 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-label font-medium">{field.itemLabel} {i + 1}</span>
            <div className="flex gap-1">
              <Button type="button" size="icon" variant="ghost" aria-label={`Move ${field.itemLabel} ${i + 1} up`} disabled={i === 0} onClick={() => onChange(move(value, i, i - 1))}><ArrowUp className="size-4" /></Button>
              <Button type="button" size="icon" variant="ghost" aria-label={`Move ${field.itemLabel} ${i + 1} down`} disabled={i === value.length - 1} onClick={() => onChange(move(value, i, i + 1))}><ArrowDown className="size-4" /></Button>
              <Button type="button" size="icon" variant="ghost" aria-label={`Remove ${field.itemLabel} ${i + 1}`} onClick={() => onChange(value.filter((_, j) => j !== i))}><Trash2 className="size-4" /></Button>
            </div>
          </div>
          <Fields fields={field.fields} data={item} onChange={(d) => onChange(value.map((x, j) => (j === i ? d : x)))} idPrefix={`${id}-${i}`} />
        </div>
      ))}
      {value.length < field.max && (
        <div><Button type="button" variant="outline" size="sm" onClick={() => onChange([...value, emptyItem(field.fields)])}><Plus className="size-4" /> Add {field.itemLabel.toLowerCase()}</Button></div>
      )}
    </section>
  );
}
