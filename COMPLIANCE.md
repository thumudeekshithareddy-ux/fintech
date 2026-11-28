# FutureBuddy — Compliance, Regulatory & Risk Review Document

> **Important Notice**: This document is a technical engineering and product governance brief prepared for review with an Indian fintech / securities lawyer. It is **not** legal advice.

---

## 1. Mandatory User-Facing Disclaimers

All screens, projection charts, Action Cards, AI chat responses, and Partner Sandbox views enforce Phase 1 disclosures:

1. **General Planning & Estimation Disclaimer** _(displayed on Dashboard, Plan Summary, What-If Simulator, Compare, and Chat)_:
   > _"Projections are estimates, not guaranteed returns. FutureBuddy models Low, Base, and High scenarios using explicit inflation and asset-class return assumptions."_
2. **Phase 1 Scope & Execution Boundary** _(displayed in app footer, AI guardrails, and Partner Sandbox)_:
   > _"Phase 1 is planning, education, and progress tracking only. No money movement, bank mandate execution, or mutual fund order placement happens here. Execution will be offered only through SEBI-registered / licensed partners with your explicit consent."_
3. **No Security / Scheme Recommendation Rule**:
   - FutureBuddy never names specific mutual fund schemes, stocks, ETFs, or insurers, and never promises or implies assured returns.
4. **Tax-Saving Reference Disclaimer** _(displayed on Dashboard Tax Nudges card)_:
   > _"80C, NPS 80CCD(1B), and 80D limits are configurable Indian Financial Year reference caps for educational planning awareness—not personalized tax filing or investment advice."_

---

## 2. Explicit Consent Copy (Version: `2026-11-phase1-v1`)

Every consent decision is stored immutably in `ConsentLog` paired with an `AuditLog` record via `recordConsentAndAudit()` (`lib/consent/index.ts`):

| Consent Purpose            | User-Facing Scope Copy                                                                                                                                                                |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PRIVACY_TERMS`            | _"I agree to the FutureBuddy Privacy Policy and Phase 1 Educational Planning Terms."_                                                                                                 |
| `PLANNING_DATA_PROCESSING` | _"Allow FutureBuddy to store and compute deterministic cash flow, goal SIP, and Plan Health Score projections from the financial details I enter."_                                   |
| `NOTIFICATIONS_EMAIL`      | _"Receive scheduled monthly plan reviews, check-in reminders, off-track saving alerts, and financial year-end tax deadline reminders by email (revocable anytime)."_                  |
| `PHASE2_PARTNER_HANDOFF`   | _"Optional preview consent: test mock KYC, Account Aggregator balance summary, e-mandate preview, and SIP allocation handoff using sandbox providers with zero real money movement."_ |
| `DATA_EXPORT`              | _"Confirm export of my stored FutureBuddy profile, financial inputs, plans, consents, and audit logs as JSON."_                                                                       |
| `DATA_DELETION`            | _"Confirm permanent deletion of my FutureBuddy account and financial records (verified via phrase confirmation and 6-digit email OTP)."_                                              |

---

## 3. Privacy Policy Key Points (Indian Context)

- **Data Minimization**: Collects only fields needed for goal-based math (income band, expense breakdown, debt balances/EMIs, asset buckets, goals, dependents, and risk questionnaire answers). Does **not** collect full bank account numbers, net-banking passwords, card PINs, Aadhaar numbers, or transaction OTPs—and actively refuses and redacts them in `scrubPii()` (`lib/ai/prompts/system.ts`).
- **Encryption at Rest**: Sensitive identifiers and user-entered text (`User.emailEncrypted`, `Profile.displayNameEncrypted`, `CheckIn.notesEncrypted`, `Debt.labelEncrypted`, `Goal.titleEncrypted`) are encrypted via AES-256-GCM (`lib/db/crypto.ts`). Lookups use keyed HMAC-SHA256 hashes (`emailHash`).
- **PII-Safe Logging & AI Separation**: Raw email addresses, OTP codes, and PII tokens are scrubbed before reaching LLM prompts, `ChatMessage.contentRedacted`, or `AuditLog` entries.
- **User Rights (Access, Portability, Erasure, Consent Withdrawal)**:
  - Granular consent review & revocation on `/[locale]/settings`.
  - Full decrypted JSON export via `GET /api/privacy/export`.
  - Permanent cascade account & data deletion via `POST /api/privacy/delete` with phrase + OTP verification, revoking active sessions and leaving only a non-PII `PRIVACY_ACCOUNT_DELETED` audit marker.

---

## 4. Items to Review with an Indian Fintech Lawyer (SEBI / AMFI / RBI / DPDP)

1. **SEBI Investment Adviser (IA) vs. Educational / Generic Planning Boundary**:
   - Confirm that Phase 1 generic asset-class/risk-band planning (`CONSERVATIVE` / `MODERATE` / `AGGRESSIVE`), Low/Base/High projections, and goal SIP math stay cleanly outside SEBI (Investment Advisers) Regulations, 2013 licensing, **prior** to onboarding licensed execution partners or SEBI-RIA entities in Phase 2.
2. **SEBI / AMFI Execution & Distribution Boundaries (Phase 2 Readiness)**:
   - Review exact commercial structure before activating real providers behind `/lib/partners`: Registered Investment Adviser (RIA) + Execution-Only Platform (EOP) / BSE StAR MF / MF Utility vs. MFD (ARN) model, ensuring strict separation between advisory math and order routing, mandatory risk-profiling validity, and explicit client order/OTP consent per transaction.
3. **RBI Account Aggregator (AA) / Sahamati Framework**:
   - Before replacing `MockAccountAggregatorProvider`, ensure FIU (Financial Information User) registration or licensed TSP partnership, strict purpose-bound AA consent artefacts, data retention limits, and purge schedules after plan refresh.
4. **CKYC / KYC & NPCI E-Mandate Compliance**:
   - Ensure KYC verification (`KycProvider`) and recurring debit mandates (`MandateSetupProvider`) redirect strictly to SEBI KRA / CKYCRR / NPCI-compliant partner flows with no local credential storage.
5. **Digital Personal Data Protection Act, 2023 (DPDP Act)**:
   - Review consent notice language (available in English + scheduled 8th-Schedule Indian languages: Hindi, Telugu, and extensible to Tamil, Kannada, Marathi, Bengali), Consent Manager integration readiness, 72-hour breach notification SOP, Data Fiduciary grievance officer contact details, and exact statutory retention exceptions (e.g., anonymized audit trail retention vs. erasure requests).
6. **AI Companion & Consumer Protection Disclosures**:
   - Confirm prominent AI-assistant disclosure, verification that all numerical outputs come strictly from deterministic TypeScript (`lib/finance`), and regular retention/review of adversarial safety eval runs (`npm run evals`).

---

## 5. Remaining Security, Product & Operational Risks

| Risk Area                                    | Current Mitigation                                                                                                                      | Remaining Gap / Pre-Production Requirement                                                                                                                             |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **In-Memory Rate Limiting**                  | Sliding-window per-IP rate limiter (`lib/security/rate-limit.ts`) on OTP, chat, actions, privacy, and partner routes.                   | In multi-instance serverless/container deployments, back rate limits with Redis / Upstash so limits share across instances.                                            |
| **Secret Management & Key Rotation**         | `SESSION_SECRET`, `ENCRYPTION_KEY`, `OTP_PEPPER` validated by Zod (`lib/env.ts`) and required in `production`.                          | Add automated key-version rotation tooling (`v1:` -> `v2:` re-encryption worker) and KMS/Vault secret injection before launch.                                         |
| **Database Schema Sync / Migrations**        | `schema.prisma` includes `ActionProposal`, encrypted fields, and notification preferences.                                              | Run `prisma migrate dev` / `prisma migrate deploy` against the target PostgreSQL instance in CI/CD.                                                                    |
| **Email Transport & Cron Scheduling**        | `createNotificationMailer()` redacts logs and supports HTTPS webhook; `/api/jobs/run-notifications` supports `CRON_SECRET` bearer auth. | Wire a verified transactional email provider (SES/Postmark/Resend with SPF/DKIM/DMARC) and production cron scheduler (Vercel Cron / GitHub Actions / Cloud Scheduler). |
| **Browser Voice Privacy (`Web Speech API`)** | Client-side only; falls back cleanly to text input when unsupported.                                                                    | Disclose in Privacy Policy that some browsers transmit speech recognition audio to browser vendor speech services (e.g., Google/Apple).                                |
| **Static/Automated CSP Trade-Off**           | Strict headers added (`X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `HSTS`, `Permissions-Policy`, `CSP`).                      | Tighten `script-src` to nonce-based strict CSP once inline hydration nonces are wired in `proxy.ts`.                                                                   |
| **E2E Browser Coverage in Sandbox**          | Comprehensive Playwright specs written in `tests/e2e/`.                                                                                 | Run `npx playwright install chromium` and execute full Playwright suite against running server + Postgres in CI.                                                       |
