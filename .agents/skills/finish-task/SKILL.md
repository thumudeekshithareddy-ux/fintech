---
name: finish-task
description: Finish a FutureBuddy implementation task by running lint, typecheck, and tests, scanning the diff for rule violations, updating PROGRESS.md, and outputting the required final report format.
---

# Finish Task

Follow steps 5 to 8 of the FutureBuddy implementer workflow strictly:

1. **Run quality gates (Step 5)**:
   - Run lint, typecheck, and tests. Fix root causes, never symptoms, and never weaken a test, lint rule, or coverage threshold.
   - If any check cannot run or fails, record the exact command and failure honestly.
2. **Scan your diff (Step 6)**:
   - Inspect `git diff` (or changed files) for:
     - PII in logs or LLM prompts
     - Hardcoded user-facing strings (must use i18n `en`/`hi`/`te`)
     - Floating-point arithmetic used for money (must be integer paise, or `decimal.js` inside `/lib/finance`, rounded only at display)
     - Financial numbers produced outside `/lib/finance`
3. **Update `PROGRESS.md` (Step 7)**:
   - Update `Completed`, `Files changed`, `Tests`, `Decisions` (with reason and date), `Open questions`, and `Next step`.
4. **Output the exact REPORT FORMAT and nothing else (Step 8)**:
   - Task and branch
   - Completed (bullets)
   - Files changed (paths)
   - Commands run and results (lint, typecheck, tests, coverage numbers)
   - Decisions made (with reason)
   - Deviations from the brief (or "none")
   - Open questions
   - Manual test checklist for the user
   - Risks or things you are unsure about

Be completely honest in the report: if something failed, was skipped, or you are unsure, state it plainly.
