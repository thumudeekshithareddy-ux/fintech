"use client";

import * as React from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  CalendarCheck,
  CheckCircle2,
  Info,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { Link } from "@/i18n/navigation";
import {
  ActionApprovalCard,
  type ActionProposalCardData,
} from "@/components/actions/action-approval-card";
import { HealthScoreCard } from "@/components/dashboard/health-score-card";
import { ProjectionChart } from "@/components/dashboard/projection-chart";
import { TaxNudgesCard } from "@/components/dashboard/tax-nudges-card";
import { HabitsAndMilestonesCard } from "@/components/gamification/habits-and-milestones";
import { LanguageSwitcher } from "@/components/language-switcher";

const PREFS_STORAGE_KEY = "futurebuddy:prefs:v1";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import {
  calculateHealthScore,
  generatePlan,
  type GeneratedPlan,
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

const DRAFT_STORAGE_KEY = "futurebuddy:onboarding:v1";
const SNAPSHOT_STORAGE_KEY = "futurebuddy:health-snapshots:v1";

interface SnapshotHistoryItem {
  monthKey: string;
  totalScore: number;
  actualMonthlySavingInr?: number;
}

export function DashboardView() {
  const t = useTranslations("dashboard");
  const tCommon = useTranslations("common");
  const tBrand = useTranslations("brand");
  const tNav = useTranslations("nav");
  const locale = useLocale() as SupportedLocale;

  const [loading, setLoading] = React.useState(true);
  const [isAuthenticated, setIsAuthenticated] = React.useState(false);
  const [draft, setDraft] = React.useState<OnboardingDraftState | null>(null);
  const [plan, setPlan] = React.useState<GeneratedPlan | null>(null);
  const [actualSavingInr, setActualSavingInr] = React.useState<number>(0);
  const [snapshots, setSnapshots] = React.useState<SnapshotHistoryItem[]>([]);
  const [snapshotSavedMsg, setSnapshotSavedMsg] = React.useState(false);
  const [gamificationEnabled, setGamificationEnabled] = React.useState(true);
  const [savingTargetProposal, setSavingTargetProposal] =
    React.useState<ActionProposalCardData | null>(null);
  const [proposingTarget, setProposingTarget] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    async function loadPreferences() {
      let localEnabled: boolean | null = null;
      try {
        const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as { gamificationEnabled?: boolean };
          if (typeof parsed.gamificationEnabled === "boolean") {
            localEnabled = parsed.gamificationEnabled;
          }
        }
      } catch {
        // Ignore storage read errors
      }

      try {
        const res = await fetch("/api/preferences");
        if (res.ok) {
          const data = (await res.json()) as {
            authenticated?: boolean;
            gamificationEnabled?: boolean;
          };
          if (!cancelled && typeof data.gamificationEnabled === "boolean") {
            if (data.authenticated || localEnabled === null) {
              setGamificationEnabled(data.gamificationEnabled);
              return;
            }
          }
        }
      } catch {
        // Fallback to localStorage
      }

      if (!cancelled && localEnabled !== null) {
        setGamificationEnabled(localEnabled);
      }
    }
    void loadPreferences();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleToggleGamification = async (enabled: boolean) => {
    setGamificationEnabled(enabled);
    try {
      window.localStorage.setItem(
        PREFS_STORAGE_KEY,
        JSON.stringify({ gamificationEnabled: enabled })
      );
    } catch {
      // Ignore storage write errors
    }
    try {
      await fetch("/api/preferences", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gamificationEnabled: enabled }),
      });
    } catch {
      // Ignore offline/unauthenticated error
    }
  };

  const onTimeSavingStreakCount = React.useMemo(() => {
    const required = plan?.totalRequiredBaseSipInr ?? 0;
    if (snapshots.length === 0) {
      return required > 0 && actualSavingInr >= required ? 1 : 0;
    }
    let streak = 0;
    for (let i = snapshots.length - 1; i >= 0; i -= 1) {
      const snap = snapshots[i];
      if (!snap) break;
      const saved = snap.actualMonthlySavingInr ?? 0;
      if (required === 0 || saved >= required) {
        streak += 1;
      } else {
        break;
      }
    }
    return streak;
  }, [snapshots, plan, actualSavingInr]);

  const checkInStreakCount = snapshots.length;

  React.useEffect(() => {
    let cancelled = false;

    async function load() {
      // 1. Try authenticated PostgreSQL dashboard API first
      try {
        const res = await fetch("/api/dashboard");
        if (res.ok) {
          const data = (await res.json()) as {
            hasPlan?: boolean;
            draft?: OnboardingDraftState | null;
            plan?: GeneratedPlan | null;
            snapshots?: SnapshotHistoryItem[];
          };
          if (!cancelled) {
            setIsAuthenticated(true);
            if (data.hasPlan && data.draft && data.plan) {
              setDraft(data.draft);
              setPlan(data.plan);
              setActualSavingInr(
                Math.max(0, data.plan.cashFlow.monthlySurplusInr)
              );
              setSnapshots(data.snapshots ?? []);
              setLoading(false);
              return;
            }
          }
        }
      } catch {
        // Fall back to local consented draft
      }

      // 2. Fallback: load consented onboarding draft from localStorage
      try {
        const rawDraft = window.localStorage.getItem(DRAFT_STORAGE_KEY);
        if (rawDraft) {
          const parsed = JSON.parse(rawDraft) as OnboardingDraftState;
          if (!cancelled && parsed && parsed.consentAccepted) {
            const generated = generatePlan(mapOnboardingToPlannerInput(parsed));
            setDraft(parsed);
            setPlan(generated);
            setActualSavingInr(
              Math.max(0, generated.cashFlow.monthlySurplusInr)
            );

            const rawSnaps = window.localStorage.getItem(SNAPSHOT_STORAGE_KEY);
            if (rawSnaps) {
              const parsedSnaps = JSON.parse(rawSnaps) as SnapshotHistoryItem[];
              if (Array.isArray(parsedSnaps)) {
                setSnapshots(parsedSnaps);
                const currentMonth = new Date().toISOString().slice(0, 7);
                const currentSnap = parsedSnaps.find(
                  (s) => s.monthKey === currentMonth
                );
                if (currentSnap?.actualMonthlySavingInr !== undefined) {
                  setActualSavingInr(currentSnap.actualMonthlySavingInr);
                }
              }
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

  const liveHealthScore = React.useMemo(() => {
    if (!plan) return null;
    return calculateHealthScore({
      cashFlow: plan.cashFlow,
      insuranceGaps: plan.insuranceGaps,
      debts: plan.inputSnapshot.debts,
      highInterestDebtThresholdPct:
        plan.assumptions.highInterestDebtThresholdPct,
      goals: plan.goals,
      prioritizedActions: plan.prioritizedActions,
      actualMonthlySavingInr: actualSavingInr,
    });
  }, [plan, actualSavingInr]);

  const handleSaveMonthlySnapshot = async () => {
    if (!plan || !draft || !liveHealthScore) return;
    const monthKey = new Date().toISOString().slice(0, 7);
    setSnapshotSavedMsg(false);

    if (isAuthenticated) {
      try {
        const res = await fetch("/api/health-score/snapshot", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            actualMonthlySavingInr: actualSavingInr,
            monthKey,
            onboardingDraft: draft,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            history?: SnapshotHistoryItem[];
          };
          if (data.history) {
            setSnapshots(data.history);
          }
          setSnapshotSavedMsg(true);
          return;
        }
      } catch {
        // Fall through to local snapshot
      }
    }

    const updated = [
      ...snapshots.filter((s) => s.monthKey !== monthKey),
      {
        monthKey,
        totalScore: liveHealthScore.totalScore,
        actualMonthlySavingInr: actualSavingInr,
      },
    ].sort((a, b) => a.monthKey.localeCompare(b.monthKey));

    setSnapshots(updated);
    try {
      window.localStorage.setItem(
        SNAPSHOT_STORAGE_KEY,
        JSON.stringify(updated)
      );
    } catch {
      // Ignore quota errors
    }
    setSnapshotSavedMsg(true);
  };

  const requiredBase = plan?.totalRequiredBaseSipInr ?? 0;
  const savingVariance = actualSavingInr - requiredBase;
  const actualShareRatio =
    requiredBase > 0 ? actualSavingInr / requiredBase : 1;

  const actionsById = new Map(
    (plan?.prioritizedActions ?? []).map((a) => [a.id, a])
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
                className="rounded-lg bg-emerald-50 px-3 py-1.5 text-emerald-800"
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
                className="rounded-lg px-3 py-1.5 text-zinc-600 hover:bg-zinc-100"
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
              <Link
                href="/invest-preview"
                className="rounded-lg px-3 py-1.5 text-zinc-600 hover:bg-zinc-100"
              >
                Partner Preview
              </Link>
              <Link
                href="/settings"
                className="rounded-lg px-3 py-1.5 text-zinc-600 hover:bg-zinc-100"
              >
                Settings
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
        ) : !plan || !liveHealthScore ? (
          <Card className="mx-auto max-w-xl p-8 text-center space-y-4">
            <h1 className="text-xl font-semibold text-zinc-950">
              {t("emptyTitle")}
            </h1>
            <p className="text-sm text-zinc-600">{t("emptyBody")}</p>
            <Link
              href="/onboarding"
              className="inline-flex h-11 items-center justify-center rounded-xl bg-emerald-700 px-6 text-sm font-medium text-white hover:bg-emerald-800"
            >
              {t("startOnboarding")}
            </Link>
          </Card>
        ) : (
          <>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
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
              <Link
                href="/onboarding"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 text-sm font-medium text-zinc-900 hover:bg-zinc-50"
              >
                <SlidersHorizontal className="h-4 w-4" />
                {t("editPlan")}
              </Link>
            </div>

            {/* Animated Plan Health Score + Top 3 "+X points" Action Cards */}
            <HealthScoreCard healthScore={liveHealthScore} />

            {/* Required vs Actual Monthly Saving */}
            <Card className="p-5 sm:p-6 space-y-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <CardTitle className="text-lg">
                  {t("savingComparisonTitle")}
                </CardTitle>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                    savingVariance >= 0
                      ? "bg-emerald-50 text-emerald-800"
                      : "bg-amber-50 text-amber-800"
                  }`}
                >
                  {savingVariance >= 0
                    ? t("varianceAhead", {
                        amount: formatINR(savingVariance, { locale }),
                      })
                    : t("varianceGap", {
                        amount: formatINR(Math.abs(savingVariance), { locale }),
                      })}
                </span>
              </div>

              <div className="grid gap-4 sm:grid-cols-3 sm:items-end">
                <div className="rounded-xl bg-zinc-50 p-3.5">
                  <p className="text-xs text-zinc-500">
                    {t("requiredSavingLabel")}
                  </p>
                  <p className="mt-1 font-mono text-xl font-bold text-zinc-900">
                    {formatINR(requiredBase, { locale })}
                  </p>
                </div>

                <div>
                  <Label htmlFor="actual-monthly-saving">
                    {t("actualSavingLabel")}
                  </Label>
                  <Input
                    id="actual-monthly-saving"
                    type="number"
                    min={0}
                    className="mt-1.5"
                    value={actualSavingInr}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setSnapshotSavedMsg(false);
                      setActualSavingInr(
                        Number.isFinite(val) && val >= 0 ? val : 0
                      );
                    }}
                  />
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button type="button" onClick={handleSaveMonthlySnapshot}>
                    <CalendarCheck className="h-4 w-4" />
                    {t("saveMonthlySnapshot")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={proposingTarget}
                    onClick={async () => {
                      if (!draft) return;
                      setProposingTarget(true);
                      try {
                        const res = await fetch("/api/actions/propose", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            locale:
                              locale === "hi" || locale === "te"
                                ? locale
                                : "en",
                            onboardingDraft: draft,
                            proposal: {
                              actionType: "CHANGE_SAVING_TARGET",
                              newMonthlySavingTargetInr: actualSavingInr,
                              currentMonthlySavingTargetInr: requiredBase,
                            },
                          }),
                        });
                        if (res.ok) {
                          const data =
                            (await res.json()) as ActionProposalCardData & {
                              ok?: boolean;
                            };
                          if (data.ok) {
                            setSavingTargetProposal(data);
                          }
                        }
                      } finally {
                        setProposingTarget(false);
                      }
                    }}
                  >
                    Approve target change
                  </Button>
                </div>
              </div>

              {savingTargetProposal ? (
                <ActionApprovalCard
                  proposal={savingTargetProposal}
                  onboardingDraft={draft}
                  onApproved={(res) => {
                    if (typeof res.newMonthlySavingTargetInr === "number") {
                      setActualSavingInr(res.newMonthlySavingTargetInr);
                    }
                    setSnapshotSavedMsg(true);
                  }}
                />
              ) : null}

              {snapshotSavedMsg ? (
                <p className="text-xs font-medium text-emerald-700">
                  {t("snapshotSaved")}
                </p>
              ) : null}
            </Card>

            {/* Goal Cards with Progress + Required vs Actual Monthly Saving */}
            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-zinc-900">
                {t("goalCardsTitle")}
              </h2>
              <div className="grid gap-4 md:grid-cols-2">
                {plan.goals.map((goal) => {
                  const action = actionsById.get(goal.id);
                  const reqMonthly =
                    action?.requiredMonthlyInr ??
                    goal.requiredMonthlySipInr.base;
                  const estimatedActualForGoal = Math.round(
                    reqMonthly * Math.max(0, actualShareRatio)
                  );
                  const progressPct =
                    goal.inflationAdjustedTargetInr > 0
                      ? Math.min(
                          100,
                          Math.round(
                            (goal.existingAllocatedInr /
                              goal.inflationAdjustedTargetInr) *
                              100
                          )
                        )
                      : 100;

                  return (
                    <Card key={goal.id} className="p-5 space-y-4">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="font-semibold text-zinc-950">
                            {goal.title}
                          </h3>
                          <p className="text-xs text-zinc-500">
                            {goal.yearsToGoal} yrs · {t("targetAdjusted")}:{" "}
                            {formatINRCompact(goal.inflationAdjustedTargetInr, {
                              locale,
                            })}
                          </p>
                        </div>
                        <Badge>
                          <CheckCircle2 className="h-3 w-3" />
                          {progressPct}%
                        </Badge>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex justify-between text-xs text-zinc-600">
                          <span>{t("fundedLabel")}</span>
                          <span className="font-mono font-medium">
                            {formatINRCompact(goal.existingAllocatedInr, {
                              locale,
                            })}{" "}
                            /{" "}
                            {formatINRCompact(goal.inflationAdjustedTargetInr, {
                              locale,
                            })}
                          </span>
                        </div>
                        <Progress value={progressPct} max={100} />
                      </div>

                      <div className="grid grid-cols-2 gap-3 rounded-xl bg-zinc-50 p-3 text-xs">
                        <div>
                          <p className="text-zinc-500">
                            {t("requiredPerMonth")}
                          </p>
                          <p className="mt-0.5 font-mono text-sm font-semibold text-zinc-900">
                            {formatINR(reqMonthly, { locale })}
                          </p>
                        </div>
                        <div>
                          <p className="text-zinc-500">{t("actualPerMonth")}</p>
                          <p
                            className={`mt-0.5 font-mono text-sm font-semibold ${
                              estimatedActualForGoal >= reqMonthly
                                ? "text-emerald-700"
                                : "text-amber-700"
                            }`}
                          >
                            {formatINR(estimatedActualForGoal, { locale })}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2 text-center font-mono text-xs">
                        <div className="rounded-lg bg-zinc-50 p-2">
                          <span className="text-zinc-500 block">
                            Low ({goal.returnBandUsedPct.low}%)
                          </span>
                          <span className="font-semibold text-zinc-900">
                            {formatINR(goal.requiredMonthlySipInr.low, {
                              locale,
                            })}
                          </span>
                        </div>
                        <div className="rounded-lg bg-emerald-50 p-2">
                          <span className="text-emerald-700 block font-medium">
                            Base ({goal.returnBandUsedPct.base}%)
                          </span>
                          <span className="font-semibold text-emerald-900">
                            {formatINR(goal.requiredMonthlySipInr.base, {
                              locale,
                            })}
                          </span>
                        </div>
                        <div className="rounded-lg bg-zinc-50 p-2">
                          <span className="text-zinc-500 block">
                            High ({goal.returnBandUsedPct.high}%)
                          </span>
                          <span className="font-semibold text-zinc-900">
                            {formatINR(goal.requiredMonthlySipInr.high, {
                              locale,
                            })}
                          </span>
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            </section>

            {/* Low / Base / High Projection Chart */}
            <ProjectionChart plan={plan} />

            {/* Habit Streaks, Emergency Milestones & Tax-Saving Nudges */}
            <div className="grid gap-6 lg:grid-cols-2">
              <HabitsAndMilestonesCard
                plan={plan}
                checkInStreakCount={checkInStreakCount}
                onTimeSavingStreakCount={onTimeSavingStreakCount}
                actualMonthlySavingInr={actualSavingInr}
                gamificationEnabled={gamificationEnabled}
                onToggleGamification={(enabled) =>
                  void handleToggleGamification(enabled)
                }
              />
              <TaxNudgesCard plan={plan} />
            </div>

            {/* Monthly HealthScoreSnapshot History */}
            {snapshots.length > 0 ? (
              <Card className="p-5 space-y-3">
                <CardTitle>{t("historyTitle")}</CardTitle>
                <div className="flex flex-wrap gap-2">
                  {snapshots.map((snap) => (
                    <div
                      key={snap.monthKey}
                      className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs font-mono"
                    >
                      <span className="text-zinc-500">{snap.monthKey}:</span>{" "}
                      <span className="font-semibold text-emerald-800">
                        {snap.totalScore}/100
                      </span>
                    </div>
                  ))}
                </div>
              </Card>
            ) : null}

            {/* Assumptions Panel & Mandatory Non-Guarantee Disclaimer */}
            <Card className="border-zinc-300/80 bg-white p-5 sm:p-6 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
                <Info className="h-4 w-4 text-emerald-700" />
                <span>{t("assumptionsTitle")}</span>
              </div>
              <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-sm font-semibold text-amber-950">
                <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700" />
                <span>{t("projectionsDisclaimer")}</span>
              </div>
              <CardDescription className="text-xs leading-relaxed">
                {t("assumptionsDetails", {
                  gen: plan.assumptions.generalInflationPct,
                  edu: plan.assumptions.educationInflationPct,
                  months: plan.assumptions.emergencyFundMonths,
                  debt: plan.assumptions.highInterestDebtThresholdPct,
                  sLow: plan.assumptions.returnBandsByBucket.SHORT_TERM.low,
                  sBase: plan.assumptions.returnBandsByBucket.SHORT_TERM.base,
                  sHigh: plan.assumptions.returnBandsByBucket.SHORT_TERM.high,
                  mLow: plan.assumptions.returnBandsByBucket.MEDIUM_TERM.low,
                  mBase: plan.assumptions.returnBandsByBucket.MEDIUM_TERM.base,
                  mHigh: plan.assumptions.returnBandsByBucket.MEDIUM_TERM.high,
                  lLow: plan.assumptions.returnBandsByBucket.LONG_TERM.low,
                  lBase: plan.assumptions.returnBandsByBucket.LONG_TERM.base,
                  lHigh: plan.assumptions.returnBandsByBucket.LONG_TERM.high,
                  fy: plan.assumptions.taxReferenceLimits.financialYear,
                  sec80c: formatINRCompact(
                    plan.assumptions.taxReferenceLimits.section80CMaxInr,
                    { locale }
                  ),
                })}
              </CardDescription>
            </Card>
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
