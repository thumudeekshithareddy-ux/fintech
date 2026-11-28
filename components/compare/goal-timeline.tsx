"use client";

import * as React from "react";
import { useLocale, useTranslations } from "next-intl";
import { GripHorizontal, RotateCcw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import {
  rescheduleGoalOnTimeline,
  type GeneratedPlan,
  type TimelineGoalMoveResult,
} from "@/lib/finance";
import {
  formatINR,
  formatINRCompact,
  type SupportedLocale,
} from "@/lib/format/inr";

const MAX_TIMELINE_YEARS = 30;
const MIN_TIMELINE_YEARS = 0.5;
const BASE_YEAR = 2026;

function snapHalfYear(years: number): number {
  const clamped = Math.max(
    MIN_TIMELINE_YEARS,
    Math.min(MAX_TIMELINE_YEARS, years)
  );
  return Math.round(clamped * 2) / 2;
}

export function GoalTimeline({ basePlan }: { basePlan: GeneratedPlan }) {
  const t = useTranslations("compare");
  const locale = useLocale() as SupportedLocale;

  const trackRef = React.useRef<HTMLDivElement | null>(null);
  const [draggingGoalId, setDraggingGoalId] = React.useState<string | null>(
    null
  );
  const [selectedGoalId, setSelectedGoalId] = React.useState<string>(
    basePlan.goals[0]?.id ?? ""
  );
  const [yearsOverrides, setYearsOverrides] = React.useState<
    Record<string, number>
  >({});

  const activeGoalId = selectedGoalId || basePlan.goals[0]?.id || "";

  const currentYearsForGoal = (goalId: string, defaultYears: number) =>
    yearsOverrides[goalId] ?? defaultYears;

  const timelineResult: TimelineGoalMoveResult | null = React.useMemo(() => {
    if (!activeGoalId || basePlan.goals.length === 0) return null;
    const goal = basePlan.goals.find((g) => g.id === activeGoalId);
    if (!goal) return null;
    const targetYears = yearsOverrides[activeGoalId] ?? goal.yearsToGoal;
    return rescheduleGoalOnTimeline({
      basePlan,
      goalId: activeGoalId,
      newYearsToGoal: targetYears,
    });
  }, [basePlan, activeGoalId, yearsOverrides]);

  const updateGoalYears = (goalId: string, nextYears: number) => {
    const snapped = snapHalfYear(nextYears);
    setSelectedGoalId(goalId);
    setYearsOverrides((prev) => ({
      ...prev,
      [goalId]: snapped,
    }));
  };

  const clientXToYears = (clientX: number): number => {
    const el = trackRef.current;
    if (!el) return 5;
    const rect = el.getBoundingClientRect();
    const ratio = (clientX - rect.left) / Math.max(1, rect.width);
    return snapHalfYear(ratio * MAX_TIMELINE_YEARS);
  };

  const handleMarkerKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    goalId: string,
    currentYears: number
  ) => {
    const step = e.shiftKey ? 2 : 0.5;
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      e.preventDefault();
      updateGoalYears(goalId, currentYears - step);
    } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      e.preventDefault();
      updateGoalYears(goalId, currentYears + step);
    } else if (e.key === "Home") {
      e.preventDefault();
      updateGoalYears(goalId, MIN_TIMELINE_YEARS);
    } else if (e.key === "End") {
      e.preventDefault();
      updateGoalYears(goalId, MAX_TIMELINE_YEARS);
    }
  };

  if (basePlan.goals.length === 0) {
    return null;
  }

  return (
    <Card className="p-5 sm:p-6 space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="text-lg">{t("timelineTitle")}</CardTitle>
          <p className="mt-1 text-xs text-zinc-600">{t("timelineSubtitle")}</p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setYearsOverrides({})}
        >
          <RotateCcw className="h-3.5 w-3.5" />
          {t("resetTimeline")}
        </Button>
      </div>

      {/* Desktop / Tablet Interactive Horizontal Life Timeline */}
      <div className="hidden sm:block space-y-3">
        <p className="text-[11px] text-zinc-500">{t("keyboardHint")}</p>

        <div
          ref={trackRef}
          className="relative rounded-2xl border border-zinc-200 bg-zinc-50/80 px-4 py-10 select-none touch-none"
          onPointerMove={(e) => {
            if (!draggingGoalId) return;
            updateGoalYears(draggingGoalId, clientXToYears(e.clientX));
          }}
          onPointerUp={() => setDraggingGoalId(null)}
          onPointerCancel={() => setDraggingGoalId(null)}
        >
          {/* Baseline Track & Year Ticks */}
          <div className="relative h-2 rounded-full bg-zinc-200">
            {[0, 5, 10, 15, 20, 25, 30].map((yr) => (
              <div
                key={yr}
                className="absolute top-3 -translate-x-1/2 text-[11px] font-mono text-zinc-500"
                style={{ left: `${(yr / MAX_TIMELINE_YEARS) * 100}%` }}
              >
                <div className="mx-auto mb-1 h-2 w-px bg-zinc-300" />
                {BASE_YEAR + yr}
              </div>
            ))}
          </div>

          {/* Draggable Goal Markers */}
          <div className="relative mt-2 h-24">
            {basePlan.goals.map((goal, idx) => {
              const years = currentYearsForGoal(goal.id, goal.yearsToGoal);
              const leftPct = Math.min(
                96,
                Math.max(4, (years / MAX_TIMELINE_YEARS) * 100)
              );
              const isSelected = goal.id === activeGoalId;
              const rowTop = (idx % 2) * 44;

              return (
                <button
                  key={goal.id}
                  type="button"
                  role="slider"
                  tabIndex={0}
                  aria-label={`${goal.title} timeline`}
                  aria-valuemin={MIN_TIMELINE_YEARS}
                  aria-valuemax={MAX_TIMELINE_YEARS}
                  aria-valuenow={years}
                  aria-valuetext={`${years} years (${Math.round(BASE_YEAR + years)})`}
                  onClick={() => setSelectedGoalId(goal.id)}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setSelectedGoalId(goal.id);
                    setDraggingGoalId(goal.id);
                  }}
                  onKeyDown={(e) => handleMarkerKeyDown(e, goal.id, years)}
                  style={{ left: `${leftPct}%`, top: `${rowTop}px` }}
                  className={`absolute -translate-x-1/2 inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold shadow-xs transition-colors cursor-grab active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${
                    isSelected
                      ? "z-10 border-emerald-700 bg-emerald-700 text-white"
                      : "border-zinc-300 bg-white text-zinc-800 hover:border-emerald-500"
                  }`}
                >
                  <GripHorizontal className="h-3.5 w-3.5 opacity-80" />
                  <span className="max-w-[110px] truncate">{goal.title}</span>
                  <span className="font-mono opacity-90">{years}y</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Mobile-Friendly Timeline Controls (also great for quick precision on any screen) */}
      <div className="space-y-3 sm:hidden">
        {basePlan.goals.map((goal) => {
          const years = currentYearsForGoal(goal.id, goal.yearsToGoal);
          const isSelected = goal.id === activeGoalId;
          return (
            <div
              key={goal.id}
              onClick={() => setSelectedGoalId(goal.id)}
              className={`rounded-2xl border p-4 space-y-3 ${
                isSelected
                  ? "border-emerald-600 bg-emerald-50/40"
                  : "border-zinc-200 bg-white"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-zinc-900">
                  {goal.title}
                </span>
                <Badge>
                  {years} yrs ({Math.round(BASE_YEAR + years)})
                </Badge>
              </div>
              <input
                type="range"
                aria-label={`${goal.title} timeline slider`}
                min={MIN_TIMELINE_YEARS}
                max={MAX_TIMELINE_YEARS}
                step={0.5}
                value={years}
                onChange={(e) =>
                  updateGoalYears(goal.id, Number(e.target.value))
                }
                className="w-full accent-emerald-700"
              />
              <div className="grid grid-cols-4 gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => updateGoalYears(goal.id, years - 1)}
                >
                  -1y
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => updateGoalYears(goal.id, years - 0.5)}
                >
                  -6m
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => updateGoalYears(goal.id, years + 0.5)}
                >
                  +6m
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => updateGoalYears(goal.id, years + 1)}
                >
                  +1y
                </Button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Live Recalculation & Cross-Goal Impact Panel */}
      {timelineResult ? (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-emerald-950">
                {t("activeGoalTitle", {
                  title: timelineResult.movedGoalAfter.title,
                })}
              </p>
              <span className="font-mono text-xs text-emerald-800">
                {t("newTimeline", {
                  years: timelineResult.newYearsToGoal,
                  year: Math.round(BASE_YEAR + timelineResult.newYearsToGoal),
                })}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 rounded-xl bg-white p-2.5 text-center font-mono text-xs">
              <div>
                <p className="text-zinc-500">Low</p>
                <p className="font-semibold text-zinc-900">
                  {formatINR(
                    timelineResult.movedGoalAfter.requiredMonthlySipInr.low,
                    { locale }
                  )}
                </p>
              </div>
              <div className="rounded-lg bg-emerald-50 py-0.5">
                <p className="text-emerald-700 font-medium">Base</p>
                <p className="font-semibold text-emerald-900">
                  {formatINR(
                    timelineResult.movedGoalAfter.requiredMonthlySipInr.base,
                    { locale }
                  )}
                </p>
              </div>
              <div>
                <p className="text-zinc-500">High</p>
                <p className="font-semibold text-zinc-900">
                  {formatINR(
                    timelineResult.movedGoalAfter.requiredMonthlySipInr.high,
                    { locale }
                  )}
                </p>
              </div>
            </div>

            <p className="text-xs text-zinc-600">
              Inflation-adjusted target:{" "}
              <span className="font-mono font-semibold text-zinc-900">
                {formatINRCompact(
                  timelineResult.movedGoalAfter.inflationAdjustedTargetInr,
                  { locale }
                )}
              </span>
            </p>
          </div>

          <div className="rounded-2xl border border-zinc-200 bg-zinc-50/80 p-4 space-y-2.5">
            <p className="text-sm font-semibold text-zinc-900">
              {t("otherGoalsImpact")}
            </p>
            {timelineResult.otherGoalImpacts.length === 0 ? (
              <p className="text-xs text-zinc-500">{t("noOtherGoals")}</p>
            ) : (
              <div className="space-y-2">
                {timelineResult.otherGoalImpacts.map((impact) => {
                  const delta = impact.movesByMonths.base;
                  return (
                    <div
                      key={impact.goalId}
                      className="rounded-xl border border-zinc-200 bg-white p-3 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-zinc-900">
                          {impact.title}
                        </span>
                        <span
                          className={`font-mono font-semibold ${
                            delta > 0
                              ? "text-amber-700"
                              : delta < 0
                                ? "text-emerald-700"
                                : "text-zinc-600"
                          }`}
                        >
                          {delta > 0
                            ? `+${delta} mo`
                            : delta < 0
                              ? `${delta} mo`
                              : t("onSchedule")}
                        </span>
                      </div>
                      <p className="font-mono text-zinc-600">
                        {t("allocationChange", {
                          before: formatINR(impact.beforeAllocatedMonthlyInr, {
                            locale,
                          }),
                          after: formatINR(impact.afterAllocatedMonthlyInr, {
                            locale,
                          }),
                        })}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </Card>
  );
}
