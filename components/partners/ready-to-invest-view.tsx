"use client";

import * as React from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  Building2,
  CheckCircle2,
  FileCheck2,
  Landmark,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { Link } from "@/i18n/navigation";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { formatINR, type SupportedLocale } from "@/lib/format/inr";
import type { OnboardingDraftState } from "@/lib/onboarding/schema";

const DRAFT_STORAGE_KEY = "futurebuddy:onboarding:v1";

export function ReadyToInvestView() {
  const locale = useLocale() as SupportedLocale;
  const tBrand = useTranslations("brand");
  const tNav = useTranslations("nav");
  const tCommon = useTranslations("common");

  const [consentAccepted, setConsentAccepted] = React.useState(false);
  const [busyStep, setBusyStep] = React.useState<string | null>(null);
  const [kycResult, setKycResult] = React.useState<Record<
    string,
    unknown
  > | null>(null);
  const [aaResult, setAaResult] = React.useState<Record<
    string,
    unknown
  > | null>(null);
  const [mandateResult, setMandateResult] = React.useState<Record<
    string,
    unknown
  > | null>(null);
  const [sipResult, setSipResult] = React.useState<{
    orderPreviewId?: string;
    monthlySipTotalInr?: number;
    status?: string;
    allocatedCategories?: Array<{
      goalTitle: string;
      assetMixLabel: string;
      monthlyAmountInr: number;
    }>;
  } | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const runStep = async (
    step: "KYC" | "ACCOUNT_AGGREGATOR" | "MANDATE" | "SIP_PREVIEW"
  ) => {
    if (!consentAccepted) {
      setErrorMsg(
        "Please accept the Partner Sandbox preview consent above first."
      );
      return;
    }
    setErrorMsg(null);
    setBusyStep(step);
    try {
      let draft: OnboardingDraftState | undefined;
      try {
        const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
        if (raw) draft = JSON.parse(raw) as OnboardingDraftState;
      } catch {
        // Ignore
      }
      const res = await fetch("/api/partners/sandbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          consentAccepted: true,
          step,
          onboardingDraft: draft,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        result?: Record<string, unknown>;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.result) {
        setErrorMsg(data.error ?? "Unable to run partner sandbox step.");
        return;
      }

      if (step === "KYC") setKycResult(data.result);
      if (step === "ACCOUNT_AGGREGATOR") setAaResult(data.result);
      if (step === "MANDATE") setMandateResult(data.result);
      if (step === "SIP_PREVIEW") {
        setSipResult(data.result as typeof sipResult);
      }
    } finally {
      setBusyStep(null);
    }
  };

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
                href="/chat"
                className="rounded-lg px-3 py-1.5 text-zinc-600 hover:bg-zinc-100"
              >
                {tNav("chat")}
              </Link>
              <Link
                href="/invest-preview"
                className="rounded-lg bg-emerald-50 px-3 py-1.5 text-emerald-800"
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

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 space-y-6">
        <div>
          <Badge className="mb-2">
            <ShieldCheck className="h-3.5 w-3.5" />
            Phase 2 Architecture Preview · Mock Sandbox Only
          </Badge>
          <h1 className="text-2xl font-semibold text-zinc-950">
            Ready to Invest — Licensed Partner Flow Preview
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            Explore how FutureBuddy hands off approved goal allocations to a
            registered partner for KYC, Account Aggregator verification, bank
            mandates, and SIP setup.
          </p>
        </div>

        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 flex gap-3 items-start">
          <ShieldAlert className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">
              No Real Money Movement · Mock Providers Only
            </p>
            <p>
              All execution in production will be carried out exclusively by a
              SEBI-registered / licensed partner with your explicit OTP and
              mandate confirmation. This preview uses deterministic mock
              interfaces in <code>/lib/partners</code> and executes no real
              payments or fund orders.
            </p>
          </div>
        </div>

        <Card className="p-4 sm:p-5">
          <label className="flex items-start gap-3 cursor-pointer text-sm text-zinc-800">
            <input
              type="checkbox"
              checked={consentAccepted}
              onChange={(e) => setConsentAccepted(e.target.checked)}
              className="mt-1 h-4 w-4 accent-emerald-700"
            />
            <span>
              I understand this is a{" "}
              <strong>mock Phase 1 sandbox preview</strong> with zero money
              movement, and consent to logging my{" "}
              <code>PHASE2_PARTNER_HANDOFF</code> preview check.
            </span>
          </label>
          {errorMsg ? (
            <p className="mt-2 text-xs font-medium text-rose-700">{errorMsg}</p>
          ) : null}
        </Card>

        <div className="grid gap-4 md:grid-cols-2">
          <Card className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base flex items-center gap-2">
                <FileCheck2 className="h-4 w-4 text-emerald-700" />
                1. KYC Readiness (Mock CKYC)
              </CardTitle>
              <Badge variant={kycResult ? "success" : "neutral"}>
                {kycResult ? "VERIFIED_MOCK" : "Pending"}
              </Badge>
            </div>
            <p className="text-xs text-zinc-600">
              Checks illustrative CKYC status through{" "}
              <code>MockKycProvider</code>.
            </p>
            <Button
              type="button"
              size="sm"
              disabled={busyStep === "KYC"}
              onClick={() => void runStep("KYC")}
            >
              Run mock KYC check
            </Button>
            {kycResult ? (
              <p className="text-xs font-mono bg-zinc-50 border border-zinc-200 rounded-lg p-2.5">
                Ref: {String(kycResult.referenceId)} ·{" "}
                {String(kycResult.ckycMaskedNumber)}
              </p>
            ) : null}
          </Card>

          <Card className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base flex items-center gap-2">
                <Building2 className="h-4 w-4 text-emerald-700" />
                2. Account Aggregator Fetch (Mock)
              </CardTitle>
              <Badge variant={aaResult ? "success" : "neutral"}>
                {aaResult ? "Fetched (Mock)" : "Pending"}
              </Badge>
            </div>
            <p className="text-xs text-zinc-600">
              Simulates an RBI-regulated Account Aggregator consent handle &
              balance snapshot.
            </p>
            <Button
              type="button"
              size="sm"
              disabled={busyStep === "ACCOUNT_AGGREGATOR"}
              onClick={() => void runStep("ACCOUNT_AGGREGATOR")}
            >
              Simulate AA balance fetch
            </Button>
            {aaResult ? (
              <p className="text-xs font-mono bg-zinc-50 border border-zinc-200 rounded-lg p-2.5">
                Handle:{" "}
                {String(
                  (aaResult.consent as { consentHandleId?: string })
                    ?.consentHandleId ?? "MOCK-AA"
                )}{" "}
                · Linked Accounts:{" "}
                {String(
                  (aaResult.summary as { linkedAccountsCount?: number })
                    ?.linkedAccountsCount ?? 2
                )}
              </p>
            ) : null}
          </Card>

          <Card className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base flex items-center gap-2">
                <Landmark className="h-4 w-4 text-emerald-700" />
                3. Bank E-Mandate Preview (Mock)
              </CardTitle>
              <Badge variant={mandateResult ? "success" : "neutral"}>
                {mandateResult ? "READY_MOCK" : "Pending"}
              </Badge>
            </div>
            <p className="text-xs text-zinc-600">
              Generates an illustrative recurring mandate reference with no bank
              redirect.
            </p>
            <Button
              type="button"
              size="sm"
              disabled={busyStep === "MANDATE"}
              onClick={() => void runStep("MANDATE")}
            >
              Preview e-mandate limit
            </Button>
            {mandateResult ? (
              <p className="text-xs font-mono bg-zinc-50 border border-zinc-200 rounded-lg p-2.5">
                UMRN Preview: {String(mandateResult.mandateRefId)} · Cap:{" "}
                {formatINR(Number(mandateResult.maxLimitInr ?? 25000), {
                  locale,
                })}
                /mo
              </p>
            ) : null}
          </Card>

          <Card className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                4. SIP Execution Handoff Preview (Mock)
              </CardTitle>
              <Badge variant={sipResult ? "success" : "neutral"}>
                {sipResult ? "SIMULATED_ONLY" : "Pending"}
              </Badge>
            </div>
            <p className="text-xs text-zinc-600">
              Maps your goal SIP targets to illustrative partner buckets—zero
              specific fund picks or orders placed.
            </p>
            <Button
              type="button"
              size="sm"
              disabled={busyStep === "SIP_PREVIEW"}
              onClick={() => void runStep("SIP_PREVIEW")}
            >
              Generate mock SIP preview
            </Button>
            {sipResult ? (
              <div className="text-xs bg-zinc-50 border border-zinc-200 rounded-lg p-2.5 space-y-1">
                <p className="font-mono font-semibold">
                  Order Preview: {sipResult.orderPreviewId} · Total:{" "}
                  {formatINR(sipResult.monthlySipTotalInr ?? 0, { locale })}/mo
                </p>
                {(sipResult.allocatedCategories ?? []).map((a) => (
                  <p key={a.goalTitle}>
                    • {a.goalTitle}: {formatINR(a.monthlyAmountInr, { locale })}
                    /mo ({a.assetMixLabel})
                  </p>
                ))}
              </div>
            ) : null}
          </Card>
        </div>
      </main>

      <footer className="border-t border-zinc-200/80 bg-white">
        <div className="mx-auto max-w-5xl px-4 py-4 text-xs text-zinc-600 sm:px-6">
          {tCommon("phase1Notice")}
        </div>
      </footer>
    </div>
  );
}
