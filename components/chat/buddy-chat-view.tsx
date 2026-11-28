"use client";

import * as React from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  Bot,
  CalendarCheck,
  CheckCircle2,
  Mic,
  MicOff,
  Send,
  ShieldCheck,
  Sparkles,
  User as UserIcon,
  Volume2,
  VolumeX,
  Wrench,
} from "lucide-react";
import { Link } from "@/i18n/navigation";
import { ActionApprovalCard } from "@/components/actions/action-approval-card";
import { LanguageSwitcher } from "@/components/language-switcher";
import { useBrowserSpeech } from "@/components/chat/use-speech";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { buildActionProposal } from "@/lib/actions/proposals";
import {
  evaluateProactiveNudges,
  generatePlan,
  type GeneratedPlan,
  type ProactiveNudge,
} from "@/lib/finance";
import type { PendingGoalChangeProposal } from "@/lib/ai/tools";
import type { MonthlyCheckInSummary } from "@/lib/checkin/processor";
import { formatINR, type SupportedLocale } from "@/lib/format/inr";
import {
  mapOnboardingToPlannerInput,
  type OnboardingDraftState,
} from "@/lib/onboarding/schema";

const DRAFT_STORAGE_KEY = "futurebuddy:onboarding:v1";
const SNAPSHOT_STORAGE_KEY = "futurebuddy:health-snapshots:v1";

interface ChatMsg {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolNames?: string[];
  pendingProposal?: PendingGoalChangeProposal | null;
}

export function BuddyChatView() {
  const t = useTranslations("chat");
  const tCommon = useTranslations("common");
  const tBrand = useTranslations("brand");
  const tNav = useTranslations("nav");
  const locale = useLocale() as SupportedLocale;

  const [draft, setDraft] = React.useState<OnboardingDraftState | null>(null);
  const [plan, setPlan] = React.useState<GeneratedPlan | null>(null);
  const [nudges, setNudges] = React.useState<ProactiveNudge[]>([]);
  const [messages, setMessages] = React.useState<ChatMsg[]>([]);
  const [inputText, setInputText] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [speakRepliesEnabled, setSpeakRepliesEnabled] = React.useState(false);
  const {
    voiceInputSupported,
    spokenRepliesSupported,
    listening,
    startListening,
    stopListening,
    speakText,
    stopSpeaking,
  } = useBrowserSpeech(locale);
  const msgSeqRef = React.useRef(0);
  const nextMsgId = (prefix: string) => {
    msgSeqRef.current += 1;
    return `${prefix}-${msgSeqRef.current}`;
  };

  // 2-Minute Guided Monthly Check-In state
  const [checkInOpen, setCheckInOpen] = React.useState(false);
  const [checkInStep, setCheckInStep] = React.useState(1);
  const [incomeChanged, setIncomeChanged] = React.useState(false);
  const [newIncomeInr, setNewIncomeInr] = React.useState(0);
  const [expensesChanged, setExpensesChanged] = React.useState(false);
  const [newExpensesInr, setNewExpensesInr] = React.useState(0);
  const [goalChanged, setGoalChanged] = React.useState(false);
  const [newGoalTargetInr, setNewGoalTargetInr] = React.useState(0);
  const [newGoalYears, setNewGoalYears] = React.useState(6);
  const [hitSavingTarget, setHitSavingTarget] = React.useState(true);
  const [actualSavingInr, setActualSavingInr] = React.useState(0);
  const [mood, setMood] = React.useState<
    "CALM" | "CONFIDENT" | "STRESSED" | "UNSURE"
  >("CALM");
  const [checkInResult, setCheckInResult] =
    React.useState<MonthlyCheckInSummary | null>(null);

  React.useEffect(() => {
    let cancelled = false;

    async function load() {
      let loadedDraft: OnboardingDraftState | null = null;
      let loadedPlan: GeneratedPlan | null = null;

      try {
        const dashRes = await fetch("/api/dashboard");
        if (dashRes.ok) {
          const d = (await dashRes.json()) as {
            hasPlan?: boolean;
            draft?: OnboardingDraftState | null;
            plan?: GeneratedPlan | null;
          };
          if (d.hasPlan && d.draft && d.plan) {
            loadedDraft = d.draft;
            loadedPlan = d.plan;
          }
        }
      } catch {
        // Fallback to localStorage
      }

      if (!loadedDraft) {
        try {
          const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
          if (raw) {
            const parsed = JSON.parse(raw) as OnboardingDraftState;
            if (parsed && parsed.consentAccepted) {
              loadedDraft = parsed;
              loadedPlan = generatePlan(mapOnboardingToPlannerInput(parsed));
            }
          }
        } catch {
          // Ignore storage error
        }
      }

      try {
        const chatRes = await fetch("/api/chat");
        if (chatRes.ok) {
          const chatData = (await chatRes.json()) as {
            messages?: ChatMsg[];
            nudges?: ProactiveNudge[];
          };
          if (!cancelled) {
            if (
              Array.isArray(chatData.messages) &&
              chatData.messages.length > 0
            ) {
              setMessages(chatData.messages);
            }
            if (Array.isArray(chatData.nudges) && chatData.nudges.length > 0) {
              setNudges(chatData.nudges);
            }
          }
        }
      } catch {
        // Ignore chat history errors
      }

      if (!cancelled && loadedDraft && loadedPlan) {
        setDraft(loadedDraft);
        setPlan(loadedPlan);
        setNewIncomeInr(loadedPlan.cashFlow.monthlyIncomeInr);
        setNewExpensesInr(loadedPlan.cashFlow.monthlyExpensesInr);
        setActualSavingInr(loadedPlan.totalRequiredBaseSipInr);
        if (loadedDraft.goals.goals[0]) {
          setNewGoalTargetInr(loadedDraft.goals.goals[0].targetTodayInr);
          setNewGoalYears(loadedDraft.goals.goals[0].yearsToGoal);
        }

        const currentMonthKey = new Date().toISOString().slice(0, 7);
        setNudges((prev) =>
          prev.length > 0
            ? prev
            : evaluateProactiveNudges({
                plan: loadedPlan!,
                currentMonthKey,
              })
        );
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const sendMessage = async (textToSend?: string) => {
    const content = (textToSend ?? inputText).trim();
    if (!content || sending) return;

    if (content.toLowerCase().includes("check-in")) {
      setCheckInOpen(true);
      setCheckInStep(1);
      setCheckInResult(null);
      return;
    }

    const userMsg: ChatMsg = {
      id: nextMsgId("user"),
      role: "user",
      content,
    };
    setMessages((prev) => [...prev, userMsg]);
    if (!textToSend) setInputText("");
    setSending(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: content,
          locale,
          onboardingDraft: draft ?? undefined,
          history: messages.slice(-8).map((m) => ({
            role: m.role,
            content: m.content,
          })),
        }),
      });
      const data = (await res.json()) as {
        reply?: string;
        toolCalls?: Array<{ name: string }>;
        pendingProposal?: PendingGoalChangeProposal | null;
      };

      const replyText = data.reply ?? "Let's review your plan together.";
      const assistantMsg: ChatMsg = {
        id: nextMsgId("assistant"),
        role: "assistant",
        content: replyText,
        toolNames: (data.toolCalls ?? []).map((tc) => tc.name),
        pendingProposal: data.pendingProposal ?? null,
      };
      setMessages((prev) => [...prev, assistantMsg]);
      if (speakRepliesEnabled && spokenRepliesSupported) {
        speakText(replyText);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: nextMsgId("err"),
          role: "assistant",
          content: "Could not reach the buddy right now. Please try again.",
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleCompleteCheckIn = async () => {
    if (!draft) return;
    try {
      const res = await fetch("/api/checkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmed: true,
          incomeChanged,
          newMonthlyIncomeInr: incomeChanged ? newIncomeInr : undefined,
          expensesChanged,
          newMonthlyExpensesInr: expensesChanged ? newExpensesInr : undefined,
          goalChanged,
          goalId: draft.goals.goals[0]?.id,
          newGoalTargetInr: goalChanged ? newGoalTargetInr : undefined,
          newGoalYears: goalChanged ? newGoalYears : undefined,
          hitSavingTarget,
          actualMonthlySavingInr: hitSavingTarget
            ? Math.max(actualSavingInr, plan?.totalRequiredBaseSipInr ?? 0)
            : actualSavingInr,
          mood,
          onboardingDraft: draft,
        }),
      });
      const data = (await res.json()) as {
        updatedDraft?: OnboardingDraftState;
        afterPlan?: GeneratedPlan;
        summary?: MonthlyCheckInSummary;
      };
      if (res.ok && data.updatedDraft && data.afterPlan && data.summary) {
        setDraft(data.updatedDraft);
        setPlan(data.afterPlan);
        setNudges(data.summary.nudges);
        setCheckInResult(data.summary);

        try {
          window.localStorage.setItem(
            DRAFT_STORAGE_KEY,
            JSON.stringify(data.updatedDraft)
          );
          const monthKey = data.summary.monthKey;
          const rawSnaps = window.localStorage.getItem(SNAPSHOT_STORAGE_KEY);
          const prevSnaps = rawSnaps
            ? (JSON.parse(rawSnaps) as Array<{
                monthKey: string;
                totalScore: number;
                actualMonthlySavingInr?: number;
              }>)
            : [];
          const nextSnaps = [
            ...prevSnaps.filter((s) => s.monthKey !== monthKey),
            {
              monthKey,
              totalScore: data.summary.afterHealthScore,
              actualMonthlySavingInr: data.summary.actualMonthlySavingInr,
            },
          ];
          window.localStorage.setItem(
            SNAPSHOT_STORAGE_KEY,
            JSON.stringify(nextSnaps)
          );
        } catch {
          // Ignore storage error
        }
      }
    } catch {
      // Ignore network error
    }
  };

  const quickPrompts = t.raw("quickPrompts") as string[];

  return (
    <div className="min-h-screen flex flex-col bg-zinc-50">
      <header className="sticky top-0 z-20 border-b border-zinc-200/80 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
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
                className="rounded-lg px-3 py-1.5 text-zinc-600 hover:bg-zinc-100"
              >
                {tNav("compare")}
              </Link>
              <Link
                href="/chat"
                className="rounded-lg bg-emerald-50 px-3 py-1.5 text-emerald-800"
              >
                {tNav("chat")}
              </Link>
            </nav>
          </div>
          <LanguageSwitcher />
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <Badge className="mb-2">
              <ShieldCheck className="h-3.5 w-3.5" />
              {tCommon("phase1Badge")}
            </Badge>
            <h1 className="text-2xl font-semibold text-zinc-950">
              {t("title")}
            </h1>
            <p className="mt-1 text-sm text-zinc-600">{t("subtitle")}</p>
          </div>
          {draft ? (
            <Button
              type="button"
              onClick={() => {
                setCheckInOpen(true);
                setCheckInStep(1);
                setCheckInResult(null);
              }}
            >
              <CalendarCheck className="h-4 w-4" />
              {t("startCheckIn")}
            </Button>
          ) : null}
        </div>

        {/* Deterministic Proactive Nudges */}
        {nudges.length > 0 ? (
          <Card className="p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">
              <Sparkles className="h-3.5 w-3.5 text-emerald-700" />
              <span>{t("nudgesTitle")}</span>
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {nudges.map((nudge) => (
                <button
                  key={nudge.id}
                  type="button"
                  onClick={() => {
                    if (nudge.type === "CHECKIN_DUE") {
                      setCheckInOpen(true);
                      setCheckInStep(1);
                      setCheckInResult(null);
                    } else {
                      void sendMessage(nudge.suggestedPrompt);
                    }
                  }}
                  className="shrink-0 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-left text-xs hover:bg-emerald-100/70 transition-colors max-w-xs"
                >
                  <p className="font-semibold text-emerald-950">
                    {nudge.title}
                  </p>
                  <p className="mt-0.5 text-emerald-900/90 line-clamp-2">
                    {nudge.message}
                  </p>
                </button>
              ))}
            </div>
          </Card>
        ) : null}

        {/* 2-Minute Guided Monthly Check-In Panel */}
        {checkInOpen && draft && plan ? (
          <Card className="border-emerald-300 bg-white p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-zinc-200 pb-3">
              <CardTitle className="text-base">{t("checkIn.title")}</CardTitle>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setCheckInOpen(false)}
              >
                {t("checkIn.cancel")}
              </Button>
            </div>

            {checkInResult ? (
              <div className="space-y-3 rounded-2xl bg-emerald-50/70 p-4 text-sm">
                <div className="flex items-center gap-2 font-semibold text-emerald-950">
                  <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                  <span>{t("checkIn.summaryTitle")}</span>
                </div>
                <p className="font-mono text-xs text-emerald-900">
                  {t("checkIn.healthScoreChange", {
                    before: checkInResult.beforeHealthScore,
                    after: checkInResult.afterHealthScore,
                  })}
                </p>
                <p className="font-mono text-xs text-emerald-900">
                  {t("checkIn.surplusChange", {
                    before: formatINR(checkInResult.beforeSurplusInr, {
                      locale,
                    }),
                    after: formatINR(checkInResult.afterSurplusInr, {
                      locale,
                    }),
                  })}
                </p>
                <ul className="text-xs text-zinc-700 space-y-1">
                  {checkInResult.changesApplied.map((c) => (
                    <li key={c}>• {c}</li>
                  ))}
                </ul>
                <p className="text-xs font-semibold text-emerald-950 pt-1">
                  {t("checkIn.nextStepLabel")}:{" "}
                  {checkInResult.suggestedNextStep}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {checkInStep === 1 ? (
                  <div className="space-y-3">
                    <p className="text-sm font-medium text-zinc-900">
                      {t("checkIn.q1")}
                    </p>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant={!incomeChanged ? "default" : "outline"}
                        size="sm"
                        onClick={() => {
                          setIncomeChanged(false);
                          setCheckInStep(2);
                        }}
                      >
                        {t("checkIn.noChange")}
                      </Button>
                      <Button
                        type="button"
                        variant={incomeChanged ? "default" : "outline"}
                        size="sm"
                        onClick={() => setIncomeChanged(true)}
                      >
                        {t("checkIn.yesChanged")}
                      </Button>
                    </div>
                    {incomeChanged ? (
                      <div className="flex gap-2 items-center">
                        <Input
                          type="number"
                          min={0}
                          value={newIncomeInr}
                          onChange={(e) =>
                            setNewIncomeInr(Number(e.target.value) || 0)
                          }
                          className="max-w-xs"
                        />
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => setCheckInStep(2)}
                        >
                          {t("checkIn.nextQuestion")}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {checkInStep === 2 ? (
                  <div className="space-y-3">
                    <p className="text-sm font-medium text-zinc-900">
                      {t("checkIn.q2")}
                    </p>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant={!expensesChanged ? "default" : "outline"}
                        size="sm"
                        onClick={() => {
                          setExpensesChanged(false);
                          setCheckInStep(3);
                        }}
                      >
                        {t("checkIn.noChange")}
                      </Button>
                      <Button
                        type="button"
                        variant={expensesChanged ? "default" : "outline"}
                        size="sm"
                        onClick={() => setExpensesChanged(true)}
                      >
                        {t("checkIn.yesChanged")}
                      </Button>
                    </div>
                    {expensesChanged ? (
                      <div className="flex gap-2 items-center">
                        <Input
                          type="number"
                          min={0}
                          value={newExpensesInr}
                          onChange={(e) =>
                            setNewExpensesInr(Number(e.target.value) || 0)
                          }
                          className="max-w-xs"
                        />
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => setCheckInStep(3)}
                        >
                          {t("checkIn.nextQuestion")}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {checkInStep === 3 ? (
                  <div className="space-y-3">
                    <p className="text-sm font-medium text-zinc-900">
                      {t("checkIn.q3")}
                    </p>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant={!goalChanged ? "default" : "outline"}
                        size="sm"
                        onClick={() => {
                          setGoalChanged(false);
                          setCheckInStep(4);
                        }}
                      >
                        {t("checkIn.noChange")}
                      </Button>
                      <Button
                        type="button"
                        variant={goalChanged ? "default" : "outline"}
                        size="sm"
                        onClick={() => setGoalChanged(true)}
                      >
                        {t("checkIn.yesChanged")}
                      </Button>
                    </div>
                    {goalChanged ? (
                      <div className="grid gap-3 sm:grid-cols-3 items-end">
                        <div>
                          <Label>Target (₹)</Label>
                          <Input
                            type="number"
                            min={1000}
                            value={newGoalTargetInr}
                            onChange={(e) =>
                              setNewGoalTargetInr(Number(e.target.value) || 0)
                            }
                          />
                        </div>
                        <div>
                          <Label>Years</Label>
                          <Input
                            type="number"
                            min={0.5}
                            step="0.5"
                            value={newGoalYears}
                            onChange={(e) =>
                              setNewGoalYears(Number(e.target.value) || 1)
                            }
                          />
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => setCheckInStep(4)}
                        >
                          {t("checkIn.nextQuestion")}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {checkInStep === 4 ? (
                  <div className="space-y-3">
                    <p className="text-sm font-medium text-zinc-900">
                      {t("checkIn.q4", {
                        target: formatINR(plan.totalRequiredBaseSipInr, {
                          locale,
                        }),
                      })}
                    </p>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant={hitSavingTarget ? "default" : "outline"}
                        size="sm"
                        onClick={() => {
                          setHitSavingTarget(true);
                          setActualSavingInr(plan.totalRequiredBaseSipInr);
                          setCheckInStep(5);
                        }}
                      >
                        {t("checkIn.hitYes")}
                      </Button>
                      <Button
                        type="button"
                        variant={!hitSavingTarget ? "default" : "outline"}
                        size="sm"
                        onClick={() => setHitSavingTarget(false)}
                      >
                        {t("checkIn.hitNo")}
                      </Button>
                    </div>
                    {!hitSavingTarget ? (
                      <div className="flex gap-2 items-end">
                        <div>
                          <Label>{t("checkIn.actualSavingLabel")}</Label>
                          <Input
                            type="number"
                            min={0}
                            value={actualSavingInr}
                            onChange={(e) =>
                              setActualSavingInr(Number(e.target.value) || 0)
                            }
                          />
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => setCheckInStep(5)}
                        >
                          {t("checkIn.nextQuestion")}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {checkInStep === 5 ? (
                  <div className="space-y-3">
                    <p className="text-sm font-medium text-zinc-900">
                      {t("checkIn.q5")}
                    </p>
                    <div>
                      <Label>{t("checkIn.moodLabel")}</Label>
                      <div className="mt-1.5 flex flex-wrap gap-2">
                        {(
                          ["CALM", "CONFIDENT", "STRESSED", "UNSURE"] as const
                        ).map((m) => (
                          <Button
                            key={m}
                            type="button"
                            size="sm"
                            variant={mood === m ? "default" : "outline"}
                            onClick={() => setMood(m)}
                          >
                            {m}
                          </Button>
                        ))}
                      </div>
                    </div>
                    <Button type="button" onClick={handleCompleteCheckIn}>
                      <CheckCircle2 className="h-4 w-4" />
                      {t("checkIn.confirmUpdateBtn")}
                    </Button>
                  </div>
                ) : null}
              </div>
            )}
          </Card>
        ) : null}

        {/* Chat Thread & Quick Prompts */}
        <Card className="p-4 sm:p-5 space-y-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-zinc-500">
                {t("quickPromptsTitle")}
              </p>
              {spokenRepliesSupported ? (
                <Button
                  type="button"
                  size="sm"
                  variant={speakRepliesEnabled ? "default" : "outline"}
                  onClick={() => {
                    const next = !speakRepliesEnabled;
                    setSpeakRepliesEnabled(next);
                    if (!next) {
                      stopSpeaking();
                    }
                  }}
                >
                  {speakRepliesEnabled ? (
                    <Volume2 className="h-3.5 w-3.5" />
                  ) : (
                    <VolumeX className="h-3.5 w-3.5" />
                  )}
                  {speakRepliesEnabled
                    ? t("speakToggleOn")
                    : t("speakToggleOff")}
                </Button>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              {quickPrompts.map((qp) => (
                <button
                  key={qp}
                  type="button"
                  onClick={() => void sendMessage(qp)}
                  className="rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-emerald-50 hover:border-emerald-300 transition-colors"
                >
                  {qp}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3 min-h-[240px] max-h-[460px] overflow-y-auto rounded-2xl border border-zinc-200/80 bg-zinc-50/70 p-4">
            {messages.length === 0 ? (
              <div className="flex items-center gap-2.5 text-sm text-zinc-500 py-8 justify-center">
                <Bot className="h-5 w-5 text-emerald-700" />
                <span>{t("subtitle")}</span>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col gap-1.5 ${
                    msg.role === "user" ? "items-end" : "items-start"
                  }`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                      msg.role === "user"
                        ? "bg-emerald-700 text-white"
                        : "bg-white border border-zinc-200 text-zinc-900"
                    }`}
                  >
                    <div className="flex items-center gap-1.5 mb-1 text-[11px] opacity-75">
                      {msg.role === "user" ? (
                        <UserIcon className="h-3 w-3" />
                      ) : (
                        <Bot className="h-3 w-3 text-emerald-700" />
                      )}
                      <span>{msg.role === "user" ? "You" : "FutureBuddy"}</span>
                      {msg.role === "assistant" && spokenRepliesSupported ? (
                        <button
                          type="button"
                          onClick={() => speakText(msg.content)}
                          className="ml-auto inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 hover:bg-emerald-50"
                        >
                          <Volume2 className="h-3 w-3" />
                          {t("listenBtn")}
                        </button>
                      ) : null}
                    </div>
                    <p>{msg.content}</p>
                    {msg.toolNames && msg.toolNames.length > 0 ? (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {msg.toolNames.map((toolName, i) => (
                          <span
                            key={`${toolName}-${i}`}
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 font-mono text-[10px] text-emerald-800"
                          >
                            <Wrench className="h-2.5 w-2.5" />
                            {t("toolsUsed")}: {toolName}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  {msg.pendingProposal && draft
                    ? (() => {
                        const built = buildActionProposal({
                          draft,
                          locale,
                          payload: {
                            actionType: "EDIT_GOAL",
                            goalId: msg.pendingProposal.goalId,
                            newTargetTodayInr:
                              msg.pendingProposal.newTargetTodayInr,
                            newYearsToGoal: msg.pendingProposal.newYearsToGoal,
                          },
                        });
                        return (
                          <div className="max-w-[92%]">
                            <ActionApprovalCard
                              proposal={{
                                proposalId: `chat-prop-${msg.id}`,
                                createdAt: "2026-01-01T00:00:00.000Z",
                                actionType: built.actionType,
                                title: built.title,
                                whatSummary: built.whatSummary,
                                whySummary: built.whySummary,
                                requiresOtp: built.requiresOtp,
                                otpReason: built.otpReason,
                                impact: built.impact,
                                risks: built.risks,
                                payload: built.payload,
                              }}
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
                                if (res.plan) setPlan(res.plan);
                                setMessages((prev) => [
                                  ...prev.map((m) =>
                                    m.id === msg.id
                                      ? { ...m, pendingProposal: null }
                                      : m
                                  ),
                                  {
                                    id: `confirmed-${msg.id}`,
                                    role: "assistant",
                                    content: t("proposalConfirmed"),
                                  },
                                ]);
                              }}
                              onRejected={() => {
                                setMessages((prev) =>
                                  prev.map((m) =>
                                    m.id === msg.id
                                      ? { ...m, pendingProposal: null }
                                      : m
                                  )
                                );
                              }}
                            />
                          </div>
                        );
                      })()
                    : null}
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
            className="flex gap-2"
          >
            {voiceInputSupported ? (
              <Button
                type="button"
                variant={listening ? "default" : "outline"}
                aria-label={listening ? t("voiceStop") : t("voiceStart")}
                title={listening ? t("voiceStop") : t("voiceStart")}
                onClick={() => {
                  if (listening) {
                    stopListening();
                  } else {
                    startListening((transcript) =>
                      setInputText((prev) =>
                        prev.trim() ? `${prev} ${transcript}` : transcript
                      )
                    );
                  }
                }}
              >
                {listening ? (
                  <MicOff className="h-4 w-4" />
                ) : (
                  <Mic className="h-4 w-4" />
                )}
              </Button>
            ) : null}
            <Input
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={t("inputPlaceholder")}
              disabled={sending}
            />
            <Button type="submit" disabled={sending || !inputText.trim()}>
              <Send className="h-4 w-4" />
              <span className="hidden sm:inline">{t("send")}</span>
            </Button>
          </form>
          {!voiceInputSupported ? (
            <p className="text-[11px] text-zinc-500">{t("voiceFallback")}</p>
          ) : null}
        </Card>
      </main>

      <footer className="border-t border-zinc-200/80 bg-white">
        <div className="mx-auto max-w-5xl px-4 py-4 text-xs leading-relaxed text-zinc-600 sm:px-6">
          {tCommon("phase1Notice")}
        </div>
      </footer>
    </div>
  );
}
