import { describe, expect, it } from "vitest";
import { createPartnerSandbox } from "./index";

describe("Phase 2 mock partner sandbox interfaces", () => {
  it("runs mock KYC, AA fetch, mandate setup, and SIP preview with zero real money movement", async () => {
    const partners = createPartnerSandbox();
    const userRefHash = "abcd1234ef567890";

    const kyc = await partners.kyc.checkKycStatus({ userRefHash });
    expect(kyc.meta.isMock).toBe(true);
    expect(kyc.meta.realMoneyMovement).toBe(false);
    expect(kyc.kycState).toBe("VERIFIED_MOCK");

    const aaConsent = await partners.accountAggregator.createAaConsentHandle({
      userRefHash,
      fipScopes: ["DEPOSIT", "MUTUAL_FUNDS"],
    });
    const aaSummary = await partners.accountAggregator.fetchBalancesAndHoldings(
      {
        consentHandleId: aaConsent.consentHandleId,
      }
    );
    expect(aaSummary.meta.executionMode).toBe("SANDBOX_SIMULATION_ONLY");

    const mandate = await partners.mandate.createEmandatePreview({
      userRefHash,
      maxMonthlyLimitInr: 25_000,
    });
    expect(mandate.status).toBe("READY_MOCK");

    const sipPreview = await partners.sipExecution.previewSipExecution({
      userRefHash,
      mandateRefId: mandate.mandateRefId,
      allocations: [
        {
          goalTitle: "Home Down Payment",
          assetMixLabel: "Balanced Category Bucket (Illustrative Only)",
          monthlyAmountInr: 18_000,
        },
      ],
    });
    expect(sipPreview.status).toBe("SIMULATED_ONLY_NO_FUNDS_MOVED");
    expect(sipPreview.monthlySipTotalInr).toBe(18_000);
  });
});
