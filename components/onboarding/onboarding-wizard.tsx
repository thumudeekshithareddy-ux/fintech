"use client";

import * as React from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  ArrowLeft,
  ArrowRight,
  BookmarkCheck,
  Check,
  Lock,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { Link } from "@/i18n/navigation";
import { LanguageSwitcher } from "@/components/language-switcher";
import { PlanSummaryView } from "@/components/onboarding/plan-summary";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { WhyWeAskTooltip } from "@/components/ui/tooltip-why";
import { generatePlan, type GeneratedPlan } from "@/lib/finance";
import {
  formatINR,
  formatINRCompact,
  type SupportedLocale,
} from "@/lib/format/inr";
import {
  consentStepSchema,
  createInitialOnboardingState,
  debtsStepSchema,
  expensesStepSchema,
  goalsStepSchema,
  incomeStepSchema,
  mapOnboardingToPlannerInput,
  onboardingDataSchema,
  riskStepSchema,
  savingsStepSchema,
  type OnboardingDraftState,
} from "@/lib/onboarding/schema";

const DRAFT_STORAGE_KEY = "futurebuddy:onboarding:v1";
const TOTAL_STEPS = 8;

const STEP_KEYS = [
  "consent",
  "income",
  "expenses",
  "debts",
  "savings",
  "goals",
  "risk",
  "summary",
] as const;

function parseNumberInput(value: string): number {
  if (value.trim() === "") return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function OnboardingWizard() {
  const t = useTranslations("onboarding");
  const tCommon = useTranslations("common");
  const tBrand = useTranslations("brand");
  const locale = useLocale() as SupportedLocale;

  const [draft, setDraft] = React.useState<OnboardingDraftState>(
    createInitialOnboardingState
  );
  const [plan, setPlan] = React.useState<GeneratedPlan | null>(null);
  const [resumedNotice, setResumedNotice] = React.useState(false);
  const [savedNotice, setSavedNotice] = React.useState(false);
  const [stepError, setStepError] = React.useState<string | null>(null);

  // Optional Email + OTP sync state
  const [isAuthenticated, setIsAuthenticated] = React.useState(false);
  const [authEmail, setAuthEmail] = React.useState("");
  const [otpSent, setOtpSent] = React.useState(false);
  const [otpCode, setOtpCode] = React.useState("");
  const [devOtpPreview, setDevOtpPreview] = React.useState<string | null>(null);
  const [authStatusMsg, setAuthStatusMsg] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  // Restore saved progress on mount (from DB if authenticated, else consented localStorage)
  React.useEffect(() => {
    let cancelled = false;

    async function hydrate() {
      try {
        const meRes = await fetch("/api/auth/me");
        if (meRes.ok) {
          if (!cancelled) setIsAuthenticated(true);
          const stateRes = await fetch("/api/onboarding/state");
          if (stateRes.ok) {
            const payload = (await stateRes.json()) as {
              draft?: OnboardingDraftState | null;
            };
            if (!cancelled && payload.draft && payload.draft.consentAccepted) {
              setDraft(payload.draft);
              setResumedNotice(true);
              return;
            }
          }
        }
      } catch {
        // Fall back to local consented draft if offline/DB unavailable
      }

      try {
        const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as OnboardingDraftState;
          if (!cancelled && parsed && parsed.consentAccepted) {
            setDraft(parsed);
            if (parsed.currentStep === 7) {
              setPlan(generatePlan(mapOnboardingToPlannerInput(parsed)));
            }
            setResumedNotice(true);
          }
        }
      } catch {
        // Ignore malformed local storage
      }
    }

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, []);

  const persistConsentedDraft = React.useCallback(
    async (nextDraft: OnboardingDraftState, isFinal = false) => {
      if (!nextDraft.consentAccepted) return;
      try {
        window.localStorage.setItem(
          DRAFT_STORAGE_KEY,
          JSON.stringify(nextDraft)
        );
      } catch {
        // Ignore storage quota errors
      }

      if (isAuthenticated) {
        const endpoint = isFinal
          ? "/api/onboarding/complete"
          : "/api/onboarding/save";
        try {
          await fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(nextDraft),
          });
        } catch {
          // Local draft remains preserved
        }
      }
    },
    [isAuthenticated]
  );

  const updateDraft = (
    updater: (prev: OnboardingDraftState) => OnboardingDraftState
  ) => {
    setStepError(null);
    setSavedNotice(false);
    setDraft((prev) => {
      const next = updater(prev);
      if (next.consentAccepted) {
        try {
          window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage quota errors
        }
      }
      return next;
    });
  };

  const validateStep = (
    stepIdx: number,
    state: OnboardingDraftState
  ): string | null => {
    switch (stepIdx) {
      case 0: {
        const res = consentStepSchema.safeParse({
          consentAccepted: state.consentAccepted,
        });
        return res.success ? null : t("consent.consentRequiredError");
      }
      case 1: {
        const res = incomeStepSchema.safeParse(state.income);
        return res.success
          ? null
          : (res.error.issues[0]?.message ?? "Invalid income details");
      }
      case 2: {
        const res = expensesStepSchema.safeParse(state.expenses);
        return res.success
          ? null
          : (res.error.issues[0]?.message ?? "Invalid expense details");
      }
      case 3: {
        const res = debtsStepSchema.safeParse(state.debts);
        return res.success
          ? null
          : (res.error.issues[0]?.message ?? "Invalid loan details");
      }
      case 4: {
        const res = savingsStepSchema.safeParse(state.savings);
        return res.success
          ? null
          : (res.error.issues[0]?.message ?? "Invalid savings details");
      }
      case 5: {
        const res = goalsStepSchema.safeParse(state.goals);
        return res.success
          ? null
          : (res.error.issues[0]?.message ??
              "Please include at least one goal");
      }
      case 6: {
        const res = riskStepSchema.safeParse(state.risk);
        return res.success
          ? null
          : (res.error.issues[0]?.message ?? "Please answer all 6 questions");
      }
      default:
        return null;
    }
  };

  const handleNext = async () => {
    const err = validateStep(draft.currentStep, draft);
    if (err) {
      setStepError(err);
      return;
    }

    const nextStep = Math.min(TOTAL_STEPS - 1, draft.currentStep + 1);
    const nextDraft = { ...draft, currentStep: nextStep };

    if (nextStep === 7) {
      const fullCheck = onboardingDataSchema.safeParse(nextDraft);
      if (!fullCheck.success) {
        setStepError(
          fullCheck.error.issues[0]?.message ?? "Please review your inputs."
        );
        return;
      }
      setIsSubmitting(true);
      const computed = generatePlan(mapOnboardingToPlannerInput(nextDraft));
      setPlan(computed);
      setDraft(nextDraft);
      await persistConsentedDraft(nextDraft, true);
      setIsSubmitting(false);
      return;
    }

    setDraft(nextDraft);
    await persistConsentedDraft(nextDraft, false);
  };

  const handleBack = () => {
    setStepError(null);
    updateDraft((prev) => ({
      ...prev,
      currentStep: Math.max(0, prev.currentStep - 1),
    }));
  };

  const handleSaveAndResume = async () => {
    if (!draft.consentAccepted) {
      setStepError(t("consent.consentRequiredError"));
      return;
    }
    await persistConsentedDraft(draft, false);
    setSavedNotice(true);
  };

  const handleStartFresh = () => {
    try {
      window.localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // Ignore
    }
    setDraft(createInitialOnboardingState());
    setPlan(null);
    setResumedNotice(false);
    setSavedNotice(false);
    setStepError(null);
  };

  const handleSendOtp = async () => {
    setAuthStatusMsg(null);
    setDevOtpPreview(null);
    try {
      const res = await fetch("/api/auth/request-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: authEmail, locale }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        devOtpPreview?: string;
        error?: string;
      };
      if (!res.ok) {
        setAuthStatusMsg(data.error ?? "Could not send code");
        return;
      }
      setOtpSent(true);
      if (data.devOtpPreview) {
        setDevOtpPreview(data.devOtpPreview);
      }
    } catch {
      setAuthStatusMsg("Network error sending code");
    }
  };

  const handleVerifyOtp = async () => {
    setAuthStatusMsg(null);
    if (!draft.consentAccepted) {
      setStepError(t("consent.consentRequiredError"));
      return;
    }
    try {
      const res = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: authEmail,
          code: otpCode,
          locale,
          consentAccepted: true,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setAuthStatusMsg(data.error ?? "Invalid code");
        return;
      }
      setIsAuthenticated(true);
      setOtpSent(false);
    } catch {
      setAuthStatusMsg("Network error verifying code");
    }
  };

  const stepNumber = draft.currentStep + 1;
  const totalExpenses =
    draft.expenses.essentialMonthlyExpensesInr +
    draft.expenses.lifestyleMonthlyExpensesInr;

  return (
    <div className="min-h-screen flex flex-col bg-zinc-50">
      <header className="sticky top-0 z-20 border-b border-zinc-200/80 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-700 text-white font-semibold">
              FB
            </div>
            <div>
              <p className="text-sm font-semibold leading-none text-zinc-900">
                {tBrand("name")}
              </p>
              <p className="mt-0.5 text-xs text-zinc-500 hidden sm:block">
                {t("stepOf", { current: stepNumber, total: TOTAL_STEPS })}
              </p>
            </div>
          </Link>
          <div className="flex items-center gap-2">
            {draft.consentAccepted && draft.currentStep < 7 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleSaveAndResume}
              >
                <BookmarkCheck className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t("saveAndResume")}</span>
              </Button>
            ) : null}
            <LanguageSwitcher />
          </div>
        </div>
        <div className="mx-auto max-w-4xl px-4 pb-3 sm:px-6 space-y-2">
          <Progress
            value={stepNumber}
            max={TOTAL_STEPS}
            label={t("progressLabel")}
          />
          <div className="flex gap-1.5 overflow-x-auto pb-0.5 text-xs">
            {STEP_KEYS.map((key, idx) => {
              const isCurrent = idx === draft.currentStep;
              const isVisited =
                idx <= draft.currentStep &&
                (idx === 0 || draft.consentAccepted);
              return (
                <button
                  key={key}
                  type="button"
                  disabled={!isVisited || idx === 7}
                  onClick={() => {
                    if (isVisited && idx < 7) {
                      updateDraft((prev) => ({ ...prev, currentStep: idx }));
                    }
                  }}
                  className={`shrink-0 rounded-full px-2.5 py-1 font-medium transition-colors ${
                    isCurrent
                      ? "bg-emerald-700 text-white"
                      : isVisited
                        ? "bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                        : "bg-zinc-100 text-zinc-400"
                  }`}
                >
                  {idx + 1}. {t(`steps.${key}`)}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6 sm:px-6 sm:py-8 space-y-5">
        {resumedNotice ? (
          <div className="flex flex-col gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/80 p-3.5 text-sm text-emerald-950 sm:flex-row sm:items-center sm:justify-between">
            <span>{t("resumedBanner")}</span>
            <button
              type="button"
              onClick={handleStartFresh}
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 underline"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {t("startFresh")}
            </button>
          </div>
        ) : null}

        {savedNotice ? (
          <div className="rounded-2xl border border-sky-200 bg-sky-50 p-3.5 text-sm text-sky-950">
            {t("savedToast")}
          </div>
        ) : null}

        {stepError ? (
          <div
            role="alert"
            className="rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-sm font-medium text-rose-900"
          >
            {stepError}
          </div>
        ) : null}

        {/* STEP 0: CONSENT GATE */}
        {draft.currentStep === 0 ? (
          <Card className="space-y-6 p-6">
            <div className="space-y-2">
              <Badge>
                <Lock className="h-3.5 w-3.5" />
                {tCommon("phase1Badge")}
              </Badge>
              <h1 className="text-2xl font-semibold text-zinc-950">
                {t("consent.title")}
              </h1>
              <p className="text-sm text-zinc-600">{t("consent.subtitle")}</p>
            </div>

            <ul className="space-y-3 rounded-2xl bg-zinc-50 p-4 text-sm text-zinc-700">
              <li className="flex gap-2.5">
                <Check className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                <span>{t("consent.point1")}</span>
              </li>
              <li className="flex gap-2.5">
                <Check className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                <span>{t("consent.point2")}</span>
              </li>
              <li className="flex gap-2.5">
                <Check className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                <span>{t("consent.point3")}</span>
              </li>
            </ul>

            <label className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.consentAccepted}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setStepError(null);
                  setDraft((prev) => ({ ...prev, consentAccepted: checked }));
                }}
                className="mt-1 h-4 w-4 rounded border-zinc-300 text-emerald-700 focus:ring-emerald-600"
              />
              <span className="text-sm font-medium leading-relaxed text-zinc-900">
                {t("consent.checkboxLabel")}
              </span>
            </label>

            {/* Optional Email + OTP Sync */}
            <div className="rounded-2xl border border-zinc-200 p-4 space-y-3">
              <div>
                <p className="text-sm font-semibold text-zinc-900">
                  {t("consent.syncHeading")}
                </p>
                <p className="text-xs text-zinc-600 mt-0.5">
                  {t("consent.syncSub")}
                </p>
              </div>

              {isAuthenticated ? (
                <Badge>{t("consent.signedInBadge")}</Badge>
              ) : (
                <div className="space-y-3">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <Label htmlFor="otp-email">
                        {t("consent.emailLabel")}
                      </Label>
                    </div>
                    <WhyWeAskTooltip
                      buttonLabel={t("whyWeAsk")}
                      explanation={t("consent.emailWhy")}
                    />
                    <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                      <Input
                        id="otp-email"
                        type="email"
                        value={authEmail}
                        onChange={(e) => setAuthEmail(e.target.value)}
                        placeholder="you@example.in"
                      />
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={handleSendOtp}
                        disabled={!authEmail.trim()}
                      >
                        {t("consent.sendOtp")}
                      </Button>
                    </div>
                  </div>

                  {otpSent ? (
                    <div className="space-y-2">
                      {devOtpPreview ? (
                        <p className="text-xs font-mono text-emerald-800 bg-emerald-50 rounded-lg px-2.5 py-1.5">
                          {t("consent.devOtpHint", { code: devOtpPreview })}
                        </p>
                      ) : null}
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <Input
                          aria-label={t("consent.otpLabel")}
                          value={otpCode}
                          onChange={(e) => setOtpCode(e.target.value)}
                          placeholder="123456"
                          maxLength={6}
                        />
                        <Button type="button" onClick={handleVerifyOtp}>
                          {t("consent.verifyOtp")}
                        </Button>
                      </div>
                    </div>
                  ) : null}

                  {authStatusMsg ? (
                    <p className="text-xs text-amber-800">{authStatusMsg}</p>
                  ) : null}
                </div>
              )}
            </div>
          </Card>
        ) : null}

        {/* STEP 1: INCOME & EMPLOYMENT */}
        {draft.currentStep === 1 ? (
          <Card className="space-y-5 p-6">
            <div>
              <h1 className="text-xl font-semibold text-zinc-950">
                {t("income.title")}
              </h1>
              <p className="mt-1 text-sm text-zinc-600">
                {t("income.subtitle")}
              </p>
            </div>

            <div className="space-y-4">
              <div>
                <Label htmlFor="display-name">{t("income.nameLabel")}</Label>
                <Input
                  id="display-name"
                  className="mt-1.5"
                  value={draft.income.displayName}
                  placeholder={t("income.namePlaceholder")}
                  onChange={(e) =>
                    updateDraft((prev) => ({
                      ...prev,
                      income: { ...prev.income, displayName: e.target.value },
                    }))
                  }
                />
              </div>

              <div>
                <Label>{t("income.employmentLabel")}</Label>
                <WhyWeAskTooltip
                  buttonLabel={t("whyWeAsk")}
                  explanation={t("income.employmentWhy")}
                />
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {(
                    ["SALARIED", "SELF_EMPLOYED", "FREELANCE", "OTHER"] as const
                  ).map((emp) => {
                    const active = draft.income.employmentType === emp;
                    return (
                      <button
                        key={emp}
                        type="button"
                        onClick={() =>
                          updateDraft((prev) => ({
                            ...prev,
                            income: { ...prev.income, employmentType: emp },
                          }))
                        }
                        className={`rounded-xl border px-3 py-2.5 text-left text-sm font-medium transition-colors ${
                          active
                            ? "border-emerald-700 bg-emerald-50 text-emerald-950"
                            : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                        }`}
                      >
                        {t(`income.employmentTypes.${emp}`)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <Label htmlFor="monthly-income">
                  {t("income.takeHomeLabel")}
                </Label>
                <WhyWeAskTooltip
                  buttonLabel={t("whyWeAsk")}
                  explanation={t("income.takeHomeWhy")}
                />
                <Input
                  id="monthly-income"
                  type="number"
                  min={0}
                  className="mt-1.5"
                  value={draft.income.monthlyTakeHomeInr}
                  onChange={(e) =>
                    updateDraft((prev) => ({
                      ...prev,
                      income: {
                        ...prev.income,
                        monthlyTakeHomeInr: parseNumberInput(e.target.value),
                      },
                    }))
                  }
                />
                <p className="mt-1 text-xs font-mono text-emerald-800">
                  {formatINR(draft.income.monthlyTakeHomeInr, { locale })} (
                  {formatINRCompact(draft.income.monthlyTakeHomeInr, {
                    locale,
                  })}
                  )
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="other-income">
                    {t("income.otherIncomeLabel")}
                  </Label>
                  <Input
                    id="other-income"
                    type="number"
                    min={0}
                    className="mt-1.5"
                    value={draft.income.otherMonthlyIncomeInr}
                    onChange={(e) =>
                      updateDraft((prev) => ({
                        ...prev,
                        income: {
                          ...prev.income,
                          otherMonthlyIncomeInr: parseNumberInput(
                            e.target.value
                          ),
                        },
                      }))
                    }
                  />
                </div>
                <div>
                  <Label htmlFor="income-growth">
                    {t("income.growthLabel")}
                  </Label>
                  <Input
                    id="income-growth"
                    type="number"
                    min={0}
                    max={30}
                    className="mt-1.5"
                    value={draft.income.annualGrowthPct}
                    onChange={(e) =>
                      updateDraft((prev) => ({
                        ...prev,
                        income: {
                          ...prev.income,
                          annualGrowthPct: parseNumberInput(e.target.value),
                        },
                      }))
                    }
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="current-age">{t("income.ageLabel")}</Label>
                  <WhyWeAskTooltip
                    buttonLabel={t("whyWeAsk")}
                    explanation={t("income.ageWhy")}
                  />
                  <Input
                    id="current-age"
                    type="number"
                    min={18}
                    max={85}
                    className="mt-1.5"
                    value={draft.income.currentAge}
                    onChange={(e) =>
                      updateDraft((prev) => ({
                        ...prev,
                        income: {
                          ...prev.income,
                          currentAge: Math.round(
                            parseNumberInput(e.target.value)
                          ),
                        },
                      }))
                    }
                  />
                </div>
                <div>
                  <Label htmlFor="dependents-count">
                    {t("income.dependentsLabel")}
                  </Label>
                  <WhyWeAskTooltip
                    buttonLabel={t("whyWeAsk")}
                    explanation={t("income.dependentsWhy")}
                  />
                  <Input
                    id="dependents-count"
                    type="number"
                    min={0}
                    max={15}
                    className="mt-1.5"
                    value={draft.income.dependentsCount}
                    onChange={(e) =>
                      updateDraft((prev) => ({
                        ...prev,
                        income: {
                          ...prev.income,
                          dependentsCount: Math.round(
                            parseNumberInput(e.target.value)
                          ),
                        },
                      }))
                    }
                  />
                </div>
              </div>
            </div>
          </Card>
        ) : null}

        {/* STEP 2: EXPENSES */}
        {draft.currentStep === 2 ? (
          <Card className="space-y-5 p-6">
            <div>
              <h1 className="text-xl font-semibold text-zinc-950">
                {t("expenses.title")}
              </h1>
              <p className="mt-1 text-sm text-zinc-600">
                {t("expenses.subtitle")}
              </p>
            </div>

            <div className="space-y-4">
              <div>
                <Label htmlFor="essential-expenses">
                  {t("expenses.essentialLabel")}
                </Label>
                <WhyWeAskTooltip
                  buttonLabel={t("whyWeAsk")}
                  explanation={t("expenses.essentialWhy")}
                />
                <Input
                  id="essential-expenses"
                  type="number"
                  min={0}
                  className="mt-1.5"
                  value={draft.expenses.essentialMonthlyExpensesInr}
                  onChange={(e) =>
                    updateDraft((prev) => ({
                      ...prev,
                      expenses: {
                        ...prev.expenses,
                        essentialMonthlyExpensesInr: parseNumberInput(
                          e.target.value
                        ),
                      },
                    }))
                  }
                />
              </div>

              <div>
                <Label htmlFor="lifestyle-expenses">
                  {t("expenses.lifestyleLabel")}
                </Label>
                <Input
                  id="lifestyle-expenses"
                  type="number"
                  min={0}
                  className="mt-1.5"
                  value={draft.expenses.lifestyleMonthlyExpensesInr}
                  onChange={(e) =>
                    updateDraft((prev) => ({
                      ...prev,
                      expenses: {
                        ...prev.expenses,
                        lifestyleMonthlyExpensesInr: parseNumberInput(
                          e.target.value
                        ),
                      },
                    }))
                  }
                />
              </div>

              <div className="rounded-xl bg-emerald-50 p-3.5 text-sm font-medium text-emerald-950">
                {t("expenses.totalPreview", {
                  amount: formatINR(totalExpenses, { locale }),
                })}
              </div>
            </div>
          </Card>
        ) : null}

        {/* STEP 3: DEBTS & EMIs */}
        {draft.currentStep === 3 ? (
          <Card className="space-y-5 p-6">
            <div>
              <h1 className="text-xl font-semibold text-zinc-950">
                {t("debts.title")}
              </h1>
              <p className="mt-1 text-sm text-zinc-600">
                {t("debts.subtitle")}
              </p>
            </div>

            <label className="flex items-center gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.debts.hasNoDebts}
                onChange={(e) =>
                  updateDraft((prev) => ({
                    ...prev,
                    debts: {
                      ...prev.debts,
                      hasNoDebts: e.target.checked,
                    },
                  }))
                }
                className="h-4 w-4 rounded border-zinc-300 text-emerald-700"
              />
              <span className="text-sm font-medium text-zinc-900">
                {t("debts.noDebtsToggle")}
              </span>
            </label>

            {!draft.debts.hasNoDebts ? (
              <div className="space-y-4">
                {draft.debts.debts.map((debt, idx) => (
                  <div
                    key={debt.id}
                    className="rounded-2xl border border-zinc-200 p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Input
                        value={debt.label}
                        placeholder={t("debts.labelPlaceholder")}
                        onChange={(e) =>
                          updateDraft((prev) => {
                            const next = [...prev.debts.debts];
                            next[idx] = { ...debt, label: e.target.value };
                            return {
                              ...prev,
                              debts: { ...prev.debts, debts: next },
                            };
                          })
                        }
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          updateDraft((prev) => ({
                            ...prev,
                            debts: {
                              ...prev.debts,
                              debts: prev.debts.debts.filter(
                                (_, i) => i !== idx
                              ),
                            },
                          }))
                        }
                      >
                        <Trash2 className="h-4 w-4 text-rose-600" />
                      </Button>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <Label>{t("debts.categoryLabel")}</Label>
                        <select
                          value={debt.category}
                          onChange={(e) =>
                            updateDraft((prev) => {
                              const next = [...prev.debts.debts];
                              next[idx] = {
                                ...debt,
                                category: e.target
                                  .value as typeof debt.category,
                              };
                              return {
                                ...prev,
                                debts: { ...prev.debts, debts: next },
                              };
                            })
                          }
                          className="mt-1.5 flex h-11 w-full rounded-xl border border-zinc-300 bg-white px-3 text-sm"
                        >
                          {(
                            [
                              "HOME_LOAN",
                              "EDUCATION_LOAN",
                              "CAR_LOAN",
                              "PERSONAL_LOAN",
                              "CREDIT_CARD",
                              "OTHER",
                            ] as const
                          ).map((cat) => (
                            <option key={cat} value={cat}>
                              {t(`debts.categories.${cat}`)}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <Label>{t("debts.outstandingLabel")}</Label>
                        <Input
                          type="number"
                          min={0}
                          className="mt-1.5"
                          value={debt.outstandingInr}
                          onChange={(e) =>
                            updateDraft((prev) => {
                              const next = [...prev.debts.debts];
                              next[idx] = {
                                ...debt,
                                outstandingInr: parseNumberInput(
                                  e.target.value
                                ),
                              };
                              return {
                                ...prev,
                                debts: { ...prev.debts, debts: next },
                              };
                            })
                          }
                        />
                      </div>
                      <div>
                        <Label>{t("debts.emiLabel")}</Label>
                        <Input
                          type="number"
                          min={0}
                          className="mt-1.5"
                          value={debt.emiInr}
                          onChange={(e) =>
                            updateDraft((prev) => {
                              const next = [...prev.debts.debts];
                              next[idx] = {
                                ...debt,
                                emiInr: parseNumberInput(e.target.value),
                              };
                              return {
                                ...prev,
                                debts: { ...prev.debts, debts: next },
                              };
                            })
                          }
                        />
                      </div>
                      <div>
                        <Label>{t("debts.rateLabel")}</Label>
                        <WhyWeAskTooltip
                          buttonLabel={t("whyWeAsk")}
                          explanation={t("debts.rateWhy")}
                        />
                        <Input
                          type="number"
                          min={0}
                          max={60}
                          step="0.5"
                          className="mt-1.5"
                          value={debt.annualInterestPct}
                          onChange={(e) =>
                            updateDraft((prev) => {
                              const next = [...prev.debts.debts];
                              next[idx] = {
                                ...debt,
                                annualInterestPct: parseNumberInput(
                                  e.target.value
                                ),
                              };
                              return {
                                ...prev,
                                debts: { ...prev.debts, debts: next },
                              };
                            })
                          }
                        />
                      </div>
                      <div>
                        <Label>{t("debts.monthsLabel")}</Label>
                        <Input
                          type="number"
                          min={1}
                          max={480}
                          className="mt-1.5"
                          value={debt.remainingMonths}
                          onChange={(e) =>
                            updateDraft((prev) => {
                              const next = [...prev.debts.debts];
                              next[idx] = {
                                ...debt,
                                remainingMonths: Math.max(
                                  1,
                                  Math.round(parseNumberInput(e.target.value))
                                ),
                              };
                              return {
                                ...prev,
                                debts: { ...prev.debts, debts: next },
                              };
                            })
                          }
                        />
                      </div>
                    </div>
                  </div>
                ))}

                <Button
                  type="button"
                  variant="secondary"
                  onClick={() =>
                    updateDraft((prev) => ({
                      ...prev,
                      debts: {
                        ...prev.debts,
                        debts: [
                          ...prev.debts.debts,
                          {
                            id: `debt-${Date.now()}`,
                            label: "Personal Loan",
                            category: "PERSONAL_LOAN",
                            outstandingInr: 100_000,
                            emiInr: 4_500,
                            annualInterestPct: 14,
                            remainingMonths: 24,
                          },
                        ],
                      },
                    }))
                  }
                >
                  <Plus className="h-4 w-4" />
                  {t("debts.addDebt")}
                </Button>
              </div>
            ) : null}
          </Card>
        ) : null}

        {/* STEP 4: SAVINGS & INVESTMENTS */}
        {draft.currentStep === 4 ? (
          <Card className="space-y-5 p-6">
            <div>
              <h1 className="text-xl font-semibold text-zinc-950">
                {t("savings.title")}
              </h1>
              <p className="mt-1 text-sm text-zinc-600">
                {t("savings.subtitle")}
              </p>
            </div>

            <div className="space-y-4">
              <div>
                <Label htmlFor="emergency-liquid">
                  {t("savings.emergencyLabel")}
                </Label>
                <WhyWeAskTooltip
                  buttonLabel={t("whyWeAsk")}
                  explanation={t("savings.emergencyWhy")}
                />
                <Input
                  id="emergency-liquid"
                  type="number"
                  min={0}
                  className="mt-1.5"
                  value={draft.savings.emergencyLiquidInr}
                  onChange={(e) =>
                    updateDraft((prev) => ({
                      ...prev,
                      savings: {
                        ...prev.savings,
                        emergencyLiquidInr: parseNumberInput(e.target.value),
                      },
                    }))
                  }
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="retirement-savings">
                    {t("savings.retirementLabel")}
                  </Label>
                  <Input
                    id="retirement-savings"
                    type="number"
                    min={0}
                    className="mt-1.5"
                    value={draft.savings.retirementSavingsInr}
                    onChange={(e) =>
                      updateDraft((prev) => ({
                        ...prev,
                        savings: {
                          ...prev.savings,
                          retirementSavingsInr: parseNumberInput(
                            e.target.value
                          ),
                        },
                      }))
                    }
                  />
                </div>
                <div>
                  <Label htmlFor="equity-savings">
                    {t("savings.equityLabel")}
                  </Label>
                  <Input
                    id="equity-savings"
                    type="number"
                    min={0}
                    className="mt-1.5"
                    value={draft.savings.equityInvestmentsInr}
                    onChange={(e) =>
                      updateDraft((prev) => ({
                        ...prev,
                        savings: {
                          ...prev.savings,
                          equityInvestmentsInr: parseNumberInput(
                            e.target.value
                          ),
                        },
                      }))
                    }
                  />
                </div>
              </div>

              <div>
                <Label htmlFor="other-savings">{t("savings.otherLabel")}</Label>
                <Input
                  id="other-savings"
                  type="number"
                  min={0}
                  className="mt-1.5"
                  value={draft.savings.otherInvestmentsInr}
                  onChange={(e) =>
                    updateDraft((prev) => ({
                      ...prev,
                      savings: {
                        ...prev.savings,
                        otherInvestmentsInr: parseNumberInput(e.target.value),
                      },
                    }))
                  }
                />
              </div>

              <div className="pt-2 border-t border-zinc-200 space-y-3">
                <WhyWeAskTooltip
                  buttonLabel={t("whyWeAsk")}
                  explanation={t("savings.insuranceWhy")}
                />
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="term-cover">
                      {t("savings.termLifeLabel")}
                    </Label>
                    <Input
                      id="term-cover"
                      type="number"
                      min={0}
                      className="mt-1.5"
                      value={draft.savings.existingTermLifeCoverInr}
                      onChange={(e) =>
                        updateDraft((prev) => ({
                          ...prev,
                          savings: {
                            ...prev.savings,
                            existingTermLifeCoverInr: parseNumberInput(
                              e.target.value
                            ),
                          },
                        }))
                      }
                    />
                  </div>
                  <div>
                    <Label htmlFor="health-cover">
                      {t("savings.healthCoverLabel")}
                    </Label>
                    <Input
                      id="health-cover"
                      type="number"
                      min={0}
                      className="mt-1.5"
                      value={draft.savings.existingHealthCoverInr}
                      onChange={(e) =>
                        updateDraft((prev) => ({
                          ...prev,
                          savings: {
                            ...prev.savings,
                            existingHealthCoverInr: parseNumberInput(
                              e.target.value
                            ),
                          },
                        }))
                      }
                    />
                  </div>
                </div>
              </div>
            </div>
          </Card>
        ) : null}

        {/* STEP 5: GOALS */}
        {draft.currentStep === 5 ? (
          <Card className="space-y-5 p-6">
            <div>
              <h1 className="text-xl font-semibold text-zinc-950">
                {t("goals.title")}
              </h1>
              <p className="mt-1 text-sm text-zinc-600">
                {t("goals.subtitle")}
              </p>
            </div>

            <div className="space-y-4">
              {draft.goals.goals.map((goal, idx) => (
                <div
                  key={goal.id}
                  className="rounded-2xl border border-zinc-200 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Input
                      value={goal.title}
                      placeholder={t("goals.titlePlaceholder")}
                      onChange={(e) =>
                        updateDraft((prev) => {
                          const next = [...prev.goals.goals];
                          next[idx] = { ...goal, title: e.target.value };
                          return {
                            ...prev,
                            goals: { ...prev.goals, goals: next },
                          };
                        })
                      }
                    />
                    {draft.goals.goals.length > 1 ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          updateDraft((prev) => ({
                            ...prev,
                            goals: {
                              ...prev.goals,
                              goals: prev.goals.goals.filter(
                                (_, i) => i !== idx
                              ),
                            },
                          }))
                        }
                      >
                        <Trash2 className="h-4 w-4 text-rose-600" />
                      </Button>
                    ) : null}
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <Label>{t("goals.categoryLabel")}</Label>
                      <select
                        value={goal.category}
                        onChange={(e) =>
                          updateDraft((prev) => {
                            const next = [...prev.goals.goals];
                            next[idx] = {
                              ...goal,
                              category: e.target.value as typeof goal.category,
                            };
                            return {
                              ...prev,
                              goals: { ...prev.goals, goals: next },
                            };
                          })
                        }
                        className="mt-1.5 flex h-11 w-full rounded-xl border border-zinc-300 bg-white px-3 text-sm"
                      >
                        {(
                          [
                            "HOME",
                            "EDUCATION",
                            "VEHICLE",
                            "TRAVEL",
                            "WEDDING",
                            "OTHER",
                          ] as const
                        ).map((cat) => (
                          <option key={cat} value={cat}>
                            {t(`goals.categories.${cat}`)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <Label>{t("goals.amountLabel")}</Label>
                      <Input
                        type="number"
                        min={1000}
                        className="mt-1.5"
                        value={goal.targetTodayInr}
                        onChange={(e) =>
                          updateDraft((prev) => {
                            const next = [...prev.goals.goals];
                            next[idx] = {
                              ...goal,
                              targetTodayInr: parseNumberInput(e.target.value),
                            };
                            return {
                              ...prev,
                              goals: { ...prev.goals, goals: next },
                            };
                          })
                        }
                      />
                      <p className="mt-1 text-xs font-mono text-emerald-800">
                        {formatINRCompact(goal.targetTodayInr, { locale })}
                      </p>
                    </div>
                    <div>
                      <Label>{t("goals.timelineLabel")}</Label>
                      <Input
                        type="number"
                        min={0.5}
                        max={50}
                        step="0.5"
                        className="mt-1.5"
                        value={goal.yearsToGoal}
                        onChange={(e) =>
                          updateDraft((prev) => {
                            const next = [...prev.goals.goals];
                            next[idx] = {
                              ...goal,
                              yearsToGoal: parseNumberInput(e.target.value),
                            };
                            return {
                              ...prev,
                              goals: { ...prev.goals, goals: next },
                            };
                          })
                        }
                      />
                    </div>
                    <div>
                      <Label>{t("goals.priorityLabel")}</Label>
                      <Input
                        type="number"
                        min={1}
                        max={10}
                        className="mt-1.5"
                        value={goal.priority}
                        onChange={(e) =>
                          updateDraft((prev) => {
                            const next = [...prev.goals.goals];
                            next[idx] = {
                              ...goal,
                              priority: Math.max(
                                1,
                                Math.round(parseNumberInput(e.target.value))
                              ),
                            };
                            return {
                              ...prev,
                              goals: { ...prev.goals, goals: next },
                            };
                          })
                        }
                      />
                    </div>
                    <div>
                      <Label>{t("goals.alreadySavedLabel")}</Label>
                      <Input
                        type="number"
                        min={0}
                        className="mt-1.5"
                        value={goal.existingAllocatedInr}
                        onChange={(e) =>
                          updateDraft((prev) => {
                            const next = [...prev.goals.goals];
                            next[idx] = {
                              ...goal,
                              existingAllocatedInr: parseNumberInput(
                                e.target.value
                              ),
                            };
                            return {
                              ...prev,
                              goals: { ...prev.goals, goals: next },
                            };
                          })
                        }
                      />
                    </div>
                    <div>
                      <Label>{t("goals.stepUpLabel")}</Label>
                      <Input
                        type="number"
                        min={0}
                        max={30}
                        className="mt-1.5"
                        value={goal.annualStepUpPct}
                        onChange={(e) =>
                          updateDraft((prev) => {
                            const next = [...prev.goals.goals];
                            next[idx] = {
                              ...goal,
                              annualStepUpPct: parseNumberInput(e.target.value),
                            };
                            return {
                              ...prev,
                              goals: { ...prev.goals, goals: next },
                            };
                          })
                        }
                      />
                    </div>
                  </div>
                </div>
              ))}

              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  updateDraft((prev) => ({
                    ...prev,
                    goals: {
                      ...prev.goals,
                      goals: [
                        ...prev.goals.goals,
                        {
                          id: `goal-${Date.now()}`,
                          title: "Child Higher Education",
                          category: "EDUCATION",
                          targetTodayInr: 1_000_000,
                          yearsToGoal: 10,
                          priority: prev.goals.goals.length + 1,
                          existingAllocatedInr: 0,
                          annualStepUpPct: 5,
                        },
                      ],
                    },
                  }))
                }
              >
                <Plus className="h-4 w-4" />
                {t("goals.addGoal")}
              </Button>

              <div className="rounded-2xl border border-zinc-200 p-4 space-y-3">
                <label className="flex items-center gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.goals.includeRetirement}
                    onChange={(e) =>
                      updateDraft((prev) => ({
                        ...prev,
                        goals: {
                          ...prev.goals,
                          includeRetirement: e.target.checked,
                        },
                      }))
                    }
                    className="h-4 w-4 rounded border-zinc-300 text-emerald-700"
                  />
                  <span className="text-sm font-medium text-zinc-900">
                    {t("goals.includeRetirement")}
                  </span>
                </label>

                {draft.goals.includeRetirement ? (
                  <div className="max-w-xs">
                    <Label htmlFor="retirement-age">
                      {t("goals.retirementAgeLabel")}
                    </Label>
                    <Input
                      id="retirement-age"
                      type="number"
                      min={40}
                      max={80}
                      className="mt-1.5"
                      value={draft.goals.retirementAge}
                      onChange={(e) =>
                        updateDraft((prev) => ({
                          ...prev,
                          goals: {
                            ...prev.goals,
                            retirementAge: Math.round(
                              parseNumberInput(e.target.value)
                            ),
                          },
                        }))
                      }
                    />
                  </div>
                ) : null}
              </div>
            </div>
          </Card>
        ) : null}

        {/* STEP 6: 6-QUESTION RISK QUESTIONNAIRE */}
        {draft.currentStep === 6 ? (
          <Card className="space-y-6 p-6">
            <div>
              <h1 className="text-xl font-semibold text-zinc-950">
                {t("risk.title")}
              </h1>
              <p className="mt-1 text-sm text-zinc-600">{t("risk.subtitle")}</p>
            </div>

            <div className="space-y-5">
              <div>
                <Label htmlFor="risk-horizon">{t("risk.q1")}</Label>
                <Input
                  id="risk-horizon"
                  type="number"
                  min={0.5}
                  max={50}
                  step="0.5"
                  className="mt-2 max-w-xs"
                  value={draft.risk.horizonYears}
                  onChange={(e) =>
                    updateDraft((prev) => ({
                      ...prev,
                      risk: {
                        ...prev.risk,
                        horizonYears: parseNumberInput(e.target.value),
                      },
                    }))
                  }
                />
              </div>

              {(
                [
                  {
                    key: "incomeStabilityScore",
                    question: "q2",
                    scale: "incomeStability",
                  },
                  {
                    key: "drawdownComfortScore",
                    question: "q3",
                    scale: "drawdown",
                  },
                  {
                    key: "investingExperienceScore",
                    question: "q4",
                    scale: "experience",
                  },
                  {
                    key: "emergencyReadinessScore",
                    question: "q5",
                    scale: "emergency",
                  },
                  {
                    key: "timelineFlexibilityScore",
                    question: "q6",
                    scale: "flexibility",
                  },
                ] as const
              ).map((item) => {
                const options = t.raw(
                  `risk.scale1to5.${item.scale}`
                ) as string[];
                const currentVal = draft.risk[item.key];
                return (
                  <div key={item.key} className="space-y-2">
                    <Label>{t(`risk.${item.question}`)}</Label>
                    <div className="grid gap-2 sm:grid-cols-5">
                      {options.map((labelText, index) => {
                        const scoreValue = index + 1;
                        const active = currentVal === scoreValue;
                        return (
                          <button
                            key={scoreValue}
                            type="button"
                            onClick={() =>
                              updateDraft((prev) => ({
                                ...prev,
                                risk: { ...prev.risk, [item.key]: scoreValue },
                              }))
                            }
                            className={`rounded-xl border p-2.5 text-left text-xs leading-snug transition-colors ${
                              active
                                ? "border-emerald-700 bg-emerald-50 font-semibold text-emerald-950"
                                : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                            }`}
                          >
                            {labelText}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        ) : null}

        {/* STEP 7: PLAN SUMMARY FROM generatePlan() */}
        {draft.currentStep === 7 && plan ? (
          <PlanSummaryView
            plan={plan}
            onEditAnswers={() =>
              updateDraft((prev) => ({ ...prev, currentStep: 1 }))
            }
          />
        ) : null}

        {/* Step Navigation Footer */}
        {draft.currentStep < 7 ? (
          <div className="flex items-center justify-between gap-3 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={handleBack}
              disabled={draft.currentStep === 0 || isSubmitting}
            >
              <ArrowLeft className="h-4 w-4" />
              {t("back")}
            </Button>
            <Button type="button" onClick={handleNext} disabled={isSubmitting}>
              {draft.currentStep === 6 ? t("generatePlanBtn") : t("next")}
              <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
        ) : null}
      </main>

      <footer className="border-t border-zinc-200/80 bg-white">
        <div className="mx-auto max-w-4xl px-4 py-4 text-xs leading-relaxed text-zinc-600 sm:px-6">
          {tCommon("phase1Notice")}
        </div>
      </footer>
    </div>
  );
}
