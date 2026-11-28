"use client";

import * as React from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardTitle } from "@/components/ui/card";
import {
  buildGoalProjectionTimeline,
  buildPlanProjectionTimeline,
  type GeneratedPlan,
} from "@/lib/finance";
import {
  formatINR,
  formatINRCompact,
  type SupportedLocale,
} from "@/lib/format/inr";

export function ProjectionChart({ plan }: { plan: GeneratedPlan }) {
  const t = useTranslations("dashboard");
  const locale = useLocale() as SupportedLocale;
  const [selectedGoalId, setSelectedGoalId] = React.useState<string>("all");

  const chartSeries = React.useMemo(() => {
    if (selectedGoalId === "all") {
      return buildPlanProjectionTimeline(plan);
    }
    const goal = plan.goals.find((g) => g.id === selectedGoalId);
    return goal
      ? buildGoalProjectionTimeline(goal)
      : buildPlanProjectionTimeline(plan);
  }, [plan, selectedGoalId]);

  return (
    <Card className="space-y-4 p-5 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle className="text-lg">{t("chartTitle")}</CardTitle>
        <select
          aria-label={t("chartTitle")}
          value={selectedGoalId}
          onChange={(e) => setSelectedGoalId(e.target.value)}
          className="h-10 rounded-xl border border-zinc-300 bg-white px-3 text-sm text-zinc-800"
        >
          <option value="all">{t("chartAllGoals")}</option>
          {plan.goals.map((g) => (
            <option key={g.id} value={g.id}>
              {g.title}
            </option>
          ))}
        </select>
      </div>

      <div className="h-72 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={chartSeries}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" />
            <XAxis dataKey="label" tick={{ fontSize: 12 }} />
            <YAxis
              tick={{ fontSize: 11 }}
              tickFormatter={(v) => formatINRCompact(Number(v), { locale })}
              width={72}
            />
            <Tooltip
              formatter={(value) => formatINR(Number(value ?? 0), { locale })}
            />
            <Legend />
            <Area
              type="monotone"
              dataKey="highInr"
              name={t("highSeries")}
              stroke="#0ea5e9"
              fill="#e0f2fe"
              strokeWidth={2}
            />
            <Area
              type="monotone"
              dataKey="baseInr"
              name={t("baseSeries")}
              stroke="#047857"
              fill="#d1fae5"
              strokeWidth={2.5}
            />
            <Area
              type="monotone"
              dataKey="lowInr"
              name={t("lowSeries")}
              stroke="#d97706"
              fill="#fef3c7"
              strokeWidth={2}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}
