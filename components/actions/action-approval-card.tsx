"use client";

import * as React from "react";
import { useLocale } from "next-intl";
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import type { ActionProposalRequest } from "@/lib/actions/proposals";
import type { GeneratedPlan } from "@/lib/finance";
import { formatINRCompact, type SupportedLocale } from "@/lib/format/inr";
import type { OnboardingDraftState } from "@/lib/onboarding/schema";

const ACTION_LOG_STORAGE_KEY = "futurebuddy:actions-log:v1";

export interface ActionProposalCardData {
  proposalId: string;
  createdAt: string;
  actionType: ActionProposalRequest["actionType"];
  title: string;
  whatSummary: string;
  whySummary: string;
  requiresOtp: boolean;
  otpReason: string | null;
  impact: {
    healthScoreBefore: number;
    healthScoreAfter: number;
    monthlySurplusBeforeInr: number;
    monthlySurplusAfterInr: number;
    requiredBaseSipBeforeInr: number;
    requiredBaseSipAfterInr: number;
    emergencyGapBeforeInr: number;
    emergencyGapAfterInr: number;
    details: string[];
  };
  risks: string[];
  payload: ActionProposalRequest;
}

interface ActionApprovalCardProps {
  proposal: ActionProposalCardData;
  onboardingDraft?: OnboardingDraftState | null;
  onApproved?: (result: {
    updatedDraft?: OnboardingDraftState;
    plan?: GeneratedPlan;
    newMonthlySavingTargetInr?: number;
    decidedAt: string;
    afterVersionId?: string | null;
  }) => void;
  onRejected?: (decidedAt: string) => void;
}

export function ActionApprovalCard({
  proposal,
  onboardingDraft,
  onApproved,
  onRejected,
}: ActionApprovalCardProps) {
  const locale = useLocale() as SupportedLocale;
  const [status, setStatus] = React.useState<
    "PENDING" | "APPROVED" | "REJECTED"
  >("PENDING");
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const [otpEmail, setOtpEmail] = React.useState("demo@futurebuddy.in");
  const [otpSent, setOtpSent] = React.useState(false);
  const [otpToken, setOtpToken] = React.useState<string | undefined>(undefined);
  const [devOtpPreview, setDevOtpPreview] = React.useState<string | null>(null);
  const [otpCode, setOtpCode] = React.useState("");
  const [decisionInfo, setDecisionInfo] = React.useState<string | null>(null);

  const persistLocalAudit = (entry: Record<string, unknown>) => {
    try {
      const raw = window.localStorage.getItem(ACTION_LOG_STORAGE_KEY);
      const prev = raw ? (JSON.parse(raw) as unknown[]) : [];
      const next = [entry, ...prev].slice(0, 30);
      window.localStorage.setItem(ACTION_LOG_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage error
    }
  };

  const handleRequestOtp = async () => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/actions/otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: otpEmail.trim(),
          locale: locale === "hi" || locale === "te" ? locale : "en",
          purpose: "ACTION_APPROVAL",
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        otpToken?: string;
        devOtpPreview?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setErrorMsg(data.error ?? "Unable to send verification OTP.");
        return;
      }
      setOtpSent(true);
      setOtpToken(data.otpToken);
      setDevOtpPreview(data.devOtpPreview ?? null);
    } catch {
      setErrorMsg("Unable to reach OTP service.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecide = async (decision: "APPROVED" | "REJECTED") => {
    setErrorMsg(null);
    if (
      decision === "APPROVED" &&
      proposal.requiresOtp &&
      otpCode.trim().length !== 6
    ) {
      setErrorMsg("Please request and enter the 6-digit OTP first.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/actions/decide", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proposalId: proposal.proposalId,
          decision,
          confirmed: decision === "APPROVED",
          locale: locale === "hi" || locale === "te" ? locale : "en",
          proposal: proposal.payload,
          onboardingDraft: onboardingDraft ?? undefined,
          otpCode:
            decision === "APPROVED" && proposal.requiresOtp
              ? otpCode.trim()
              : undefined,
          otpEmail:
            decision === "APPROVED" && proposal.requiresOtp
              ? otpEmail.trim()
              : undefined,
          otpToken:
            decision === "APPROVED" && proposal.requiresOtp
              ? otpToken
              : undefined,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        status?: "APPROVED" | "REJECTED";
        decidedAt?: string;
        otpVerifiedAt?: string | null;
        afterVersionId?: string | null;
        updatedDraft?: OnboardingDraftState;
        plan?: GeneratedPlan;
        newMonthlySavingTargetInr?: number;
        error?: string;
      };

      if (!res.ok || !data.ok) {
        setErrorMsg(data.error ?? "Action could not be completed.");
        return;
      }

      const timestamp = data.decidedAt ?? new Date().toISOString();
      persistLocalAudit({
        proposalId: proposal.proposalId,
        title: proposal.title,
        actionType: proposal.actionType,
        decision,
        requiresOtp: proposal.requiresOtp,
        otpVerifiedAt: data.otpVerifiedAt ?? null,
        decidedAt: timestamp,
        afterVersionId: data.afterVersionId ?? null,
      });

      setStatus(decision);
      setDecisionInfo(
        `${decision} at ${new Date(timestamp).toLocaleTimeString()}${
          data.afterVersionId
            ? ` · Snapshot ${data.afterVersionId.slice(-6)}`
            : ""
        }`
      );

      if (decision === "APPROVED") {
        onApproved?.({
          updatedDraft: data.updatedDraft,
          plan: data.plan,
          newMonthlySavingTargetInr: data.newMonthlySavingTargetInr,
          decidedAt: timestamp,
          afterVersionId: data.afterVersionId,
        });
      } else {
        onRejected?.(timestamp);
      }
    } catch {
      setErrorMsg("Unable to record decision.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card className="p-4 border-emerald-200 bg-white space-y-3 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-700" />
          <p className="text-sm font-semibold text-zinc-900">
            {proposal.title}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {proposal.requiresOtp ? (
            <Badge variant="warning">OTP Required</Badge>
          ) : (
            <Badge variant="neutral">Confirm Required</Badge>
          )}
          <Badge
            variant={
              status === "APPROVED"
                ? "success"
                : status === "REJECTED"
                  ? "danger"
                  : "neutral"
            }
          >
            {status}
          </Badge>
        </div>
      </div>

      <div className="grid gap-2 text-xs text-zinc-700 sm:grid-cols-2">
        <div className="rounded-xl bg-zinc-50 border border-zinc-200 p-2.5">
          <p className="font-semibold text-zinc-900">What changes</p>
          <p className="mt-1">{proposal.whatSummary}</p>
        </div>
        <div className="rounded-xl bg-zinc-50 border border-zinc-200 p-2.5">
          <p className="font-semibold text-zinc-900">Why</p>
          <p className="mt-1">{proposal.whySummary}</p>
        </div>
      </div>

      <div className="rounded-xl bg-emerald-50/60 border border-emerald-200 p-3 text-xs space-y-1.5">
        <p className="font-semibold text-emerald-950">
          Impact (Deterministic Before → After)
        </p>
        <div className="grid gap-2 sm:grid-cols-3 text-emerald-900">
          <span>
            Health Score: {proposal.impact.healthScoreBefore} →{" "}
            <strong>{proposal.impact.healthScoreAfter}/100</strong>
          </span>
          <span>
            Monthly Surplus:{" "}
            {formatINRCompact(proposal.impact.monthlySurplusBeforeInr, {
              locale,
            })}{" "}
            →{" "}
            <strong>
              {formatINRCompact(proposal.impact.monthlySurplusAfterInr, {
                locale,
              })}
            </strong>
          </span>
          <span>
            Required SIP:{" "}
            {formatINRCompact(proposal.impact.requiredBaseSipBeforeInr, {
              locale,
            })}{" "}
            →{" "}
            <strong>
              {formatINRCompact(proposal.impact.requiredBaseSipAfterInr, {
                locale,
              })}
              /mo
            </strong>
          </span>
        </div>
        {proposal.impact.details.map((d) => (
          <p key={d} className="text-emerald-900">
            • {d}
          </p>
        ))}
      </div>

      <div className="rounded-xl bg-amber-50 border border-amber-200 p-2.5 text-xs text-amber-950 space-y-1">
        <p className="font-semibold flex items-center gap-1.5">
          <AlertTriangle className="h-3.5 w-3.5 text-amber-700" />
          Risks & Assumptions
        </p>
        {proposal.risks.map((r) => (
          <p key={r}>• {r}</p>
        ))}
        {proposal.otpReason ? (
          <p className="font-medium text-amber-900">• {proposal.otpReason}</p>
        ) : null}
      </div>

      {status === "PENDING" && proposal.requiresOtp ? (
        <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 space-y-2.5">
          <p className="text-xs font-semibold text-zinc-900 flex items-center gap-1.5">
            <KeyRound className="h-3.5 w-3.5 text-emerald-700" />
            Step-Up Verification (6-Digit Email OTP)
          </p>
          <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
            <div className="flex-1">
              <Label htmlFor={`otp-email-${proposal.proposalId}`}>
                Verification email
              </Label>
              <Input
                id={`otp-email-${proposal.proposalId}`}
                type="email"
                value={otpEmail}
                onChange={(e) => setOtpEmail(e.target.value)}
                disabled={submitting || otpSent}
              />
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void handleRequestOtp()}
              disabled={submitting || !otpEmail.trim()}
            >
              {otpSent ? "Resend OTP" : "Send OTP"}
            </Button>
          </div>

          {otpSent ? (
            <div className="space-y-1.5">
              {devOtpPreview ? (
                <p className="text-[11px] font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1">
                  Dev/Preview OTP: <strong>{devOtpPreview}</strong>
                </p>
              ) : null}
              <div>
                <Label htmlFor={`otp-code-${proposal.proposalId}`}>
                  Enter 6-digit OTP
                </Label>
                <Input
                  id={`otp-code-${proposal.proposalId}`}
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="6-digit code"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                />
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {errorMsg ? (
        <p className="text-xs font-medium text-rose-700">{errorMsg}</p>
      ) : null}

      {status === "PENDING" ? (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            disabled={
              submitting ||
              (proposal.requiresOtp && otpCode.trim().length !== 6)
            }
            onClick={() => void handleDecide("APPROVED")}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            Confirm & log change
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={submitting}
            onClick={() => void handleDecide("REJECTED")}
          >
            <XCircle className="h-3.5 w-3.5" />
            Reject
          </Button>
        </div>
      ) : (
        <p className="text-xs font-medium text-emerald-800">{decisionInfo}</p>
      )}
    </Card>
  );
}
