---
issue: 7965
status: OPEN
owner: claude/friendly-rhodes-6f0aa7
---

# Handoff — land the plan-once pass 2

Written 2026-12-22 2:10 PM EST by Claude (chat 78f3712e, machine edge-dev4).
Plan: [plan_pass2-plan-once.md](../plan_pass2-plan-once.md). Read its STATUS table first.

**Goal.** Make the required database check more than a minute faster while catching the same problems.

**Done.** The change is built, unit-tested and trialled on throwaway databases. It is pushed on
branch `claude/pass2-plan-once` with no pull request. Evidence is in plan section 6.

**Not done.** Nothing has landed. Next is plan step 1, then step 2. GLM reviewed the plan on
2026-12-22; the code needed no change and the landing steps were corrected.

**Do not retry.** The per-call cache and splitting the job were both rejected (plan section 7).

**Keep.** Branch `throwaway/pass2-trial` holds the comparison harness; plan step 3 deletes it.
