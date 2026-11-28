export type FinanceStatusFlag =
  | "NEGATIVE_OR_ZERO_INCOME"
  | "NEGATIVE_SURPLUS"
  | "HIGH_DEBT_LOAD"
  | "EMERGENCY_FUND_GAP"
  | "INSURANCE_GAP"
  | "ZERO_OR_NEGATIVE_HORIZON"
  | "ALREADY_RETIRED_OR_AT_RETIREMENT"
  | "INVALID_INPUT_CLAMPED"
  | "SURPLUS_EXCEEDED"
  | "ALREADY_FUNDED"
  | "SHORT_HORIZON_CONSERVATIVE_CAP"
  | "INCOMPLETE_RISK_ANSWERS_DEFAULTED";

export interface ScenarioBand<T> {
  low: T;
  base: T;
  high: T;
}

export type RiskProfileLevel = "CONSERVATIVE" | "MODERATE" | "AGGRESSIVE";

export type RiskBucket = "SHORT_TERM" | "MEDIUM_TERM" | "LONG_TERM";

export type InflationCategory = "GENERAL" | "EDUCATION" | "MEDICAL";

export interface ReturnBandConfig {
  SHORT_TERM: ScenarioBand<number>;
  MEDIUM_TERM: ScenarioBand<number>;
  LONG_TERM: ScenarioBand<number>;
}

export interface TaxReferenceLimits {
  financialYear: string;
  section80CMaxInr: number;
  section80CCD1BMaxInr: number;
  section80DSelfMaxInr: number;
  section80DParentsMaxInr: number;
  newRegimeStandardDeductionSalariedInr: number;
  oldRegimeStandardDeductionSalariedInr: number;
  ltcgEquityExemptionInr: number;
}

export interface FinanceAssumptions {
  engineVersion: string;
  generalInflationPct: number;
  educationInflationPct: number;
  medicalInflationPct: number;
  emergencyFundMonths: number;
  highInterestDebtThresholdPct: number;
  highDebtToIncomeThresholdPct: number;
  defaultStepUpPct: number;
  sipCompoundingMode: "ORDINARY_END_OF_MONTH";
  returnBandsByBucket: ReturnBandConfig;
  retirementDefaults: {
    retirementAge: number;
    lifeExpectancyAge: number;
    expenseReplacementRatioPct: number;
    postRetirementInflationPct: number;
    postRetirementReturnBand: ScenarioBand<number>;
  };
  insuranceGuidelines: {
    lifeCoverIncomeMultiple: number;
    healthCoverPerAdultInr: number;
    healthCoverPerDependentInr: number;
  };
  taxReferenceLimits: TaxReferenceLimits;
}

export interface FinanceAssumptionOverrides {
  generalInflationPct?: number;
  educationInflationPct?: number;
  medicalInflationPct?: number;
  emergencyFundMonths?: number;
  highInterestDebtThresholdPct?: number;
  defaultStepUpPct?: number;
  returnBandsByBucket?: Partial<ReturnBandConfig>;
}

export interface CashFlowInput {
  monthlyIncomeInr: number;
  monthlyExpensesInr: number;
  monthlyEmiInr: number;
  liquidAssetsInr: number;
  emergencyFundMonths?: number;
  highDebtToIncomeThresholdPct?: number;
}

export interface CashFlowMetrics {
  monthlyIncomeInr: number;
  monthlyExpensesInr: number;
  monthlyEmiInr: number;
  monthlySurplusInr: number;
  savingsRatePct: number;
  debtToIncomePct: number;
  liquidAssetsInr: number;
  emergencyFundTargetInr: number;
  emergencyFundGapInr: number;
  emergencyMonthsCovered: number;
  flags: FinanceStatusFlag[];
}

export interface GoalInput {
  id: string;
  title: string;
  targetTodayInr: number;
  yearsToGoal: number;
  priority?: number;
  inflationCategory?: InflationCategory;
  inflationPct?: number;
  riskBucket?: RiskBucket;
  returnBand?: ScenarioBand<number>;
  existingAllocatedInr?: number;
  annualStepUpPct?: number;
  paused?: boolean;
}

export interface GoalCalculationResult {
  id: string;
  title: string;
  priority: number;
  paused: boolean;
  targetTodayInr: number;
  yearsToGoal: number;
  monthsToGoal: number;
  inflationPctUsed: number;
  returnBandUsedPct: ScenarioBand<number>;
  annualStepUpPctUsed: number;
  existingAllocatedInr: number;
  inflationAdjustedTargetInr: number;
  projectedExistingInr: ScenarioBand<number>;
  fundingGapInr: ScenarioBand<number>;
  requiredMonthlySipInr: ScenarioBand<number>;
  requiredStepUpInitialSipInr: ScenarioBand<number>;
  flags: FinanceStatusFlag[];
}

export interface RetirementInput {
  currentAge: number;
  retirementAge?: number;
  lifeExpectancyAge?: number;
  monthlyExpensesTodayInr: number;
  expenseReplacementRatioPct?: number;
  preRetirementInflationPct?: number;
  postRetirementInflationPct?: number;
  preRetirementReturnBand?: ScenarioBand<number>;
  postRetirementReturnBand?: ScenarioBand<number>;
  existingRetirementCorpusInr?: number;
  annualStepUpPct?: number;
}

export interface RetirementCalculationResult {
  currentAge: number;
  retirementAge: number;
  lifeExpectancyAge: number;
  yearsToRetirement: number;
  retirementDurationYears: number;
  monthlyExpenseAtRetirementInr: number;
  preRetirementInflationPctUsed: number;
  postRetirementInflationPctUsed: number;
  preRetirementReturnBandUsedPct: ScenarioBand<number>;
  postRetirementReturnBandUsedPct: ScenarioBand<number>;
  annualStepUpPctUsed: number;
  existingRetirementCorpusInr: number;
  requiredCorpusInr: ScenarioBand<number>;
  projectedExistingCorpusInr: ScenarioBand<number>;
  corpusGapInr: ScenarioBand<number>;
  requiredMonthlySipInr: ScenarioBand<number>;
  requiredStepUpInitialSipInr: ScenarioBand<number>;
  flags: FinanceStatusFlag[];
}

export interface RiskQuestionnaireInput {
  horizonYears?: number;
  incomeStabilityScore?: number; // 1 (volatile) to 5 (very stable)
  drawdownComfortScore?: number; // 1 (sell immediately) to 5 (buy more)
  investingExperienceScore?: number; // 1 (none) to 5 (experienced)
  emergencyReadinessScore?: number; // 1 (none) to 5 (6+ months)
  timelineFlexibilityScore?: number; // 1 (fixed date) to 5 (very flexible)
}

export interface AssetAllocationRange {
  equityPct: { min: number; target: number; max: number };
  debtPct: { min: number; target: number; max: number };
  goldAndCashPct: { min: number; target: number; max: number };
}

export interface RiskAssessmentResult {
  score: number;
  profile: RiskProfileLevel;
  allocationRange: AssetAllocationRange;
  suggestedReturnBandPct: ScenarioBand<number>;
  flags: FinanceStatusFlag[];
}

export interface DebtItemInput {
  id: string;
  label: string;
  outstandingInr: number;
  emiInr: number;
  annualInterestPct: number;
  remainingMonths: number;
}

export interface InsuranceInput {
  dependentsCount?: number;
  adultsCount?: number;
  existingTermLifeCoverInr?: number;
  existingHealthCoverInr?: number;
  estimatedAnnualTermPremiumInr?: number;
  estimatedAnnualHealthPremiumInr?: number;
}

export interface InsuranceGapSummary {
  recommendedTermLifeCoverInr: number;
  existingTermLifeCoverInr: number;
  termLifeGapInr: number;
  recommendedHealthCoverInr: number;
  existingHealthCoverInr: number;
  healthCoverGapInr: number;
  estimatedMonthlyProtectionCostInr: number;
  hasGap: boolean;
}

export type PriorityTier =
  "EMERGENCY_FUND" | "HIGH_INTEREST_DEBT" | "INSURANCE_GAP" | "INVESTING_GOAL";

export type FundingStatus =
  "FUNDED" | "PARTIALLY_FUNDED" | "UNFUNDED" | "PAUSED";

export interface PrioritizedActionItem {
  id: string;
  title: string;
  tier: PriorityTier;
  tierOrder: 1 | 2 | 3 | 4;
  itemPriority: number;
  requiredMonthlyInr: number;
  allocatedMonthlyInr: number;
  shortfallMonthlyInr: number;
  totalGapInr: number;
  fundingStatus: FundingStatus;
}

export type HealthScoreComponentId =
  | "EMERGENCY_FUND"
  | "INSURANCE_ADEQUACY"
  | "DEBT_LOAD"
  | "SAVINGS_RATE"
  | "GOAL_PROGRESS";

export type HealthScoreComponentStatus = "STRONG" | "FAIR" | "NEEDS_ATTENTION";

export interface HealthScoreComponent {
  id: HealthScoreComponentId;
  label: string;
  score: number;
  maxScore: number;
  status: HealthScoreComponentStatus;
  summary: string;
}

export interface HealthScoreAction {
  id: string;
  componentId: HealthScoreComponentId;
  title: string;
  description: string;
  pointsGain: number;
  projectedScoreAfter: number;
}

export interface HealthScoreBreakdown {
  totalScore: number;
  emergencyScore: number;
  insuranceScore: number;
  debtRatioScore: number;
  savingsRateScore: number;
  goalCoverageScore: number;
  components: HealthScoreComponent[];
  topActions: HealthScoreAction[];
}

export interface ProjectionTimelinePoint {
  year: number;
  label: string;
  lowInr: number;
  baseInr: number;
  highInr: number;
  targetInr: number;
}

export interface PlannerProfileInput {
  monthlyIncomeInr: number;
  monthlyExpensesInr: number;
  liquidAssetsInr: number;
  debts?: DebtItemInput[];
  insurance?: InsuranceInput;
  goals?: GoalInput[];
  retirement?: RetirementInput;
  riskQuestionnaire?: RiskQuestionnaireInput;
  assumptionOverrides?: FinanceAssumptionOverrides;
}

export interface GeneratedPlan {
  engineVersion: string;
  inputSnapshot: PlannerProfileInput;
  assumptions: FinanceAssumptions;
  cashFlow: CashFlowMetrics;
  riskAssessment: RiskAssessmentResult;
  healthScore: HealthScoreBreakdown;
  insuranceGaps: InsuranceGapSummary;
  goals: GoalCalculationResult[];
  retirement: RetirementCalculationResult | null;
  prioritizedActions: PrioritizedActionItem[];
  totalRequiredBaseSipInr: number;
  totalAllocatedMonthlyInr: number;
  unallocatedMonthlySurplusInr: number;
  statusFlags: FinanceStatusFlag[];
}

export interface GoalWhatIfOverride {
  goalId: string;
  targetTodayInr?: number;
  yearsToGoal?: number;
  delayYears?: number;
  paused?: boolean;
  annualStepUpPct?: number;
  inflationPct?: number;
  extraExistingAllocatedInr?: number;
}

export interface WhatIfChanges {
  monthlyIncomeDeltaInr?: number;
  monthlyExpenseDeltaInr?: number;
  extraDebtEmiInr?: number;
  extraLiquidAssetsInr?: number;
  inflationPctOverride?: number;
  stepUpPctOverride?: number;
  retirementAgeOverride?: number;
  goalOverrides?: GoalWhatIfOverride[];
}

export interface PlanSummaryMetrics {
  monthlyIncomeInr: number;
  monthlyExpensesInr: number;
  monthlyEmiInr: number;
  monthlySurplusInr: number;
  savingsRatePct: number;
  debtToIncomePct: number;
  healthScoreTotal: number;
  totalRequiredBaseSipInr: number;
  statusFlags: FinanceStatusFlag[];
}

export interface GoalComparisonSnapshot {
  inflationAdjustedTargetInr: number;
  requiredMonthlySipInr: ScenarioBand<number>;
  requiredStepUpInitialSipInr: ScenarioBand<number>;
  allocatedMonthlyInr: number;
  shortfallMonthlyInr: number;
  fundingStatus: FundingStatus;
  flags: FinanceStatusFlag[];
}

export interface GoalWhatIfDiff {
  goalId: string;
  title: string;
  before: GoalComparisonSnapshot;
  after: GoalComparisonSnapshot;
  deltas: {
    inflationAdjustedTargetDeltaInr: number;
    baseRequiredSipDeltaInr: number;
    lowRequiredSipDeltaInr: number;
    highRequiredSipDeltaInr: number;
    baseStepUpSipDeltaInr: number;
    allocatedMonthlyDeltaInr: number;
    shortfallMonthlyDeltaInr: number;
  };
  statusChanged: boolean;
}

export interface WhatIfDiffResult {
  before: PlanSummaryMetrics;
  after: PlanSummaryMetrics;
  summaryDeltas: {
    monthlyIncomeDeltaInr: number;
    monthlyExpensesDeltaInr: number;
    monthlyEmiDeltaInr: number;
    monthlySurplusDeltaInr: number;
    savingsRateDeltaPct: number;
    debtToIncomeDeltaPct: number;
    healthScoreDelta: number;
    totalRequiredBaseSipDeltaInr: number;
  };
  goalDiffs: GoalWhatIfDiff[];
  retirementDiff: {
    beforeRequiredBaseSipInr: number;
    afterRequiredBaseSipInr: number;
    requiredBaseSipDeltaInr: number;
    beforeCorpusBaseInr: number;
    afterCorpusBaseInr: number;
    corpusBaseDeltaInr: number;
  } | null;
  afterPlan: GeneratedPlan;
}

export type PresetLifeEventType =
  | "RAISE"
  | "JOB_LOSS"
  | "NEW_BABY"
  | "BUYING_HOME"
  | "MARRIAGE"
  | "MEDICAL_EMERGENCY"
  | "CAREER_BREAK"
  | "RELOCATING"
  | "CUSTOM";

export interface LifeEventSpec {
  id: string;
  type: PresetLifeEventType;
  title: string;
  durationMonths?: number;
  incomeDeltaPct?: number;
  monthlyIncomeDeltaInr?: number;
  monthlyExpenseDeltaInr?: number;
  oneTimeCostInr?: number;
  homeBudgetInr?: number;
  extraDebtEmiInr?: number;
  extraDependents?: number;
  newGoal?: GoalInput;
}

export interface TradeoffSlidersInput {
  retirementAge?: number;
  homeBudgetInr?: number;
  monthlySavingInr?: number;
  returnShiftPct?: number;
}

export interface GoalSimulationImpact {
  goalId: string;
  title: string;
  beforeMonthsToGoal: number;
  afterEstimatedMonthsToGoal: ScenarioBand<number>;
  movesByMonths: ScenarioBand<number>; // >0 delayed, <0 earlier
  beforeRequiredMonthlySipInr: ScenarioBand<number>;
  afterRequiredMonthlySipInr: ScenarioBand<number>;
  beforeAllocatedMonthlyInr: number;
  afterAllocatedMonthlyInr: number;
  beforeMonthlyShortfallInr: ScenarioBand<number>;
  afterMonthlyShortfallInr: ScenarioBand<number>;
  afterCorpusShortfallAtTargetInr: ScenarioBand<number>;
  fundingStatusBefore: FundingStatus;
  fundingStatusAfter: FundingStatus;
}

export interface ExplorationSimulationResult {
  beforePlan: GeneratedPlan;
  afterPlan: GeneratedPlan;
  appliedEvents: LifeEventSpec[];
  appliedSliders: TradeoffSlidersInput;
  summaryDeltas: {
    monthlyIncomeDeltaInr: number;
    monthlyExpensesDeltaInr: number;
    monthlyEmiDeltaInr: number;
    monthlySurplusDeltaInr: number;
    healthScoreDelta: number;
    emergencyGapDeltaInr: number;
  };
  goalImpacts: GoalSimulationImpact[];
  retirementImpact: {
    beforeAge: number;
    afterAge: number;
    beforeRequiredSipBaseInr: number;
    afterRequiredSipBaseInr: number;
    sipDeltaBaseInr: number;
    beforeCorpusBaseInr: number;
    afterCorpusBaseInr: number;
    corpusDeltaBaseInr: number;
  } | null;
}

export interface NetWorthHorizonSnapshot {
  years: 5 | 10 | 20;
  assetsInr: ScenarioBand<number>;
  remainingDebtInr: number;
  netWorthInr: ScenarioBand<number>;
}

export interface GoalCompletionSummary {
  goalId: string;
  title: string;
  targetYears: number;
  completionYearCalendar: number;
  estimatedMonthsToReach: ScenarioBand<number>;
  requiredMonthlySipInr: ScenarioBand<number>;
  fundingStatus: FundingStatus;
}

export interface PlanComparisonColumn {
  label: string;
  plan: GeneratedPlan;
  cashFlow: CashFlowMetrics;
  goalCompletions: GoalCompletionSummary[];
  netWorthAtHorizons: {
    y5: NetWorthHorizonSnapshot;
    y10: NetWorthHorizonSnapshot;
    y20: NetWorthHorizonSnapshot;
  };
  assumptions: FinanceAssumptions;
  extraNotes: string[];
}

export interface PlanComparisonResult {
  baseYear: number;
  planA: PlanComparisonColumn;
  planB: PlanComparisonColumn;
  deltasBMinusA: {
    monthlySurplusDeltaInr: number;
    healthScoreDelta: number;
    netWorth5YrDeltaInr: ScenarioBand<number>;
    netWorth10YrDeltaInr: ScenarioBand<number>;
    netWorth20YrDeltaInr: ScenarioBand<number>;
  };
}

export interface TimelineGoalMoveResult {
  movedGoalId: string;
  newYearsToGoal: number;
  updatedPlan: GeneratedPlan;
  movedGoalAfter: GoalCalculationResult;
  otherGoalImpacts: GoalSimulationImpact[];
}
