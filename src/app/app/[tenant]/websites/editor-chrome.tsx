"use client";

import { useRouter } from "next/navigation";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useLiveEditor } from "./live-preview";
import { selectClass } from "./forms";

/** Jump to another page of the site, saving this one first. */
export function PageSwitcher({ base, current, pages }: { base: string; current: string; pages: { id: string; title: string; path: string }[] }) {
  const router = useRouter();
  const live = useLiveEditor();
  return (
    <label className="flex min-w-0 items-center gap-2">
      <span className="sr-only">Page</span>
      <select
        className={`${selectClass} h-8 max-w-48 min-w-0 font-medium sm:max-w-64`}
        value={current}
        onChange={async (e) => {
          const id = e.target.value;
          await live?.flush();
          router.push(`${base}/${id}`);
        }}
      >
        {pages.map((p) => <option key={p.id} value={p.id}>{p.title}{p.path ? "" : " (home)"}</option>)}
      </select>
    </label>
  );
}

/**
 * The editor's left panel. All tabs stay mounted, so switching tabs never loses typing.
 */
export function EditorTabs({ sections, design, page, history, initial = "sections" }: { sections: React.ReactNode; design?: React.ReactNode; page: React.ReactNode; history: React.ReactNode; initial?: string }) {
  const tab = "data-[state=inactive]:hidden";
  return (
    <Tabs defaultValue={initial === "design" && !design ? "sections" : initial} className="gap-4">
      <TabsList className="w-full">
        <TabsTrigger value="sections">Sections</TabsTrigger>
        {design && <TabsTrigger value="design">Design</TabsTrigger>}
        <TabsTrigger value="page">Page &amp; Google</TabsTrigger>
        <TabsTrigger value="history">History</TabsTrigger>
      </TabsList>
      <TabsContent value="sections" forceMount className={tab}>{sections}</TabsContent>
      {design && <TabsContent value="design" forceMount className={tab}>{design}</TabsContent>}
      <TabsContent value="page" forceMount className={`grid content-start gap-6 ${tab}`}>{page}</TabsContent>
      <TabsContent value="history" forceMount className={`grid content-start gap-6 ${tab}`}>{history}</TabsContent>
    </Tabs>
  );
}
