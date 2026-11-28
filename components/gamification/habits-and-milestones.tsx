"use client";

import { useLocale, useTranslations } from "next-intl";
import {
  Award,
  CheckCircle2,
  Flame,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardTitle } from "@/components/ui/card";
import { evaluateHabitsAndMilestones, type GeneratedPlan } from "@/lib/finance";
import { formatINRCompact, type SupportedLocale } from "@/lib/format/inr";

export function HabitsAndMilestonesCard({
  plan,
  checkInStreakCount,
  onTimeSavingStreakCount,
  actualMonthlySavingInr,
  gamificationEnabled,
  onToggleGamification,
}: {
  plan: GeneratedPlan;
  checkInStreakCount: number;
  onTimeSavingStreakCount: number;
  actualMonthlySavingInr: number;
  gamificationEnabled: boolean;
  onToggleGamification: (enabled: boolean) => void;
}) {
  const t = useTranslations("gamification");
  const locale = useLocale() as SupportedLocale;

  const summary = evaluateHabitsAndMilestones({
    plan,
    checkInStreakCount,
    onTimeSavingStreakCount,
    actualMonthlySavingInr,
  });

  return (
    <Card className="p-5 sm:p-6 space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <Award className="h-5 w-5 text-emerald-700" />
          <div>
            <CardTitle className="text-lg">{t("title")}</CardTitle>
            <p className="text-xs text-zinc-500">{t("subtitle")}</p>
          </div>
        </div>

        <label className="inline-flex items-center gap-2.5 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs font-medium text-zinc-800 cursor-pointer">
          <input
            type="checkbox"
            checked={gamificationEnabled}
            onChange={(e) => onToggleGamification(e.target.checked)}
            className="h-4 w-4 rounded border-zinc-300 text-emerald-700"
          />
          <span>{t("toggleLabel")}</span>
        </label>
      </div>

      {!gamificationEnabled ? (
        <p className="rounded-xl bg-zinc-50 px-3.5 py-2.5 text-xs text-zinc-600">
          {t("disabledNote")}
        </p>
      ) : (
        <div className="space-y-4">
          {summary.celebrationKey ? (
            <div className="fb-celebrate flex items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-sm text-emerald-950">
              <Sparkles className="h-4 w-4 shrink-0 text-emerald-700" />
              <span className="font-medium">
                {t(`celebrations.${summary.celebrationKey}`)}
              </span>
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-zinc-200 p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-zinc-500">
                  {t("checkInStreakLabel")}
                </span>
                <Flame className="h-4 w-4 text-amber-600" />
              </div>
              <p className="text-2xl font-bold text-zinc-950">
                {summary.checkInStreakCount}{" "}
                <span className="text-xs font-normal text-zinc-500">
                  {t("monthsUnit")}
                </span>
              </p>
              <p className="text-xs text-zinc-500">
                {t("nextMilestone", { target: summary.nextCheckInMilestone })}
              </p>
            </div>

            <div className="rounded-2xl border border-zinc-200 p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-zinc-500">
                  {t("onTimeSavingLabel")}
                </span>
                <CheckCircle2
                  className={`h-4 w-4 ${
                    summary.isOnTimeSavingThisMonth
                      ? "text-emerald-700"
                      : "text-zinc-400"
                  }`}
                />
              </div>
              <p className="text-2xl font-bold text-zinc-950">
                {summary.onTimeSavingStreakCount}{" "}
                <span className="text-xs font-normal text-zinc-500">
                  {t("monthsUnit")}
                </span>
              </p>
              <p className="text-xs text-zinc-600">
                {summary.isOnTimeSavingThisMonth
                  ? t("onTimeMet")
                  : t("onTimePending")}
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs font-medium text-zinc-700">
              <span>{t("emergencyMilestonesLabel")}</span>
              <span className="font-mono text-emerald-800">
                {summary.emergencyProgressPct}%
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {summary.emergencyMilestones.map((m) => (
                <div
                  key={m.thresholdPct}
                  className={`rounded-xl border p-3 text-center transition-all ${
                    m.achieved
                      ? "border-emerald-300 bg-emerald-50 text-emerald-950 shadow-2xs"
                      : "border-zinc-200 bg-zinc-50 text-zinc-500"
                  }`}
                >
                  <div className="flex items-center justify-center gap-1">
                    <ShieldCheck
                      className={`h-3.5 w-3.5 ${
                        m.achieved ? "text-emerald-700" : "text-zinc-400"
                      }`}
                    />
                    <span className="font-mono text-sm font-bold">
                      {m.thresholdPct}%
                    </span>
                  </div>
                  <p className="mt-1 font-mono text-[11px]">
                    {formatINRCompact(m.targetAmountInr, { locale })}
                  </p>
                  {m.achieved ? (
                    <Badge className="mt-1.5 text-[10px] px-2 py-0.5">
                      {t("unlocked")}
                    </Badge>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}
