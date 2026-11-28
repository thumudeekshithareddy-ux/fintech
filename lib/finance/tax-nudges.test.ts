import { describe, expect, it } from "vitest";
import {
  evaluateTaxSavingNudges,
  resolveIndianFinancialYear,
} from "@/lib/finance";

describe("tax-saving nudges module", () => {
  it("resolves Indian Financial Year (April-March) and year-end countdown", () => {
    expect(resolveIndianFinancialYear("2026-11-25")).toEqual({
      financialYear: "FY 2026-27",
      yearEndDateIso: "2027-03-31",
    });
    expect(resolveIndianFinancialYear("2026-02-15")).toEqual({
      financialYear: "FY 2025-26",
      yearEndDateIso: "2026-03-31",
    });
  });

  it("computes remaining 80C, NPS 80CCD(1B), and 80D headroom with year-end reminder", () => {
    const res = evaluateTaxSavingNudges({
      asOfDateIso: "2027-02-20",
      taxRegime: "OLD",
      claimed80CInr: 90_000,
      claimedNps80CCD1BInr: 20_000,
      claimed80DSelfInr: 15_000,
      claimed80DParentsInr: 0,
      parentsAreSenior: true,
    });

    expect(res.financialYear).toBe("FY 2026-27");
    expect(res.isYearEndReminderWindow).toBe(true);
    expect(res.daysUntilYearEnd).toBe(39);

    const sec80C = res.sections.find((s) => s.section === "80C");
    const secNps = res.sections.find((s) => s.section === "80CCD(1B)");
    const sec80D = res.sections.find((s) => s.section === "80D");

    expect(sec80C?.remainingInr).toBe(60_000);
    expect(secNps?.remainingInr).toBe(30_000);
    // 25k self + 50k senior parents = 75k limit -> 15k used = 60k left
    expect(sec80D?.limitInr).toBe(75_000);
    expect(sec80D?.remainingInr).toBe(60_000);
    expect(
      res.nudges.some((n) => n.section === "YEAR_END" && n.urgency === "HIGH")
    ).toBe(true);
  });

  it("supports configurable custom limits and New Regime educational guidance", () => {
    const custom = evaluateTaxSavingNudges({
      asOfDateIso: "2026-06-10",
      taxRegime: "OLD",
      claimed80CInr: 150_000,
      customLimits: { section80CLimitInr: 200_000 },
    });
    expect(custom.sections[0]?.limitInr).toBe(200_000);
    expect(custom.sections[0]?.remainingInr).toBe(50_000);
    expect(custom.isYearEndReminderWindow).toBe(false);

    const newRegime = evaluateTaxSavingNudges({
      asOfDateIso: "2027-01-15",
      taxRegime: "NEW",
    });
    expect(newRegime.sections[0]?.applicableInSelectedRegime).toBe(false);
    expect(newRegime.nudges.some((n) => n.id === "nudge-new-regime-note")).toBe(
      true
    );
  });
});
