---
summary: Deploy pipeline for every component (frontend GHCR to Coolify, edge functions, Railway worker, agents, Helper), pg_cron jobs, rollback and SSH policy.
kind: living
status: current
read-when: deploying, rolling back or debugging a release
---

# Deployment

## Deployment Path

Every production change follows this path:

1. Develop on a feature branch and open a pull request targeting `main`. Verify the GitHub remote with `git remote -v` and push to the remote whose URL is `https://github.com/u2giants/popdam3.git`; do not assume a remote alias identifies GitHub. Let required checks pass before merging through the normal protected path. Do not push application changes directly to `main`.
2. GitHub Actions evaluates path filters and runs the relevant workflow(s).
3. For frontend changes: `publish-frontend.yml` builds the React app, builds a Docker image with `Dockerfile.ci`, pushes it to GHCR as `ghcr.io/u2giants/popdam-frontend:latest`, `:sha-<full-sha>`, `:sha-<short-sha>`, and `:<short-sha>` using `GHCR_PAT` when present, otherwise the workflow `GITHUB_TOKEN`, then pins Coolify to `:sha-<full-sha>` and calls the deploy API.
4. Coolify receives the webhook, pulls the pinned image from GHCR, and replaces the running container. The workflow checks the live `/version.json` against the target commit.
5. For Supabase edge-function changes: `deploy-supabase.yml` deploys all edge functions, then auto-generates and commits `src/integrations/supabase/types.ts`. Shared database structure changes are authored in canonical `popcre/shared-db` on a feature branch and pull request, then applied through its governed workflow; they are never run from this repository.
6. For pushes to `main` that change files under `apps/worker/`, Railway detects the change and triggers its own rebuild automatically — no GitHub Actions step required. GitHub's green `popdam / production` deployment badge is Railway worker status, not proof that the frontend has deployed.

Railway worker watch patterns in Railway Infrastructure as Code (`.railway/railway.ts`, applied with `railway config apply`) cover `/apps/worker/**` from the repository root, including when the service root is `apps/worker`. This includes the Dockerfile, package manifests, TypeScript configuration, source, and six vendored contract files. The service configuration itself is outside the watched directory. After merge, follow [Applying Railway configuration](#applying-railway-configuration). The worker Dockerfile copies no build inputs from outside this directory. Canonical shared contracts imported at monorepo-relative paths are supplied inside the image by these vendored copies; update the copies together with their canonical source. Unrelated frontend, documentation and shared-db mirror changes must not replace the worker. Automatic deployment remains enabled for worker inputs. See [Railway watch paths](https://docs.railway.com/builds/build-configuration) and [Infrastructure as Code](https://docs.railway.com/infrastructure-as-code).

The [November 5 deployment record](https://github.com/u2giants/popdam3/issues/680#issuecomment-6653605960) covers the original filter release, a documentation-only push that left the worker running, and the next worker change that deployed. After applying a change to the watch pattern, verify the effective pattern on the production service. Compare subsequent merged commits with Railway deployment history: a worker-only push should deploy its exact commit and resume polling, and an unrelated push should leave the deployment ID unchanged.


Both `dam.designflow.app` (PopDAM) and `sg.designflow.app` (PopSG) are served by the same container. Traefik on the VPS routes both hostnames to `popdam-frontend`.

---

## Frontend publishing permissions

The immutable-image PATCH uses `COOLIFY_WRITE_TOKEN`, a dedicated Coolify token scoped only to the PopDAM frontend application. To restore that GitHub Actions secret, use a protected pipe from `op://vibe_coding/Coolify API token - PopDAM frontend immutable image pin (resource scoped)/COOLIFY_WRITE_TOKEN`. Keep the existing `COOLIFY_TOKEN` for deployment triggering; do not widen the shared deploy-only token or substitute an administrative token.

A missing image-pin credential or a rejected PATCH stops deployment before the deploy request. Keep immutable image pinning and the live-version check enabled. The PATCH response is not printed because application configuration may contain sensitive fields.

## GitHub Actions Workflows

| Name | File | Trigger | What it does |
|------|------|---------|-------------|
| CI | `ci.yml` | Push or PR to `main` | Lint, test, and build the frontend with Bun. No deployment. |
| Publish Frontend Image | `publish-frontend.yml` | Push to `main` touching `src/**`, `public/**`, `index.html`, `package.json`, `package-lock.json`, `vite.config.ts`, `tailwind.config.ts`, `postcss.config.js`, `tsconfig*.json`, `Dockerfile`, `Dockerfile.ci`, `nginx.conf`, the shared rules the website uses (see CI path filters below), or the workflow file; also `workflow_dispatch` | `npm ci` → `vite build` → GHCR login via `GHCR_PAT` or `GITHUB_TOKEN` → `docker/build-push-action` with `Dockerfile.ci` → push to GHCR (`:latest`, `:sha-<full-sha>`, `:sha-<short-sha>`, `:<short-sha>`) → pin full-SHA tag in Coolify → POST deploy → verify live commit |
| Deploy Supabase Edge Functions | `deploy-supabase.yml` | Push to `main` touching `supabase/functions/**` or the workflow file; also `workflow_dispatch` | Wait for any running release → end green if `main` already has newer functions → deploy all edge functions except `_shared` and fail the job if any deploy fails → generate TypeScript types → commit types back to `main` with `[skip ci]` |
| Edge Functions Format | `edge-functions-format.yml` | Push or PR to `main` touching `supabase/functions/**/*.ts`; also `workflow_dispatch` | Runs `deno fmt` on `supabase/functions/` and commits any formatting changes back |
| Worker start check | `worker-start-check.yml` | Push or PR to `main` touching `apps/worker/**` or the original of a file copied into `apps/worker/vendor`; also `workflow_dispatch` | Builds the worker's image as Railway does and loads it without network or secrets. A failure means the live worker would not start from that version: do not merge it. Advisory: it never blocks a merge |
| Edge Functions Typecheck | `edge-functions-typecheck.yml` | Push or PR to `main` touching `supabase/functions/**`; also `workflow_dispatch` | Runs `deno check` on every edge function. Advisory: it never blocks a merge, and the deployment does not wait for it |
| Publish Bridge Updater | `publish-bridge-updater.yml` | Push to `main` touching `apps/bridge-updater/**` (pull requests run its end-to-end update without publishing) | Builds and pushes `ghcr.io/u2giants/popdam-bridge-updater` with tags `:stable` and `:sha-<sha>` |
| Publish Bridge Agent | `publish-bridge-agent.yml` | Push to `main` touching `apps/bridge-agent/**` or `packages/path-filters/**`; also tags matching `bridge-v*` | Builds and pushes Docker image `ghcr.io/u2giants/popdam-bridge` to GHCR with tags `:latest`, `:stable`, `:v{version}`, `:<sha>`; upserts `BRIDGE_LATEST_BUILD` in `admin_config` via Supabase PostgREST |
| Publish Windows Agent | `publish-windows-agent.yml` | Push to `main` touching `apps/windows-agent/**` or `packages/path-filters/**` | Builds TypeScript, bundles Node.js runtime, creates NSIS installer and zip artifact, creates versioned GitHub Release and updates `windows-agent-latest` release, POSTs `notify-build` to `agent-api` |
| Publish PopDAM Helper | `publish-popdam-helper.yml` | Push to `main` touching `apps/popdam-helper/**`; also `workflow_dispatch` | Builds Electron app for Windows (x64 NSIS installer) and macOS (arm64 + x64 DMG) in parallel, publishes all artifacts to GitHub Release `popdam-helper-latest` |
| Test PopDAM Helper installers | `popdam-helper-installer-test.yml` | Pull requests touching `apps/popdam-helper/**`; also `workflow_dispatch` | Builds the same installers, publishes nothing, and tests them on Windows and both Macs. Advisory; see [POPDAM_HELPER.md](POPDAM_HELPER.md) |
| OrderList Integration Live Proof | `orderlist-integration-live-proof.yml` | Manual `workflow_dispatch` on `main` only; requires the full deployed frontend commit SHA | Confirms the deployed source binding, verifies production types, performs read-only production acceptance as existing administrator and viewer accounts, and publishes generated-type and live-proof artifacts. It does not create accounts, change permissions, or write customer/application rows. |

**What a workflow may use:** since December 25, 2026, repository settings enforce three rules.

- Every action is pinned to a full commit, for example `actions/checkout@<40 characters> # v4.4.0`. A tag such as `@v4` stops the run before it starts. Shared `popcre/ai-devops` workflow calls use `@ci-stable`.
- Only GitHub's own actions, `popcre/*`, and the outside actions on the allow-list may run. Before a workflow uses a new outside action, add it to `patterns_allowed` in the `actions/permissions/selected-actions` setting through the GitHub API.
- A workflow without a `permissions:` block gets read-only rights, so each workflow states the rights it needs.

A run that ends at once as `startup_failure` with no jobs usually breaks one of the first two rules. The list and the earlier values are in [issue 2038](https://github.com/u2giants/popdam3/issues/2038).

**CI path filters:** `publish-frontend.yml` does not trigger on changes to `docs/**` or top-level `.md` files. The website is also built from some shared server rules, so a change to `operation-policy.js`, `config-utils.ts`, `folder-rules/**`, `image-similarity-config.ts`, `ingestion-rules.ts`, `mg-lookup.ts`, `path-rules.generated.ts`, `product-code.ts`, `search-access.ts` or `semantic-floor.ts` in `supabase/functions/_shared/` publishes it too. `scripts/frontend-publish/workflow-contracts.test.mjs` follows the website's imports and names any shared file missing from that list; in CI it only warns. `deploy-supabase.yml` does not trigger on frontend source changes.

The advisory stale-fixes job in Task Gates retires automatic fixes when their source pull requests change. It covers same-repository pull requests across all target branches, excluding Dependabot, and merge-group events. It runs trusted popcre/ai-devops main code. Review-fixer handles labeled and closed review findings, scheduled sweeps, manual dispatches, and reusable calls.

Evidence: scripts/frontend-publish/workflow-contracts.test.mjs

<!-- kb-decision {"id":"popdam3.automatic-review-fix-retirement-automatic-review-fix-retirement","kind":"incident","scope":"automatic-review-fix-retirement","authority":"application","date":"2026-12-28","status":"settled","source":"docs/deployment.md#github-actions-workflows","terms":["review-fixer","stale-fixes","Task Gates","automatic fix retirement"],"bindings":[],"includes":["Same-repository pull requests and merge groups use the advisory stale-fixes job."],"excludes":["Fork and Dependabot pull requests cannot run stale-fixes. The job does not gate merging."],"exception_to":[],"supersedes":[]} -->

### OrderList Integration Live Proof

The proof workflow checks the full SHA of the frontend already served in
production, validates the production project, generates the real production
TypeScript schema, and runs read-only administrator and viewer acceptance. It
publishes the generated schema, its verification record, and the live proof
record as GitHub Actions artifacts. Dispatch it on `main` only after its normal
merge/deployment gates; it verifies a deployment and does not deploy one.

The workflow uses four existing GitHub secrets. Their 1Password item references
are recorded here for secure maintenance; secret values must never be added to
this document, logs, arguments, or commits.

| GitHub secret | Existing 1Password item reference |
|---|---|
| `POPDAM_TEST_USER` | `op://vibe_coding/7s5uzpbjenka4fpvrqogh44bre` — `username` |
| `POPDAM_TEST_PASSWORD` | `op://vibe_coding/7s5uzpbjenka4fpvrqogh44bre` — `password` |
| `POPDAM_VIEWER_TEST_USER` | `op://vibe_coding/mbspkosvp2rf25qxhqufipxqca` — `username` |
| `POPDAM_VIEWER_TEST_PASSWORD` | `op://vibe_coding/mbspkosvp2rf25qxhqufipxqca` — `password` |

Use those existing accounts only. Transfer values through protected stdin when
maintaining GitHub secrets; do not create accounts or change their permissions.

### Frontend GHCR Package Access

What changed:
`publish-frontend.yml` logs in to GHCR with `GHCR_PAT` when present, otherwise `GITHUB_TOKEN`, uses Docker's official login/build-push actions, and pushes `popdam-frontend:latest`, `:sha-<full-sha>`, `:sha-<short-sha>`, and `:<short-sha>`. It also supports `workflow_dispatch` for manual redeploys.

Why:
On 2026-06-10, production stayed on commit `8c0508d` because later frontend workflows passed build but failed before publishing a newer GHCR `:latest` image. Verified failures were `permission_denied: write_package` for `GITHUB_TOKEN` and `denied` for the existing `GHCR_PAT` retry; the fixed workflow uses a valid package-write `GHCR_PAT` fallback for the user-scoped package.

Future sessions should:
If the live header shows an old commit, compare it to the latest successful `Publish Frontend Image` run, not only the GitHub Deployments sidebar. A green `popdam / production` deployment can be Railway worker status. If frontend image push fails with `permission_denied: write_package`, verify that the `ghcr.io/u2giants/popdam-frontend` package exists, that repository `u2giants/popdam3` has package Actions access, or that repo secret `GHCR_PAT` is a valid package-write token.

### Latest verified OrderList refresh deployment

PR #289 merge `9883315c7d64b9ed274cc92ae3c1d0c73cc6597b` is live. Publish run
`37986360726` succeeded at 4:25 PM EDT; production returned HTTP 200 with token
`9883315`, served asset `/assets/index-B2s-PtZY.js` (SHA-256
`574bdff6df39c7533993996c591b04c8133e62e82b3e25626f29a5258c8c46fb`), and
`APP_DATE=2026-10-09T16:20:46-04:00`. The container is healthy, OCI revision
matches the merge, and Coolify deployment `btf5t1we2eh3alydmt6wxcoi` completed.
Focused administrator/viewer edit and refresh checks passed without production
business-row writes. Native workflow `37987001226` passed 90 checks across both
roles (checks-label manifest SHA-256
`708b9395e8e6e054372a7c9b7a7bb73b03f0ce3448df2acec338b447586eb0e1`). The
schema SHA-256 `fc9041a48038b8604e94a8e0169d06d049214eba57dd609dd296f95823738954`
matched; type artifact `11643178561` SHA-256
`7fdbb47c64e182e3893d104ef3105a751e6a5666efe857d9d640943d306229a7` and live
artifact `11642863862` SHA-256
`54f02a6384171d797ce11ba7ef306dbc39e7d9e41a24c71c3f12b1672332ed59` passed.
Shared-db #4111 and PopDAM #275 are closed. The #275 UI proof passed 53 administrator/viewer checks; report `coldlion-owner-link-proof.json` SHA-256 `fd33979beb4abe88c0a5eb969b58ec7b679ebffda9f227d63b1bfb9b6d7a219f`, with evidence in [#275 completion comment](https://github.com/u2giants/popdam3/issues/275#issuecomment-6089001259). PopDAM #281 is closed after reviewed documentation landed in PR #290. The post-link cohort has 23 lines across 7 Items; missing current Master tracker facts remain Unknown, with no records created.

### Frontend Deploy Verification Checklist

A frontend deployment is not proven live until all four checks pass:

1. The `Publish Frontend Image` GitHub Actions run is green.
2. GHCR has fresh `ghcr.io/u2giants/popdam-frontend:latest`, `:sha-<full-sha>`, `:sha-<short-sha>`, and `:<short-sha>` tags for the target commit.
3. Coolify's deployment record is `finished`; a successful API response only means the deployment was queued.
4. Both `https://dam.designflow.app/library` and `https://sg.designflow.app/library` return HTTP 200 with a fresh `Last-Modified` header or new asset hash.

Common failure split:

- `permission_denied: write_package` in GitHub Actions: the workflow cannot push the user-scoped GHCR package. Check `GHCR_PAT` and package Actions access.
- `unauthorized` in Coolify deployment logs during `docker compose pull`: Coolify on the VPS cannot pull the private GHCR image. Refresh the VPS Docker login for `ghcr.io` without documenting token values.
- Public 502 while the app container is healthy: Traefik may not see Docker services. Check `docker logs coolify-proxy` for Docker provider errors. If `/var/run/docker.sock` inside `coolify-proxy` is stale compared with the host socket, restart only `coolify-proxy` to remount the live socket.

Superseded by the rule below: A newer web merge cancels a frontend release that is still queued or running. A cancelled release is normal: both sites then go live on a later commit that contains the earlier one. When proving a merge is live, use git merge-base --is-ancestor to check that the served commit contains yours, not that it equals yours.

Evidence: .github/workflows/publish-frontend.yml

<!-- kb-decision {"id":"popdam3.superseded-frontend-release-cancelled-frontend-releases","kind":"incident","scope":"superseded-frontend-release","authority":"application","date":"2026-12-24","status":"superseded","source":"docs/deployment.md#frontend-deploy-verification-checklist","terms":["cancelled release","version.json","live version mismatch"],"bindings":[],"includes":["A newer web merge cancels a frontend release that is still queued or running. A cancelled release is normal: both sites then go live on a later commit that contains the earlier one. When proving a merge is live, use git merge-base --is-ancestor to check that the served commit contains yours, not that it equals yours."],"excludes":[],"exception_to":[],"supersedes":[]} -->

A started frontend release always finishes. Only a release still waiting behind it is cancelled, when a newer web merge takes its place, so a cancelled release is normal: both sites then go live on a later commit that contains the earlier one. When proving a merge is live, use git merge-base --is-ancestor to check that the served commit contains yours, not that it equals yours.

Evidence: .github/workflows/publish-frontend.yml

<!-- kb-decision {"id":"popdam3.superseded-frontend-release-started-frontend-releases-finish","kind":"incident","scope":"superseded-frontend-release","authority":"application","date":"2026-12-24","status":"settled","source":"docs/deployment.md#frontend-deploy-verification-checklist","terms":["cancelled release","version.json","live version mismatch"],"bindings":[],"includes":["A started frontend release always finishes. Only a release still waiting behind it is cancelled, when a newer web merge takes its place, so a cancelled release is normal: both sites then go live on a later commit that contains the earlier one. When proving a merge is live, use git merge-base --is-ancestor to check that the served commit contains yours, not that it equals yours."],"excludes":[],"exception_to":[],"supersedes":["popdam3.superseded-frontend-release-cancelled-frontend-releases"]} -->

### Frontend VPS Break-Glass Deploy

What changed:
During the 2026-06-10 PopSG incident, the session shell was already running on the production VPS (`hetz`, public IP `178.156.180.212`). GHCR publish was blocked, so the fixed frontend image was built locally and the Coolify-managed service was recreated from `/data/coolify/applications/qxj8a0j3tpa9lq4q5rs6pezy/docker-compose.yaml` with `docker compose up -d --no-deps --force-recreate`.

Why:
This kept Coolify's compose project, labels, network, restart policy, and container name ownership intact while bypassing the broken GHCR push. The first local image served `403` because `dist/` files copied into nginx as unreadable (`index.html` mode `600`, asset directories `700`); `Dockerfile.ci` now runs `chmod -R a+rX /usr/share/nginx/html` to make future images nginx-readable.

Future sessions should:
Prefer the normal GitHub Actions → GHCR → Coolify path. If GHCR is down or package permissions block an urgent deploy and the shell is already on the VPS, build from a clean checkout of the target commit with `docker build --build-arg APP_COMMIT="$(git rev-parse HEAD)" -t "ghcr.io/u2giants/popdam-frontend:sha-$(git rev-parse HEAD)" .`.

Use the Coolify application's generated Compose file under `/data/coolify/applications/qxj8a0j3tpa9lq4q5rs6pezy/`. If its frontend service references a different tag, add a temporary Compose override setting only that service's `image` to the locally built full-SHA tag. Pass the original file first and the override second with `-f` to both Compose commands. Confirm the target image with `docker compose config --images`, then run `docker compose up -d --pull never --no-deps --force-recreate <frontend-service>`. Verify container health, the target commit at `https://dam.designflow.app/version.json`, and HTTP 200 at `https://sg.designflow.app/library`. Once GHCR access is restored, publish and redeploy through the normal workflow to reconcile Coolify's saved pin.

---

## Docker Image

**Frontend image:** `ghcr.io/u2giants/popdam-frontend`

Tags pushed on every qualifying push to `main`:
- `:latest` — moving tag for the last published build
- `:sha-<full-sha>` — immutable tag pinned in Coolify for deployment
- `:sha-<git-short-sha>` — immutable rollback/audit tag preferred by the CI/CD rules
- `:<git-short-sha>` — immutable tag for rollback (e.g., `ghcr.io/u2giants/popdam-frontend:a3f2c1d`)

**Dockerfile used by CI:** `Dockerfile.ci` (runtime-only nginx stage; the Vite build runs in the GitHub Actions runner before `docker build` is called)

**Runtime base image:** `nginx:1.27-alpine`, port 80. Serves the pre-built `dist/` as static files.

**Build-time args injected by CI:** `APP_COMMIT` (git short hash), `APP_DATE` (ISO commit date). These are embedded in the bundle via `vite.config.ts` `define:` and are not runtime env vars.

**Bridge agent image:** `ghcr.io/u2giants/popdam-bridge`

Tags pushed when `apps/bridge-agent/**` changes:
- `:stable` — what the NAS docker-compose and in-app self-update pull
- `:latest`
- `:v{semver}` (from `apps/bridge-agent/package.json`)
- `:<sha>`

---

## Coolify

**How it is triggered:** GitHub Actions POSTs to the Coolify REST API after publishing the image and setting the application’s `docker_registry_image_tag` to `sha-<full-sha>` via PATCH:

```
POST $COOLIFY_URL/api/v1/deploy?uuid=$COOLIFY_APP_UUID&force=false
Authorization: Bearer $COOLIFY_TOKEN
```

Coolify then pulls `ghcr.io/u2giants/popdam-frontend:sha-<full-sha>` and replaces the running container. No SSH. No `docker run` on the server.

**App UUID:** `qxj8a0j3tpa9lq4q5rs6pezy`

**Traefik service name:** `https-0-qxj8a0j3tpa9lq4q5rs6pezy@docker` (stable across container redeploys; derived from app UUID)

**Coolify URL:** `https://coolify.designflow.app`

**VPS host:** `178.156.180.212`

**Runtime environment variables** live in Coolify — not in GitHub and not baked into the image. The frontend container is a pure static file server and has no runtime env vars. Runtime configuration for agents (DO Spaces keys, OpenRouter keys, etc.) is stored in the `admin_config` Supabase table and delivered to agents via heartbeat responses. The Railway worker's env vars (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`) are set in the Railway dashboard. The OpenRouter key is NOT one of them: the worker reads `admin_config.OPENROUTER_API_KEY` like everything else, and only falls back to a Railway `OPENROUTER_API_KEY` if that row is empty.

**What Coolify owns:** container lifecycle, restart policy, health checks, domain bindings. Domain `dam.designflow.app` is routed via Docker labels that Coolify applies. Domain `sg.designflow.app` is routed via a Traefik file provider at `/data/coolify/proxy/dynamic/popdam-sg.yml` on the VPS host (bind-mounted into `coolify-proxy`), using a `@docker` cross-provider service reference to the same `popdam-frontend` container.

**Private GHCR pull credential:** Coolify's deployment helper uses the VPS Docker credential file (`/root/.docker/config.json`) to pull `ghcr.io/u2giants/popdam-frontend:sha-<full-sha>`. Do not store the token value in docs or commit it to the repo. If Coolify logs `error from registry: unauthorized`, refresh the VPS Docker login for `ghcr.io`, then rerun the GitHub Actions workflow so the deploy still follows the normal CI → GHCR → Coolify path.

---

Coolify's health check is on for popdam-text-embed only (path /health, port 8090, interval 10 s, timeout 10 s, retries 10, start period 30 s), so the old container goes only after the new one is healthy. Without it Coolify removes the old one about 5 seconds after the new one starts, before the models load. Both versions run together for about 15 seconds; a new one needs up to 8.2 GB while loading. The publish run is green only when the live /health shows the merged commit and both models.

Evidence: .github/workflows/publish-text-embed.yml

<!-- kb-decision {"id":"popdam3.text-embed-coolify-health-check-text-search-service-releases","kind":"incident","scope":"text-embed-coolify-health-check","authority":"application","date":"2026-12-24","status":"settled","source":"docs/deployment.md#coolify","terms":["text-embed","Coolify health check","release check"],"bindings":[],"includes":["Coolify's health check is on for popdam-text-embed only (path /health, port 8090, interval 10 s, timeout 10 s, retries 10, start period 30 s), so the old container goes only after the new one is healthy. Without it Coolify removes the old one about 5 seconds after the new one starts, before the models load. Both versions run together for about 15 seconds; a new one needs up to 8.2 GB while loading. The publish run is green only when the live /health shows the merged commit and both models."],"excludes":[],"exception_to":[],"supersedes":[]} -->

## Supabase Deployment

**Workflow:** `deploy-supabase.yml`

**Supabase project:** `qsllyeztdwjgirsysgai` (popdam-prod, Virginia), supplied via GitHub secret `EXTERNAL_SUPABASE_PROJECT_ID`. The previous Ohio project was `ryltkzzernhwnojzouyb`.

**Migrations:** This repo no longer runs database migrations. New shared Supabase schema/data changes must be authored in canonical `popcre/shared-db` under `supabase/migrations/`, tested through the `Shared Supabase Migrations` workflow, and merged via the shared-db feature-branch + PR process. The local `supabase/migrations/` folder is historical only.

**Edge functions:** When `supabase/functions/**` files change, the workflow deploys all subdirectories under `supabase/functions/` except `_shared`, using `supabase functions deploy <name> --no-verify-jwt`. The loop records failures and exits non-zero after attempting all deploys, so a broken function no longer produces a green workflow.

**Release order (#2189):** Releases run one at a time and every waiting run is kept. Every push that the path filter accepts releases all functions. A push run ends green with a notice, and releases nothing, when `main` already has newer functions, because the run for that commit releases them; if that newer run failed, re-run it, not the older one. Automatic formatting commits do not count as newer, because they start no release of their own (#2490). Manual runs skip this check, so a rollback is a manual run on the older branch or tag.

**Supabase CLI version:** It is written in `deploy-supabase.yml` and `publish-sandbox.yml`. Dependabot does not raise it; raise both together by hand a few times a year.

**TypeScript type generation:** After deploying, the workflow runs `supabase gen types typescript --project-id $SUPABASE_PROJECT_ID --schema public,graphql_public,core,api` and writes the output to `src/integrations/supabase/types.ts`. If the file changed, it commits it back to `main` with message `chore: auto-generate Supabase types [skip ci]`. The database clients of the website and the server functions use this file, so a wrong table or column fails their type check; `docs/architecture.md` says what that covers. This repository is public: add a schema only if `shared-db/` already publishes its structure.

**Required GitHub secrets:** `SUPABASE_ACCESS_TOKEN`, `EXTERNAL_SUPABASE_PROJECT_ID`.

**Critical constraint:** Do not add new files under this repo's `supabase/migrations/`. The `Forbid Shared DB Bypass` workflow blocks app-owned shared database changes. Use `shared-db/AGENTS.md` for the canonical migration discipline.

---

## Environment Promotion

There is no staging-to-production promotion. There is one production environment, plus a sandbox built from the same `main` commit for testing only.

**Sandbox site (owner request 2026-11-11):** https://dam-sandbox.designflow.app
runs the same code as production against the shared-db **preview** database
(`publish-sandbox.yml`, every merge to `main`; Coolify app `popdam-sandbox`,
image `ghcr.io/u2giants/popdam-frontend:sandbox`, not pinned because the pin token
reaches only the production app; DNS A record in Cloudflare). The workflow refuses a missing or
production key, runs the production lint gate, and passes only when the live
`version.json` shows the merged commit; its `commit` value starts with `sandbox-`.
It is for trying features safely, not a release step. Build variables:
`SANDBOX_SUPABASE_URL`, `SANDBOX_SUPABASE_ANON_KEY` (publishable); secret
`COOLIFY_SANDBOX_APP_UUID`. Seeded 2026-11-11 with a copy of the latest 500
production OrderList lines (incl. the Burlington buy-sheet lines), their orders
and items; the preview also holds older rehearsal data. Edits there never reach
production.
**No login on the sandbox (owner request 2026-11-11, one day):** the sandbox
build signs in a preview-only admin test account automatically
(`src/lib/sandbox-auto-login.ts`, variables `SANDBOX_AUTO_LOGIN_EMAIL` /
`SANDBOX_AUTO_LOGIN_PASSWORD`; never set for production builds). Remove only on
Albert's word (issue #952): delete that preview user and both variables, then rebuild.
**Sandbox search service (#956):** Library search on the sandbox uses its own
copy of the `dam-search-ai` function on the preview project. `publish-sandbox.yml`
deploys it there on every sandbox publish (and when `supabase/functions/dam-search-ai/**`
or `_shared/**` change); `deploy-supabase.yml` stays production-only. The preview
project carries the function setting `SANDBOX_ALLOWED_ORIGIN=https://dam-sandbox.designflow.app`
so the function accepts the sandbox site (`_shared/sandbox-origin.ts`; ignored on
production). The preview has search keys but no picture vectors and no
query-embedding service, so `admin_config.SEARCH_MODE` there is `keyword`: code and
word search work, picture/semantic matching does not. The test account holds a
`dam` row in `app.app_access` (needed by `require_dam_access`, e.g. filter counts);
both rows are preview data and must be re-added if the preview is reset. No other
function (`admin-api`, `image-similarity`, …) is deployed on the preview, so sandbox
features that call them fail.

Application changes are merged to `main` through feature branches and pull requests after required checks; production workflows run from the merged source. There is no staging-to-production promotion step; the sandbox is for testing only.

Railway auto-deploys the worker when a push to `main` changes files under `apps/worker/`.

---

## Worker outbound connectivity

Railway Infrastructure as Code (`.railway/railway.ts`, applied with `railway config apply`) enables supported outbound IPv6 through `deploy.ipv6EgressEnabled: true`; existing IPv4 remains available. October 11, 2026 live verification of PR #344 proved that the actual worker discovers eight Meta models, including Contributor, over IPv6, while IPv4 and the ordinary default fetch return zero models and Contributor 404. The same protected key works from the operator host. This is a connection-origin difference; billing, capacity and an exact Meta-side cause are not proved.

The direct Meta client uses a request-scoped Undici dispatcher with DNS `order: ipv6first` and native connection-family fallback. It resolves the official hostname normally, preserves TLS verification/SNI and IPv4 connection fallback, and changes no global DNS or dispatcher setting. Other providers and Supabase retain their existing connections. There is no address pin, proxy, model switch, credential rotation, timeout increase, region change or replica change. The worker's existing response validation, Contributor concurrency cap and bounded retries remain in place. Sources: https://docs.railway.com/networking/outbound-networking and https://nodejs.org/api/dns.html#dnslookuphostname-options-callback.

### Exact deployment and single-asset verification for this repair

Owner request in chat, quoted verbatim: "do deeper research. fix the problem" and "tag the untagged PopDAM assets using Muse Spark 1.3 contributor". Owner: Codex chat 01a12c67-9746-7172-9ffb-36ff93bbfec2. Tracker: https://github.com/u2giants/popdam3/issues/96. Independent review must explicitly authorize the source deployment and ONE conditional native real-asset canary described here; code-only/document-only approval does not authorize row writes.

Deploy only by normal feature PR/checks/merge and Railway's automatic GitHub deployment, with all worker operations idle immediately before merge and production gates passed. Production target: Railway project8645c5fe-ae60-413e-8464-508456c65365, environment70aef28e-b9f8-4aa6-b902-c9a06aec08d5, servicef777713f-d0f8-4f9b-9685-37c9090c98ef; one replica in us-east4-eqdc4a. Verify successful merged SHA, effective IPv6=true, unchanged placement/key and ordinary Supabase polling. From that actual runtime, at most four metadata GETs using the shipped Meta dispatcher may establish a nonempty list with Contributor and exact Contributor HTTP200; no paid synthetic probe.

ONLY after those guards pass, take the exact asset identity privately from the sole `params.asset_ids` element in the completed prior `ai-tag-untagged` receipt with run_id90267d0a-25d9-42fc-842a-5bcd67109081. That is an operation ID, not an asset UUID. Immediately before enqueue assert that exact receipt ID, completed status, no external_job, one ID, active/pending asset with working thumbnail and no active AI tags. If anything changes, stop; never choose a replacement asset. Re-prove production Supabase https://qsllyeztdwjgirsysgai.supabase.co, exact `meta-direct/muse-spark-1.3-contributor`, blank fallback/provider pin and no conflicting jobs. Privately back up the receipt. With independent exact-head action approval and production/database gates, use existing admin-api `update-bulk-op`, op_key `ai-tag-untagged`, `only_if_status: completed`, fresh run_id/running state/cursor0/progress.total1 and the one proved asset ID. Assert read-back own run_id and await terminal receipt. No direct SQL writes. Success requires tagged1/failed0, fresh saved ai_tagged_at, exact model, nonblank description and active AI tags. Completed+failed1 is failure. Manual tags and rejection tombstones retain existing protections.

No bulk run, group profiling, PopSG, preview changes or new provider terms are authorized by this one-asset verification. If connection verification or the canary fails, stop without repeating paid requests; preserve failure receipts and review the next exact action. A failed deploy is reverted through a fresh current-upstream reviewed PR removing only owned changes, preserving intervening work. The original missing-tag request remains open until persisted worker proof and separately reviewed bulk processing complete. Required reviewer sentence if approving both actions: "Approved the Meta connection deployment and one conditional native canary as specified."

---

## Rollback

**Frontend rollback:**

1. In the Coolify UI, navigate to the `popdam-frontend` app and open the deployment history.
2. Each past deployment corresponds to a `:<sha>` image tag (e.g., `ghcr.io/u2giants/popdam-frontend:a3f2c1d`).
3. Change the image tag in Coolify to the desired `:<sha>` and trigger a redeploy.
4. Coolify pulls that specific image and replaces the container.

Do not SSH into the server to roll back. Prefer the Coolify UI path.

**Supabase rollback:** Supabase migrations are forward-only. There is no automated rollback mechanism. To undo a migration, write a new migration that reverses the change.

**Railway worker rollback:** Railway keeps deployment history. Roll back via the Railway dashboard by redeploying a prior build.

---

## SSH Access Policy

SSH access to `178.156.180.212` is **emergency break-glass only**. It is not part of any normal deployment path.

Appropriate uses:
- Incident debugging when Coolify cannot provide needed logs
- Emergency repairs that cannot wait for a CI cycle
- One-off diagnostics during an active incident

SSH is not appropriate for:
- Routine deployments (use GitHub Actions → Coolify API)
- Runtime configuration changes (use Coolify UI)
- Schema changes (use canonical `shared-db` branch + PR) or edge function changes (commit to this repo and let `deploy-supabase.yml` deploy functions)
- Hotfixes (use a feature branch and pull request, then merge through the normal protected path)

Any change made via SSH must be followed immediately by committing a permanent fix to the repo or recording the change in Coolify. The server must never become a hidden source of truth.

The `VPS_SSH_KEY` GitHub secret was removed on 2026-05-15. GitHub Actions no longer has SSH access to the VPS.

---

## Bridge Agent Deployment

The bridge agent runs as a Docker container on the Synology NAS, managed by `docker-compose` with the reference file at `deploy/synology/docker-compose.yml`. The image is `ghcr.io/u2giants/popdam-bridge:stable`. A second container, `popdam-bridge-updater`, holds the Docker socket and does the updates (#2039); the bridge itself has no access to Docker.

**Building and publishing (automated):** `publish-bridge-agent.yml` triggers when `apps/bridge-agent/**` or `packages/path-filters/**` changes. It builds and pushes the image with tags `:stable`, `:latest`, `:v{semver}`, and `:<sha>`. After a successful push, it upserts `BRIDGE_LATEST_BUILD` in the `admin_config` table so the admin UI can show the current build.

**Updating on the NAS (two paths):**

Primary — in-app self-update: Admin UI → Settings → Agents → Update. This adds an `AGENT_UPDATE` request to `agent_requests`. The agent receives it once, on the next heartbeat within 5 minutes, and asks the updater container, which pulls `:stable` and recreates the bridge through its existing Compose file, run from a one-shot helper container under the host project name (see KNOWN_QUIRKS #26). If Compose cannot be found or fails, the update stops visibly and preserves the running container; there is no unmanaged `docker run` fallback.

Fallback — manual on NAS:
```bash
sudo docker compose pull
sudo ./update.sh
```

The updater validates Compose before mutation, recreates only `bridge-agent`, waits through the restart window, confirms zero restarts plus Compose ownership, and restores the prior image on failure. Never use `docker compose down` for a bridge update. The PopDAM NAS mount must be writable for marker/check-in behavior; the independent Style Guides mount remains read-only. The reference Compose intentionally omits `deploy.resources.limits.cpus` because the Synology kernel rejects Docker NanoCPU controls.

**A new version of the updater itself** does not install with the button. On the NAS, in the project folder: `sudo docker compose -p popdam pull bridge-updater`, then `sudo docker compose -p popdam up -d --no-deps bridge-updater`. The bridge keeps running. The same goes for any change of the Compose file: save the present file first, and use `up -d` with the project name `popdam`, or Compose makes a second bridge.

**Versioning:** bump `apps/bridge-agent/package.json` version in the same commit as any bridge agent change (patch/minor/major per impact).

---

To prove a new version of the bridge's picture library (sharp) live, open a style group in the library and press Find Sibling Files before and after the update, then compare the pictures. The bridge makes those pictures itself, always at the same address per file. Library thumbnails prove nothing about the bridge while the render policy sends them all to the Windows agent.

Evidence: apps/bridge-agent/src/handlers/sibling-scan.ts

<!-- kb-decision {"id":"popdam3.bridge-picture-library-proof-prove-the-bridge-s-picture-library-live","kind":"incident","scope":"bridge-picture-library-proof","authority":"application","date":"2026-12-26","status":"settled","source":"docs/deployment.md#bridge-agent-deployment","terms":["bridge picture library","sharp upgrade","Find Sibling Files","live proof"],"bindings":[],"includes":["To prove a new version of the bridge's picture library (sharp) live, open a style group in the library and press Find Sibling Files before and after the update, then compare the pictures. The bridge makes those pictures itself, always at the same address per file. Library thumbnails prove nothing about the bridge while the render policy sends them all to the Windows agent."],"excludes":[],"exception_to":[],"supersedes":[]} -->

## Worker Deployment

The cloud worker (`apps/worker/`) runs on Railway as a persistent Node.js process.

**Deploy trigger:** Railway watches `/apps/worker/**` on `main`. A push that changes only `src/` leaves the worker running.

**No manual step required.** Railway detects a matching push, rebuilds from `apps/worker/Dockerfile`, and replaces the running container automatically.

**When you may merge a worker change:** any time, if every running job continues by itself afterwards. See [the owner ruling](decisions/2026-12-25-worker-restart-while-jobs-run.md).

### What a worker release does to a running job

Railway starts the new worker first, then sends the old one a stop signal. The old worker finishes and saves the batch in progress, starts no other, writes `status: "stopped"` to `admin_config.WORKER_HEARTBEAT` and exits. Railway kills it after `drainingSeconds: 600`. The job stays `running`.

The new worker takes no job until the old one reports that it stopped, or has not written a heartbeat for 150 seconds (it was killed). It gives up waiting after 12 minutes and starts anyway, with an error in the log. If two workers ever hold the same job, the database accepts only the first save of each revision and the other worker drops the job. Keep `HANDOVER_LIMIT_MS` (`apps/worker/src/worker-handover.ts`) longer than the drain time; `tests/railway-config.test.mjs` checks it.

Log lines, in order: old "shutdown signal received", new "waiting for the previous worker to finish its batch", old "shutdown complete", new "previous worker has left".

### Applying Railway configuration

The session shipping a configuration change applies it from the merged `main` commit. From the repository root, use an authenticated Railway CLI linked to the production project, environment and worker identified above. Inspect the proposed changes before confirming `railway config apply`. Stop if the preview is unavailable, changes another resource, or proposes any service-variable changes or deletions.

After applying, read back the worker's source branch, root, builder, Dockerfile, watch pattern, IPv6 setting, restart policy, drain and overlap times and replica placement. Record the commit, redacted preview, apply result and readback on the tracking issue. Verify polling and compare deployments as described above. To roll back configuration, revert the change by PR, then preview, apply and verify the reverted configuration from merged `main`.

**Runtime env vars** are set in the Railway dashboard: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `AI_KEY_ENCRYPTION_SECRET`. No AI provider key is set on Railway or in `admin_config`: every one comes from the POP Admin Portal (see `docs/runbooks/ai-provider-key-rotation.md`).

**The worker is not triggered by HTTP.** It runs a continuous polling loop, reading `admin_config.BULK_OPERATIONS` every 1 second. Admin UI actions write a `queued` entry to that config key; the worker picks it up on the next poll.

**Versioning:** bump `apps/worker/package.json` version in the same commit as any worker change.

---

## CI/CD ownership model

Standard single-orchestrated-path, deployment-platform-owned model:

| Owner | Source of truth for |
|-------|---------------------|
| **GitHub** (`main`) | application code, Dockerfiles, Compose, GitHub Actions workflows, deployment docs |
| **GHCR** | built image artifacts (`ghcr.io/u2giants/popdam-frontend`, `ghcr.io/u2giants/popdam-bridge`) |
| **Coolify** | runtime env vars, domains, health checks, restart policy, deploy execution for `popdam-frontend` |
| **Railway** | the worker container lifecycle + its runtime env vars |
| **Production VPS** | runtime host only — never a configuration source |

One normal path, no SSH deploys: merge a reviewed pull request to `main` → GitHub Actions verifies/builds/publishes to GHCR → triggers the Coolify API → Coolify pulls the image. Workflows never SSH the server or run `docker`/`compose` on it as part of a normal deploy. `main` is the only release branch (no staging/promotion).

---

## pg_cron scheduled jobs

pg_cron runs inside Supabase; all jobs are defined in migration files. Current active jobs:

| Job name | Schedule (UTC) | What it does |
|----------|----------------|-------------|
| `nightly-sg-crawl` | `0 2 * * *` | Upserts `STYLE_GUIDE_CRAWL_REQUEST` to trigger the PopSG crawl |
| `nightly-reconcile-sg-asset-counts` | `45 3 * * *` | Calls `refresh_style_group_counts_batch` over all `style_groups` (asset-count drift catch) |
| `purge-render-queue-old-rows` | `0 3 * * *` | Deletes completed/failed `render_queue` rows older than 30 days |
| `purge-sg-render-queue-old-rows` | `15 3 * * *` | Same for `style_guide_render_queue` |
| `purge-asset-path-history-old-rows` | `30 3 * * *` | Deletes `asset_path_history` rows older than 400 days |

The `invoke-bulk-job-runner` cron was removed in migration `20260322000000` — do not re-add it (the `bulk-job-runner` edge function no longer exists; all batch work runs in the Railway worker).
