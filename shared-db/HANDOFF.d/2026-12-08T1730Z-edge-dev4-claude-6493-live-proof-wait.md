---
issue: 6493
status: BLOCKED
owner: claude/sweet-williamson-c1486f (edge-dev4)
---

# #6493 promotion live proof: waiting on a real event (successor of the 2026-12-06 pipeline-tails handoff)

Written 2026-12-08 12:30 PM EST on edge-dev4 by Claude. It replaces
[`2026-12-06T1955Z-edge-dev3-claude-shared-db-pipeline-tails.md`](https://github.com/popcre/shared-db/blob/main/HANDOFF.d/2026-12-06T1955Z-edge-dev3-claude-shared-db-pipeline-tails.md),
which this PR deletes: its part B is finished, and this file carries part A.

## 1. Goal
Live-prove PRs #6599 and #6614 (an appended migration's own verification sidecar, and the sidecar registry, ride along when main moves during a production apply), then close #6493.

## 2. Done when
A real "DB production apply" run of `shared-supabase-migrations.yml` passes its "Verify exact main commit" step with
`OK -- origin/main has advanced ...`. Between the dispatched commit and the tip, the diff must add a migration, its
`scripts/production-verification-sidecars/<version>.json`, and a change to `config/production-verification-sidecar-registry.json`.
The run id is then posted on #6493, its checkbox ticked, and the issue closed.

## 3. Current verified state (2026-12-07 10:30 PM EST)
- **Part B is done.** The #5758 30-day reading was merged in PR #7532 (`15a5c4611`) as [after-30d.md](https://github.com/popcre/shared-db/blob/main/docs/verification/db-anti-bloat-5758/20261208T0313Z/after-30d.md), and plan row 8 is done.
- That reading's HOT finding was handled by the side session in PRs #7537, #7538 and #7539: the target is retired, pending a measured 7-day window on #5886. Its handoff is [`20261208T1700Z-edge-dev4-claude-sg-search-hot-gate.md`](https://github.com/popcre/shared-db/blob/main/HANDOFF.d/20261208T1700Z-edge-dev4-claude-sg-search-hot-gate.md) (not mine).
- **Part A is not proven.** I scanned all 211 non-cancelled production apply runs created since 2026-11-17. None met the condition.
  - Tolerated appended migrations without a sidecar: 44216435966, 44374236575, 44564769286, 44816589686.
  - Refusals that named a sidecar: 43995587657 (before the fix) and 44445884224 (it also listed `scripts/production_catalog_verification.py`, so the refusal was correct).
  - The findings are posted on #6493 (comment 7504697694). The box stays open.
- **Automation:** a desktop scheduled task `shared-db-6493-live-proof-check` on edge-dev4 runs Mondays at about 9:08 AM EST (first run 2026-12-14). It repeats the scan over 8 days. On proof, it comments, ticks the box, closes #6493 and deletes the superseded handoffs. It is machine-local: it runs only while the Claude app is open on edge-dev4.

## 4. Remaining steps
1. Each week, the scheduled task (or a session) scans the new production apply runs (method in §8).
2. On proof: post the run id on #6493, tick the box, and close the issue. Then delete this file in a docs PR. The two 2026-11-18 handoffs were retired on 2026-12-22; their open items are on #6493 and their text is in history at https://github.com/popcre/shared-db/tree/bb434f0a6aaabcf0bd8384ba2732fbc071e3b722/HANDOFF.d.
3. If a run is REFUSED naming only a migration, its sidecar and the registry, the fix is wrong: comment on #6493 and repair it.

## 5. Traps
- Do not weaken the main-moved refusal for gate code or workflows.
- Production is read-only for AI.
- GitHub keeps Actions logs for about 90 days, so scan weekly.
- The phrase "origin/main has advanced" also appears for inert-only changes. Always diff dispatched→tip.

## 6. What did NOT work
- `gh workflow list` has no workflow named "DB production apply". That is a run display title of `shared-supabase-migrations.yml`.
- `gh run list --limit 200` reaches only about 2 weeks back. Use `gh api --paginate ".../runs?event=workflow_dispatch&created=>=DATE"`.
- `TZ=America/New_York date` in Git Bash on Windows prints GMT. Take EST from the system-clock hook or from the database `now()`.

## 7. Facts that may be stale
- main `84d8f2f0a` (checked 2026-12-08 12:06 PM EST).
- Max migration `20261225163600`.
- Scan coverage ends at 2026-12-07 10:30 PM EST.

## 8. Scan method
For each run id: `gh run view <id> --repo popcre/shared-db --log | grep -E "has advanced to|moved past the dispatched commit"`. Then run `git diff --name-status <dispatched> <tip>` on the SHAs printed in that line.

## 9. Next-session prompt
```
Repo popcre/shared-db (own worktree from origin/main). Read HANDOFF.d/2026-12-08T1730Z-edge-dev4-claude-6493-live-proof-wait.md on main. Issue https://github.com/popcre/shared-db/issues/6493. Scan "DB production apply" runs since 2026-12-07 for the live-proof condition in §2; post the run id, tick and close #6493 if found, else comment the scan window and leave it open.
```
