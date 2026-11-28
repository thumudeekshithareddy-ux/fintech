import type {
  AccountAggregatorConsentResult,
  AccountAggregatorProvider,
  AccountAggregatorSummary,
  KycProvider,
  KycStatusResult,
  MandateSetupPreviewResult,
  MandateSetupProvider,
  MutualFundSipProvider,
  PartnerAdapterMeta,
  SipExecutionPreviewResult,
} from "./types";

const MOCK_REGULATORY_NOTICE =
  "Mock sandbox simulation only. No KYC registry query, RBI Account Aggregator fetch, bank e-mandate, or SEBI-regulated mutual fund transaction is executed in Phase 1.";

function buildMockMeta(providerName: string): PartnerAdapterMeta {
  return {
    providerName,
    isMock: true,
    executionMode: "SANDBOX_SIMULATION_ONLY",
    realMoneyMovement: false,
    regulatoryNotice: MOCK_REGULATORY_NOTICE,
  };
}

export class MockKycProvider implements KycProvider {
  readonly meta = buildMockMeta("MockCKYC-Partner");

  async checkKycStatus(params: {
    userRefHash: string;
  }): Promise<KycStatusResult> {
    return {
      meta: this.meta,
      referenceId: `MOCK-KYC-${params.userRefHash.slice(0, 8).toUpperCase()}`,
      kycState: "VERIFIED_MOCK",
      ckycMaskedNumber: "CKYC-XXXX-1042",
      checkedAt: new Date().toISOString(),
    };
  }
}

export class MockAccountAggregatorProvider implements AccountAggregatorProvider {
  readonly meta = buildMockMeta("MockSahamati-AA");

  async createAaConsentHandle(params: {
    userRefHash: string;
    fipScopes: string[];
  }): Promise<AccountAggregatorConsentResult> {
    const id = `MOCK-AA-${params.userRefHash.slice(0, 6)}-${params.fipScopes.length}`;
    return {
      meta: this.meta,
      consentHandleId: id,
      consentUrl: "#sandbox-aa-consent-preview",
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    };
  }

  async fetchBalancesAndHoldings(params: {
    consentHandleId: string;
  }): Promise<AccountAggregatorSummary> {
    return {
      meta: this.meta,
      consentHandleId: params.consentHandleId,
      linkedAccountsCount: 2,
      estimatedBankBalanceInr: 185_000,
      estimatedMfHoldingsInr: 340_000,
      fetchedAt: new Date().toISOString(),
    };
  }
}

export class MockMandateSetupProvider implements MandateSetupProvider {
  readonly meta = buildMockMeta("MockNPCI-eMandate");

  async createEmandatePreview(params: {
    userRefHash: string;
    maxMonthlyLimitInr: number;
  }): Promise<MandateSetupPreviewResult> {
    return {
      meta: this.meta,
      mandateRefId: `MOCK-UMRN-${params.userRefHash.slice(0, 8).toUpperCase()}`,
      maxLimitInr: Math.max(1_000, Math.round(params.maxMonthlyLimitInr)),
      frequency: "MONTHLY",
      status: "READY_MOCK",
      createdAt: new Date().toISOString(),
    };
  }
}

export class MockMutualFundSipProvider implements MutualFundSipProvider {
  readonly meta = buildMockMeta("MockSEBI-RTA-Executor");

  async previewSipExecution(params: {
    userRefHash: string;
    mandateRefId: string;
    allocations: Array<{
      goalTitle: string;
      assetMixLabel: string;
      monthlyAmountInr: number;
    }>;
  }): Promise<SipExecutionPreviewResult> {
    const monthlySipTotalInr = params.allocations.reduce(
      (sum, a) => sum + Math.max(0, Math.round(a.monthlyAmountInr)),
      0
    );
    return {
      meta: this.meta,
      orderPreviewId: `MOCK-SIP-${params.mandateRefId.slice(-6)}-${params.userRefHash.slice(0, 4).toUpperCase()}`,
      monthlySipTotalInr,
      allocatedCategories: params.allocations,
      status: "SIMULATED_ONLY_NO_FUNDS_MOVED",
      createdAt: new Date().toISOString(),
    };
  }
}
