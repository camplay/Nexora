import { describe, expect, it } from "vitest";
import { automationSchema, stepSchema, stepSummary } from "@/lib/automations";

describe("AI automation step", () => {
  it("parses with optional instructions", () => {
    const s = stepSchema.parse({ type: "ai", task: "follow_up" });
    expect(s).toEqual({ type: "ai", task: "follow_up", instructions: "" });
    expect(stepSummary(s)).toBe("AI: plan the follow-up");
  });

  it("refuses unknown tasks and long instructions", () => {
    expect(stepSchema.safeParse({ type: "ai", task: "launch_campaign" }).success).toBe(false);
    expect(stepSchema.safeParse({ type: "ai", task: "reply", instructions: "x".repeat(301) }).success).toBe(false);
  });

  it("fits in an automation with other steps", () => {
    const a = automationSchema.parse({
      name: "AI follow-up", trigger: "lead_created",
      steps: [{ type: "wait", minutes: 60 }, { type: "ai", task: "qualify", instructions: " Lawn care only. " }],
    });
    expect(a.steps[1]).toEqual({ type: "ai", task: "qualify", instructions: "Lawn care only." });
  });
});
