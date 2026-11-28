"use client";

import * as React from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  BookmarkPlus,
  FolderOpen,
  Plus,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { Link } from "@/i18n/navigation";
import {
  ActionApprovalCard,
  type ActionProposalCardData,
} from "@/components/actions/action-approval-card";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import {
  PRESET_EVENT_DEFAULTS,
  generatePlan,
  simulateExploration,
  type GeneratedPlan,
  type LifeEventSpec,
  type PresetLifeEventType,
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

const PRESET_ORDER: PresetLifeEventType[] = [
  "RAISE",
  "JOB_LOSS",
  "NEW_BABY",
  "BUYING_HOME",
  "MARRIAGE",
  "MEDICAL_EMERGENCY",
  "CAREER_BREAK",
  "RELOCATING",
  "CUSTOM",
];

function parseNumeric(value: string): number {
  if (value.trim() === "") return 0;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function WhatIfLab() {
  const t = useTranslations("whatIf");
  const tDash = useTranslations("dashboard");
  const tCommon = useTranslations("common");
  const tBrand = useTranslations("brand");
  const tNav = useTranslations("nav");
  const locale = useLocale() as SupportedLocale;

  const [loading, setLoading] = React.useState(true);
  const [isAuthenticated, setIsAuthenticated] = React.useState(false);
  const [draft, setDraft] = React.useState<OnboardingDraftState | null>(null);
  const [basePlan, setBasePlan] = React.useState<GeneratedPlan | null>(null);

  const [events, setEvents] = React.useState<LifeEventSpec[]>([]);
  const [sliders, setSliders] = React.useState<TradeoffSlidersInput>({});
  const [scenarioName, setScenarioName] = React.useState("");
  const [savedScenarios, setSavedScenarios] = React.useState<
    SavedScenarioRecord[]
  >([]);
  const [scenarioMsg, setScenarioMsg] = React.useState<string | null>(null);
  const [adoptProposal, setAdoptProposal] =
    React.useState<ActionProposalCardData | null>(null);

  const handleProposeAdoptScenario = async (params: {
    scenarioId?: string;
    scenarioName: string;
    scenEvents: LifeEventSpec[];
    scenSliders: TradeoffSlidersInput;
  }) => {
    if (!draft) return;
    try {
      const res = await fetch("/api/actions/propose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locale: locale === "hi" || locale === "te" ? locale : "en",
          onboardingDraft: draft,
          proposal: {
            actionType: "ADOPT_SCENARIO",
            scenarioId: params.scenarioId,
            scenarioName: params.scenarioName,
            events: params.scenEvents,
            sliders: params.scenSliders,
          },
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as ActionProposalCardData & {
          ok?: boolean;
        };
        if (data.ok) {
          setAdoptProposal(data);
        }
      }
    } catch {
      // Ignore network failure
    }
  };

  React.useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const dashRes = await fetch("/api/dashboard");
        if (dashRes.ok) {
          const data = (await dashRes.json()) as {
            hasPlan?: boolean;
            draft?: OnboardingDraftState | null;
            plan?: GeneratedPlan | null;
          };
          if (!cancelled) {
            setIsAuthenticated(true);
            const scenRes = await fetch("/api/scenarios");
            if (scenRes.ok) {
              const scenData = (await scenRes.json()) as {
                scenarios?: SavedScenarioRecord[];
              };
              if (!cancelled && Array.isArray(scenData.scenarios)) {
                setSavedScenarios(scenData.scenarios);
              }
            }
            if (data.hasPlan && data.draft && data.plan) {
              setDraft(data.draft);
              setBasePlan(data.plan);
              setLoading(false);
              return;
            }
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
            setDraft(parsed);
            setBasePlan(generatePlan(mapOnboardingToPlannerInput(parsed)));
          }
        }
        const rawScenarios = window.localStorage.getItem(SCENARIOS_STORAGE_KEY);
        if (rawScenarios) {
          const parsedScen = JSON.parse(rawScenarios) as SavedScenarioRecord[];
          if (!cancelled && Array.isArray(parsedScen)) {
            setSavedScenarios(parsedScen);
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

  const simulation = React.useMemo(() => {
    if (!basePlan) return null;
    return simulateExploration({ basePlan, events, sliders });
  }, [basePlan, events, sliders]);

  const baseRetirementAge =
    basePlan?.retirement?.retirementAge ??
    basePlan?.inputSnapshot.retirement?.retirementAge ??
    60;
  const baseHomeBudget =
    basePlan?.goals.find((g) => /home|house|flat|down/i.test(g.title))
      ?.targetTodayInr ??
    basePlan?.goals[0]?.targetTodayInr ??
    1_500_000;
  const baseMonthlySaving = Math.max(
    0,
    basePlan?.cashFlow.monthlySurplusInr ?? 25_000
  );

  const activeRetirementAge = sliders.retirementAge ?? baseRetirementAge;
  const activeHomeBudget = sliders.homeBudgetInr ?? baseHomeBudget;
  const activeMonthlySaving = sliders.monthlySavingInr ?? baseMonthlySaving;
  const activeReturnShift = sliders.returnShiftPct ?? 0;

  const addPresetEvent = (type: PresetLifeEventType) => {
    const template = PRESET_EVENT_DEFAULTS[type];
    setEvents((prev) => [
      ...prev,
      {
        ...template,
        id: `${type.toLowerCase()}-${Date.now()}`,
      },
    ]);
  };

  const resetExploration = () => {
    setEvents([]);
    setSliders({});
    setScenarioMsg(null);
  };

  const handleSaveScenario = async () => {
    const trimmed = scenarioName.trim();
    if (!trimmed || !basePlan) return;
    setScenarioMsg(null);

    if (isAuthenticated) {
      try {
        const res = await fetch("/api/scenarios", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: trimmed,
            events,
            sliders,
            onboardingDraft: draft ?? undefined,
          }),
        });
        if (res.ok) {
          const payload = (await res.json()) as {
            scenario?: SavedScenarioRecord;
          };
          if (payload.scenario) {
            setSavedScenarios((prev) => [payload.scenario!, ...prev]);
            setScenarioName("");
            setScenarioMsg(t("savedMsg"));
            return;
          }
        }
      } catch {
        // Fall through to local save
      }
    }

    const record: SavedScenarioRecord = {
      id: `local-${Date.now()}`,
      name: trimmed,
      events,
      sliders,
      createdAt: new Date().toISOString(),
    };
    const next = [record, ...savedScenarios];
    setSavedScenarios(next);
    setScenarioName("");
    setScenarioMsg(t("savedMsg"));
    try {
      window.localStorage.setItem(SCENARIOS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  };

  const handleReopenScenario = (scenario: SavedScenarioRecord) => {
    setEvents((scenario.events ?? []) as LifeEventSpec[]);
    setSliders((scenario.sliders ?? {}) as TradeoffSlidersInput);
    setScenarioMsg(null);
  };

  const handleDeleteScenario = async (id: string) => {
    if (isAuthenticated && !id.startsWith("local-")) {
      try {
        await fetch(`/api/scenarios/${id}`, { method: "DELETE" });
      } catch {
        // Continue removing locally if needed
      }
    }
    const next = savedScenarios.filter((s) => s.id !== id);
    setSavedScenarios(next);
    try {
      window.localStorage.setItem(SCENARIOS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore
    }
  };

  const formatDeltaMonthsLabel = (months: number) => {
    if (months > 0) return t("movesDelayed", { months });
    if (months < 0) return t("movesEarlier", { months: Math.abs(months) });
    return t("movesOnTrack");
  };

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
                className="rounded-lg bg-emerald-50 px-3 py-1.5 text-emerald-800"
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
        ) : !basePlan || !simulation ? (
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
              <Button variant="outline" onClick={resetExploration}>
                <RotateCcw className="h-4 w-4" />
                {t("resetAll")}
              </Button>
            </div>

            {/* 1. LIFE-EVENT SIMULATOR */}
            <Card className="p-5 sm:p-6 space-y-4">
              <div>
                <CardTitle className="text-lg">{t("eventsTitle")}</CardTitle>
                <p className="mt-1 text-xs text-zinc-600">
                  {t("eventsSubtitle")}
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {PRESET_ORDER.map((preset) => (
                  <Button
                    key={preset}
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => addPresetEvent(preset)}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {t(`presets.${preset}`)}
                  </Button>
                ))}
              </div>

              {events.length > 0 ? (
                <div className="grid gap-3 md:grid-cols-2">
                  {events.map((ev, idx) => (
                    <div
                      key={ev.id}
                      className="rounded-2xl border border-zinc-200 bg-zinc-50/70 p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <Input
                          aria-label={t("eventFields.title")}
                          value={ev.title}
                          onChange={(e) =>
                            setEvents((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, title: e.target.value }
                                  : item
                              )
                            )
                          }
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setEvents((prev) =>
                              prev.filter((_, i) => i !== idx)
                            )
                          }
                        >
                          <Trash2 className="h-4 w-4 text-rose-600" />
                        </Button>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5 text-xs">
                        {ev.type === "RAISE" ? (
                          <div>
                            <Label>{t("eventFields.incomeDeltaPct")}</Label>
                            <Input
                              type="number"
                              className="mt-1 h-9 text-sm"
                              value={ev.incomeDeltaPct ?? 15}
                              onChange={(e) =>
                                setEvents((prev) =>
                                  prev.map((item, i) =>
                                    i === idx
                                      ? {
                                          ...item,
                                          incomeDeltaPct: parseNumeric(
                                            e.target.value
                                          ),
                                        }
                                      : item
                                  )
                                )
                              }
                            />
                          </div>
                        ) : null}

                        {ev.type === "JOB_LOSS" ||
                        ev.type === "CAREER_BREAK" ||
                        ev.type === "CUSTOM" ? (
                          <div>
                            <Label>{t("eventFields.durationMonths")}</Label>
                            <Input
                              type="number"
                              min={0}
                              max={60}
                              className="mt-1 h-9 text-sm"
                              value={ev.durationMonths ?? 0}
                              onChange={(e) =>
                                setEvents((prev) =>
                                  prev.map((item, i) =>
                                    i === idx
                                      ? {
                                          ...item,
                                          durationMonths: parseNumeric(
                                            e.target.value
                                          ),
                                        }
                                      : item
                                  )
                                )
                              }
                            />
                          </div>
                        ) : null}

                        {ev.type === "CUSTOM" ? (
                          <div>
                            <Label>
                              {t("eventFields.monthlyIncomeDeltaInr")}
                            </Label>
                            <Input
                              type="number"
                              className="mt-1 h-9 text-sm"
                              value={ev.monthlyIncomeDeltaInr ?? 0}
                              onChange={(e) =>
                                setEvents((prev) =>
                                  prev.map((item, i) =>
                                    i === idx
                                      ? {
                                          ...item,
                                          monthlyIncomeDeltaInr: parseNumeric(
                                            e.target.value
                                          ),
                                        }
                                      : item
                                  )
                                )
                              }
                            />
                          </div>
                        ) : null}

                        <div>
                          <Label>{t("eventFields.oneTimeCostInr")}</Label>
                          <Input
                            type="number"
                            min={0}
                            className="mt-1 h-9 text-sm"
                            value={ev.oneTimeCostInr ?? 0}
                            onChange={(e) =>
                              setEvents((prev) =>
                                prev.map((item, i) =>
                                  i === idx
                                    ? {
                                        ...item,
                                        oneTimeCostInr: parseNumeric(
                                          e.target.value
                                        ),
                                      }
                                    : item
                                )
                              )
                            }
                          />
                        </div>

                        <div>
                          <Label>
                            {t("eventFields.monthlyExpenseDeltaInr")}
                          </Label>
                          <Input
                            type="number"
                            className="mt-1 h-9 text-sm"
                            value={ev.monthlyExpenseDeltaInr ?? 0}
                            onChange={(e) =>
                              setEvents((prev) =>
                                prev.map((item, i) =>
                                  i === idx
                                    ? {
                                        ...item,
                                        monthlyExpenseDeltaInr: parseNumeric(
                                          e.target.value
                                        ),
                                      }
                                    : item
                                )
                              )
                            }
                          />
                        </div>

                        {ev.type === "BUYING_HOME" || ev.type === "CUSTOM" ? (
                          <div>
                            <Label>{t("eventFields.extraDebtEmiInr")}</Label>
                            <Input
                              type="number"
                              min={0}
                              className="mt-1 h-9 text-sm"
                              value={ev.extraDebtEmiInr ?? 0}
                              onChange={(e) =>
                                setEvents((prev) =>
                                  prev.map((item, i) =>
                                    i === idx
                                      ? {
                                          ...item,
                                          extraDebtEmiInr: parseNumeric(
                                            e.target.value
                                          ),
                                        }
                                      : item
                                  )
                                )
                              }
                            />
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </Card>

            {/* 2. TRADE-OFF SLIDERS */}
            <Card className="p-5 sm:p-6 space-y-5">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-emerald-700" />
                <div>
                  <CardTitle className="text-lg">{t("slidersTitle")}</CardTitle>
                  <p className="text-xs text-zinc-600">
                    {t("slidersSubtitle")}
                  </p>
                </div>
              </div>

              <div className="grid gap-5 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <div className="flex justify-between text-sm">
                    <Label htmlFor="slider-retirement-age">
                      {t("sliders.retirementAge")}
                    </Label>
                    <span className="font-mono font-semibold text-emerald-800">
                      {activeRetirementAge} yrs
                    </span>
                  </div>
                  <input
                    id="slider-retirement-age"
                    type="range"
                    min={45}
                    max={70}
                    step={1}
                    value={activeRetirementAge}
                    onChange={(e) =>
                      setSliders((prev) => ({
                        ...prev,
                        retirementAge: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-emerald-700"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-sm">
                    <Label htmlFor="slider-home-budget">
                      {t("sliders.homeBudget")}
                    </Label>
                    <span className="font-mono font-semibold text-emerald-800">
                      {formatINRCompact(activeHomeBudget, { locale })}
                    </span>
                  </div>
                  <input
                    id="slider-home-budget"
                    type="range"
                    min={300_000}
                    max={15_000_000}
                    step={100_000}
                    value={activeHomeBudget}
                    onChange={(e) =>
                      setSliders((prev) => ({
                        ...prev,
                        homeBudgetInr: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-emerald-700"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-sm">
                    <Label htmlFor="slider-monthly-saving">
                      {t("sliders.monthlySaving")}
                    </Label>
                    <span className="font-mono font-semibold text-emerald-800">
                      {formatINR(activeMonthlySaving, { locale })}/mo
                    </span>
                  </div>
                  <input
                    id="slider-monthly-saving"
                    type="range"
                    min={0}
                    max={300_000}
                    step={2_500}
                    value={activeMonthlySaving}
                    onChange={(e) =>
                      setSliders((prev) => ({
                        ...prev,
                        monthlySavingInr: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-emerald-700"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-sm">
                    <Label htmlFor="slider-return-shift">
                      {t("sliders.returnShift")}
                    </Label>
                    <span className="font-mono font-semibold text-emerald-800">
                      {activeReturnShift > 0
                        ? `+${activeReturnShift}%`
                        : `${activeReturnShift}%`}
                    </span>
                  </div>
                  <input
                    id="slider-return-shift"
                    type="range"
                    min={-4}
                    max={4}
                    step={0.5}
                    value={activeReturnShift}
                    onChange={(e) =>
                      setSliders((prev) => ({
                        ...prev,
                        returnShiftPct: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-emerald-700"
                  />
                </div>
              </div>
            </Card>

            {/* 3. BEFORE / AFTER IMPACT */}
            <section className="space-y-4">
              <h2 className="text-lg font-semibold text-zinc-900">
                {t("comparisonTitle")}
              </h2>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Card className="p-4 space-y-1">
                  <p className="text-xs text-zinc-500">
                    {t("surplusBeforeAfter")}
                  </p>
                  <p className="font-mono text-xs text-zinc-500">
                    {t("beforeLabel")}:{" "}
                    {formatINR(
                      simulation.beforePlan.cashFlow.monthlySurplusInr,
                      {
                        locale,
                      }
                    )}
                  </p>
                  <p className="font-mono text-base font-bold text-zinc-950">
                    {t("afterLabel")}:{" "}
                    {formatINR(
                      simulation.afterPlan.cashFlow.monthlySurplusInr,
                      {
                        locale,
                      }
                    )}
                  </p>
                </Card>

                <Card className="p-4 space-y-1">
                  <p className="text-xs text-zinc-500">
                    {t("healthBeforeAfter")}
                  </p>
                  <p className="font-mono text-xs text-zinc-500">
                    {t("beforeLabel")}:{" "}
                    {simulation.beforePlan.healthScore.totalScore}/100
                  </p>
                  <p className="font-mono text-base font-bold text-emerald-800">
                    {t("afterLabel")}:{" "}
                    {simulation.afterPlan.healthScore.totalScore}/100
                  </p>
                </Card>

                <Card className="p-4 space-y-1">
                  <p className="text-xs text-zinc-500">
                    {t("emergencyBeforeAfter")}
                  </p>
                  <p className="font-mono text-xs text-zinc-500">
                    {t("beforeLabel")}:{" "}
                    {formatINRCompact(
                      simulation.beforePlan.cashFlow.emergencyFundGapInr,
                      { locale }
                    )}
                  </p>
                  <p className="font-mono text-base font-bold text-zinc-950">
                    {t("afterLabel")}:{" "}
                    {formatINRCompact(
                      simulation.afterPlan.cashFlow.emergencyFundGapInr,
                      { locale }
                    )}
                  </p>
                </Card>

                {simulation.retirementImpact ? (
                  <Card className="p-4 space-y-1">
                    <p className="text-xs text-zinc-500">
                      {t("retirementBeforeAfter")}
                    </p>
                    <p className="font-mono text-xs text-zinc-500">
                      {t("beforeLabel")} (
                      {simulation.retirementImpact.beforeAge}):{" "}
                      {formatINR(
                        simulation.retirementImpact.beforeRequiredSipBaseInr,
                        { locale }
                      )}
                    </p>
                    <p className="font-mono text-base font-bold text-zinc-950">
                      {t("afterLabel")} ({simulation.retirementImpact.afterAge}
                      ):{" "}
                      {formatINR(
                        simulation.retirementImpact.afterRequiredSipBaseInr,
                        { locale }
                      )}
                    </p>
                  </Card>
                ) : null}
              </div>

              <h3 className="text-base font-semibold text-zinc-900">
                {t("goalsImpactTitle")}
              </h3>

              <div className="grid gap-4 md:grid-cols-2">
                {simulation.goalImpacts.map((impact) => {
                  const baseDeltaMonths = impact.movesByMonths.base;
                  const badgeTone =
                    baseDeltaMonths > 0
                      ? "border-amber-300 bg-amber-50 text-amber-900"
                      : baseDeltaMonths < 0
                        ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                        : "border-zinc-200 bg-zinc-100 text-zinc-700";

                  return (
                    <Card key={impact.goalId} className="p-5 space-y-3">
                      <div className="flex flex-col gap-2">
                        <div className="flex items-start justify-between gap-2">
                          <h4 className="font-semibold text-zinc-950">
                            {impact.title}
                          </h4>
                          <span className="text-xs font-mono text-zinc-500">
                            {impact.fundingStatusBefore} →{" "}
                            {impact.fundingStatusAfter}
                          </span>
                        </div>
                        <span
                          className={`inline-flex w-fit items-center rounded-full border px-3 py-1 text-xs font-semibold ${badgeTone}`}
                        >
                          {formatDeltaMonthsLabel(baseDeltaMonths)}
                        </span>
                        <p className="text-xs font-mono text-zinc-500">
                          {t("monthRangeLabel")}:{" "}
                          {impact.movesByMonths.high >= 0
                            ? `+${impact.movesByMonths.high}`
                            : impact.movesByMonths.high}{" "}
                          to{" "}
                          {impact.movesByMonths.low >= 0
                            ? `+${impact.movesByMonths.low}`
                            : impact.movesByMonths.low}{" "}
                          mo
                        </p>
                      </div>

                      <div className="space-y-2 rounded-xl bg-zinc-50 p-3 text-xs font-mono">
                        <div>
                          <p className="text-zinc-500 font-sans">
                            {t("sipRequiredRange")}
                          </p>
                          <p className="text-zinc-700">
                            {t("beforeLabel")}:{" "}
                            {formatINR(impact.beforeRequiredMonthlySipInr.low, {
                              locale,
                            })}{" "}
                            /{" "}
                            {formatINR(
                              impact.beforeRequiredMonthlySipInr.base,
                              {
                                locale,
                              }
                            )}{" "}
                            /{" "}
                            {formatINR(
                              impact.beforeRequiredMonthlySipInr.high,
                              {
                                locale,
                              }
                            )}
                          </p>
                          <p className="font-semibold text-zinc-950">
                            {t("afterLabel")}:{" "}
                            {formatINR(impact.afterRequiredMonthlySipInr.low, {
                              locale,
                            })}{" "}
                            /{" "}
                            {formatINR(impact.afterRequiredMonthlySipInr.base, {
                              locale,
                            })}{" "}
                            /{" "}
                            {formatINR(impact.afterRequiredMonthlySipInr.high, {
                              locale,
                            })}
                          </p>
                        </div>

                        <div className="pt-1 border-t border-zinc-200">
                          <p className="text-zinc-500 font-sans">
                            {t("monthlyShortfallRange")}
                          </p>
                          <p className="text-zinc-700">
                            {t("beforeLabel")}:{" "}
                            {formatINR(impact.beforeMonthlyShortfallInr.low, {
                              locale,
                            })}{" "}
                            /{" "}
                            {formatINR(impact.beforeMonthlyShortfallInr.base, {
                              locale,
                            })}{" "}
                            /{" "}
                            {formatINR(impact.beforeMonthlyShortfallInr.high, {
                              locale,
                            })}
                          </p>
                          <p className="font-semibold text-amber-900">
                            {t("afterLabel")}:{" "}
                            {formatINR(impact.afterMonthlyShortfallInr.low, {
                              locale,
                            })}{" "}
                            /{" "}
                            {formatINR(impact.afterMonthlyShortfallInr.base, {
                              locale,
                            })}{" "}
                            /{" "}
                            {formatINR(impact.afterMonthlyShortfallInr.high, {
                              locale,
                            })}
                          </p>
                        </div>

                        <div className="pt-1 border-t border-zinc-200">
                          <p className="text-zinc-500 font-sans">
                            {t("corpusShortfallRange")}
                          </p>
                          <p className="font-semibold text-zinc-900">
                            {formatINRCompact(
                              impact.afterCorpusShortfallAtTargetInr.high,
                              { locale }
                            )}{" "}
                            /{" "}
                            {formatINRCompact(
                              impact.afterCorpusShortfallAtTargetInr.base,
                              { locale }
                            )}{" "}
                            /{" "}
                            {formatINRCompact(
                              impact.afterCorpusShortfallAtTargetInr.low,
                              { locale }
                            )}
                          </p>
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>

              <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs font-semibold text-amber-950">
                <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700" />
                <span>{tDash("projectionsDisclaimer")}</span>
              </div>
            </section>

            {/* 4. SAVE, REOPEN & DELETE SCENARIOS */}
            <Card className="p-5 sm:p-6 space-y-4">
              <CardTitle className="text-lg">{t("scenariosTitle")}</CardTitle>

              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  value={scenarioName}
                  onChange={(e) => setScenarioName(e.target.value)}
                  placeholder={t("scenarioNamePlaceholder")}
                />
                <Button
                  type="button"
                  onClick={handleSaveScenario}
                  disabled={!scenarioName.trim()}
                >
                  <BookmarkPlus className="h-4 w-4" />
                  {t("saveScenario")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    void handleProposeAdoptScenario({
                      scenarioName:
                        scenarioName.trim() || "Current Exploration",
                      scenEvents: events,
                      scenSliders: sliders,
                    })
                  }
                >
                  Adopt as Active Plan
                </Button>
              </div>

              {adoptProposal ? (
                <ActionApprovalCard
                  proposal={adoptProposal}
                  onboardingDraft={draft}
                  onApproved={(res) => {
                    if (res.updatedDraft) {
                      setDraft(res.updatedDraft);
                      try {
                        window.localStorage.setItem(
                          DRAFT_STORAGE_KEY,
                          JSON.stringify(res.updatedDraft)
                        );
                      } catch {
                        // Ignore
                      }
                    }
                    if (res.plan) setBasePlan(res.plan);
                    setScenarioMsg("Scenario adopted as active plan!");
                  }}
                />
              ) : null}

              {scenarioMsg ? (
                <p className="text-xs font-medium text-emerald-700">
                  {scenarioMsg}
                </p>
              ) : null}

              {savedScenarios.length === 0 ? (
                <p className="text-sm text-zinc-500">{t("noScenarios")}</p>
              ) : (
                <div className="space-y-2">
                  {savedScenarios.map((scen) => (
                    <div
                      key={scen.id}
                      className="flex flex-col gap-2 rounded-xl border border-zinc-200 p-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <p className="text-sm font-semibold text-zinc-900">
                          {scen.name}
                        </p>
                        <p className="text-xs text-zinc-500">
                          {t("eventsCount", {
                            count: scen.events?.length ?? 0,
                          })}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => handleReopenScenario(scen)}
                        >
                          <FolderOpen className="h-3.5 w-3.5" />
                          {t("reopen")}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            void handleProposeAdoptScenario({
                              scenarioId: scen.id,
                              scenarioName: scen.name,
                              scenEvents: (scen.events ??
                                []) as LifeEventSpec[],
                              scenSliders: (scen.sliders ??
                                {}) as TradeoffSlidersInput,
                            })
                          }
                        >
                          Adopt
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => handleDeleteScenario(scen.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                          {t("delete")}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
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
