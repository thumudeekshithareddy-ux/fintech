export interface PartnerAdapterMeta {
  providerName: string;
  isMock: true;
  executionMode: "SANDBOX_SIMULATION_ONLY";
  realMoneyMovement: false;
  regulatoryNotice: string;
}

export interface KycStatusResult {
  meta: PartnerAdapterMeta;
  referenceId: string;
  kycState: "VERIFIED_MOCK" | "PENDING_MOCK";
  ckycMaskedNumber: string;
  checkedAt: string;
}

export interface KycProvider {
  readonly meta: PartnerAdapterMeta;
  checkKycStatus(params: { userRefHash: string }): Promise<KycStatusResult>;
}

export interface AccountAggregatorConsentResult {
  meta: PartnerAdapterMeta;
  consentHandleId: string;
  consentUrl: string;
  expiresAt: string;
}

export interface AccountAggregatorSummary {
  meta: PartnerAdapterMeta;
  consentHandleId: string;
  linkedAccountsCount: number;
  estimatedBankBalanceInr: number;
  estimatedMfHoldingsInr: number;
  fetchedAt: string;
}

export interface AccountAggregatorProvider {
  readonly meta: PartnerAdapterMeta;
  createAaConsentHandle(params: {
    userRefHash: string;
    fipScopes: string[];
  }): Promise<AccountAggregatorConsentResult>;
  fetchBalancesAndHoldings(params: {
    consentHandleId: string;
  }): Promise<AccountAggregatorSummary>;
}

export interface MandateSetupPreviewResult {
  meta: PartnerAdapterMeta;
  mandateRefId: string;
  maxLimitInr: number;
  frequency: "MONTHLY";
  status: "READY_MOCK";
  createdAt: string;
}

export interface MandateSetupProvider {
  readonly meta: PartnerAdapterMeta;
  createEmandatePreview(params: {
    userRefHash: string;
    maxMonthlyLimitInr: number;
  }): Promise<MandateSetupPreviewResult>;
}

export interface SipExecutionPreviewResult {
  meta: PartnerAdapterMeta;
  orderPreviewId: string;
  monthlySipTotalInr: number;
  allocatedCategories: Array<{
    goalTitle: string;
    assetMixLabel: string;
    monthlyAmountInr: number;
  }>;
  status: "SIMULATED_ONLY_NO_FUNDS_MOVED";
  createdAt: string;
}

export interface MutualFundSipProvider {
  readonly meta: PartnerAdapterMeta;
  previewSipExecution(params: {
    userRefHash: string;
    mandateRefId: string;
    allocations: Array<{
      goalTitle: string;
      assetMixLabel: string;
      monthlyAmountInr: number;
    }>;
  }): Promise<SipExecutionPreviewResult>;
}
