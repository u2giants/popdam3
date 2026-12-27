---
summary: Do not modify the bridge agent Docker self-update logic; detect drift by build SHA instead.
kind: decision
status: current
read-when: about to edit anything under apps/bridge-agent update or recreate code
---

# Do not modify the bridge self-updater

**Changed once on purpose, December 2026 (#2039).** The security audit of December 24, 2026 asked for the Docker socket to leave the container that opens design files. The work moved to `apps/bridge-updater`; the button, its messages and the Compose steps stayed the same. The rule below now applies to that program too: change it only with its end-to-end proof (`apps/bridge-updater/e2e/run.mjs`) passing.

**Decided:** owner warning, with the drift-detection alternative built 2026-06-09.

**Decision:** default stance is do not modify the self-update path (about 50 iterations to stabilize; re-broken by later edits). Any change under `apps/bridge-agent/**` publishes a new `:stable` image and forces every agent through the risky update. Make failures observable instead; the admin panel compares the agent's `build_sha` to the published one. The updater is now Compose-only through a detached one-shot helper container.

**Why:** the agent runs in a container with only the Docker socket, so the recreate ordering and canonical naming are brittle.

**Rejected:** reworking the recreate logic, and comparing version strings (which falsely showed "up to date").

Settled decision: Do not modify the bridge agent Docker self-update logic; detect drift by build SHA instead.

Evidence: docs/decisions/2026-06-09-bridge-self-updater-do-not-modify.md

<!-- kb-decision {"id":"popdam3.bridge-self-updater-do-not-modify-do-not-modify-the-bridge-self-updater","kind":"rule","scope":"bridge-self-updater-do-not-modify","authority":"application","date":"2026-12-19","status":"settled","source":"docs/decisions/2026-06-09-bridge-self-updater-do-not-modify.md#do-not-modify-the-bridge-self-updater","terms":["bridge self updater do not modify","about to edit anything under apps/bridge-agent update or recreate code"],"bindings":["docs/decisions/2026-06-09-bridge-self-updater-do-not-modify.md"],"includes":["Do not modify the bridge agent Docker self-update logic; detect drift by build SHA instead."],"excludes":["Do not override this settled decision without a newer equal-or-higher authority ruling."],"exception_to":[],"supersedes":[]} -->

## Source

- [docs/idiosyncrasies.md, Agent reported version can lie](../idiosyncrasies.md)
- private memory note project_bridge_self_updater (outside this repo)
