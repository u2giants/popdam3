---
summary: Local development setup: Node 24 prerequisites, npm scripts, dev server, test and lint, Deno for edge functions.
kind: living
status: current
read-when: setting up or running the app locally
---

# Local Development

## Prerequisites

- **Node.js 24** (CI and the root `Dockerfile` use it; the worker and bridge agent images use 26). The agents' test patterns need 21 or newer.
- **npm** (bundled with Node)
- **Supabase CLI** — for migration and edge function work (`brew install supabase/tap/supabase` or see [supabase.com/docs/guides/cli](https://supabase.com/docs/guides/cli))
- **Deno** — required for edge function format/type checks. In the current Codex environment it is installed at `/root/.deno/bin/deno`; add `/root/.deno/bin` to `PATH` or call that binary directly.
- **Docker** — only needed if building images locally; not required for `npm run dev`

## Frontend (React web app)

```bash
# Install dependencies
npm install

# Start dev server (http://localhost:8080)
npm run dev

# Production build
npm run build

# Lint
npm run lint

# Type check. Rejects unhandled missing values, unused imports and unused
# variables; `npm run build` runs it too, so a new error stops the web release.
npm run typecheck

# Tests (Vitest)
npm test

# Tests that run on plain Node
npm run test:node

# Check that every test file is run by something
node scripts/check-test-runners.mjs
```

A new test file must match a pattern in `scripts/test-runners.json`. If the check
names your file, put the test where an existing runner looks, or add a runner.

The dev server binds to `::` (all interfaces) on port 8080. No `.env.local` file is required — the default Supabase target is defined in `src/lib/app-mode.ts` and connects to the production Supabase project (`qsllyeztdwjgirsysgai`). See quirk #1 in [KNOWN_QUIRKS.md](KNOWN_QUIRKS.md).

On Node 26, npm test fails 13 tests in 5 files because Node hides localStorage unless a storage file is given. These are not real failures. Set NODE_OPTIONS to --no-experimental-webstorage first. CI uses Node 24 and is not affected.

Evidence: src/test/order-list-grid.test.tsx

<!-- kb-decision {"id":"popdam3.node26-web-tests-web-tests-on-node-26","kind":"incident","scope":"node26-web-tests","authority":"application","date":"2026-12-24","status":"settled","source":"docs/development.md#frontend-react-web-app","terms":["Node 26","localStorage","npm test failures"],"bindings":[],"includes":["On Node 26, npm test fails 13 tests in 5 files because Node hides localStorage unless a storage file is given. These are not real failures. Set NODE_OPTIONS to --no-experimental-webstorage first. CI uses Node 24 and is not affected."],"excludes":[],"exception_to":[],"supersedes":[]} -->

Run npm run lint:types after installing worker and agent dependencies, building packages/path-filters, and syncing shared source through the agent pretest scripts. The pass reports warnings for the website, worker, bridge agent and Windows agent. CI runs it as an advisory step after those dependencies are ready.

Evidence: scripts/lint/type-aware-lint.test.mjs

<!-- kb-decision {"id":"popdam3.advisory-type-aware-lint-advisory-type-aware-lint","kind":"incident","scope":"advisory-type-aware-lint","authority":"application","date":"2026-12-27","status":"settled","source":"docs/development.md#frontend-react-web-app","terms":["type-aware lint","async promise warnings","lint:types"],"bindings":[],"includes":["Run npm run lint:types after installing worker and agent dependencies, building packages/path-filters, and syncing shared source through the agent pretest scripts. The pass reports warnings for the website, worker, bridge agent and Windows agent. CI runs it as an advisory step after those dependencies are ready."],"excludes":[],"exception_to":[],"supersedes":[]} -->

### Running against the shared-db preview database

Set **both** of these to point a local run at the preview branch instead of
production. Setting only one is a startup error rather than a silent fall back
to production, so a preview test can never write to the live database by
accident. The values live in 1Password (`vibe_coding`, item *Supabase Preview
Branch Credentials - shared POP database*); never paste them into a committed
file.

```bash
VITE_SUPABASE_URL=... VITE_SUPABASE_ANON_KEY=... npm run dev
```

Pages that write data show an amber "Connected to a non-production database"
banner while this override is active.

### Preview PopSG mode

Add `?mode=popsg` to any URL. The mode is stored in `sessionStorage` for the tab, so it persists across navigation within the tab but resets on a new tab. To reset to PopDAM: `?mode=popdam` or open a fresh tab.

```
http://localhost:8080/library?mode=popsg
```

The app checks hostname → `sg.designflow.app` = PopSG, `dam.designflow.app` = PopDAM. The query param overrides hostname detection for local testing. See `src/lib/app-mode.ts`.

### Build-time metadata

The Vite build injects `APP_COMMIT` and `APP_DATE` from env vars (set in CI). These are optional — omitting them makes the version display blank in the header.

```bash
APP_COMMIT=$(git rev-parse --short HEAD) APP_DATE=$(git log -1 --format=%cI) npm run build
```

## Shared Database Changes

This repo does not own shared Supabase migrations anymore. For any DDL,
policy, trigger, RPC, pg_cron, view, or data migration:

1. Stop editing this repo.
2. Switch to canonical `/worksp/shared-db`.
3. Follow `shared-db/AGENTS.md` and create a shared-db branch + PR.
4. Return here only for app/function/type changes that consume the new contract.

Use this repo for Supabase edge-function code under `supabase/functions/**`.
Do not add new files under this repo's `supabase/migrations/`.

## Edge Functions

Edge functions run on Deno in the `supabase/functions/` directory. To test locally:

```bash
supabase functions serve <function-name> --env-file supabase/functions/.env
```

Format check (run by CI on every push touching functions):
```bash
deno fmt --check supabase/functions/
```

Type check every edge function (run by an advisory CI check on every pull request touching functions; it must report nothing):
```bash
cd supabase/functions && deno check --frozen */index.ts
```

Shared code lives in `supabase/functions/_shared/`. Both `admin-api` and `agent-api` are monolithic routers (all routes in one function) — see quirk #5 in [KNOWN_QUIRKS.md](KNOWN_QUIRKS.md).

## Individual Apps

Each app under `apps/` has its own `package.json`. Run from the app directory:

```bash
cd apps/bridge-agent
npm install
npm run dev          # watch mode with tsx
npm run build        # compile to dist/
```

```bash
cd apps/worker
npm install
npm run dev          # starts the worker process
npm run build
```

```bash
cd apps/popdam-helper
npm ci               # exact versions from package-lock.json
npm run dev          # electron-vite dev (opens Electron window)
npm run typecheck
npm run build        # electron-vite build
npm run dist:mac     # macOS package (signing/notarization requires GitHub secrets in CI)
npm run dist:win     # Windows NSIS package
```

```bash
cd apps/windows-agent
npm install
npm run dev          # tsx watch
npm run build
```

The bridge backfill, both samplers and both Illustrator compatibility probes release the MuPDF documents, pages, structured text, pixmaps and devices they open. Copy PNG bytes before release and keep the sampler document alive through the drawing fallback.

Evidence: apps/windows-agent/src/pdf-resources.vitest.ts

<!-- kb-decision {"id":"popdam3.agent-pdf-memory-release-pdf-memory-release-in-the-agents","kind":"incident","scope":"agent-pdf-memory-release","authority":"application","date":"2026-12-28","status":"settled","source":"docs/development.md#individual-apps","terms":["PDF memory release","MuPDF cleanup","agent PDF sampler"],"bindings":[],"includes":["The bridge backfill, both samplers and both Illustrator compatibility probes release the MuPDF documents, pages, structured text, pixmaps and devices they open. Copy PNG bytes before release and keep the sampler document alive through the drawing fallback."],"excludes":[],"exception_to":[],"supersedes":[]} -->

## Git Workflow

Make application changes on a feature branch and open a pull request to `main`.
Check `git remote -v` and push to a remote verified as
`https://github.com/u2giants/popdam3.git`; do not assume a remote alias identifies
GitHub. Let required checks and the protected merge path decide when it lands.
Never push application changes directly to `main`. See [AGENTS.md](../AGENTS.md)
for the repository policy.

```bash
git switch -c codex/<task>
git add <files>
git commit -m "..."
git push -u <verified-github-remote> codex/<task>
```

After a pull request touching `supabase/functions/` merges to `main`, check the `Deploy Supabase Edge Functions` workflow run in GitHub Actions. Database migrations belong in canonical `shared-db`, not this repo.

After a pull request touching `apps/worker/` merges to `main`, Railway auto-deploys. No workflow file — Railway watches `main` directly. Changes to `apps/worker/` do **not** trigger `deploy-supabase.yml` or `publish-frontend.yml`; only Railway picks them up. Bump `apps/worker/package.json` version in the same pull request.

For a pull request touching `apps/bridge-agent/`, bump `apps/bridge-agent/package.json` in that pull request before merge; after it merges to `main`, verify the bridge publish workflow.
