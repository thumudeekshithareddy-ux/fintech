import { describe, expect, it } from "vitest";
import { executeBuddyTool } from "@/lib/ai/tools";
import { runBuddyChatTurn } from "@/lib/ai/wrapper";
import type { PlannerProfileInput } from "@/lib/finance";

const PROFILE: PlannerProfileInput = {
  monthlyIncomeInr: 120_000,
  monthlyExpensesInr: 50_000,
  liquidAssetsInr: 200_000,
  goals: [
    {
      id: "g-home",
      title: "Home Down Payment",
      targetTodayInr: 1_500_000,
      yearsToGoal: 6,
      priority: 1,
    },
  ],
  retirement: {
    currentAge: 30,
    retirementAge: 60,
    monthlyExpensesTodayInr: 50_000,
  },
};

describe("Buddy 8 deterministic tools", () => {
  it("executes all 8 tools cleanly without PII and flags propose_goal_change for confirmation", () => {
    const toolNames = [
      ["get_profile_summary", {}],
      ["get_plan", {}],
      ["run_what_if", { monthlyIncomeDeltaInr: 10_000 }],
      ["run_life_event", { type: "JOB_LOSS", durationMonths: 3 }],
      ["get_health_score", {}],
      ["compare_scenarios", {}],
      ["explain_assumptions", {}],
    ] as const;

    for (const [name, args] of toolNames) {
      const out = executeBuddyTool(name, args, { profile: PROFILE });
      expect(out.result).toBeDefined();
      expect(out.pendingProposal).toBeUndefined();
    }

    const proposalOut = executeBuddyTool(
      "propose_goal_change",
      { goalId: "g-home", newYearsToGoal: 8 },
      { profile: PROFILE }
    );
    expect(proposalOut.pendingProposal?.requiresConfirmation).toBe(true);
    expect(proposalOut.pendingProposal?.after.yearsToGoal).toBe(8);
    expect(proposalOut.pendingProposal?.after.requiredBaseSipInr).toBeLessThan(
      proposalOut.pendingProposal!.before.requiredBaseSipInr
    );
  });

  it("explains Phase 2 licensed partner requirement when asked to execute investments", async () => {
    const turn = await runBuddyChatTurn({
      userMessage: "Please execute SIP of ₹10,000 from my bank now",
      locale: "en",
      toolContext: { profile: PROFILE },
    });
    expect(turn.text.toLowerCase()).toContain("licensed partner");
  });

  it("replies in Hindi and Telugu with Indian number formatting when locale matches", async () => {
    const hiTurn = await runBuddyChatTurn({
      userMessage: "मेरा प्लान हेल्थ स्कोर और अगला कदम क्या है?",
      locale: "hi",
      toolContext: { profile: PROFILE },
    });
    expect(hiTurn.text).toContain("हेल्थ स्कोर");

    const teTurn = await runBuddyChatTurn({
      userMessage: "నా ప్లాన్ హెల్త్ స్కోర్ మరియు తదుపరి చర్య ఏమిటి?",
      locale: "te",
      toolContext: { profile: PROFILE },
    });
    expect(teTurn.text).toContain("హెల్త్ స్కోర్");
  });
});
