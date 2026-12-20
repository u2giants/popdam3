---
summary: Frontend deploy is triggered through the Coolify API; CI never SSHes into the production server.
kind: decision
status: current
read-when: adding or changing a deploy step in GitHub Actions
---

# Deploys use the Coolify API, never SSH

**Decided:** migrated 2026-05-15 under the owner's CI/CD operating rules.

**Decision:** `publish-frontend.yml` triggers the Coolify deploy API. Never add SSH-based deploy steps; all production deploy triggers go through Coolify. The `VPS_SSH_KEY` secret was removed.

**Why:** the CI/CD rules prohibit GitHub Actions from SSHing into production, and Coolify already manages the container.

**Rejected:** SSH deploys.

Settled decision: Frontend deploy is triggered through the Coolify API; CI never SSHes into the production server.

Evidence: docs/decisions/2026-05-15-deploys-go-through-coolify-api-never-ssh.md

<!-- kb-decision {"id":"popdam3.deploys-go-through-coolify-api-never-ssh-deploys-use-the-coolify-api-never-ssh","kind":"rule","scope":"deploys-go-through-coolify-api-never-ssh","authority":"application","date":"2026-12-19","status":"settled","source":"docs/decisions/2026-05-15-deploys-go-through-coolify-api-never-ssh.md#deploys-use-the-coolify-api-never-ssh","terms":["deploys go through coolify api never ssh","adding or changing a deploy step in GitHub Actions"],"bindings":["docs/decisions/2026-05-15-deploys-go-through-coolify-api-never-ssh.md"],"includes":["Frontend deploy is triggered through the Coolify API; CI never SSHes into the production server."],"excludes":["Do not override this settled decision without a newer equal-or-higher authority ruling."],"exception_to":[],"supersedes":[]} -->

## Source

- [docs/deployment.md](../deployment.md)
- private memory note project_cicd (outside this repo)
