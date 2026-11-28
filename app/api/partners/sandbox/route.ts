import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedSession } from "@/lib/auth/session";
import {
  CURRENT_PRIVACY_POLICY_VERSION,
  recordAuditEvent,
  recordConsentAndAudit,
} from "@/lib/consent";
import { hashLookupValue } from "@/lib/db/crypto";
import { generatePlan } from "@/lib/finance";
import { loadOnboardingStateFromDatabase } from "@/lib/onboarding/persistence";
import {
  mapOnboardingToPlannerInput,
  onboardingDataSchema,
} from "@/lib/onboarding/schema";
import { createPartnerSandbox } from "@/lib/partners";
import {
  buildRateLimitHeaders,
  checkRateLimit,
} from "@/lib/security/rate-limit";
import { getRateLimitClientKey } from "@/lib/security/sanitize";

const partnerSandboxBodySchema = z.object({
  consentAccepted: z.literal(true),
  step: z.enum(["KYC", "ACCOUNT_AGGREGATOR", "MANDATE", "SIP_PREVIEW"]),
  maxMonthlyLimitInr: z.number().min(1_000).max(5_000_000).optional(),
  onboardingDraft: onboardingDataSchema.optional(),
});

export async function POST(request: Request) {
  const rl = checkRateLimit(getRateLimitClientKey(request, "partner-sandbox"), {
    windowMs: 60 * 1000,
    maxRequests: 25,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "TOO_MANY_REQUESTS" },
      { status: 429, headers: buildRateLimitHeaders(rl) }
    );
  }

  try {
    const json = await request.json();
    const parsed = partnerSandboxBodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "VALIDATION_FAILED", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    let session = null;
    try {
      session = await getAuthenticatedSession();
    } catch {
      session = null;
    }

    const userRefHash = hashLookupValue(
      session?.userId ?? "local-sandbox-user"
    );
    const partners = createPartnerSandbox();

    if (session) {
      await recordConsentAndAudit({
        userId: session.userId,
        purpose: "PHASE2_PARTNER_HANDOFF",
        scope: `sandbox_preview_${parsed.data.step.toLowerCase()}`,
        granted: true,
        policyVersion: CURRENT_PRIVACY_POLICY_VERSION,
      });
      await recordAuditEvent({
        userId: session.userId,
        action: `PARTNER_SANDBOX_${parsed.data.step}`,
        entityType: "PartnerSandbox",
        actorType: "USER",
        metadata: { mockOnly: true, realMoneyMovement: false },
      });
    }

    if (parsed.data.step === "KYC") {
      const kyc = await partners.kyc.checkKycStatus({ userRefHash });
      return NextResponse.json(
        { ok: true, result: kyc },
        { headers: buildRateLimitHeaders(rl) }
      );
    }

    if (parsed.data.step === "ACCOUNT_AGGREGATOR") {
      const consent = await partners.accountAggregator.createAaConsentHandle({
        userRefHash,
        fipScopes: ["DEPOSIT", "MUTUAL_FUNDS"],
      });
      const summary = await partners.accountAggregator.fetchBalancesAndHoldings(
        {
          consentHandleId: consent.consentHandleId,
        }
      );
      return NextResponse.json(
        { ok: true, result: { consent, summary } },
        { headers: buildRateLimitHeaders(rl) }
      );
    }

    if (parsed.data.step === "MANDATE") {
      const mandate = await partners.mandate.createEmandatePreview({
        userRefHash,
        maxMonthlyLimitInr: parsed.data.maxMonthlyLimitInr ?? 25_000,
      });
      return NextResponse.json(
        { ok: true, result: mandate },
        { headers: buildRateLimitHeaders(rl) }
      );
    }

    const dbDraft = session
      ? await loadOnboardingStateFromDatabase(session.userId)
      : null;
    const effectiveDraft = dbDraft ?? parsed.data.onboardingDraft;
    const plan = effectiveDraft
      ? generatePlan(mapOnboardingToPlannerInput(effectiveDraft))
      : null;

    const allocations = plan
      ? plan.goals.map((g) => ({
          goalTitle: g.title,
          assetMixLabel: "Illustrative Goal Bucket (No Specific Fund Picked)",
          monthlyAmountInr: g.requiredMonthlySipInr.base,
        }))
      : [
          {
            goalTitle: "Primary Goal Bucket",
            assetMixLabel: "Illustrative Goal Bucket (No Specific Fund Picked)",
            monthlyAmountInr: 15_000,
          },
        ];

    const sipPreview = await partners.sipExecution.previewSipExecution({
      userRefHash,
      mandateRefId: `MOCK-UMRN-${userRefHash.slice(0, 8).toUpperCase()}`,
      allocations,
    });

    return NextResponse.json(
      { ok: true, result: sipPreview },
      { headers: buildRateLimitHeaders(rl) }
    );
  } catch {
    return NextResponse.json({ error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
