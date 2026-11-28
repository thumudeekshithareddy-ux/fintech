"use client";

import * as React from "react";
import { useLocale, useTranslations } from "next-intl";
import { Bell, Download, KeyRound, ShieldCheck, Trash2 } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import type { SupportedLocale } from "@/lib/format/inr";

const DRAFT_STORAGE_KEY = "futurebuddy:onboarding:v1";
const PREFS_STORAGE_KEY = "futurebuddy:prefs:v1";
const SCENARIOS_STORAGE_KEY = "futurebuddy:scenarios:v1";
const SNAPSHOT_STORAGE_KEY = "futurebuddy:health-snapshots:v1";
const ACTION_LOG_STORAGE_KEY = "futurebuddy:actions-log:v1";
const SETTINGS_LOCAL_KEY = "futurebuddy:settings:v1";

type ConsentPurposeKey =
  | "PLANNING_DATA_PROCESSING"
  | "PRIVACY_TERMS"
  | "NOTIFICATIONS_EMAIL"
  | "PHASE2_PARTNER_HANDOFF";

interface ConsentItem {
  purpose: ConsentPurposeKey;
  title: string;
  description: string;
  granted: boolean;
}

interface NotificationPrefsState {
  notifyMonthlyReview: boolean;
  notifyCheckInReminder: boolean;
  notifyOffTrackAlert: boolean;
  notifyTaxDeadline: boolean;
  notifyEmailChannel: boolean;
  notifyInAppChannel: boolean;
}

interface ActionAuditEntry {
  proposalId?: string;
  id?: string;
  title: string;
  actionType: string;
  decision?: string;
  status?: string;
  decidedAt?: string | null;
  requiresOtp?: boolean;
  afterVersionId?: string | null;
}

export function SettingsView() {
  const locale = useLocale() as SupportedLocale;
  const tBrand = useTranslations("brand");
  const tNav = useTranslations("nav");
  const tCommon = useTranslations("common");

  const [authenticated, setAuthenticated] = React.useState(false);
  const [consents, setConsents] = React.useState<ConsentItem[]>([
    {
      purpose: "PLANNING_DATA_PROCESSING",
      title: "Financial Planning Data Processing",
      description:
        "Allow FutureBuddy to store and compute deterministic cash flow, SIP, and health score plans.",
      granted: true,
    },
    {
      purpose: "PRIVACY_TERMS",
      title: "Privacy Terms & Explicit Consent Logging",
      description:
        "Acknowledge Phase 1 educational boundaries, AES-256-GCM field encryption, and consent audit logging.",
      granted: true,
    },
    {
      purpose: "NOTIFICATIONS_EMAIL",
      title: "Scheduled Email Reminders",
      description:
        "Receive monthly check-in, off-track saving alert, and March 31 tax deadline reminders by email.",
      granted: true,
    },
    {
      purpose: "PHASE2_PARTNER_HANDOFF",
      title: "Partner Sandbox Preview Handoff",
      description:
        "Optional consent for testing Phase 2 mock KYC, Account Aggregator, e-mandate, and SIP previews.",
      granted: false,
    },
  ]);

  const [prefs, setPrefs] = React.useState<NotificationPrefsState>({
    notifyMonthlyReview: true,
    notifyCheckInReminder: true,
    notifyOffTrackAlert: true,
    notifyTaxDeadline: true,
    notifyEmailChannel: true,
    notifyInAppChannel: true,
  });

  const [actionHistory, setActionHistory] = React.useState<ActionAuditEntry[]>(
    []
  );
  const [notificationsInbox, setNotificationsInbox] = React.useState<
    Array<{
      id: string;
      type: string;
      channel: string;
      titleKey: string;
      bodyParamsJson?: { headline?: string; message?: string };
      createdAt: string;
    }>
  >([]);
  const [statusMsg, setStatusMsg] = React.useState<string | null>(null);

  // Delete-my-data state
  const [deleteEmail, setDeleteEmail] = React.useState("demo@futurebuddy.in");
  const [deletePhrase, setDeletePhrase] = React.useState("");
  const [deleteOtpSent, setDeleteOtpSent] = React.useState(false);
  const [deleteOtpToken, setDeleteOtpToken] = React.useState<
    string | undefined
  >(undefined);
  const [deleteDevOtp, setDeleteDevOtp] = React.useState<string | null>(null);
  const [deleteOtpCode, setDeleteOtpCode] = React.useState("");
  const [deleteStatus, setDeleteStatus] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    async function loadSettings() {
      try {
        const rawLocal = window.localStorage.getItem(SETTINGS_LOCAL_KEY);
        if (rawLocal) {
          const parsed = JSON.parse(rawLocal) as {
            consents?: Record<string, boolean>;
            prefs?: NotificationPrefsState;
          };
          if (!cancelled && parsed.consents) {
            setConsents((prev) =>
              prev.map((c) => ({
                ...c,
                granted: parsed.consents?.[c.purpose] ?? c.granted,
              }))
            );
          }
          if (!cancelled && parsed.prefs) {
            setPrefs(parsed.prefs);
          }
        }
        const rawActions = window.localStorage.getItem(ACTION_LOG_STORAGE_KEY);
        if (rawActions && !cancelled) {
          setActionHistory(JSON.parse(rawActions) as ActionAuditEntry[]);
        }
      } catch {
        // Ignore storage read errors
      }

      try {
        const [res, notifRes] = await Promise.all([
          fetch("/api/privacy/consents"),
          fetch("/api/notifications"),
        ]);
        if (res.ok) {
          const data = (await res.json()) as {
            authenticated?: boolean;
            consents?: Array<{ purpose: string; granted: boolean }>;
            actionProposals?: ActionAuditEntry[];
            preferences?: NotificationPrefsState;
          };
          if (!cancelled && data.authenticated) {
            setAuthenticated(true);
            if (Array.isArray(data.consents) && data.consents.length > 0) {
              const latestByPurpose = new Map<string, boolean>();
              for (const row of data.consents) {
                if (!latestByPurpose.has(row.purpose)) {
                  latestByPurpose.set(row.purpose, row.granted);
                }
              }
              setConsents((prev) =>
                prev.map((c) => ({
                  ...c,
                  granted: latestByPurpose.get(c.purpose) ?? c.granted,
                }))
              );
            }
            if (Array.isArray(data.actionProposals)) {
              setActionHistory(data.actionProposals);
            }
            if (data.preferences) {
              setPrefs(data.preferences);
            }
          }
        }
        if (notifRes.ok) {
          const nData = (await notifRes.json()) as {
            notifications?: Array<{
              id: string;
              type: string;
              channel: string;
              titleKey: string;
              bodyParamsJson?: { headline?: string; message?: string };
              createdAt: string;
            }>;
          };
          if (!cancelled && Array.isArray(nData.notifications)) {
            setNotificationsInbox(nData.notifications);
          }
        }
      } catch {
        // Offline / unauthenticated local fallback
      }
    }
    void loadSettings();
    return () => {
      cancelled = true;
    };
  }, []);

  const persistLocalSettings = (
    nextConsents: ConsentItem[],
    nextPrefs: NotificationPrefsState
  ) => {
    try {
      const consentMap: Record<string, boolean> = {};
      for (const c of nextConsents) {
        consentMap[c.purpose] = c.granted;
      }
      window.localStorage.setItem(
        SETTINGS_LOCAL_KEY,
        JSON.stringify({ consents: consentMap, prefs: nextPrefs })
      );
    } catch {
      // Ignore quota errors
    }
  };

  const handleToggleConsent = async (item: ConsentItem) => {
    const nextGranted = !item.granted;
    const nextConsents = consents.map((c) =>
      c.purpose === item.purpose ? { ...c, granted: nextGranted } : c
    );
    setConsents(nextConsents);
    persistLocalSettings(nextConsents, prefs);
    setStatusMsg(
      `${item.title} ${nextGranted ? "granted" : "revoked"} and logged.`
    );

    try {
      await fetch("/api/privacy/consents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "consent",
          purpose: item.purpose,
          scope: item.title,
          granted: nextGranted,
        }),
      });
    } catch {
      // Ignore network errors in local preview
    }
  };

  const handleSavePrefs = async (nextPrefs: NotificationPrefsState) => {
    setPrefs(nextPrefs);
    persistLocalSettings(consents, nextPrefs);
    setStatusMsg("Notification preferences updated.");
    try {
      await fetch("/api/privacy/consents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "notifications", ...nextPrefs }),
      });
    } catch {
      // Ignore local fallback errors
    }
  };

  const handleRunNotificationCheck = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const rawDraft = window.localStorage.getItem(DRAFT_STORAGE_KEY);
      const onboardingDraft = rawDraft ? JSON.parse(rawDraft) : undefined;
      const res = await fetch("/api/jobs/run-notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locale: locale === "hi" || locale === "te" ? locale : "en",
          onboardingDraft,
          preferences: prefs,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          deliveredCount?: number;
          notifications?: Array<{
            id: string;
            type: string;
            channel: string;
            titleKey: string;
            bodyParamsJson?: { headline?: string; message?: string };
            createdAt: string;
          }>;
        };
        if (Array.isArray(data.notifications)) {
          setNotificationsInbox((prev) =>
            [...data.notifications!, ...prev].slice(0, 15)
          );
        }
        setStatusMsg(
          `Scheduled check completed: ${data.deliveredCount ?? 0} notification(s) generated.`
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const handleExportAllData = async () => {
    setStatusMsg(null);
    let exportPayload: unknown;
    if (authenticated) {
      const res = await fetch("/api/privacy/export");
      if (res.ok) {
        exportPayload = await res.json();
      }
    }

    if (!exportPayload) {
      exportPayload = {
        exportedAt: new Date().toISOString(),
        mode: "browser-local-preview",
        onboardingDraft: JSON.parse(
          window.localStorage.getItem(DRAFT_STORAGE_KEY) ?? "null"
        ),
        scenarios: JSON.parse(
          window.localStorage.getItem(SCENARIOS_STORAGE_KEY) ?? "[]"
        ),
        healthSnapshots: JSON.parse(
          window.localStorage.getItem(SNAPSHOT_STORAGE_KEY) ?? "[]"
        ),
        actionHistory: JSON.parse(
          window.localStorage.getItem(ACTION_LOG_STORAGE_KEY) ?? "[]"
        ),
        settings: JSON.parse(
          window.localStorage.getItem(SETTINGS_LOCAL_KEY) ?? "{}"
        ),
      };
    }

    const blob = new Blob([JSON.stringify(exportPayload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "futurebuddy-data-export.json";
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg("Downloaded all your FutureBuddy data as JSON.");
  };

  const handleSendDeleteOtp = async () => {
    setBusy(true);
    setDeleteStatus(null);
    try {
      const res = await fetch("/api/actions/otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: deleteEmail.trim(),
          locale: locale === "hi" || locale === "te" ? locale : "en",
          purpose: "DELETE_DATA",
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        otpToken?: string;
        devOtpPreview?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setDeleteStatus(data.error ?? "Could not issue deletion OTP.");
        return;
      }
      setDeleteOtpSent(true);
      setDeleteOtpToken(data.otpToken);
      setDeleteDevOtp(data.devOtpPreview ?? null);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (deletePhrase.trim() !== "DELETE MY DATA") {
      setDeleteStatus('Type "DELETE MY DATA" exactly to confirm.');
      return;
    }
    setBusy(true);
    setDeleteStatus(null);
    try {
      const res = await fetch("/api/privacy/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmPhrase: "DELETE MY DATA",
          otpCode: deleteOtpCode.trim(),
          otpEmail: deleteEmail.trim(),
          otpToken: deleteOtpToken,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setDeleteStatus(data.error ?? "Deletion verification failed.");
        return;
      }

      [
        DRAFT_STORAGE_KEY,
        PREFS_STORAGE_KEY,
        SCENARIOS_STORAGE_KEY,
        SNAPSHOT_STORAGE_KEY,
        ACTION_LOG_STORAGE_KEY,
        SETTINGS_LOCAL_KEY,
      ].forEach((k) => {
        try {
          window.localStorage.removeItem(k);
        } catch {
          // Ignore
        }
      });

      setActionHistory([]);
      setDeleteStatus(
        "Your account and stored planning data have been permanently deleted."
      );
    } finally {
      setBusy(false);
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
                href="/what-if"
                className="rounded-lg px-3 py-1.5 text-zinc-600 hover:bg-zinc-100"
              >
                {tNav("whatIf")}
              </Link>
              <Link
                href="/chat"
                className="rounded-lg px-3 py-1.5 text-zinc-600 hover:bg-zinc-100"
              >
                {tNav("chat")}
              </Link>
              <Link
                href="/invest-preview"
                className="rounded-lg px-3 py-1.5 text-zinc-600 hover:bg-zinc-100"
              >
                Partner Preview
              </Link>
              <Link
                href="/settings"
                className="rounded-lg bg-emerald-50 px-3 py-1.5 text-emerald-800"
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
            Privacy, Consents & Notifications
          </Badge>
          <h1 className="text-2xl font-semibold text-zinc-950">
            Privacy Center & Account Settings
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            View or revoke your consents, configure reminders, inspect Action
            Card decision logs, export all data, or permanently delete your
            account.
          </p>
        </div>

        {statusMsg ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900">
            {statusMsg}
          </div>
        ) : null}

        {/* Consents */}
        <Card className="p-5 sm:p-6 space-y-4">
          <CardTitle className="text-lg">1. Consent Management</CardTitle>
          <div className="space-y-3">
            {consents.map((item) => (
              <div
                key={item.purpose}
                className="flex flex-col gap-2 rounded-xl border border-zinc-200 p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="text-sm font-semibold text-zinc-900">
                    {item.title}
                  </p>
                  <p className="text-xs text-zinc-600">{item.description}</p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={item.granted ? "outline" : "default"}
                  onClick={() => void handleToggleConsent(item)}
                >
                  {item.granted ? "Revoke Consent" : "Grant Consent"}
                </Button>
              </div>
            ))}
          </div>
        </Card>

        {/* Notification Preferences + Scheduled Runner */}
        <Card className="p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-lg flex items-center gap-2">
              <Bell className="h-4 w-4 text-emerald-700" />
              2. Notification Preferences & Scheduled Alerts
            </CardTitle>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void handleRunNotificationCheck()}
            >
              Run reminder check now
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 text-sm">
            {(
              [
                ["notifyMonthlyReview", "Monthly Plan Review"],
                ["notifyCheckInReminder", "2-Minute Check-In Reminders"],
                ["notifyOffTrackAlert", "Off-Track Saving / Cushion Alerts"],
                ["notifyTaxDeadline", "March 31 Tax-Saving Deadlines"],
                ["notifyInAppChannel", "In-App Notification Inbox"],
                ["notifyEmailChannel", "Email Delivery"],
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                className="flex items-center justify-between rounded-xl border border-zinc-200 px-3.5 py-2.5 cursor-pointer"
              >
                <span className="text-zinc-800">{label}</span>
                <input
                  type="checkbox"
                  checked={prefs[key]}
                  onChange={(e) =>
                    void handleSavePrefs({
                      ...prefs,
                      [key]: e.target.checked,
                    })
                  }
                  className="h-4 w-4 accent-emerald-700"
                />
              </label>
            ))}
          </div>

          {notificationsInbox.length > 0 ? (
            <div className="space-y-2 pt-2 border-t border-zinc-200">
              <p className="text-xs font-semibold text-zinc-600">
                Recent Delivered Reminders
              </p>
              {notificationsInbox.map((n) => (
                <div
                  key={n.id}
                  className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-zinc-900">
                      {n.bodyParamsJson?.headline ?? n.titleKey}
                    </span>
                    <Badge variant="neutral">
                      {n.channel} · {n.type}
                    </Badge>
                  </div>
                  {n.bodyParamsJson?.message ? (
                    <p className="mt-1 text-zinc-700">
                      {n.bodyParamsJson.message}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
        </Card>

        {/* Action Card Approval Audit Trail */}
        <Card className="p-5 sm:p-6 space-y-3">
          <CardTitle className="text-lg">
            3. Action Card Decisions & Plan Snapshots
          </CardTitle>
          {actionHistory.length === 0 ? (
            <p className="text-xs text-zinc-500">
              No Action Card decisions logged yet. Goal edits, saving target
              changes, and scenario adoptions appear here with timestamps and
              plan version snapshots.
            </p>
          ) : (
            <div className="space-y-2">
              {actionHistory.map((item, idx) => (
                <div
                  key={item.proposalId ?? item.id ?? idx}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200 p-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-zinc-900">{item.title}</p>
                    <p className="text-zinc-500">
                      {item.actionType} ·{" "}
                      {item.decidedAt
                        ? new Date(item.decidedAt).toLocaleString()
                        : "Pending"}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {item.requiresOtp ? (
                      <Badge variant="warning">OTP Verified</Badge>
                    ) : null}
                    <Badge
                      variant={
                        (item.decision ?? item.status) === "APPROVED"
                          ? "success"
                          : "neutral"
                      }
                    >
                      {item.decision ?? item.status ?? "RECORDED"}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Export & Delete */}
        <div className="grid gap-6 md:grid-cols-2">
          <Card className="p-5 sm:p-6 space-y-3">
            <CardTitle className="text-lg">4. Export All Data</CardTitle>
            <p className="text-xs text-zinc-600">
              Download a full decrypted JSON archive of your profile, cash
              flows, goals, plans, scenarios, Action Cards, consents, and audit
              trail.
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleExportAllData()}
            >
              <Download className="h-4 w-4" />
              Export my data (JSON)
            </Button>
          </Card>

          <Card className="p-5 sm:p-6 space-y-3 border-rose-200">
            <CardTitle className="text-lg text-rose-900">
              5. Delete Account & All Data
            </CardTitle>
            <p className="text-xs text-rose-800">
              Permanently deletes your profile, financial plans, goals, chat
              logs, and scenarios. Requires OTP verification.
            </p>
            <div className="space-y-2.5">
              <div>
                <Label htmlFor="delete-email">Verification email</Label>
                <Input
                  id="delete-email"
                  type="email"
                  value={deleteEmail}
                  onChange={(e) => setDeleteEmail(e.target.value)}
                />
              </div>
              <div className="flex gap-2 items-end">
                <div className="flex-1">
                  <Label htmlFor="delete-phrase">
                    Type DELETE MY DATA to confirm
                  </Label>
                  <Input
                    id="delete-phrase"
                    value={deletePhrase}
                    onChange={(e) => setDeletePhrase(e.target.value)}
                    placeholder="DELETE MY DATA"
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void handleSendDeleteOtp()}
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  Send OTP
                </Button>
              </div>
              {deleteOtpSent ? (
                <div className="space-y-1.5">
                  {deleteDevOtp ? (
                    <p className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-2 py-1">
                      Dev/Preview OTP: <strong>{deleteDevOtp}</strong>
                    </p>
                  ) : null}
                  <Input
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="6-digit OTP"
                    value={deleteOtpCode}
                    onChange={(e) => setDeleteOtpCode(e.target.value)}
                  />
                </div>
              ) : null}
              <Button
                type="button"
                variant="outline"
                className="border-rose-300 text-rose-700 hover:bg-rose-50"
                disabled={busy || !deleteOtpSent || deleteOtpCode.length !== 6}
                onClick={() => void handleDeleteAccount()}
              >
                <Trash2 className="h-4 w-4" />
                Delete my account & data
              </Button>
              {deleteStatus ? (
                <p className="text-xs font-medium text-rose-800">
                  {deleteStatus}
                </p>
              ) : null}
            </div>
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
