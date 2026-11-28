"use client";

import * as React from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Scale, ShieldAlert, ShieldCheck } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { GoalTimeline } from "@/components/compare/goal-timeline";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import {
  buildRentVsBuyComparison,
  comparePlans,
  generatePlan,
  simulateExploration,
  type GeneratedPlan,
  type LifeEventSpec,
  type PlanComparisonColumn,
  type TradeoffSlidersInput,
} from "@/lib/finance";
import {
  formatINR,
  formatINRCompact,
  type SupportedLocale,
} from "@/lib/format/inr";
import {
  mapOnboardingToPlannerInput,
  type OnboardingDraftState,
} from "@/lib/onboarding/schema";
import type { SavedScenarioRecord } from "@/lib/what-if/schema";

const DRAFT_STORAGE_KEY = "futurebuddy:onboarding:v1";
const SCENARIOS_STORAGE_KEY = "futurebuddy:scenarios:v1";

export function ScenarioComparisonView() {
  const t = useTranslations("compare");
  const tDash = useTranslations("dashboard");
  const tCommon = useTranslations("common");
  const tBrand = useTranslations("brand");
  const tNav = useTranslations("nav");
  const locale = useLocale() as SupportedLocale;

  const [loading, setLoading] = React.useState(true);
  const [basePlan, setBasePlan] = React.useState<GeneratedPlan | null>(null);
  const [savedScenarios, setSavedScenarios] = React.useState<
    SavedScenarioRecord[]
  >([]);

  const [mode, setMode] = React.useState<"RENT_VS_BUY" | "SCENARIOS">(
    "RENT_VS_BUY"
  );
  const [homeBudgetInr, setHomeBudgetInr] = React.useState(6_000_000);
  const [monthlyRentInr, setMonthlyRentInr] = React.useState(28_000);
  const [planAId, setPlanAId] = React.useState<string>("baseline");
  const [planBId, setPlanBId] = React.useState<string>("baseline");

  React.useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const dashRes = await fetch("/api/dashboard");
        if (dashRes.ok) {
          const data = (await dashRes.json()) as {
            hasPlan?: boolean;
            plan?: GeneratedPlan | null;
          };
          const scenRes = await fetch("/api/scenarios");
          if (scenRes.ok) {
            const scenData = (await scenRes.json()) as {
              scenarios?: SavedScenarioRecord[];
            };
            if (!cancelled && Array.isArray(scenData.scenarios)) {
              setSavedScenarios(scenData.scenarios);
              if (scenData.scenarios[0]) {
                setPlanBId(scenData.scenarios[0].id);
              }
            }
          }
          if (!cancelled && data.hasPlan && data.plan) {
            setBasePlan(data.plan);
            setLoading(false);
            return;
          }
        }
      } catch {
        // Fall back to localStorage
      }

      try {
        const rawDraft = window.localStorage.getItem(DRAFT_STORAGE_KEY);
        if (rawDraft) {
          const parsed = JSON.parse(rawDraft) as OnboardingDraftState;
          if (!cancelled && parsed && parsed.consentAccepted) {
            setBasePlan(generatePlan(mapOnboardingToPlannerInput(parsed)));
          }
        }
        const rawScenarios = window.localStorage.getItem(SCENARIOS_STORAGE_KEY);
        if (rawScenarios) {
          const parsedScen = JSON.parse(rawScenarios) as SavedScenarioRecord[];
          if (!cancelled && Array.isArray(parsedScen)) {
            setSavedScenarios(parsedScen);
            if (parsedScen[0]) {
              setPlanBId(parsedScen[0].id);
            }
          }
        }
      } catch {
        // Ignore storage errors
      }

      if (!cancelled) setLoading(false);
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const comparison = React.useMemo(() => {
    if (!basePlan) return null;

    if (mode === "RENT_VS_BUY") {
      return buildRentVsBuyComparison({
        basePlan,
        homeBudgetInr,
        monthlyRentInr,
        baseYear: 2026,
      });
    }

    const resolveSelection = (
      id: string
    ): { label: string; plan: GeneratedPlan } => {
      if (id === "baseline") {
        return { label: t("baselineOption"), plan: basePlan };
      }
      const match = savedScenarios.find((s) => s.id === id);
      if (!match) {
        return { label: t("baselineOption"), plan: basePlan };
      }
      const sim = simulateExploration({
        basePlan,
        events: (match.events ?? []) as LifeEventSpec[],
        sliders: (match.sliders ?? {}) as TradeoffSlidersInput,
      });
      return { label: match.name, plan: sim.afterPlan };
    };

    const a = resolveSelection(planAId);
    const b = resolveSelection(planBId);

    return comparePlans({
      planA: a.plan,
      labelA: a.label,
      planB: b.plan,
      labelB: b.label,
      baseYear: 2026,
    });
  }, [
    basePlan,
    mode,
    homeBudgetInr,
    monthlyRentInr,
    planAId,
    planBId,
    savedScenarios,
    t,
  ]);

  const netWorthChartData = React.useMemo(() => {
    if (!comparison) return [];
    return [
      {
        horizon: t("horizonYear", { years: 5 }),
        planABase: comparison.planA.netWorthAtHorizons.y5.netWorthInr.base,
        planBBase: comparison.planB.netWorthAtHorizons.y5.netWorthInr.base,
      },
      {
        horizon: t("horizonYear", { years: 10 }),
        planABase: comparison.planA.netWorthAtHorizons.y10.netWorthInr.base,
        planBBase: comparison.planB.netWorthAtHorizons.y10.netWorthInr.base,
      },
      {
        horizon: t("horizonYear", { years: 20 }),
        planABase: comparison.planA.netWorthAtHorizons.y20.netWorthInr.base,
        planBBase: comparison.planB.netWorthAtHorizons.y20.netWorthInr.base,
      },
    ];
  }, [comparison, t]);

  const renderPlanColumn = (col: PlanComparisonColumn) => (
    <Card className="p-5 space-y-5">
      <div className="flex items-center justify-between gap-2 border-b border-zinc-200 pb-3">
        <h3 className="text-base font-semibold text-zinc-950">{col.label}</h3>
        <Badge>
          {t("healthScore")}: {col.plan.healthScore.totalScore}/100
        </Badge>
      </div>

      {/* Monthly Cash Flow */}
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
          {t("cashFlowTitle")}
        </p>
        <div className="grid grid-cols-2 gap-2 rounded-xl bg-zinc-50 p-3 text-xs">
          <div>
            <span className="text-zinc-500 block">{t("income")}</span>
            <span className="font-mono font-semibold text-zinc-900">
              {formatINR(col.cashFlow.monthlyIncomeInr, { locale })}
            </span>
          </div>
          <div>
            <span className="text-zinc-500 block">{t("expenses")}</span>
            <span className="font-mono font-semibold text-zinc-900">
              {formatINR(col.cashFlow.monthlyExpensesInr, { locale })}
            </span>
          </div>
          <div>
            <span className="text-zinc-500 block">{t("emis")}</span>
            <span className="font-mono font-semibold text-zinc-900">
              {formatINR(col.cashFlow.monthlyEmiInr, { locale })}
            </span>
          </div>
          <div>
            <span className="text-zinc-500 block">{t("surplus")}</span>
            <span className="font-mono font-bold text-emerald-800">
              {formatINR(col.cashFlow.monthlySurplusInr, { locale })} (
              {col.cashFlow.savingsRatePct}%)
            </span>
          </div>
        </div>
      </div>

      {/* Goal Completion Dates */}
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
          {t("goalCompletionsTitle")}
        </p>
        <div className="space-y-2">
          {col.goalCompletions.map((gc) => (
            <div
              key={gc.goalId}
              className="rounded-xl border border-zinc-200 p-3 text-xs space-y-1"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-zinc-900">{gc.title}</span>
                <span className="font-mono text-emerald-800 font-medium">
                  {t("completionEst", {
                    year: gc.completionYearCalendar,
                    months: gc.estimatedMonthsToReach.base,
                  })}
                </span>
              </div>
              <p className="font-mono text-zinc-600">
                SIP Low/Base/High:{" "}
                {formatINR(gc.requiredMonthlySipInr.low, { locale })} /{" "}
                {formatINR(gc.requiredMonthlySipInr.base, { locale })} /{" "}
                {formatINR(gc.requiredMonthlySipInr.high, { locale })}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Net Worth at 5 / 10 / 20 Years */}
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
          {t("netWorthTitle")}
        </p>
        <div className="space-y-2">
          {[
            col.netWorthAtHorizons.y5,
            col.netWorthAtHorizons.y10,
            col.netWorthAtHorizons.y20,
          ].map((nw) => (
            <div
              key={nw.years}
              className="rounded-xl bg-zinc-50 p-3 text-xs space-y-1"
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold text-zinc-800">
                  {t("horizonYear", { years: nw.years })}
                </span>
                {nw.remainingDebtInr > 0 ? (
                  <span className="font-mono text-amber-800">
                    {t("remainingDebt", {
                      amount: formatINRCompact(nw.remainingDebtInr, { locale }),
                    })}
                  </span>
                ) : null}
              </div>
              <p className="font-mono text-zinc-900">
                {formatINRCompact(nw.netWorthInr.low, { locale })} /{" "}
                <span className="font-bold text-emerald-800">
                  {formatINRCompact(nw.netWorthInr.base, { locale })}
                </span>{" "}
                / {formatINRCompact(nw.netWorthInr.high, { locale })}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Plan Assumptions */}
      <div className="space-y-1.5 border-t border-zinc-200 pt-3 text-xs text-zinc-600">
        <p className="font-semibold text-zinc-800">{t("assumptionsTitle")}</p>
        <p>
          {t("inflationAssump", {
            gen: col.assumptions.generalInflationPct,
            edu: col.assumptions.educationInflationPct,
          })}
        </p>
        <p>
          {t("returnsAssump", {
            s: `${col.assumptions.returnBandsByBucket.SHORT_TERM.low}/${col.assumptions.returnBandsByBucket.SHORT_TERM.base}/${col.assumptions.returnBandsByBucket.SHORT_TERM.high}`,
            m: `${col.assumptions.returnBandsByBucket.MEDIUM_TERM.low}/${col.assumptions.returnBandsByBucket.MEDIUM_TERM.base}/${col.assumptions.returnBandsByBucket.MEDIUM_TERM.high}`,
            l: `${col.assumptions.returnBandsByBucket.LONG_TERM.low}/${col.assumptions.returnBandsByBucket.LONG_TERM.base}/${col.assumptions.returnBandsByBucket.LONG_TERM.high}`,
          })}
        </p>
        {col.extraNotes.map((note) => (
          <p key={note} className="text-emerald-800">
            • {note}
          </p>
        ))}
      </div>
    </Card>
  );

  return (
    <div className="min-h-screen flex flex-col bg-zinc-50">
      <header className="sticky top-0 z-20 border-b border-zinc-200/80 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-4">
            <Link href="/" className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-700 text-white font-semibold">
                FB
              </div>
              <span className="text-sm font-semibold text-zinc-900">
                {tBrand("name")}
              </span>
            </Link>
            <nav className="hidden sm:flex items-center gap-2 text-xs font-medium">
              <Link
                href="/dashboard"
                className="rounded-lg px-3 py-1.5 text-zinc-600 hover:bg-zinc-100"
              >
                {tNav("overview")}
              </Link>
              <Link
                href="/what-if"
                className="rounded-lg px-3 py-1.5 text-zinc-600 hover:bg-zinc-100"
              >
                {tNav("whatIf")}
              </Link>
              <Link
                href="/compare"
                className="rounded-lg bg-emerald-50 px-3 py-1.5 text-emerald-800"
              >
                {tNav("compare")}
              </Link>
              <Link
                href="/chat"
                className="rounded-lg px-3 py-1.5 text-zinc-600 hover:bg-zinc-100"
              >
                {tNav("chat")}
              </Link>
              <Link
                href="/onboarding"
                className="rounded-lg px-3 py-1.5 text-zinc-600 hover:bg-zinc-100"
              >
                {tNav("goals")}
              </Link>
            </nav>
          </div>
          <LanguageSwitcher />
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8 space-y-6">
        {loading ? (
          <Card className="p-8 text-center text-sm text-zinc-500">
            Loading...
          </Card>
        ) : !basePlan || !comparison ? (
          <Card className="mx-auto max-w-xl p-8 text-center space-y-4">
            <h1 className="text-xl font-semibold text-zinc-950">
              {tDash("emptyTitle")}
            </h1>
            <p className="text-sm text-zinc-600">{tDash("emptyBody")}</p>
            <Link
              href="/onboarding"
              className="inline-flex h-11 items-center justify-center rounded-xl bg-emerald-700 px-6 text-sm font-medium text-white hover:bg-emerald-800"
            >
              {tDash("startOnboarding")}
            </Link>
          </Card>
        ) : (
          <>
            <div>
              <Badge className="mb-2">
                <ShieldCheck className="h-3.5 w-3.5" />
                {tCommon("phase1Badge")}
              </Badge>
              <h1 className="text-2xl font-semibold text-zinc-950 sm:text-3xl">
                {t("title")}
              </h1>
              <p className="mt-1 text-sm text-zinc-600">{t("subtitle")}</p>
            </div>

            {/* Interactive Goal Timeline */}
            <GoalTimeline basePlan={basePlan} />

            {/* Comparison Mode Controls */}
            <Card className="p-5 space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <Scale className="h-4 w-4 text-emerald-700" />
                <Button
                  type="button"
                  variant={mode === "RENT_VS_BUY" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setMode("RENT_VS_BUY")}
                >
                  {t("modeRentVsBuy")}
                </Button>
                <Button
                  type="button"
                  variant={mode === "SCENARIOS" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setMode("SCENARIOS")}
                >
                  {t("modeScenarios")}
                </Button>
              </div>

              {mode === "RENT_VS_BUY" ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="compare-home-budget">
                      {t("homeBudgetLabel")}
                    </Label>
                    <Input
                      id="compare-home-budget"
                      type="number"
                      min={500_000}
                      step={100_000}
                      className="mt-1.5"
                      value={homeBudgetInr}
                      onChange={(e) =>
                        setHomeBudgetInr(
                          Math.max(500_000, Number(e.target.value) || 500_000)
                        )
                      }
                    />
                  </div>
                  <div>
                    <Label htmlFor="compare-monthly-rent">
                      {t("monthlyRentLabel")}
                    </Label>
                    <Input
                      id="compare-monthly-rent"
                      type="number"
                      min={0}
                      step={1_000}
                      className="mt-1.5"
                      value={monthlyRentInr}
                      onChange={(e) =>
                        setMonthlyRentInr(
                          Math.max(0, Number(e.target.value) || 0)
                        )
                      }
                    />
                  </div>
                </div>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="select-plan-a">{t("planALabel")}</Label>
                    <select
                      id="select-plan-a"
                      value={planAId}
                      onChange={(e) => setPlanAId(e.target.value)}
                      className="mt-1.5 flex h-11 w-full rounded-xl border border-zinc-300 bg-white px-3 text-sm"
                    >
                      <option value="baseline">{t("baselineOption")}</option>
                      {savedScenarios.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <Label htmlFor="select-plan-b">{t("planBLabel")}</Label>
                    <select
                      id="select-plan-b"
                      value={planBId}
                      onChange={(e) => setPlanBId(e.target.value)}
                      className="mt-1.5 flex h-11 w-full rounded-xl border border-zinc-300 bg-white px-3 text-sm"
                    >
                      <option value="baseline">{t("baselineOption")}</option>
                      {savedScenarios.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </Card>

            {/* Side-by-Side Plan A vs Plan B */}
            <div className="grid gap-4 lg:grid-cols-2">
              {renderPlanColumn(comparison.planA)}
              {renderPlanColumn(comparison.planB)}
            </div>

            {/* Net Worth Comparison Chart (5 / 10 / 20y Base) */}
            <Card className="p-5 sm:p-6 space-y-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <CardTitle className="text-base">
                  {t("netWorthTitle")}
                </CardTitle>
                <span className="text-xs font-mono text-zinc-600">
                  {t("deltaLabel")} 20y:{" "}
                  {comparison.deltasBMinusA.netWorth20YrDeltaInr.base >= 0
                    ? "+"
                    : ""}
                  {formatINRCompact(
                    comparison.deltasBMinusA.netWorth20YrDeltaInr.base,
                    { locale }
                  )}
                </span>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={netWorthChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" />
                    <XAxis dataKey="horizon" tick={{ fontSize: 12 }} />
                    <YAxis
                      tick={{ fontSize: 11 }}
                      tickFormatter={(v) =>
                        formatINRCompact(Number(v), { locale })
                      }
                      width={72}
                    />
                    <Tooltip
                      formatter={(value) =>
                        formatINRCompact(Number(value ?? 0), { locale })
                      }
                    />
                    <Legend />
                    <Bar
                      dataKey="planABase"
                      name={comparison.planA.label}
                      fill="#047857"
                      radius={[6, 6, 0, 0]}
                    />
                    <Bar
                      dataKey="planBBase"
                      name={comparison.planB.label}
                      fill="#0284c7"
                      radius={[6, 6, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs font-semibold text-amber-950">
              <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700" />
              <span>{tDash("projectionsDisclaimer")}</span>
            </div>
          </>
        )}
      </main>

      <footer className="border-t border-zinc-200/80 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-4 text-xs leading-relaxed text-zinc-600 sm:px-6">
          {tCommon("phase1Notice")}
        </div>
      </footer>
    </div>
  );
}
