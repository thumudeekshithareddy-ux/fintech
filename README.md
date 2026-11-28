# FutureBuddy

Interactive, goal-based money-planning companion for users in India.

## Non-Negotiable Architecture & Product Rules

1. **Deterministic Financial Engine (`/lib/finance`)**: All money math (SIP amounts, projections, inflation, goal gaps, health score, tax limits) lives in pure, deterministic, unit-tested TypeScript under `lib/finance`. Zero UI, DB, network, or LLM imports are allowed in `lib/finance` (enforced via ESLint `no-restricted-imports`). The LLM must never calculate or invent numbers—it only calls deterministic tools and explains results.
2. **Phase 1 Scope (Planning, Education, Tracking Only)**: No money movement in Phase 1. Never say "buy fund X" or promise returns. Always show **low / base / high** projection ranges and the explicit assumptions used.
3. **Explicit Consent & Audit Trail (`/lib/consent`)**: Every sensitive action requires explicit user consent and is recorded in `ConsentLog` and `AuditLog`.
4. **Privacy First**: Collect only what each feature needs, encrypt sensitive PII fields at rest (AES-256-GCM in `lib/db/crypto.ts`), scrub PII before logs or LLM prompts (`scrubPii` in `lib/ai/prompts/system.ts`), and support full export and delete-my-data.
5. **India-First & I18n-Ready**: INR currency, Indian numbering & lakh/crore formatting (`lib/format/inr.ts`), mobile-first UI, and day-one translations in English (`en`), Hindi (`hi`), and Telugu (`te`) under `locales/`. Regional locale metadata (`ta`, `kn`, `mr`, `bn`) lives in `lib/i18n/config.ts`—to activate another language, add its bundle at `locales/<code>.json`, promote the code from `PLANNED_LOCALES` to `ACTIVE_LOCALES` in `lib/i18n/config.ts`, and include it in `i18n/routing.ts`.
6. **Healthy Habit Gamification**: Streaks and nudges reward consistent saving and monthly check-ins—never risk-taking.

## Repository Structure

```text
app/                Next.js App Router UI (/[locale]) and Route Handlers (/api)
lib/
  finance/          Pure deterministic calculation engine (zero UI/DB imports)
  ai/               Provider-agnostic LLM wrapper, tools/, prompts/, evals/
  auth/             Email + 6-digit OTP challenges & HTTP-only signed sessions
  consent/          ConsentLog & AuditLog transactional helpers
  db/               Prisma 7 PostgreSQL client (@prisma/adapter-pg) & AES-256-GCM crypto
  format/           Indian INR & lakh/crore formatters
  partners/         Empty placeholder for Phase 2 licensed partner adapters
  env.ts            Zod environment variable validation
locales/            next-intl translation bundles (en.json, hi.json, te.json)
prisma/             PostgreSQL schema (18 domain models + OtpChallenge + Session)
tests/e2e/          Playwright mobile & desktop smoke tests
```

## Database Models (`prisma/schema.prisma`)

- Identity & Privacy: `User`, `Profile`, `OtpChallenge`, `Session`, `ConsentLog`, `AuditLog`, `Notification`
- Cash Flow & Net Worth: `Income`, `Expense`, `Debt`, `Asset`
- Planning & Simulation: `Goal`, `Plan`, `PlanVersion`, `Scenario`, `LifeEvent`
- Tracking & Companion: `CheckIn`, `HealthScoreSnapshot`, `Streak`, `ChatMessage`

## Auth Endpoints (Email + OTP)

- `POST /api/auth/request-otp` — validates email, rate-limits challenges, stores hashed 6-digit OTP (`OtpChallenge`), writes `AuditLog`.
- `POST /api/auth/verify-otp` — constant-time OTP verification, enforces explicit signup consent (`PRIVACY_TERMS`), creates `Session` and HTTP-only `fb_session` cookie.
- `GET /api/auth/me` — returns active authenticated user metadata (no decrypted PII).
- `POST /api/auth/logout` — revokes `Session`, clears `fb_session`, writes `AuditLog`.

## Local Development & Verification

```bash
# 1. Configure .env (copy .env.example) or start Prisma local Postgres:
npx prisma dev

# 2. Generate Prisma client & run migrations:
npm run db:generate
npm run db:migrate

# 3. Verify quality gates:
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build
```
