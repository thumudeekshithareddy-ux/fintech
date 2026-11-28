"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { ArrowUpRight, CheckCircle2, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardTitle } from "@/components/ui/card";
import type { HealthScoreBreakdown } from "@/lib/finance";

export function HealthScoreCard({
  healthScore,
}: {
  healthScore: HealthScoreBreakdown;
}) {
  const t = useTranslations("dashboard");
  const [displayScore, setDisplayScore] = React.useState(0);
  const [animateBars, setAnimateBars] = React.useState(false);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => setAnimateBars(true));

    let rafId = 0;
    const durationMs = 650;
    const start = performance.now();
    const target = healthScore.totalScore;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / durationMs);
      const eased = 1 - (1 - progress) ** 3;
      setDisplayScore(Math.round(target * eased));
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(rafId);
    };
  }, [healthScore.totalScore]);

  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const strokeOffset = circumference - (displayScore / 100) * circumference;

  const statusColor = (status: string) => {
    if (status === "STRONG") return "bg-emerald-600";
    if (status === "FAIR") return "bg-amber-500";
    return "bg-rose-500";
  };

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      {/* Left: Animated Gauge + 5 Component Breakdown */}
      <Card className="lg:col-span-7 space-y-5 p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-lg">{t("healthScoreTitle")}</CardTitle>
            <p className="mt-1 text-xs text-zinc-500">
              Emergency · Insurance · Debt · Savings · Goals (20 pts each)
            </p>
          </div>
          <div className="flex items-center gap-4">
            <div className="relative flex h-24 w-24 items-center justify-center">
              <svg className="h-24 w-24 -rotate-90" viewBox="0 0 100 100">
                <circle
                  cx="50"
                  cy="50"
                  r={radius}
                  fill="none"
                  stroke="#e4e4e7"
                  strokeWidth="10"
                />
                <circle
                  cx="50"
                  cy="50"
                  r={radius}
                  fill="none"
                  stroke="#047857"
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeOffset}
                  className="transition-all duration-700 ease-out"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-2xl font-bold text-zinc-950">
                  {displayScore}
                </span>
                <span className="text-[10px] text-zinc-500">/ 100</span>
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-3">
          {healthScore.components.map((comp) => {
            const pct = animateBars
              ? Math.round((comp.score / comp.maxScore) * 100)
              : 0;
            return (
              <div key={comp.id} className="space-y-1">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-zinc-800">
                    {comp.label}
                  </span>
                  <span className="font-mono text-xs font-semibold text-zinc-700">
                    {comp.score}/{comp.maxScore}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-200">
                  <div
                    className={`h-full rounded-full transition-all duration-700 ease-out ${statusColor(comp.status)}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <p className="text-xs text-zinc-500">{comp.summary}</p>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Right: Top 3 "Do this to gain +X points" Cards */}
      <Card className="lg:col-span-5 space-y-3.5 p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-emerald-700" />
          <CardTitle className="text-base">{t("topActionsTitle")}</CardTitle>
        </div>

        {healthScore.topActions.length === 0 ? (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-1.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900">
              <CheckCircle2 className="h-4 w-4" />
              <span>{t("allStrongTitle")}</span>
            </div>
            <p className="text-xs leading-relaxed text-emerald-800">
              {t("allStrongBody")}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {healthScore.topActions.map((action) => (
              <div
                key={action.id}
                className="rounded-2xl border border-zinc-200/90 bg-zinc-50/70 p-3.5 space-y-1.5 transition-colors hover:border-emerald-300 hover:bg-emerald-50/40"
              >
                <div className="flex items-center justify-between gap-2">
                  <Badge className="bg-emerald-700 text-white border-emerald-700">
                    <ArrowUpRight className="h-3 w-3" />
                    {t("gainPoints", { points: action.pointsGain })}
                  </Badge>
                  <span className="text-[11px] font-mono text-zinc-500">
                    {t("projectedScore", {
                      score: action.projectedScoreAfter,
                    })}
                  </span>
                </div>
                <p className="text-sm font-semibold text-zinc-900">
                  {action.title}
                </p>
                <p className="text-xs leading-relaxed text-zinc-600">
                  {action.description}
                </p>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
