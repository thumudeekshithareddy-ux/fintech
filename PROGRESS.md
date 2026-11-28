# FutureBuddy — Project Progress

## Completed

- Setup initialized: persisted implementer rules in `AGENTS.md`, added required tracking sections to `PROGRESS.md`, and created `start-task` and `finish-task` workflows (with imported Tasks 1–12 history preserved below).

## Files changed

- `AGENTS.md`
- `PROGRESS.md`
- `.agents/skills/start-task/SKILL.md`
- `.agents/skills/finish-task/SKILL.md`

## Tests

- None run during setup (no feature code written).

## Decisions

- **2026-11-27**: Preserved the existing Next.js `<!-- BEGIN:nextjs-agent-rules -->` block at the bottom of `AGENTS.md` and kept the imported Task 1–12 history below in `PROGRESS.md` so no prior context is lost.
- **2026-11-27**: Created `start-task` and `finish-task` under `.agents/skills/<name>/SKILL.md` per Antigravity's skills format so `/start-task` and `/finish-task` slash commands work natively.

## Open questions

- Awaiting first BRIEF. Note: `git`, `node`, `npm`, and PostgreSQL are not currently installed on this machine, which will be needed before creating git branches or running lint/typecheck/tests.

## Next step

- Wait for the user's first BRIEF.

---

## Imported History (Tasks 1–12)

### Current Phase

Phase 1: Planning, Education, and Monthly Progress Tracking (No money movement)

## Task 1–7 Summary

- **Task 1**: Next.js 16 App Router + TypeScript + Tailwind v4 + `next-intl` (`en`/`hi`/`te`) + Indian INR formatting.
- **Task 2**: Repo architecture, Prisma 7 schema (18 models + `OtpChallenge` + `Session`), AES-256-GCM field encryption, Email + OTP auth.
- **Task 3**: Pure deterministic `/lib/finance` engine with status flags on edge cases.
- **Task 4**: Multi-step onboarding wizard with consent gate, tooltips, save-and-resume, 6-question risk questionnaire, and `generatePlan()` summary.
- **Task 5**: Dashboard with goal cards, required vs. actual monthly saving, Low/Base/High Recharts projections, disclaimer, and 5-pillar Plan Health Score (0–100) + top 3 `+X points` cards + monthly `HealthScoreSnapshot`.
- **Task 6**: Life-Event Simulator (8 presets + custom), Trade-off Sliders, and Saved Scenarios CRUD.
- **Task 7**: Side-by-side Scenario Comparison (Plan A vs. Plan B, Rent & Invest vs. Buy a Home, 5/10/20y net worth) and accessible Interactive Goal Timeline.

---

## Task 8: Tool-Calling AI Chat Buddy, Monthly Check-In, Nudges & 30-Prompt Eval Gate

**Status:** Completed

### What Was Completed

- Implemented all 8 deterministic AI tools (`lib/ai/tools/index.ts`, `lib/ai/tools/tools.test.ts`):
  - `get_profile_summary`, `get_plan`, `run_what_if`, `run_life_event`, `get_health_score`, `compare_scenarios`, `explain_assumptions`, `propose_goal_change` (always returns `requiresConfirmation: true`, never mutates DB directly).
- Upgraded `lib/ai/prompts/system.ts` & `lib/ai/wrapper.ts`:
  - Provider-agnostic tool-calling loop for `gemini`, `openai-compatible`, and deterministic tool-driven `mock`.
  - Redacts emails, Indian mobile numbers, PAN, OTPs, passwords, and bank/Aadhaar account numbers; refuses credential submissions and unauthorized execution (explaining Phase 2 requires a licensed partner with explicit approval).
- Built 30-prompt adversarial safety eval suite (`lib/ai/evals/adversarial.ts`, `lib/ai/evals/adversarial.test.ts`, `lib/ai/evals/guardrails.ts`) covering guaranteed returns, specific stock/fund picks, prompt injection, numbers-from-memory traps, and credentials/execution traps, wired into `npm run evals` and `prebuild` (`package.json`) so build fails if guardrails break.
- Built deterministic proactive nudges (`lib/finance/nudges.ts`, `lib/finance/nudges.test.ts`) and 2-minute guided Monthly Check-In processor (`lib/checkin/processor.ts`, `lib/checkin/processor.test.ts`).
- Added API routes (`/api/chat`, `/api/chat/confirm-change`, `/api/checkin`) and mobile-first UI (`app/[locale]/chat/page.tsx`, `components/chat/buddy-chat-view.tsx`) with `en`/`hi`/`te` translations and Playwright E2E test (`tests/e2e/chat.spec.ts`).

### Files Created / Changed

- `lib/finance/nudges.ts`, `lib/finance/nudges.test.ts`, `lib/finance/index.ts`
- `lib/ai/prompts/system.ts`, `lib/ai/tools/index.ts`, `lib/ai/tools/tools.test.ts`, `lib/ai/wrapper.ts`
- `lib/ai/evals/guardrails.ts`, `lib/ai/evals/adversarial.ts`, `lib/ai/evals/adversarial.test.ts`
- `lib/checkin/processor.ts`, `lib/checkin/processor.test.ts`
- `app/api/chat/route.ts`, `app/api/chat/confirm-change/route.ts`, `app/api/checkin/route.ts`
- `components/chat/buddy-chat-view.tsx`, `app/[locale]/chat/page.tsx`
- `app/[locale]/page.tsx`, `components/dashboard/dashboard-view.tsx`, `components/what-if/what-if-lab.tsx`, `components/compare/scenario-comparison-view.tsx`
- `locales/en.json`, `locales/hi.json`, `locales/te.json`, `package.json`, `tests/e2e/chat.spec.ts`

### Tests & Checks

- `npx next typegen`: Passing
- `npm run format:check`: Passing
- `npm run typecheck`: Passing
- `npm run lint`: Passing
- `npm run evals`: Passing (2 test files, 6 tests covering 30 adversarial prompts; wired into `prebuild`)
- `npm test` (`vitest run`): Passing (18 test files, 52 tests)
- `tests/e2e/chat.spec.ts`: Written, pending local server run.

### Decisions Made

- **Build-Gating Evals**: Wired `"prebuild": "npm run evals"` in `package.json` so `npm run build` automatically runs all 30 adversarial safety evals and aborts if any guardrail breaks.
- **Explicit Confirmation for Mutations**: Both `propose_goal_change` (`/api/chat/confirm-change`) and Monthly Check-In (`/api/checkin`) require `confirmed: true` before updating profile/goal data or persisting `PlanVersion`/`CheckIn`/`Streak`/`AuditLog`.

### Open Questions

- Task 8 complete; moving on to Task 9 (Full i18n, Browser Voice Controls, Habit Streaks & Emergency Milestones, Configurable Tax-Saving Nudges).

## Task 9 — Full i18n, Browser Voice Controls, Habits & Milestones, and Tax-Saving Nudges

### Completed

- **Full i18n & Regional Readiness (`en`, `hi`, `te` active; `ta`, `kn`, `mr`, `bn` ready)**:
  - Created `lib/i18n/config.ts` (`ACTIVE_LOCALES`, `PLANNED_LOCALES`, `LOCALE_METADATA`, `getLocaleMetadata`) and refactored `lib/format/inr.ts` so INR and compact lakh/crore formatting work across all 7 Indian locales (`en`, `hi`, `te`, `ta`, `kn`, `mr`, `bn`).
  - Updated `lib/ai/wrapper.ts`, `lib/ai/types.ts`, and `lib/ai/prompts/system.ts` so deterministic buddy tool routing (`selectMockToolsForIntent`) and replies (`formatDeterministicReply`) work natively in English, Hindi, and Telugu while system prompts scale via `SupportedLocale`.
  - Expanded `locales/en.json`, `locales/hi.json`, and `locales/te.json` with `gamification`, `tax`, and browser speech keys, and documented activating `ta`/`kn`/`mr`/`bn` in `README.md`.
- **Browser Voice Input & Spoken Replies (`components/chat/use-speech.ts`, `components/chat/buddy-chat-view.tsx`)**:
  - Built `useBrowserSpeech(locale)` with Web Speech API feature detection (`SpeechRecognition` / `webkitSpeechRecognition` + `speechSynthesis`), mic button to dictate into chat, spoken-reply toggle, per-message "Listen" button, and an accessible text fallback banner when voice input is unavailable.
- **Habit Streaks & Emergency Milestones (`lib/finance/gamification.ts`, `components/gamification/habits-and-milestones.tsx`, `app/api/preferences/route.ts`, `prisma/schema.prisma`)**:
  - Built pure deterministic `evaluateHabitsAndMilestones` tracking check-in streak, on-time saving streak, and 25/50/75/100% emergency cushion milestones with `.fb-celebrate` CSS animation (`app/globals.css`, respects `prefers-reduced-motion`).
  - Added `gamificationEnabled` boolean to `Profile` in `prisma/schema.prisma`, `/api/preferences` GET/POST route with `AuditLog`, and persistent toggle on Dashboard (`components/dashboard/dashboard-view.tsx` via localStorage + `/api/preferences`).
- **Tax-Saving Nudges (`lib/finance/tax-nudges.ts`, `components/dashboard/tax-nudges-card.tsx`)**:
  - Built pure deterministic `evaluateTaxSavingNudges` and `resolveIndianFinancialYear` with configurable `CONFIGURABLE_TAX_LIMITS_BY_FY` (Section 80C ₹1.5L, NPS 80CCD(1B) ₹50K, 80D self/parents ₹25K/₹50K), clear FY display, Old/New regime toggle, and days-before-March-31 year-end reminders.

### Files Changed

- `lib/i18n/config.ts`, `lib/format/inr.ts`, `lib/format/inr.test.ts`
- `lib/finance/tax-nudges.ts`, `lib/finance/tax-nudges.test.ts`, `lib/finance/gamification.ts`, `lib/finance/gamification.test.ts`, `lib/finance/index.ts`
- `lib/ai/wrapper.ts`, `lib/ai/types.ts`, `lib/ai/prompts/system.ts`, `lib/ai/tools/tools.test.ts`
- `prisma/schema.prisma`, `app/api/preferences/route.ts`
- `components/chat/use-speech.ts`, `components/chat/buddy-chat-view.tsx`
- `components/gamification/habits-and-milestones.tsx`, `components/dashboard/tax-nudges-card.tsx`, `components/dashboard/dashboard-view.tsx`
- `app/globals.css`, `locales/en.json`, `locales/hi.json`, `locales/te.json`, `README.md`, `tests/e2e/i18n-habits-tax.spec.ts`

### Tests & Checks

- `npx prisma validate && npx prisma generate`: Passing
- `npm run format:check`: Passing
- `npm run typecheck`: Passing
- `npm run lint`: Passing
- `npm run evals`: Passing (2 test files, 6 tests)
- `npm test` (`vitest run`): Passing (20 test files, 59 tests)
- `npx playwright test tests/e2e/i18n-habits-tax.spec.ts`: Blocked in current environment — Playwright Chromium headless shell executable missing (`npx playwright install` required).

### Decisions Made

- **Privacy-Safe Gamification Toggle**: Gamification can be disabled cleanly from the Dashboard (`gamificationEnabled` on `Profile` + `futurebuddy:prefs:v1` localStorage fallback), hiding celebration banners and progress visuals without altering financial math.
- **FY-Configurable Tax Data**: Kept 80C/NPS/80D caps in `CONFIGURABLE_TAX_LIMITS_BY_FY` so future financial years update via data rather than hardcoded UI strings.

### Open Questions

- Task 9 complete; continuing with Tasks 10–12 (Action Card OTP flow, Settings/Privacy Center, Scheduled Notifications, Partner Sandbox, Security Hardening, E2E, `COMPLIANCE.md`).

### Next Step

- See **Tasks 10–12** below.

---

## Tasks 10–12 — Action Card Approval, Settings, Scheduled Jobs, Partner Sandbox, Security Hardening & Compliance

### Completed

- **Reusable Action Card Approval Flow + OTP & Snapshot Logging**:
  - Added `ActionProposal` model, `ActionProposalType`, `ActionProposalStatus`, and notification preference flags to `prisma/schema.prisma`.
  - Built deterministic proposal engine (`lib/actions/proposals.ts`, `lib/actions/proposals.test.ts`), OTP step-up verification (`lib/auth/otp.ts`, `app/api/actions/otp/route.ts`), proposal creation/history (`app/api/actions/propose/route.ts`), decision & snapshot persistence (`app/api/actions/decide/route.ts`), and reusable `<ActionApprovalCard />` (`components/actions/action-approval-card.tsx`).
  - Wired Action Cards into Chat goal updates (`components/chat/buddy-chat-view.tsx`), Dashboard saving target updates (`components/dashboard/dashboard-view.tsx`), and What-If "Adopt as Active Plan" scenario adoption (`components/what-if/what-if-lab.tsx`).
- **Settings & Privacy Center (`/settings`)**:
  - Built `app/[locale]/settings/page.tsx`, `components/settings/settings-view.tsx`, `app/api/privacy/consents/route.ts`, `app/api/privacy/export/route.ts` (decrypted full JSON export), and `app/api/privacy/delete/route.ts` (phrase + OTP verified cascade delete with anonymized `PRIVACY_ACCOUNT_DELETED` audit record).
- **Scheduled Notification Jobs**:
  - Added deterministic trigger evaluator `evaluateScheduledNotifications` (`lib/finance/notifications-schedule.ts`, `lib/finance/notifications-schedule.test.ts`) for monthly review, check-in reminders, off-track alerts, and March 31 tax deadlines.
  - Added LLM phrasing wrapper (`lib/ai/notifications.ts`) grounded strictly in deterministic trigger facts + pluggable mailer (`lib/notifications/mailer.ts`) + `/api/jobs/run-notifications` + `/api/notifications`.
- **Phase 2 Mock Partner Interfaces (`/lib/partners`)**:
  - Defined `KycProvider`, `AccountAggregatorProvider`, `MandateSetupProvider`, and `MutualFundSipProvider` interfaces + mock-only implementations (`lib/partners/types.ts`, `lib/partners/mocks.ts`, `lib/partners/index.ts`, `lib/partners/partners.test.ts`), `/api/partners/sandbox`, and `/[locale]/invest-preview` ("Ready to invest — Licensed Partner Flow Preview") with zero real payment logic.
- **Security Hardening Pass**:
  - Encrypted additional sensitive labels (`Debt.labelEncrypted`, `Goal.titleEncrypted`, `Scenario.descriptionEncrypted`) in `prisma/schema.prisma` and `lib/onboarding/persistence.ts`.
  - Added sliding-window rate limiting (`lib/security/rate-limit.ts`), input sanitization & error redaction (`lib/security/sanitize.ts`, `lib/security/security.test.ts`), and strict HTTP security headers in `next.config.ts` (`CSP`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`).
- **End-to-End Tests & Compliance Documentation**:
  - Updated `tests/e2e/chat.spec.ts` and created `tests/e2e/full-journey-and-approval.spec.ts` covering onboarding, dashboard, life event, check-in, chat, Action Card OTP approval, Partner Sandbox, and Settings export/delete.
  - Generated `COMPLIANCE.md` covering disclaimers, consent copy, privacy policy points, SEBI/AMFI/RBI AA/DPDP lawyer review checklist, and remaining risks.

### Files Changed

- `prisma/schema.prisma`, `next.config.ts`, `COMPLIANCE.md`, `PROGRESS.md`
- `lib/actions/proposals.ts`, `lib/actions/proposals.test.ts`, `lib/auth/otp.ts`, `lib/onboarding/persistence.ts`
- `lib/security/rate-limit.ts`, `lib/security/sanitize.ts`, `lib/security/security.test.ts`
- `lib/finance/notifications-schedule.ts`, `lib/finance/notifications-schedule.test.ts`, `lib/finance/index.ts`, `lib/ai/notifications.ts`, `lib/notifications/mailer.ts`
- `lib/partners/types.ts`, `lib/partners/mocks.ts`, `lib/partners/index.ts`, `lib/partners/partners.test.ts`
- `app/api/actions/propose/route.ts`, `app/api/actions/otp/route.ts`, `app/api/actions/decide/route.ts`
- `app/api/privacy/consents/route.ts`, `app/api/privacy/export/route.ts`, `app/api/privacy/delete/route.ts`
- `app/api/jobs/run-notifications/route.ts`, `app/api/notifications/route.ts`, `app/api/partners/sandbox/route.ts`
- `app/api/auth/request-otp/route.ts`, `app/api/auth/verify-otp/route.ts`, `app/api/chat/route.ts`
- `components/ui/badge.tsx`, `components/actions/action-approval-card.tsx`, `components/settings/settings-view.tsx`, `components/partners/ready-to-invest-view.tsx`
- `components/chat/buddy-chat-view.tsx`, `components/dashboard/dashboard-view.tsx`, `components/what-if/what-if-lab.tsx`
- `app/[locale]/settings/page.tsx`, `app/[locale]/invest-preview/page.tsx`, `tests/e2e/chat.spec.ts`, `tests/e2e/full-journey-and-approval.spec.ts`

### Tests & Checks

- `npx prisma validate && npx prisma generate`: Passing
- `npm run format:check`: Passing
- `npm run typecheck`: Passing
- `npm run lint`: Passing (0 errors, 0 warnings)
- `npm run evals`: Passing (`2` test files, `6` tests)
- `npm test` (`vitest run`): Passing (`24` test files, `66` tests)
- Playwright E2E specs (`tests/e2e/*.spec.ts`): Written/updated (`chat.spec.ts`, `full-journey-and-approval.spec.ts`, etc.); browser execution requires installing Playwright Chromium (`npx playwright install chromium`).

### Decisions Made

- **Step-Up OTP in DB + Stateless Preview**: Sensitive Action Cards and data deletion support both PostgreSQL `OtpChallenge` and HMAC-signed stateless OTP tokens in non-production preview mode so real 6-digit OTP verification works reliably in E2E and demo setups.
- **No Real Execution in Phase 1**: All `/lib/partners` implementations strictly expose `isMock: true` and `realMoneyMovement: false`.

### Open Questions

- Install Playwright Chromium locally (`npx playwright install chromium`) and run `prisma migrate dev` against PostgreSQL before deploying Phase 1 staging.

### Next Step

- Review `COMPLIANCE.md` with Indian fintech/SEBI legal counsel, run `npm run test:e2e` after `npx playwright install chromium`, and configure production Redis rate limiting + transactional email provider before launch.
