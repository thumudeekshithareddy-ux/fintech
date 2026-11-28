---
name: start-task
description: Start a FutureBuddy implementation task by reading project rules and progress, creating the task branch, restating the brief, listing acceptance criteria and ambiguities, and proposing a plan for approval before writing any code.
---

# Start Task

Follow steps 1 to 3 of the FutureBuddy implementer workflow strictly before writing any code:

1. **Read context files**:
   - Read `AGENTS.md`, `ROADMAP.md` (if it exists), and `PROGRESS.md` (if it exists).
2. **Create the task branch**:
   - Create a git branch named `task-<n>-<slug>` (if `git` is unavailable or blocked, report it clearly and ask before proceeding).
3. **Restate, clarify, and plan (then STOP)**:
   - Restate the brief in 5 lines or fewer.
   - List all acceptance criteria.
   - List anything ambiguous or any hard-stop triggers (new financial values, `__golden__` edits, dependencies outside the stack, real SMS/payment/partner calls, destructive commands, weakening checks, scope expansion).
   - Post a short plan listing the files to touch and tests to write first (especially under `/lib`, where tests must be written before implementation).
   - **STOP and wait for user approval before writing any code.**
