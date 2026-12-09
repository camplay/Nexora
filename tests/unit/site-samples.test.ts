import { describe, expect, it } from "vitest";
import { newSection, parseSection, SECTION_TYPES } from "@/site-engine/registry";
import { SAMPLE } from "@/site-engine/samples";

describe("section samples", () => {
  it("every sample is valid for its section", () => {
    for (const t of SECTION_TYPES) {
      const s = newSection(t, SAMPLE[t] ?? {});
      expect(parseSection(s).ok, t).toBe(true);
    }
  });
});
