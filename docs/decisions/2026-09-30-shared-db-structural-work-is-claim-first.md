---
summary: Shared-db structural work is claim-first on the existing issue; there is no db coordinator or orchestrator to wait on.
kind: decision
status: current
read-when: about to report shared-db work as blocked on a coordinator or marker
---

# Shared-db work is claim-first

**Decided by:** Albert, 2026-09-30: "there is no longer a db coordinator. Shared-db structural work is now claim-first: claim exact objects on the existing issue and start; no orchestrator chat or marker."

**Decision:** claim the exact objects on the existing issue and start. Never mark structural work blocked on an orchestrator. If lane tooling still demands a marker, repair the tooling.

**Why:** sessions twice reported work as blocked on a coordinating session that no longer exists.

**Rejected:** waiting on an orchestrator chat.

Settled decision: Shared-db structural work is claim-first on the existing issue; there is no db coordinator or orchestrator to wait on.

Evidence: docs/decisions/2026-09-30-shared-db-structural-work-is-claim-first.md

<!-- kb-decision {"id":"popdam3.shared-db-structural-work-is-claim-first-shared-db-work-is-claim-first","kind":"rule","scope":"shared-db-structural-work-is-claim-first","authority":"application","date":"2026-12-19","status":"settled","source":"docs/decisions/2026-09-30-shared-db-structural-work-is-claim-first.md#shared-db-work-is-claim-first","terms":["shared db structural work is claim first","about to report shared-db work as blocked on a coordinator or marker"],"bindings":["docs/decisions/2026-09-30-shared-db-structural-work-is-claim-first.md"],"includes":["Shared-db structural work is claim-first on the existing issue; there is no db coordinator or orchestrator to wait on."],"excludes":["Do not override this settled decision without a newer equal-or-higher authority ruling."],"exception_to":[],"supersedes":[]} -->

## Source

- private memory note feedback_shared_db_claim_first_no_coordinator (outside this repo)
