import { describe, expect, it } from "vitest";
import { createScenarioBodySchema } from "@/lib/what-if/schema";

describe("scenario validation schema", () => {
  it("validates valid scenario payloads with events and sliders", () => {
    const res = createScenarioBodySchema.safeParse({
      name: "Job break + modest home",
      events: [
        {
          id: "ev-1",
          type: "CAREER_BREAK",
          title: "6-month sabbatical",
          durationMonths: 6,
        },
      ],
      sliders: {
        retirementAge: 62,
        homeBudgetInr: 2_000_000,
        monthlySavingInr: 45_000,
        returnShiftPct: -1,
      },
    });
    expect(res.success).toBe(true);
  });

  it("rejects empty scenario names", () => {
    const res = createScenarioBodySchema.safeParse({
      name: "   ",
      events: [],
      sliders: {},
    });
    expect(res.success).toBe(false);
  });
});
