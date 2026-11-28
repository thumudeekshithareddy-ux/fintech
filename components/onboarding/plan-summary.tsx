"use client";

import { useLocale, useTranslations } from "next-intl";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AlertCircle, CheckCircle2, Info, ShieldCheck } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import type { GeneratedPlan } from "@/lib/finance";
import {
  formatINR,
  formatINRCompact,
  type SupportedLocale,
} from "@/lib/format/inr";

const KNOWN_FLAG_KEYS = new Set([
  "NEGATIVE_OR_ZERO_INCOME",
  "NEGATIVE_SURPLUS",
  "HIGH_DEBT_LOAD",
  "EMERGENCY_FUND_GAP",
  "INSURANCE_GAP",
  "SURPLUS_EXCEEDED",
  "SHORT_HORIZON_CONSERVATIVE_CAP",
]);

export function PlanSummaryView({
  plan,
  onEditAnswers,
}: {
  plan: GeneratedPlan;
  onEditAnswers: () => void;
}) {
  const t = useTranslations("onboarding.summary");
  const tOnboarding = useTranslations("onboarding");
  const tCommon = useTranslations("common");
  const locale = useLocale() as SupportedLocale;

  const chartData = [
    {
      name: t("surplusLabel"),
      amount: Math.max(0, plan.cashFlow.monthlySurplusInr),
    },
    {
      name: t("baseLabel"),
      amount: plan.totalRequiredBaseSipInr,
    },
  ];

  const visibleFlags = plan.statusFlags.filter((f) => KNOWN_FLAG_KEYS.has(f));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Badge className="mb-2">
            <ShieldCheck className="h-3.5 w-3.5" />
            {tCommon("phase1Badge")}
          </Badge>
          <h2 className="text-2xl font-semibold text-zinc-950">{t("title")}</h2>
          <p className="mt-1 text-sm text-zinc-600">{t("subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/dashboard"
            className="inline-flex h-11 items-center justify-center rounded-xl bg-emerald-700 px-5 text-sm font-medium text-white shadow-sm hover:bg-emerald-800"
          >
            Open Dashboard
          </Link>
          <Button variant="outline" onClick={onEditAnswers}>
            {tOnboarding("editAnswers")}
          </Button>
        </div>
      </div>

      {/* Key Metrics */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs text-zinc-500">{t("healthScoreLabel")}</p>
          <p className="mt-1 text-2xl font-bold text-emerald-700">
            {plan.healthScore.totalScore}/100
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-zinc-500">{t("surplusLabel")}</p>
          <p className="mt-1 font-mono text-lg font-semibold text-zinc-900">
            {formatINR(plan.cashFlow.monthlySurplusInr, { locale })}
          </p>
          <p className="text-xs text-zinc-500">
            {t("savingsRateLabel")}: {plan.cashFlow.savingsRatePct}%
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-zinc-500">{t("dtiLabel")}</p>
          <p className="mt-1 font-mono text-lg font-semibold text-zinc-900">
            {plan.cashFlow.debtToIncomePct}%
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-zinc-500">{t("emergencyLabel")}</p>
          <p className="mt-1 font-mono text-lg font-semibold text-zinc-900">
            {formatINRCompact(plan.cashFlow.emergencyFundTargetInr, { locale })}
          </p>
          <p className="text-xs text-zinc-500">
            {plan.cashFlow.emergencyMonthsCovered} mo covered
          </p>
        </Card>
      </div>

      {/* Status Flags */}
      {visibleFlags.length > 0 ? (
        <Card className="border-amber-200 bg-amber-50/70 space-y-2">
          <div className="flex items-center gap-2 text-amber-900 font-semibold text-sm">
            <AlertCircle className="h-4 w-4" />
            <span>{t("statusFlagsTitle")}</span>
          </div>
          <ul className="space-y-1.5 text-sm text-amber-950">
            {visibleFlags.map((flag) => (
              <li key={flag}>• {t(`flagMessages.${flag}`)}</li>
            ))}
          </ul>
        </Card>
      ) : null}

      {/* Risk & Chart */}
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <CardTitle>{t("allocationTitle")}</CardTitle>
            <Badge>
              {t("riskBadge", { profile: plan.riskAssessment.profile })}
            </Badge>
          </div>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between rounded-xl bg-emerald-50 px-3 py-2">
              <span>{t("equity")}</span>
              <span className="font-mono font-medium">
                {plan.riskAssessment.allocationRange.equityPct.min}–
                {plan.riskAssessment.allocationRange.equityPct.max}% (target{" "}
                {plan.riskAssessment.allocationRange.equityPct.target}%)
              </span>
            </div>
            <div className="flex justify-between rounded-xl bg-sky-50 px-3 py-2">
              <span>{t("debt")}</span>
              <span className="font-mono font-medium">
                {plan.riskAssessment.allocationRange.debtPct.min}–
                {plan.riskAssessment.allocationRange.debtPct.max}% (target{" "}
                {plan.riskAssessment.allocationRange.debtPct.target}%)
              </span>
            </div>
            <div className="flex justify-between rounded-xl bg-amber-50 px-3 py-2">
              <span>{t("goldCash")}</span>
              <span className="font-mono font-medium">
                {plan.riskAssessment.allocationRange.goldAndCashPct.min}–
                {plan.riskAssessment.allocationRange.goldAndCashPct.max}%
                (target{" "}
                {plan.riskAssessment.allocationRange.goldAndCashPct.target}%)
              </span>
            </div>
          </div>
        </Card>

        <Card className="space-y-3">
          <CardTitle>{t("chartTitle")}</CardTitle>
          <div className="h-48 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip
                  formatter={(value) =>
                    formatINR(Number(value ?? 0), { locale })
                  }
                />
                <Bar dataKey="amount" fill="#047857" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Prioritized Action Waterfall */}
      <Card className="space-y-3">
        <CardTitle>{t("priorityTitle")}</CardTitle>
        <div className="space-y-2">
          {plan.prioritizedActions.map((item, idx) => (
            <div
              key={item.id}
              className="flex flex-col gap-1 rounded-xl border border-zinc-200/80 p-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-center gap-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xs font-semibold text-emerald-800">
                  {idx + 1}
                </span>
                <div>
                  <p className="text-sm font-medium text-zinc-900">
                    {item.title}
                  </p>
                  <p className="text-xs text-zinc-500">
                    {item.fundingStatus.replace("_", " ")}
                  </p>
                </div>
              </div>
              <div className="text-left sm:text-right font-mono text-sm">
                <span className="font-semibold text-emerald-800">
                  {formatINR(item.allocatedMonthlyInr, { locale })}/mo
                </span>
                <span className="text-xs text-zinc-500 block">
                  req: {formatINR(item.requiredMonthlyInr, { locale })}/mo
                </span>
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* Goals Low / Base / High */}
      <Card className="space-y-4">
        <CardTitle>{t("goalsTitle")}</CardTitle>
        <div className="grid gap-3 sm:grid-cols-2">
          {plan.goals.map((goal) => (
            <div
              key={goal.id}
              className="rounded-xl border border-zinc-200 p-4 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-zinc-900">{goal.title}</p>
                  <p className="text-xs text-zinc-500">
                    {goal.yearsToGoal} yrs · {t("todayTarget")}:{" "}
                    {formatINRCompact(goal.targetTodayInr, { locale })} →{" "}
                    {t("futureTarget")}:{" "}
                    {formatINRCompact(goal.inflationAdjustedTargetInr, {
                      locale,
                    })}
                  </p>
                </div>
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              </div>

              <div className="grid grid-cols-3 gap-2 rounded-xl bg-zinc-50 p-2.5 text-center font-mono text-xs">
                <div>
                  <p className="text-zinc-500">
                    {t("lowLabel")} ({goal.returnBandUsedPct.low}%)
                  </p>
                  <p className="mt-0.5 font-semibold text-zinc-900">
                    {formatINR(goal.requiredMonthlySipInr.low, { locale })}
                  </p>
                </div>
                <div className="rounded-lg bg-emerald-50 py-0.5">
                  <p className="text-emerald-700 font-medium">
                    {t("baseLabel")} ({goal.returnBandUsedPct.base}%)
                  </p>
                  <p className="mt-0.5 font-semibold text-emerald-900">
                    {formatINR(goal.requiredMonthlySipInr.base, { locale })}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-500">
                    {t("highLabel")} ({goal.returnBandUsedPct.high}%)
                  </p>
                  <p className="mt-0.5 font-semibold text-zinc-900">
                    {formatINR(goal.requiredMonthlySipInr.high, { locale })}
                  </p>
                </div>
              </div>

              {goal.annualStepUpPctUsed > 0 ? (
                <p className="text-xs text-zinc-600">
                  {t("stepUpNote", {
                    pct: goal.annualStepUpPctUsed,
                    amount: formatINR(goal.requiredStepUpInitialSipInr.base, {
                      locale,
                    }),
                  })}
                </p>
              ) : null}
            </div>
          ))}
        </div>

        {plan.retirement ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-2">
            <p className="text-sm font-semibold text-emerald-950">
              {t("retirementTitle", { age: plan.retirement.retirementAge })}
            </p>
            <div className="grid grid-cols-3 gap-2 text-center font-mono text-xs">
              <div>
                <p className="text-zinc-600">{t("lowLabel")}</p>
                <p className="font-semibold text-zinc-900">
                  {formatINRCompact(plan.retirement.requiredCorpusInr.low, {
                    locale,
                  })}
                </p>
                <p className="text-zinc-500">
                  {formatINR(plan.retirement.requiredMonthlySipInr.low, {
                    locale,
                  })}
                  /mo
                </p>
              </div>
              <div>
                <p className="text-emerald-800 font-medium">{t("baseLabel")}</p>
                <p className="font-semibold text-emerald-950">
                  {formatINRCompact(plan.retirement.requiredCorpusInr.base, {
                    locale,
                  })}
                </p>
                <p className="text-emerald-800">
                  {formatINR(plan.retirement.requiredMonthlySipInr.base, {
                    locale,
                  })}
                  /mo
                </p>
              </div>
              <div>
                <p className="text-zinc-600">{t("highLabel")}</p>
                <p className="font-semibold text-zinc-900">
                  {formatINRCompact(plan.retirement.requiredCorpusInr.high, {
                    locale,
                  })}
                </p>
                <p className="text-zinc-500">
                  {formatINR(plan.retirement.requiredMonthlySipInr.high, {
                    locale,
                  })}
                  /mo
                </p>
              </div>
            </div>
          </div>
        ) : null}
      </Card>

      {/* Transparent Assumptions */}
      <Card className="bg-zinc-50 space-y-1.5">
        <div className="flex items-center gap-2 text-sm font-semibold text-zinc-800">
          <Info className="h-4 w-4 text-emerald-700" />
          <span>{t("assumptionsTitle")}</span>
        </div>
        <CardDescription>
          {t("assumptionsBody", {
            gen: plan.assumptions.generalInflationPct,
            edu: plan.assumptions.educationInflationPct,
            months: plan.assumptions.emergencyFundMonths,
            debt: plan.assumptions.highInterestDebtThresholdPct,
            fy: plan.assumptions.taxReferenceLimits.financialYear,
            sec80c: formatINRCompact(
              plan.assumptions.taxReferenceLimits.section80CMaxInr,
              { locale }
            ),
          })}
        </CardDescription>
      </Card>
    </div>
  );
}
