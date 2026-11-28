export * from "./types";
export * from "./mocks";

import {
  MockAccountAggregatorProvider,
  MockKycProvider,
  MockMandateSetupProvider,
  MockMutualFundSipProvider,
} from "./mocks";

export function createPartnerSandbox() {
  return {
    kyc: new MockKycProvider(),
    accountAggregator: new MockAccountAggregatorProvider(),
    mandate: new MockMandateSetupProvider(),
    sipExecution: new MockMutualFundSipProvider(),
  };
}
