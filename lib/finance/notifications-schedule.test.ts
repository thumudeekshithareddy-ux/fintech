import { describe, expect, it } from "vitest";
import {
  createInitialOnboardingState,
  mapOnboardingToPlannerInput,
} from "@/lib/onboarding/schema";
import { evaluateScheduledNotifications } from "./notifications-schedule";
import { generatePlan } from "./plan";

describe("Deterministic scheduled notification triggers", () => {
  it("triggers monthly review, check-in reminder, off-track alert, and pre-March-31 tax deadline", () => {
    const draft = createInitialOnboardingState();
    draft.consentAccepted = true;
    const plan = generatePlan(mapOnboardingToPlannerInput(draft));

    const results = evaluateScheduledNotifications({
      plan,
      today: new Date("2027-01-15T10:00:00Z"),
      lastCheckInMonthKey: "2026-12",
      actualMonthlySavingInr: 1_000,
    });

    const types = results.map((r) => r.type);
    expect(types).toContain("MONTHLY_REVIEW");
    expect(types).toContain("CHECKIN_REMINDER");
    expect(types).toContain("OFF_TRACK_ALERT");
    expect(types).toContain("TAX_DEADLINE");
  });

  it("respects disabled notification preferences", () => {
    const draft = createInitialOnboardingState();
    draft.consentAccepted = true;
    const plan = generatePlan(mapOnboardingToPlannerInput(draft));

    const results = evaluateScheduledNotifications({
      plan,
      today: new Date("2027-01-15T10:00:00Z"),
      preferences: {
        notifyMonthlyReview: false,
        notifyCheckInReminder: false,
        notifyOffTrackAlert: false,
        notifyTaxDeadline: false,
      },
    });
    expect(results).toHaveLength(0);
  });
});
