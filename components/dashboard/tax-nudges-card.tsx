"use client";

import * as React from "react";
import { useLocale, useTranslations } from "next-intl";
import { CalendarClock, ReceiptIndianRupee } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { evaluateTaxSavingNudges, type GeneratedPlan } from "@/lib/finance";
import { formatINR, type SupportedLocale } from "@/lib/format/inr";

export function TaxNudgesCard({ plan }: { plan: GeneratedPlan }) {
  const t = useTranslations("tax");
  const locale = useLocale() as SupportedLocale;

  const [taxRegime, setTaxRegime] = React.useState<"OLD" | "NEW">("OLD");
  const [claimed80CInr, setClaimed80CInr] = React.useState<number>(60_000);
  const [claimedNpsInr, setClaimedNpsInr] = React.useState<number>(0);
  const [claimed80DInr, setClaimed80DInr] = React.useState<number>(15_000);
  const [parentsAreSenior, setParentsAreSenior] = React.useState(false);

  const asOfDateIso = React.useMemo(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }, []);

  const taxResult = React.useMemo(
    () =>
      evaluateTaxSavingNudges({
        asOfDateIso,
        taxRegime,
        claimed80CInr,
        claimedNps80CCD1BInr: claimedNpsInr,
        claimed80DSelfInr: claimed80DInr,
        parentsAreSenior,
      }),
    [
      asOfDateIso,
      taxRegime,
      claimed80CInr,
      claimedNpsInr,
      claimed80DInr,
      parentsAreSenior,
    ]
  );

  // Also check plan's existing retirement savings note cleanly
  void plan;

  return (
    <Card className="p-5 sm:p-6 space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5">
          <ReceiptIndianRupee className="h-5 w-5 text-emerald-700" />
          <div>
            <CardTitle className="text-lg">{t("title")}</CardTitle>
            <p className="text-xs text-zinc-500">{t("subtitle")}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge>{taxResult.financialYear}</Badge>
          {taxResult.isYearEndReminderWindow ? (
            <Badge className="border-amber-300 bg-amber-50 text-amber-900">
              <CalendarClock className="h-3.5 w-3.5" />
              {t("daysLeft", { days: taxResult.daysUntilYearEnd })}
            </Badge>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant={taxRegime === "OLD" ? "default" : "outline"}
          onClick={() => setTaxRegime("OLD")}
        >
          {t("oldRegime")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant={taxRegime === "NEW" ? "default" : "outline"}
          onClick={() => setTaxRegime("NEW")}
        >
          {t("newRegime")}
        </Button>
        <label className="ml-auto inline-flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
          <input
            type="checkbox"
            checked={parentsAreSenior}
            onChange={(e) => setParentsAreSenior(e.target.checked)}
            className="h-4 w-4 rounded border-zinc-300 text-emerald-700"
          />
          <span>{t("seniorParents")}</span>
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <Label htmlFor="tax-80c">{t("claimed80C")}</Label>
          <Input
            id="tax-80c"
            type="number"
            min={0}
            className="mt-1"
            value={claimed80CInr}
            onChange={(e) =>
              setClaimed80CInr(Math.max(0, Number(e.target.value) || 0))
            }
          />
        </div>
        <div>
          <Label htmlFor="tax-nps">{t("claimedNps")}</Label>
          <Input
            id="tax-nps"
            type="number"
            min={0}
            className="mt-1"
            value={claimedNpsInr}
            onChange={(e) =>
              setClaimedNpsInr(Math.max(0, Number(e.target.value) || 0))
            }
          />
        </div>
        <div>
          <Label htmlFor="tax-80d">{t("claimed80D")}</Label>
          <Input
            id="tax-80d"
            type="number"
            min={0}
            className="mt-1"
            value={claimed80DInr}
            onChange={(e) =>
              setClaimed80DInr(Math.max(0, Number(e.target.value) || 0))
            }
          />
        </div>
      </div>

      <div className="space-y-3">
        {taxResult.sections.map((sec) => (
          <div key={sec.section} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-zinc-800">{sec.section}</span>
              <span className="font-mono text-zinc-600">
                {formatINR(sec.utilizedInr, { locale })} /{" "}
                {formatINR(sec.limitInr, { locale })}
                {sec.applicableInSelectedRegime
                  ? ` (${t("remaining")}: ${formatINR(sec.remainingInr, { locale })})`
                  : ""}
              </span>
            </div>
            <Progress value={sec.utilizedInr} max={Math.max(1, sec.limitInr)} />
          </div>
        ))}
      </div>

      <div className="space-y-2">
        {taxResult.nudges.map((n) => (
          <div
            key={n.id}
            className={`rounded-xl border p-3 text-xs ${
              n.urgency === "HIGH"
                ? "border-amber-300 bg-amber-50 text-amber-950"
                : "border-zinc-200 bg-zinc-50 text-zinc-800"
            }`}
          >
            <p className="font-semibold">{n.title}</p>
            <p className="mt-0.5 leading-relaxed opacity-90">{n.message}</p>
          </div>
        ))}
      </div>
    </Card>
  );
}
