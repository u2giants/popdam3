---
summary: "Issue #1551 plan: unified POP Admin Portal (AI Settings Step 1 & 2, Users & Roles, Data Admin) for all 5 POP apps. Read STATUS first."
kind: plan
status: done
read-when: implementing issue #1551 or any of its 7 child phase issues (#1552-#1558), or changing shared AI model pool / users-and-roles / Data Admin architecture
---

# Plan: Unified POP Admin Portal — Shared AI Settings (Step 1 & 2), Users & Roles, and Data Admin (u2giants/popdam3#1551)

- **Parent Epic:** https://github.com/u2giants/popdam3/issues/1551
- **Phase Child Issues:**
  - Phase 1 (Shared DB Contracts): https://github.com/u2giants/popdam3/issues/1552
  - Phase 2 (Shared Platform Repo, Shell, SSO, Coolify): https://github.com/u2giants/popdam3/issues/1553
  - Phase 3 (Unified AI Settings — Step 1, Step 2 & OpenRouter Providers): https://github.com/u2giants/popdam3/issues/1554
  - Phase 4 (Unified Users & Roles — closes `popdam3#566`): https://github.com/u2giants/popdam3/issues/1555
  - Phase 5 (Migrate Data Admin into Combined Portal): https://github.com/u2giants/popdam3/issues/1556
  - Phase 6 (Cut Over PopDAM & DesignFlow): https://github.com/u2giants/popdam3/issues/1557
  - Phase 7 (Onboard PopCRM, PopPIM, and The Oracle): https://github.com/u2giants/popdam3/issues/1558
- **Paired Handoff:** [HANDOFF.d/2026-11-30T0342Z-edge-dev-antigravity-shared-admin-portal-plan.md](../../HANDOFF.d/2026-11-30T0342Z-edge-dev-antigravity-shared-admin-portal-plan.md)
- **Written:** November 29, 2026, 10:42 PM EST on `edge-dev` by Antigravity (session `ddca41a4`). Planning only: no code was changed.

## STATUS — read before executing

**Start here for a fresh session:** Begin at **Phase 1 (Issue #1552)** in `popcre/shared-db`. Before starting any downstream phase, re-read that phase's section and all downstream phases to check for drift.

| Phase / Step | Child Issue | Status | Updated (EST) | Evidence |
|---|---|---|---|---|
| Phase 1: Shared DB contracts for per-app AI config & Users/Roles | #1552 | ✅ done | 2026-11-30 | `popcre/shared-db#7285` (`20261225152608_shared_admin_ai_and_roles.sql`) promoted (`46360961655`); live readback + 35 features seeded (`verify_live_portal.mjs`) |
| Phase 2: Create `u2giants/central_admin` repo, portal shell, SSO & Coolify deploy | #1553 | ✅ done | 2026-11-30 | `u2giants/central_admin` (`main` `9a78335f`); live at `admin.designflow.app` & `admin-dev.designflow.app`; `verify_live_portal.mjs` (`/api/me` 401/403/200) |
| Phase 3: Unified AI Settings module (Step 1, Step 2 & OpenRouter Providers) | #1554 | ✅ done | 2026-11-30 | Migrated PopDAM & DesignFlow configs into `core.ai_app_*`; live API isolation/409/rule checks + 5 Playwright screenshots (`phase3_*.png`) passed |
| Phase 4: Unified Users & Roles module (close `popdam3#566`) | #1555 | ✅ done | 2026-11-30 | `u2giants/popdam3#1563`, `u2giants/popcrm-web#75`, `popcre/shared-db#7289` merged; `verify_phase4_users_roles_live.mjs` passed; `#566` live proof checked |
| Phase 5: Migrate Data Admin from `popdam3` into combined portal | #1556 | ✅ done | 2026-11-30 | Ported into `central_admin/src/modules/data-admin/`; `shared-db#7288` & `popdam3#1562` merged; `data.designflow.app` 308 verified; `#1179` closed |
| Phase 6: Cut over PopDAM & DesignFlow to shared AI Settings | #1557 | ✅ done | 2026-11-30 | `u2giants/popdam3#1564`, `popcre/designflow-backend#696`/`#697`, `popcre/designflow-frontend#728`/`#729` merged; live `dam.designflow.app` & `alsand.designflow.app` verified |
| Phase 7: Onboard PopCRM, PopPIM, and The Oracle | #1558 | ✅ done | 2026-11-30 | `popcrm-web#76`, `poppim-web#37`, `theoracle#735` merged & deployed (`verify_cutovers_live.mjs` + `core.get_app_ai_runtime_config` HTTP 200) |

---

## 1. The ultimate goal — what we are actually trying to achieve

Give POP Creations **one combined admin website** (`https://admin.designflow.app`) so an administrator goes to one place to manage:
1. **AI Settings** across all five product applications (**PopDAM**, **DesignFlow**, **The Oracle**, **PopCRM**, and **PopPIM**) — using the exact same software for **Step 1 (Model Pool & per-app provider API keys)**, **Step 2 (scoping allowed models to each app's specific AI functions)**, and the company-wide **OpenRouter Providers** allow/block/prefer list (`core.ai_provider_registry`), while keeping each app's API keys and Step 1 pool isolated to that app.
2. **Users & Roles** across all applications — replacing the legacy assumption that DesignFlow owns role administration and closing the gap where PopDAM and PopCRM have partial or missing role-assignment controls.
3. **Data Admin** — bringing shared Master Data curation (Customers, Vendors, Licensors, Properties, Scraped Properties, duplicate merges) into the same admin portal instead of housing it inside the PopDAM repository.

When this is done, adding a new AI model, rotating an app's OpenRouter/OpenAI/Anthropic/Gemini/Meta/ScaleDown key, swapping which model powers a function in any of the five apps, or changing an employee's app access and role will happen in **one screen**, backed by **one database contract**, with **zero duplicated model-picker UIs or provider-catalog fetchers** across product repositories.

**If a step conflicts with this goal, the goal wins — stop and flag it.**

---

## 2. What this application is

This initiative spans one new combined admin portal (`pop-admin`), the shared company database (`popcre/shared-db`), and five consuming product applications:

| System / App | Repo (GitHub) | Web / API Stack | Production URL & Host | AI / Admin Role Today |
|---|---|---|---|---|
| **POP Admin Portal (NEW)** | `u2giants/pop-admin` | React 19 + Vite + TypeScript + Tailwind + shadcn/ui + Node API (`server/`) | `https://admin.designflow.app` / `https://admin-dev.designflow.app` (Coolify on `hetz`, GHCR) | Single combined admin portal: AI Settings, Users & Roles, Data Admin |
| **Shared Database** | `popcre/shared-db` (`main`) | PostgreSQL (Supabase), SQL migrations & contract tests | Prod `qsllyeztdwjgirsysgai`, Preview `rjyboqwcdzcocqgmsyel` | Single source of truth for schema, `app.*` auth/roles, `core.*` master data, `core.ai_provider_registry` |
| **PopDAM (and PopSG)** | `u2giants/popdam3` (`main`) | React + Vite + Tailwind + shadcn/ui; Supabase Edge Functions (`supabase/functions/`); Railway Cloud Worker (`apps/worker/`) | `https://dam.designflow.app`, `https://sg.designflow.app` (Coolify + Railway); also currently hosts `apps/db-data-admin/` (`https://data.designflow.app`) | Has full 3-tab AI Settings (`General`, `Step 1 · Model Pool`, `Step 2 · AI Features`) reading `admin_config`; hosts `apps/db-data-admin/` |
| **DesignFlow PLM** | `popcre/designflow-frontend`, `popcre/designflow-backend`, `popcre/designflow-bff` (`sandbox-albert` → `develop` → `main`) | Angular 22 + Express/Node.js (GCP Cloud Run / Cloud Build) | DesignFlow PLM (`designflow.app`) | Has its own `model-pool.service.js` (`app_settings`) + Angular `ai-settings.component.ts`; historically designated sole writer of `app.user_role` |
| **The Oracle** | `u2giants/theoracle` (`main`) | Next.js (`apps/web`, Vercel) + Drizzle (`packages/db`) + Trigger.dev workers | Vercel web + Trigger.dev | Has `/admin` employee directory; embeds/AI calls spread across `brain` API proxy, Teams bot, and workers without unified Step 1/Step 2 picker |
| **PopCRM** | `u2giants/popcrm-web` (`main`) | React + Vite + Tailwind + Node worker (`workers/crm-worker-supabase.mjs`) | `https://crm.designflow.app` (Coolify) | Hardcoded `AI_MODELS` dropdown in `SettingsPage.tsx` writing `crm.ai_model_config`; inline `crm_admin_set_app_access` RPC |
| **PopPIM** | `u2giants/poppim-web` (`main`) | React + Vite + Tailwind + shadcn/ui + `jev-gateway` Node service | Coolify + `jev-gateway` | `jev-gateway` enforces strict fail-closed `ENV_ALLOWLIST` refusing `service_role`; `database.types.ts` references `ai_model` columns |

---

## 3. What triggered this work

On November 29, 2026, Albert reviewed the AI model-picker duplication across the company:
- DesignFlow and PopDAM had each implemented separate versions of **Step 1 (Model Pool)** and **Step 2 (AI Features)** (`model-pool.service.js` + Angular `ai-settings.component.ts` vs. `AiModelPoolTab.tsx` + `AiFeaturesTab.tsx` + `admin-api`), while PopCRM had a hardcoded `AI_MODELS` constant and PopPIM / The Oracle had no shared picker at all.
- Albert explicitly requested that **PopDAM, DesignFlow, The Oracle, PopCRM, and PopPIM** all use **the same software** for Step 1 (model pool, **separate per app with each app using its own scoped API key**) and Step 2 (scoping allowed models to each app's functions).
- In the same conversation, Albert confirmed that **Data Admin** is still needed (MG06 was only a one-time property cleanup, not ongoing Master Data curation), that **Users & Roles** should not stay trapped in DesignFlow when all apps share central SSO, and that all shared admin modules should live in **one combined admin website** backed by a dedicated shared-modules repository and `popcre/shared-db`.

---

## 4. Scope — in and out

### In scope
1. **Phase 1 (`#1552`):** Shared PostgreSQL tables, RLS policies, and `SECURITY DEFINER` RPCs in `popcre/shared-db` for per-app encrypted AI provider keys, shared live provider catalogs, per-app Step 1 pools, per-app Step 2 feature registries/assignments, admin updates to `core.ai_provider_registry` (`core.admin_upsert_ai_provider_rule`), and centralized Users & Roles management (completing the backend prerequisite for `u2giants/popdam3#566`).
2. **Phase 2 (`#1553`):** New shared platform repository (`u2giants/pop-admin`), React/Vite/Node portal shell, Microsoft/Azure Supabase Auth login (`administrator`-only), AES-256-GCM key sealing/unsealing, live provider catalog fetchers, CI, and Coolify dev/prod deployments (`admin-dev.designflow.app`, `admin.designflow.app`).
3. **Phase 3 (`#1554`):** Unified **AI Settings** module (`Step 1 · Model Pool`, `Step 2 · AI Features`, and editable company-wide `OpenRouter Providers` allow/block/prefer sub-tab) supporting per-app selection across all five product apps (`popdam`, `designflow`, `oracle`, `popcrm`, `poppim`) with URL deep-linking and adversarial security/resilience tests.
4. **Phase 4 (`#1555`):** Unified **Users & Roles** module in `pop-admin`, retiring duplicate user/role mutation forms from PopDAM and PopCRM, updating shared ownership docs away from DesignFlow, and closing `u2giants/popdam3#566`.
5. **Phase 5 (`#1556`):** Migrating `apps/db-data-admin/` out of `u2giants/popdam3` into `pop-admin` (`/data-admin`), updating `shared-db` domain ownership docs, redirecting `https://data.designflow.app` → `https://admin.designflow.app/data-admin`, and retiring `apps/db-data-admin/` from `popdam3`.
6. **Phase 6 (`#1557`):** Cutting over **PopDAM** and **DesignFlow** backends to read `core.get_app_ai_runtime_config` and replacing their Step 1 / Step 2 UIs with deep-links to `https://admin.designflow.app/ai-settings?app=<slug>`.
7. **Phase 7 (`#1558`):** Onboarding **PopCRM**, **PopPIM** (preserving `jev-gateway`'s no-`service_role` guard), and **The Oracle** to `core.get_app_ai_runtime_config` and adding Settings deep-links.

### Explicitly NOT in this plan
- **Do NOT** rewrite DesignFlow from Angular 22 to React, or replace product-app UIs with a shared npm UI component library.
- **Do NOT** put web/UI application runtime code into `popcre/shared-db` (`shared-db` owns migrations, SQL contracts, generated types, and data-sync scripts only).
- **Do NOT** merge or modify existing ColdLion/OPA/Paramount/Warner ERP or licensor data-sync jobs.
- **Do NOT** change AI task prompts, structured-output schemas, Vision Bake-Off evaluation logic, HTS Lab evaluation logic, or SigLIP2 self-hosted embedding pipelines (those workflows merely *read* the selected model/key from the new shared config).
- **Do NOT** add *automated* host-demotion rules to OpenRouter provider routing before the `#1493` host consistency study closes on 2026-12-05 (the manual/admin allow/block/prefer UI backed by `core.ai_provider_registry` *is* in scope in Phase 3; automatic demotion policies remain out of scope pending owner review).
- **Do NOT** build custom token-spend accounting or billing dashboards beyond displaying OpenRouter's list price per million tokens.

---

## 5. Current state of the code

Every fact below was directly observed in the workspaces on November 29, 2026:

- **PopDAM (`u2giants/popdam3`, `main` at `4b961add`):**
  - AI Settings UI already implements the 3-tab structure (`General`, `Step 1 · Model Pool`, `Step 2 · AI Features`) in `src/components/settings/ai-settings/AiSettingsTab.tsx:1-93`, `AiModelPoolTab.tsx:1-595`, `AiFeaturesTab.tsx`, `AiSettingsGeneralTab.tsx`, and `useAiSettingsData.ts:1-244`.
  - Reads/writes per-app `admin_config` keys (`AI_MODELS`, `AI_TASK_MODELS`, `AI_MODEL_DISPLAY_NAMES`, `AI_MODEL_POOL`, `PDF_EXTRACTION_CONFIG`, `OPENAI_ROUTE`, `OPENROUTER_API_KEY`, `GOOGLE_AI_API_KEY`, `META_API_KEY`, `SCALEDOWN_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`) via `supabase/functions/admin-api/index.ts:233,259,911`.
  - `src/components/settings/ai-settings/ai-features-registry.ts:16-204` defines the 6 AI providers and 9 PopDAM features (`vision_tagging`, `text_classification`, `vision_bakeoff`, `pdf_extraction`, `pdf_sample_vision`, `rich_pdf_extraction`, `grid_ai_helper`, `master_data_jev`, `search_embeddings`) plus rich `TASK_MODEL_BRIEFS` (`lines 206-281`) and `findDroppedInUseFeatures` (`lines 310-330`).
  - `supabase/functions/_shared/ai-provider-catalog.ts:1-398` merges live provider catalogs (OpenRouter, Google, OpenAI, Anthropic, Meta, ScaleDown) with capability inference and OpenRouter pricing.
  - `apps/worker/src/openrouter.ts:1-974` consumes the configured models, applies Exacto routing, and integrates `core.ai_provider_registry`.
  - `apps/db-data-admin/` is an independent React 19 + Vite + RevoGrid (`@revolist/react-datagrid` 4.23.22) app inside `popdam3` (`apps/db-data-admin/package.json:1-43`) deployed via `.github/workflows/db-data-admin.yml` to `https://data.designflow.app`. Open issue `u2giants/popdam3#1179` tracks a CI gate edge case there.
  - `docs/AUTHENTICATION.md:14-53` documents Microsoft/Azure Supabase SSO, `on_auth_user_created_popdam`, and notes that DesignFlow is currently the intended sole administrative writer of `app.user_role` / `app.app_access`. Open issue `u2giants/popdam3#566` asks for a per-user app-role picker UI.
  - Open review-finding issues `u2giants/popdam3#1543` and `#1548` exist on recent PopDAM AI Settings PRs.
- **DesignFlow PLM (`popcre/designflow-backend` & `popcre/designflow-frontend`):**
  - `designflow-backend/services/model-pool.service.js:1-596` stores Step 1 state in `app_settings` (`model-pool`, `model-pool-keys` encrypted with AES-256-GCM at `lines 317-416`, and `model-price-list` at `lines 24-31`) and fetches OpenAI, Anthropic, Google Gemini, OpenRouter, etc. (`lines 48-150`).
  - `designflow-frontend/src/app/pages/editor/ai-settings/ai-settings.component.ts` (Angular 22) implements its own separate AI Settings & task brief UI (`hts-classification`, `lines 43-75`).
  - `designflow-backend/routes/` includes `auth.router.js`, `role.router.js`, and `user.router.js` alongside `dflow."Roles"` / `dflow."RolePermissions"` in `shared-db`.
- **PopCRM (`u2giants/popcrm-web`, `main`):**
  - `src/features/crm/constants.ts:109-127` hardcodes `AI_MODELS` (`GPT_5_4` .. `CLAUDE_HAIKU_4_5`) and 4 `AI_MODEL_FIELDS` (`email_routing_model`, `fireflies_routing_model`, `transcript_split_model`, `opportunity_summary_model`).
  - `src/pages/SettingsPage.tsx:108-155` renders a `<Select>` over that hardcoded list and saves to `crm.ai_model_config`; also calls `crm_admin_set_app_access` (`src/features/crm/api.ts:106`).
  - `workers/crm-worker-supabase.mjs:190-193,404-534` resolves hardcoded enum aliases and reads `OPENROUTER_API_KEY` from worker env.
- **PopPIM (`u2giants/poppim-web`, `main`):**
  - `src/lib/database.types.ts` already reflects shared `app.app_access`, `crm_ai_model_config_list`, and `ai_model` columns.
  - `jev-gateway/src/config.mjs:5-68` enforces a strict fail-closed `ENV_ALLOWLIST` that explicitly throws `"refusing service-role env name"` (`line 34`) if any `service_role` variable is present.
- **The Oracle (`u2giants/theoracle`, `main`):**
  - Next.js monorepo (`apps/web`, `packages/auth`, `packages/db`, `packages/shared`) with `/admin/employees` management (`apps/web/app/admin/employees/`) and AI endpoints (`apps/web/app/api/brain/[...path]/route.ts`, Teams bot routes, Trigger.dev tasks). `packages/shared/src/domains.ts:334` locks embedding dimensions.
- **Shared Database (`popcre/shared-db`, `main`):**
  - `supabase/migrations/20260621150815_app_core.sql:3-45` defines `app.role`, `app.profile`, `app.user_role`, `app.app_access`, and `app.activity`.
  - `supabase/migrations/20261225152001_ai_provider_registry.sql` + `docs/ai-provider-registry.md:1-58` already establish the company-wide cross-app pattern for shared AI configuration (`core.ai_provider_registry`, `core.ai_provider_registry_effective`, startup load + hourly refresh + last-good cache).
  - `DB_Data_Admin.md:1-45` records that Data Admin (`https://data.designflow.app`) is owned by `popcre/shared-db` in spec while temporarily housed at `apps/db-data-admin/` in `u2giants/popdam3`.

---

## 6. Key findings and root cause

1. **Framework mismatch blocks a shared UI npm package:** PopDAM, PopCRM, and PopPIM use React + Vite, The Oracle uses Next.js, and DesignFlow uses **Angular 22**. You cannot drop a React component package into Angular 22 without Web Component wrappers, duplicate auth/state adapters, and five separate build/deploy cycles every time a provider changes its API.
2. **Each app owns private config storage today:** PopDAM uses `admin_config`, DesignFlow uses `app_settings`, PopCRM uses `crm.ai_model_config` + hardcoded TypeScript arrays, and The Oracle / PopPIM rely on env vars. Because there is no shared `core.ai_app_*` contract in `popcre/shared-db`, every app had to rebuild key encryption, catalog fetching, Step 1 pooling, and Step 2 pickers.
3. **Centralized SSO already exists, but admin ownership is fragmented:** All apps already share Supabase Auth + `app.profile` + `app.user_role` + `app.app_access`, yet DesignFlow was historically labeled sole writer (`popdam3/docs/AUTHENTICATION.md:48-49`) while CRM built its own access toggle RPC (`crm_admin_set_app_access`) and PopDAM has open issue `#566`.
4. **Data Admin is already an independent React/Vite app:** `apps/db-data-admin/` already runs completely standalone from PopDAM (`apps/db-data-admin/package.json`), making it cleanly portable into a combined portal.

---

## 7. Approaches considered and REJECTED, and why

| Rejected Approach | Why It Was Rejected |
|---|---|
| **1. Shared React npm UI package imported by all 5 apps** | Fails for DesignFlow (Angular 22), requires 5 separate PRs/deploys to ship any Step 1/Step 2 change, and still forces 5 different backend key-encryption implementations. |
| **2. Hosting the shared Admin Portal inside `u2giants/popdam3`** | Couples company-wide administration (including DesignFlow, CRM, PIM, Oracle, and user roles) to PopDAM's release pipeline and permissions, repeating the awkwardness that forced `apps/db-data-admin/` to be isolated inside `popdam3`. |
| **3. Putting the Admin Portal web app inside `popcre/shared-db`** | Violates `popcre/shared-db`'s strict contract (`AGENTS.md:98-99`: no `package.json`, no application runtime; migrations/contracts/syncs only), and would slow down every DB migration PR with frontend build/Playwright gates. |
| **4. One company-wide shared Step 1 pool and shared API keys** | **Rejected by owner (Albert, Nov 29, 2026):** Each app must maintain its own Step 1 pool and its own scoped provider API keys so billing, quotas, and model exposure stay strictly isolated per application. |
| **5. Keeping Users & Roles administration inside DesignFlow** | **Rejected by owner (Albert, Nov 29, 2026):** Authentication is already centralized across all apps, so user/role administration belongs in the neutral shared Admin Portal alongside AI Settings and Data Admin. |
| **6. Separate standalone admin websites per module** | **Rejected by owner (Albert, Nov 29, 2026):** One combined admin website with tabs (`AI Settings`, `Users & Roles`, `Data Admin`, future modules) gives administrators one URL and one login. |

---

## 8. Design decisions already made, and their reasoning

### Locked decisions (do NOT relitigate)
1. **2026-11-29 — Combined Admin Website:** One unified web portal (`AI Settings`, `Users & Roles`, `Data Admin`, extensible for future shared modules).
2. **2026-11-29 — Per-App Isolation for Step 1 & Keys:** `Step 1 · Model Pool` and provider API keys are **separate per app** (`popdam`, `designflow`, `oracle`, `popcrm`, `poppim`). Keys are write-only in the UI, encrypted at rest with AES-256-GCM, and never returned to the browser.
3. **2026-11-29 — Dedicated Shared Platform Repo (`u2giants/pop-admin`):** Shared portal code lives in its own repository under Albert's personal GitHub (`u2giants/pop-admin`), separate from `popcre/shared-db` and separate from all 5 product apps.
4. **2026-11-29 — Shared Database Remains in `popcre/shared-db`:** All new tables, enums, RLS policies, and `SECURITY DEFINER` RPCs are authored claim-first in `popcre/shared-db` and promoted through preview rehearsal.
5. **2026-11-29 — Data Admin Retained & Migrated:** Data Admin remains active and moves from `u2giants/popdam3/apps/db-data-admin` into the combined portal; `https://data.designflow.app` redirects to the new portal path.
6. **2026-11-29 — Users & Roles Moves Out of DesignFlow:** Centralized in the new portal via `app.admin_*` RPCs, resolving `u2giants/popdam3#566`.
7. **2026-11-29 — Runtime Consumption via Shared RPC + Last-Good Cache:** Product apps read their assigned models and encrypted keys from `core.get_app_ai_runtime_config(p_app_slug)` at startup / periodic refresh and retain the last-good config if a DB read transiently fails (same resilience contract as `core.ai_provider_registry`).
8. **2026-11-29 — OpenRouter Provider List Inside AI Settings:** The company-wide OpenRouter provider `allow` / `block` / `prefer` list (`core.ai_provider_registry` / `core.ai_provider_registry_effective`) is an editable third sub-tab (`OpenRouter Providers`, clearly badged "Company-wide · applies to all apps") inside the shared AI Settings module, written via `core.admin_upsert_ai_provider_rule`.

### Open decisions (to confirm or finalize within criteria)
1. **Primary Portal Hostname:** Default is `https://admin.designflow.app` (`https://admin-dev.designflow.app` for dev), with Coolify/Cloudflare HTTP 308 redirect from `https://data.designflow.app` once Phase 5 is live.
2. **Product App Integration UX:** Default is opening `https://admin.designflow.app/ai-settings?app=<slug>` from each app's Settings page (same-origin SSO session works seamlessly across `*.designflow.app` or via Microsoft SSO). Implementers may optionally add an iframe embed later only if X-Frame/CSP headers are explicitly tested without breaking Supabase OAuth redirects.

---

## 9. The plan — numbered, ordered, executable steps

> **Context Cut-Point Rule:** Each Phase below maps 1-to-1 to a child issue under `#1551`. At the start of every phase (after any fresh-session handoff), **re-read this plan's STATUS table, that phase, and all downstream phases** to catch any upstream drift before writing code.
> **Hold-Time Rule:** No step, cooldown, wait, or retry delay may exceed **30 minutes**.

### Phase 1 — Shared Database Contracts (`popcre/shared-db`, Issue #1552)
*Cut point after Phase 1: migration promoted to production `qsllyeztdwjgirsysgai`.*

1. **Step 1.1 — Open claim-first `db-claim` issue & worktree in `popcre/shared-db`**
   - **Action:** Check open `db-claim` issues in `popcre/shared-db` (`gh issue list -R popcre/shared-db --label db-claim`), open a claim issue for `core.ai_app_*` and `app.admin_*`, and create a clean worktree from `origin/main` in `d:\repos\shared-db-worktrees\`.
   - **Dependencies:** None.
   - **Verification gate:** Claim issue created; worktree checked out cleanly from `origin/main` with zero table-claim conflicts.
   - **Who does it:** `lead-only` — Reason: `shared-db` claim-first ownership and anti-collision protocol cannot be delegated.

2. **Step 1.2 — Author AI Config tables & scoped runtime RPC**
   - **Action:** Create timestamped migration `supabase/migrations/<YYYYMMDDHHMMSS>_shared_admin_ai_and_roles.sql` adding:
     - `core.ai_app_provider_key` (`id uuid pk`, `app_slug text not null`, `provider_id text not null`, `ciphertext_b64 text not null`, `iv_b64 text not null`, `auth_tag_b64 text not null`, `key_version int not null default 1`, `key_hint text`, `configured_by uuid references app.profile(id)`, `updated_at timestamptz not null default now()`, `unique (app_slug, provider_id)`). Enable RLS and grant **zero** access to `anon` or general `authenticated`.
     - `core.ai_provider_catalog_cache` (`provider_id text pk`, `models_json jsonb not null default '[]'::jsonb`, `pricing_json jsonb not null default '{}'::jsonb`, `fetched_at timestamptz`, `last_error text`, `warning text`).
     - `core.ai_app_model_pool` (`app_slug text not null`, `provider_endpoint text not null`, `allowed_model_ids text[] not null default '{}'`, `use_all boolean not null default true`, `updated_by uuid references app.profile(id)`, `updated_at timestamptz not null default now()`, `primary key (app_slug, provider_endpoint)`).
     - `core.ai_app_feature_registry` (`app_slug text not null`, `feature_key text not null`, `area text not null`, `label text not null`, `description text not null`, `mode text not null`, `requires_vision boolean not null default false`, `requires_tools boolean not null default false`, `requires_structured_output boolean not null default false`, `brief text`, `default_model text`, `active boolean not null default true`, `primary key (app_slug, feature_key)`).
     - `core.ai_app_feature_assignment` (`app_slug text not null`, `feature_key text not null`, `primary_model text`, `fallback_model text`, `provider_pin text`, `display_name text`, `updated_by uuid references app.profile(id)`, `updated_at timestamptz not null default now()`, `primary key (app_slug, feature_key)`, FK `(app_slug, feature_key)` → `core.ai_app_feature_registry`).
     - `core.get_app_ai_runtime_config(p_app_slug text)` (`SECURITY DEFINER`, `SET search_path = core, pg_catalog`): returns JSONB containing `assignments`, `pool`, and encrypted `keys` strictly for `p_app_slug`. Grant `EXECUTE` **only** to `service_role`, `designflow_prod_backend_runtime`, and dedicated per-app backend roles (never `anon` or `authenticated`).
     - `core.admin_upsert_ai_provider_rule(...)` (`SECURITY DEFINER`, requires caller to hold an active `'administrator'` row in `app.user_role`): validates `provider_slug` shape per `20261225152202_ai_provider_registry_slug_shape.sql` and forbids copying a bare model ID into `provider_slug` (`popdam3#1541`), delegates to `core.upsert_ai_provider_rule(...)`, and writes an audit row into `app.activity`.
   - **Dependencies:** Step 1.1.
   - **Verification gate:** Rehearsal against preview `rjyboqwcdzcocqgmsyel` succeeds; `core.get_app_ai_runtime_config('popdam')` returns zero rows/keys belonging to `'designflow'`.
   - **Who does it:** `lead-only` — Reason: `shared-db` schema, RLS, and `SECURITY DEFINER` grants protect production credentials and cross-app isolation.

3. **Step 1.3 — Author Admin Users & Roles RPCs + `app.app_name` values**
   - **Action:** In the same migration (or companion migration in the same PR):
     - Extend `app.app_name` idempotently (`ALTER TYPE app.app_name ADD VALUE IF NOT EXISTS ...` in a transaction-safe block per Supabase Postgres rules) with `'admin'`, `'oracle'`, `'dflow'` alongside `'crm'`, `'dam'`, `'pm'`, `'sg'`.
     - Add `SECURITY DEFINER` RPCs requiring the caller (`auth.uid()`) to have an active `'administrator'` row in `app.user_role` (`revoked_at is null`):
       - `app.admin_list_users_access()`
       - `app.admin_set_user_app_access(p_profile_id uuid, p_app app.app_name, p_grant boolean)`
       - `app.admin_set_user_role(p_profile_id uuid, p_role_slug app.app_role)`
     - Both mutation RPCs must atomically reject any operation that would leave zero active `'administrator'` users or revoke `'admin'` access from the last active administrator, and must insert an audit row into `app.activity`.
   - **Dependencies:** Step 1.2.
   - **Verification gate:** Preview test confirms admin caller updates role + writes `app.activity`, while non-admin caller and last-admin revocation fail with explicit errors.
   - **Who does it:** `lead-only` — Reason: authorization and last-admin lockout guards govern company-wide app access.

4. **Step 1.4 — Write SQL contract tests (`supabase/tests/shared_admin_ai_and_roles_contracts.sql`)**
   - **Action:** Create contract assertions covering all DB rows in the Adversarial-Cases Table below (`anon` denial, `authenticated` denial on keys, cross-app key isolation, non-admin RPC denial, last-admin guard, `core.admin_upsert_ai_provider_rule` non-admin denial + invalid slug rejection + `app.activity` audit logging).
   - **Dependencies:** Steps 1.2, 1.3.
   - **Verification gate:** All assertions pass in `popcre/shared-db` CI preview rehearsal (`shared-supabase-migrations.yml`).
   - **Who does it:** `helper-ok` — Reason: mechanical SQL contract test assertions against finalized schema signatures. **Stop-and-ask trigger:** Stop and report to lead if `app.app_role` enum values or `app.activity` required columns differ from `20260621150815_app_core.sql`.

5. **Step 1.5 — PR, preview rehearsal, production promotion & type sync**
   - **Action:** Open PR in `popcre/shared-db`, queue merge (`gh pr merge`), wait for `shared-supabase-migrations.yml` promotion to production `qsllyeztdwjgirsysgai`, regenerate `types/database.types.ts`, and update this plan's STATUS table.
   - **Dependencies:** Step 1.4.
   - **Verification gate:** Production promotion workflow green on exact commit SHA; `popcre/shared-db` sync PRs propagate types cleanly.
   - **Who does it:** `lead-only` — Reason: merge ownership and production promotion verification require lead authority.

---

### Phase 2 — Create Shared Platform Repo (`u2giants/pop-admin`), Portal Shell, SSO & Coolify Deploy (Issue #1553)
*Cut point after Phase 2: `https://admin.designflow.app` and `https://admin-dev.designflow.app` serve the authenticated portal shell.*

6. **Step 2.1 — Initialize `u2giants/pop-admin`**
   - **Action:** Create `u2giants/pop-admin` with branch protection + merge queue, `AGENTS.md`, `HANDOFF.md` → `HANDOFF.d/`, `.ai-devops/task-gates.json`, `.doc-health.json`, React 19 + Vite + TypeScript + Tailwind + shadcn/ui frontend (`src/`), and Node/TypeScript API server (`server/`).
   - **Dependencies:** Phase 1 complete.
   - **Verification gate:** `npm ci && npm run build` exits 0 cleanly in a fresh clone; `git var GIT_COMMITTER_IDENT` matches Albert Hazan.
   - **Who does it:** `lead-only` — Reason: repository creation, protection settings, and initial project scaffolding.

7. **Step 2.2 — Build portal shell & Microsoft/Azure SSO (`src/App.tsx`, `src/pages/LoginPage.tsx`, `src/components/PortalLayout.tsx`)**
   - **Action:** Implement top-level portal navigation (`AI Settings`, `Users & Roles`, `Data Admin`), Microsoft/Azure Supabase Auth PKCE flow with explicit origin redirect (`https://admin.designflow.app` / `https://admin-dev.designflow.app`), and strict `administrator` role gate showing a clean Access Denied page to non-admins.
   - **Dependencies:** Step 2.1.
   - **Verification gate:** `npm run typecheck`, `npm run lint`, and Vitest auth-guard test (`src/__tests__/auth-guard.test.tsx`) pass.
   - **Who does it:** `helper-ok` — Reason: standard React layout and Supabase Auth wiring matching `popdam3/docs/AUTHENTICATION.md`. **Stop-and-ask trigger:** Stop and ask lead if Supabase Auth redirect allowlist changes are needed or if user role lookup requires a new DB view.

8. **Step 2.3 — Build backend API (`server/src/crypto.ts`, `server/src/catalog.ts`, `server/src/routes/`)**
   - **Action:**
     - Implement AES-256-GCM key sealing/unsealing (`server/src/crypto.ts`) using `AI_KEY_ENCRYPTION_SECRET` from 1Password `vibe_coding` / Coolify env. Keys are write-only (`POST /api/ai/keys` validates non-empty trimmed key, encrypts, writes `core.ai_app_provider_key` with masked `key_hint`, returns `{ configured: true, keyHint, updatedAt }`; `GET` never returns plaintext).
     - Port live provider catalog fetchers (`server/src/catalog.ts`) from `popdam3/supabase/functions/_shared/ai-provider-catalog.ts` and `designflow-backend/services/model-pool.service.js:48-150` for OpenRouter (+ pricing list), OpenAI, Anthropic, Google Gemini, Meta, and ScaleDown, with 20s per-upstream timeout, max response size cap (5 MB), and preservation of last-good `core.ai_provider_catalog_cache` rows when an upstream fails.
     - Enforce JWT verification + active `administrator` check on every API route.
   - **Dependencies:** Step 2.1, Phase 1.
   - **Verification gate:** `server/__tests__/key-sealing.test.ts` and `server/__tests__/catalog-refresh.test.ts` pass all assertions.
   - **Who does it:** `lead-only` — Reason: cryptographic key sealing, secret boundary, and upstream fault handling are trust-boundary code.

9. **Step 2.4 — Configure CI/CD & Coolify dev/prod deployments**
   - **Action:** Add `.github/workflows/ci.yml` (`lint`, `typecheck`, `vitest run`, `npm audit --omit=dev --audit-level=high`, GHCR build); configure Coolify apps for `https://admin-dev.designflow.app` and `https://admin.designflow.app`, add redirect URLs to Supabase Auth allowlist, and update DNS/Cloudflare via `u2giants/ansible` PR if DNS/tunnel routing lives there.
   - **Dependencies:** Steps 2.2, 2.3.
   - **Verification gate:** CI green on `main`; live Playwright login test at `https://admin.designflow.app` passes for admin and returns 403 for non-admin.
   - **Who does it:** `lead-only` — Reason: deployment infrastructure, DNS/Ansible boundary, and live auth proof.

---

### Phase 3 — Unified AI Settings Module (Issue #1554)
*Cut point after Phase 3: Step 1, Step 2, and OpenRouter Providers work live across all 5 app scopes with adversarial tests green.*

10. **Step 3.1 — Implement App Switcher & URL Deep-Link Router (`src/modules/ai-settings/AiSettingsPage.tsx`)**
    - **Action:** Support selecting among `PopDAM` (`popdam`), `DesignFlow` (`designflow`), `The Oracle` (`oracle`), `PopCRM` (`popcrm`), and `PopPIM` (`poppim`), synced with `?app=<slug>&tab=model-pool|ai-features|openrouter-providers`. Switching apps clears any unsaved draft state or prompts before discarding, while keeping `OpenRouter Providers` clearly badged as company-wide.
    - **Dependencies:** Phase 2 complete.
    - **Verification gate:** Vitest navigation test proves switching between `popdam` and `designflow` updates keys, pool, and features cleanly with zero cross-app state bleed.
    - **Who does it:** `helper-ok` — Reason: standard React URL query-param state and tab container. **Stop-and-ask trigger:** Stop and ask lead if any app slug or tab name conflicts with `core.ai_app_feature_registry`.

11. **Step 3.2 — Port Step 1 · Model Pool UI (`src/modules/ai-settings/AiModelPoolTab.tsx`)**
    - **Action:** Port `popdam3/src/components/settings/ai-settings/AiModelPoolTab.tsx` onto the new per-app API client: per-app write-only key inputs (save/replace/clear), live catalog refresh button, capability chips (Vision, Tools, Structured Output), USD/1M token pricing (`pricing-guard` handling missing/`-1`/`NaN` safely), search/ticked/capability filters, and `findDroppedInUseFeatures` guard preventing accidental untick of any model currently assigned in Step 2 for that app.
    - **Dependencies:** Step 3.1.
    - **Verification gate:** `src/modules/ai-settings/__tests__/pool-in-use-guard.test.ts` and `pricing-guard.test.ts` pass.
    - **Who does it:** `helper-ok` — Reason: UI port of existing tested `AiModelPoolTab.tsx` component to the new per-app API client. **Stop-and-ask trigger:** Stop and ask lead if any catalog capability field or pricing edge case in `pop-admin` diverges from `AiModelPoolTab.tsx`.

12. **Step 3.3 — Build Step 2 · AI Features UI (`src/modules/ai-settings/AiFeaturesTab.tsx`)**
    - **Action:** Render `core.ai_app_feature_registry` rows for the selected app grouped by `area`; show selection `brief`, required capabilities, primary + optional fallback + provider-pin pickers strictly constrained to that app's ticked Step 1 pool and matching required capabilities (e.g., Vision required ⇒ text-only models excluded), plus read-only OpenRouter host health status from `core.ai_provider_registry_effective` with a quick link to the `OpenRouter Providers` sub-tab.
    - **Dependencies:** Step 3.2.
    - **Verification gate:** Vitest tests prove models outside the app's Step 1 pool or lacking required capabilities cannot be assigned in Step 2.
    - **Who does it:** `lead-only` — Reason: enforces capability compatibility, Step 1 pool constraints, and host-health surface across all apps.

12b. **Step 3.3b — Build `OpenRouter Providers` sub-tab (`src/modules/ai-settings/OpenRouterProvidersTab.tsx` + `server/src/routes/openrouter-providers.ts`)**
    - **Action:** Render the company-wide OpenRouter provider registry (`core.ai_provider_registry_effective`: rules + 7-day calls, failures, and failure rate) and OpenRouter's live `/api/v1/models/<model>/endpoints` list. Allow admins to filter by model/provider/status and create or edit `allow` | `block` | `prefer` rules, `task_scope` (`*`, `text`, `vision_tagging`, `structured_vision_tagging`), capability flags, `request_tips`, `notes`, and `evidence_url` via `core.admin_upsert_ai_provider_rule`. Enforce slug-shape validation (`popdam3#1541`) and admin role check.
    - **Dependencies:** Step 3.1, Phase 1.
    - **Verification gate:** `server/__tests__/openrouter-providers.test.ts` and `src/modules/ai-settings/__tests__/openrouter-providers.test.tsx` pass.
    - **Who does it:** `lead-only` — Reason: governs live OpenRouter host allow/block/prefer routing across all five apps and enforces slug-shape guardrails.

13. **Step 3.4 — Adversarial suite & Playwright live proof**
    - **Action:** Execute all tests in the Adversarial-Cases Table below + Playwright walkthrough against `https://admin-dev.designflow.app/ai-settings` and `https://admin.designflow.app/ai-settings` testing two distinct apps side-by-side (`popdam` and `designflow`) to verify per-app key and pool isolation, plus editing an OpenRouter provider rule and verifying persistence in `core.ai_provider_registry_effective` and `app.activity`.
    - **Dependencies:** Steps 3.3, 3.3b.
    - **Verification gate:** All unit, adversarial, and Playwright tests pass; live screenshots attached to `#1554`.
    - **Who does it:** `lead-only` — Reason: live-proof judgment and cross-app isolation verification.

---

### Phase 4 — Unified Users & Roles Module (Issue #1555; closes `popdam3#566`)
*Can run in parallel with Phase 3 or Phase 5 once Phases 1–2 are complete.*

14. **Step 4.1 — Build Users & Roles UI in `pop-admin` (`src/modules/users-roles/UsersRolesTab.tsx`)**
    - **Action:** Implement searchable active staff list, per-app access toggles (`dam`, `sg`, `crm`, `pm`, `dflow`, `oracle`, `admin`), per-user role picker (`viewer`, `designer`, `licensing`, `sales`, `administrator`, `none`), audit drawer showing recent `app.activity` rows, and explicit last-admin protection wired to Phase 1 `app.admin_*` RPCs.
    - **Dependencies:** Phases 1, 2.
    - **Verification gate:** Vitest + Playwright tests prove role changes and app-access toggles persist, audit rows appear, and last-admin revocation is rejected cleanly.
    - **Who does it:** `lead-only` — Reason: directly controls employee access and administrative privileges across all 5 apps.

15. **Step 4.2 — Retire duplicate user/role mutation forms in `popdam3` & `popcrm-web`**
    - **Action:** Replace user-role/app-access mutation controls in `popdam3` Settings → Users and `popcrm-web/src/pages/SettingsPage.tsx` with a clear card + link to `https://admin.designflow.app/users`.
    - **Dependencies:** Step 4.1 verified live.
    - **Verification gate:** `npm run build` and `npm test` green in both `popdam3` and `popcrm-web`.
    - **Who does it:** `helper-ok` — Reason: localized UI link replacement in Settings pages with full test suites. **Stop-and-ask trigger:** Stop and ask lead if any non-admin read-only team directory feature in CRM or PopDAM relies on the removed component.

16. **Step 4.3 — Update ownership docs & close `u2giants/popdam3#566`**
    - **Action:** Update `popdam3/docs/AUTHENTICATION.md:48-49` and `popcre/shared-db` docs to designate `pop-admin` (`https://admin.designflow.app/users`) as the sole administrative writer for `app.user_role` and `app.app_access`. Verify live proof and close `u2giants/popdam3#566`.
    - **Dependencies:** Step 4.2.
    - **Verification gate:** `ai-doc-health` and `ai-doc-safety` pass; live proof recorded and `popdam3#566` closed.
    - **Who does it:** `lead-only` — Reason: cross-repo ownership documentation and closing an existing live-proof issue.

---

### Phase 5 — Migrate Data Admin from `popdam3` into Combined Portal (Issue #1556)
*Can run in parallel with Phase 3 or Phase 4 once Phase 2 is complete.*

17. **Step 5.1 — Port `apps/db-data-admin/` into `pop-admin` (`src/modules/data-admin/`)**
    - **Action:** Port `apps/db-data-admin/src/*` (`DataAdmin.tsx`, `LicensorTree.tsx`, `MergeDialog.tsx`, `PropertyMatchReview.tsx`, `PropertyTable.tsx`, `ScrapedPropertiesTable.tsx`, `ProductDepthTable.tsx`, RevoGrid integration, and all existing tests) into `src/modules/data-admin/` wired to `/data-admin` in `PortalLayout.tsx`.
    - **Dependencies:** Phase 2 complete.
    - **Verification gate:** All ported Vitest and Playwright Data Admin tests pass in `pop-admin` CI.
    - **Who does it:** `helper-ok` — Reason: both apps are React 19 + Vite + TypeScript with existing unit/Playwright coverage. **Stop-and-ask trigger:** Stop and ask lead if RevoGrid build rules or any `check-data-admin-launch-readiness.test.mjs` gate fails in `pop-admin`.

18. **Step 5.2 — Update `DB_Data_Admin.md` & `docs/db-data-admin-domain-ownership.md` in `popcre/shared-db`**
    - **Action:** Open PR in `popcre/shared-db` updating Data Admin's canonical home to `u2giants/pop-admin` (`https://admin.designflow.app/data-admin`) and authorizing the HTTP 308 redirect from `https://data.designflow.app`.
    - **Dependencies:** Step 5.1 deployed and verified on `admin-dev.designflow.app`.
    - **Verification gate:** `popcre/shared-db` PR merged with `ai-doc-health` green.
    - **Who does it:** `lead-only` — Reason: `db-data-admin-domain-ownership.md` is a formal domain-ownership contract.

19. **Step 5.3 — Enable `https://data.designflow.app` 308 redirect & retire `apps/db-data-admin/` from `popdam3`**
    - **Action:** Verify `https://admin.designflow.app/data-admin` live (Customers, Vendors, Licensors, Properties, Scraped Properties, duplicate merge); enable HTTP 308 redirect from `https://data.designflow.app` → `https://admin.designflow.app/data-admin`; then remove `apps/db-data-admin/`, `scripts/db-data-admin/`, and `.github/workflows/db-data-admin.yml` from `u2giants/popdam3` (reconciling `popdam3#1179`).
    - **Dependencies:** Step 5.2.
    - **Verification gate:** `curl -I https://data.designflow.app` returns `308` → `https://admin.designflow.app/data-admin`; `popdam3` CI green after removal.
    - **Who does it:** `lead-only` — Reason: DNS/redirect cutover and deleting a sub-app directory.

---

### Phase 6 — Cut Over PopDAM & DesignFlow to Shared AI Settings (Issue #1557)
*Depends on Phases 1 and 3.*

20. **Step 6.1 — Seed PopDAM's 9 AI features & migrate `admin_config` values**
    - **Action:** Seed all 9 entries from `popdam3/src/components/settings/ai-settings/ai-features-registry.ts:101-204` (`vision_tagging`, `text_classification`, `vision_bakeoff`, `pdf_extraction`, `pdf_sample_vision`, `rich_pdf_extraction`, `grid_ai_helper`, `master_data_jev`, `search_embeddings`) with their `TASK_MODEL_BRIEFS` into `core.ai_app_feature_registry` (`app_slug = 'popdam'`). Run an idempotent one-time migration script transferring `admin_config` keys (re-sealed with `AI_KEY_ENCRYPTION_SECRET`), `AI_MODEL_POOL`, `AI_TASK_MODELS`, and `PDF_EXTRACTION_CONFIG` into `core.ai_app_*`.
    - **Dependencies:** Phases 1, 3.
    - **Verification gate:** `https://admin.designflow.app/ai-settings?app=popdam` displays all existing PopDAM keys (configured hints), ticked Step 1 pool, and Step 2 assignments accurately.
    - **Who does it:** `lead-only` — Reason: live production credential/config migration without interrupting bulk tagging workers.

21. **Step 6.2 — Switch PopDAM runtime (`apps/worker/src/`, `supabase/functions/`) & retire duplicate UI**
    - **Action:** Update `apps/worker/src/` and `supabase/functions/` to read `core.get_app_ai_runtime_config('popdam')` + decrypt keys at startup and hourly refresh, keeping the last-good in-memory config if a DB refresh fails transiently. Replace `src/components/settings/ai-settings/` with a thin Settings → AI Settings deep-link card to `https://admin.designflow.app/ai-settings?app=popdam`, and remove `get-openrouter-vision-models` catalog duplication from `supabase/functions/admin-api/index.ts`. Reconcile `popdam3#1543` and `#1548`.
    - **Dependencies:** Step 6.1.
    - **Verification gate:** `popdam3` Vitest, typecheck, worker unit tests, and live worker smoke call pass.
    - **Who does it:** `lead-only` — Reason: production worker/edge runtime resolution and secret decryption path.

22. **Step 6.3 — Seed DesignFlow's AI features & migrate `app_settings` (`model-pool`, `model-pool-keys`)**
    - **Action:** Seed DesignFlow features (`hts-classification`, HTS Lab, etc.) into `core.ai_app_feature_registry` (`app_slug = 'designflow'`), and run an idempotent migration script transferring DesignFlow's `app_settings` (`model-pool`, `model-pool-keys`) into `core.ai_app_*`.
    - **Dependencies:** Phases 1, 3.
    - **Verification gate:** `https://admin.designflow.app/ai-settings?app=designflow` matches DesignFlow's current keys, pool, and HTS model assignment.
    - **Who does it:** `lead-only` — Reason: production DesignFlow key/config migration.

23. **Step 6.4 — Switch `designflow-backend` runtime & replace Angular AI Settings UI**
    - **Action:** On branch `sandbox-albert` in `popcre/designflow-backend` and `popcre/designflow-frontend` (following `GATEKEEPER.md` → PR to `develop` → `main`): update `designflow-backend/services/model-pool.service.js` to load from `core.get_app_ai_runtime_config('designflow')` with last-good cache fallback and delete duplicate provider-catalog fetchers and key-sealing storage; replace `designflow-frontend/src/app/pages/editor/ai-settings/ai-settings.component.*` form with a deep-link card to `https://admin.designflow.app/ai-settings?app=designflow`.
    - **Dependencies:** Step 6.3.
    - **Verification gate:** Jest + oxlint pass in both DesignFlow repos; sandbox Cloud Build green; live HTS classification call uses the model selected in `pop-admin`.
    - **Who does it:** `lead-only` — Reason: DesignFlow `GATEKEEPER.md` workflow and live HTS runtime path.

---

### Phase 7 — Onboard PopCRM, PopPIM, and The Oracle (Issue #1558)
*Depends on Phases 1 and 3; can run alongside or right after Phase 6.*

24. **Step 7.1 — Onboard PopCRM (`u2giants/popcrm-web`)**
    - **Action:** Seed PopCRM's 4 features (`email_routing_model`, `fireflies_routing_model`, `transcript_split_model`, `opportunity_summary_model` from `src/features/crm/constants.ts:122-127`) and migrate `crm.ai_model_config` into `core.ai_app_*` (`app_slug = 'popcrm'`). Update `workers/crm-worker-supabase.mjs:404-540` to read model + scoped OpenRouter key from `core.get_app_ai_runtime_config('popcrm')` with last-good cache fallback. Replace hardcoded `AI_MODELS` selector in `src/pages/SettingsPage.tsx:108-155` with a deep-link to `https://admin.designflow.app/ai-settings?app=popcrm`.
    - **Dependencies:** Phases 1, 3.
    - **Verification gate:** `popcrm-web` `npm run build` and `npm test` pass; live worker run reads updated model from shared DB.
    - **Who does it:** `lead-only` — Reason: production CRM email/Fireflies worker model resolution.

25. **Step 7.2 — Onboard PopPIM (`u2giants/poppim-web`) respecting `jev-gateway` env lock**
    - **Action:** Seed PopPIM AI features (`jev_activity_triage`, etc.) into `core.ai_app_feature_registry` (`app_slug = 'poppim'`). Wire `jev-gateway/src/server.mjs` to fetch model assignments using a scoped, non-`service_role` credential or read endpoint that strictly respects `jev-gateway/src/config.mjs:5-40` (`ENV_ALLOWLIST` refusing any `service_role` variable). Add Settings deep-link to `https://admin.designflow.app/ai-settings?app=poppim`.
    - **Dependencies:** Phases 1, 3.
    - **Verification gate:** `npm test` (including `jev-gateway/test/gate.test.mjs`) and `npm run build` pass.
    - **Who does it:** `lead-only` — Reason: must preserve `jev-gateway`'s fail-closed security invariant while integrating shared AI config.

26. **Step 7.3 — Onboard The Oracle (`u2giants/theoracle`)**
    - **Action:** Inventory and seed all Oracle AI functions (`apps/web/app/api/brain/[...path]/route.ts`, Teams bot handlers, Trigger.dev tasks) into `core.ai_app_feature_registry` (`app_slug = 'oracle'`), documenting `packages/shared/src/domains.ts:334` embedding-dimension lock on embedding features. Update Oracle runtime/Trigger.dev workers to read `core.get_app_ai_runtime_config('oracle')` with last-good cache fallback, and add `/admin` link to `https://admin.designflow.app/ai-settings?app=oracle`.
    - **Dependencies:** Phases 1, 3.
    - **Verification gate:** `pnpm lint`, `pnpm typecheck`, `pnpm build:vercel`, and `node scripts/verify-vercel-contract.mjs` pass; live Oracle check confirms updated model takes effect.
    - **Who does it:** `lead-only` — Reason: multi-runtime Next.js + Trigger.dev wiring and embedding-dimension compatibility guard.

---

### Trust-Boundary Adversarial-Cases Table (Mandatory — every row names a proving test)

| External Input | Hostile / Edge Case | Expected Safe Behavior | Proving Test |
|---|---|---|---|
| Provider API key (`POST /api/ai/keys`) | Empty string, whitespace-only, `<script>` payload, or attempt to read plaintext back via `GET` | Trimmed & validated before AES-256-GCM encryption; `GET` returns only `{ configured, keyHint, updatedAt }`, never plaintext | `server/__tests__/key-sealing.test.ts` + `supabase/tests/shared_admin_ai_and_roles_contracts.sql` |
| `app_slug` parameter on runtime RPC | Caller with `popdam` credentials requests `core.get_app_ai_runtime_config('designflow')` or browser JWT queries `core.ai_app_provider_key` | Direct table read denied to `anon`/`authenticated`; RPC returns only `p_app_slug` and refuses non-runtime roles | `supabase/tests/shared_admin_ai_and_roles_contracts.sql` (`test_cross_app_key_isolation`) |
| Upstream provider catalog HTTP response | HTTP 429/500/timeout (>20s), invalid JSON, >5 MB payload, or `0` models returned | Preserves last-good `core.ai_provider_catalog_cache` rows, records warning, never wipes Step 1 pool selections | `server/__tests__/catalog-refresh.test.ts` (`preservesLastGoodOnUpstreamFailure`) |
| OpenRouter pricing JSON fields | Negative sentinel `"-1"`, `NaN`, `null`, or missing `prompt`/`completion` | Filtered or displayed as `"Pricing unavailable"`, never renders `$NaN` or false `$0.00` | `src/modules/ai-settings/__tests__/pricing-guard.test.ts` |
| Step 1 Model Pool untick action | Admin unticks a model currently assigned as primary or fallback in Step 2 for that app | `findDroppedInUseFeatures` blocks save or requires explicit confirmation naming the affected Step 2 features | `src/modules/ai-settings/__tests__/pool-in-use-guard.test.ts` |
| Authenticated non-admin JWT | Non-admin staff member calls `admin-portal-api` endpoints or `app.admin_*` RPCs directly | Rejected with HTTP 403 / Postgres insufficient-privilege error | `supabase/tests/shared_admin_ai_and_roles_contracts.sql` (`test_non_admin_rpc_denied`) |
| Admin role / access mutation | Last active `administrator` tries to revoke own `administrator` role or `'admin'` app access | Rejected atomically in DB RPC; at least one active administrator always remains | `supabase/tests/shared_admin_ai_and_roles_contracts.sql` (`test_last_admin_cannot_lock_out`) |
| PopPIM `jev-gateway` env vars | `SUPABASE_SERVICE_ROLE_KEY` injected into `jev-gateway` process env | `loadConfig` throws `"refusing service-role env name"` at startup | `jev-gateway/test/gate.test.mjs` (`refusesServiceRoleEnv`) |
| Runtime DB timeout during live AI call | `core.get_app_ai_runtime_config` fails or times out after startup | Product app retains last-good cached config and logs structured warning (matching `core.ai_provider_registry` rule #1) | Runtime cache unit tests in `popdam3`, `designflow-backend`, `popcrm-web`, `theoracle` |
| OpenRouter provider rule (`POST /api/ai/openrouter-providers`) | Bare model ID copied into `provider_slug` (`popdam3#1541`), invalid status, malformed `request_tips` JSON, or non-admin caller | Rejected with HTTP 400/403 before DB write and enforced by slug-shape check + admin guard inside `core.admin_upsert_ai_provider_rule` | `server/__tests__/openrouter-providers.test.ts` + `supabase/tests/shared_admin_ai_and_roles_contracts.sql` |

---

## 10. Tests required

- **`popcre/shared-db`:**
  - New: `supabase/tests/shared_admin_ai_and_roles_contracts.sql` (RLS denial, cross-app key isolation, admin-only guard, last-admin lockout protection, `app.activity` audit insertion).
  - Existing suite: full preview migration rehearsal via `.github/workflows/shared-supabase-migrations.yml`.
- **`u2giants/pop-admin`:**
  - New: `server/__tests__/key-sealing.test.ts`, `server/__tests__/catalog-refresh.test.ts`, `server/__tests__/openrouter-providers.test.ts`, `src/__tests__/auth-guard.test.tsx`, `src/modules/ai-settings/__tests__/app-switcher.test.tsx`, `src/modules/ai-settings/__tests__/pool-in-use-guard.test.ts`, `src/modules/ai-settings/__tests__/pricing-guard.test.ts`, `src/modules/ai-settings/__tests__/feature-capability-filter.test.ts`, `src/modules/ai-settings/__tests__/openrouter-providers.test.tsx`, `src/modules/users-roles/__tests__/users-roles.test.tsx`, plus ported Data Admin Vitest & Playwright suites.
  - Commands: `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:browser`, `npm audit --omit=dev --audit-level=high`.
- **`u2giants/popdam3`:**
  - New/updated: worker runtime cache fallback test (`apps/worker/src/shared-ai-config.test.ts`) and Settings deep-link smoke test.
  - Existing suite: `npm run lint && npm run typecheck && npm test` (and worker `npm test`).
- **`popcre/designflow-backend` & `popcre/designflow-frontend`:**
  - Updated: `tests/unit/model-pool.service.test.js` (runtime RPC + last-good cache fallback) and Angular Settings spec.
  - Existing suite: `npm run lint && npm test` in both repos.
- **`u2giants/popcrm-web`:**
  - New/updated: worker `routingModel` shared-config + fallback unit test; `SettingsPage` deep-link test.
  - Existing suite: `npm run lint && npm run build && npm test`.
- **`u2giants/poppim-web`:**
  - Existing + new contract test: `npm test` (must include `jev-gateway/test/gate.test.mjs`) and `npm run build`.
- **`u2giants/theoracle`:**
  - New: `@oracle/shared` / `@oracle/web` runtime config fallback unit test.
  - Existing suite: `pnpm lint && pnpm typecheck && pnpm build:vercel && node scripts/verify-vercel-contract.mjs`.

---

## 11. Constraints, standing rules, and gotchas in force

1. **Shared DB Gatekeeper (hard rule):** Never put DDL (`CREATE TABLE`, `ALTER TABLE`, `CREATE FUNCTION`, RLS changes) inside `pop-admin` or any of the 5 product apps. All database changes start with a `db-claim` issue in `popcre/shared-db`, run through preview rehearsal (`rjyboqwcdzcocqgmsyel`), and promote automatically to production (`qsllyeztdwjgirsysgai`).
2. **Canonical checkouts are landing-only:** Every write-capable session works in its own worktree (`*-worktrees/`) branched from `origin/main` (or `sandbox-albert` for DesignFlow). Never edit canonical `d:\repos\popdam3`, `d:\repos\shared-db`, etc.
3. **DesignFlow git rules (`GATEKEEPER.md`):** DesignFlow changes go `sandbox-albert` → PR to `develop` → PR to `main`. Never push directly to `develop` or `main`.
4. **Merge queue & GitHub signatures:** Merge PRs via `gh pr merge <pr>` (never `--admin` or `--squash` on merge-queue repos). Sign every GitHub issue/PR body or comment with `ai-gh-signature` (`Posted by Antigravity chat "<display name>" on <machine>`).
5. **Ansible vs. Coolify boundary:** Never SSH into `hetz` to hand-edit OS/DNS/Nginx/systemd configs; host-layer changes go through `u2giants/ansible` PRs, while app containers deploy via Coolify.
6. **1Password `vibe_coding` vault only:** Secrets (`AI_KEY_ENCRYPTION_SECRET`, provider keys, service tokens) live in 1Password vault `vibe_coding` and runtime env vars — never in code, issues, PRs, logs, or chat.
7. **`on_auth_user_created_popdam` trigger hazard (`popdam3/docs/AUTHENTICATION.md:53`):** Never overwrite or drop `on_auth_user_created_popdam` when updating shared `app.*` auth/role functions in `shared-db`.
8. **Data Admin domain-ownership contract (`shared-db/docs/db-data-admin-domain-ownership.md`):** Do not redirect or alter `https://data.designflow.app` until `DB_Data_Admin.md` and `docs/db-data-admin-domain-ownership.md` are updated and `/data-admin` in `pop-admin` passes live verification.
9. **PopPIM `jev-gateway` fail-closed guard (`poppim-web/jev-gateway/src/config.mjs:33`):** `jev-gateway` refuses to boot if any env var matches `/service[_-]?role/i`. Phase 7 must preserve this guard completely.
10. **No >30-minute waits or silent failures:** Never hide an error or swallow a failed catalog/DB read silently; preserve last-good state with a visible warning banner/log.
11. **Live proof before closing any child issue:** Every phase child issue (`#1552`–`#1558`) keeps `- [ ] live proof: ...` until real live execution and/or Playwright visual proof succeeds.

---

## 12. Access and environment

- **Authenticated CLIs on `edge-dev`:** `gh`, `git` (`GIT_COMMITTER_IDENT` = `Albert Hazan <u2giants@users.noreply.github.com>`), `node`, `npm`, `pnpm`, `supabase`, `op` (1Password CLI).
- **Supabase projects:**
  - Production: `qsllyeztdwjgirsysgai` (`https://qsllyeztdwjgirsysgai.supabase.co`)
  - Preview: `rjyboqwcdzcocqgmsyel`
- **Target Portal URLs (Phases 2–5):**
  - Production: `https://admin.designflow.app` (with `https://data.designflow.app` 308 → `https://admin.designflow.app/data-admin` in Phase 5)
  - Dev/Preview: `https://admin-dev.designflow.app`
- **Secrets location (NEVER print values):** 1Password vault `vibe_coding` — new item `POP Admin Portal - Key Encryption` (`AI_KEY_ENCRYPTION_SECRET`), existing Coolify/Supabase/OpenRouter/OpenAI/Anthropic/Google/Meta/ScaleDown items per app.
- **Local run commands (once Phase 2 creates `pop-admin`):**
  - `npm ci`
  - `npm run dev` (starts Vite frontend + local `server/` API proxy)
  - `npm run lint && npm run typecheck && npm test`

---

## 13. Definition of done + risks and open questions

### Definition of done
- [ ] All 7 child issues (`#1552`–`#1558`) completed, verified with live proof, and closed; parent issue `#1551` closed.
- [ ] `core.ai_app_*` and `app.admin_*` promoted to production `qsllyeztdwjgirsysgai`.
- [ ] `https://admin.designflow.app` serves **AI Settings** (per-app Step 1 & Step 2 plus company-wide OpenRouter Providers), **Users & Roles** (`popdam3#566` closed), and **Data Admin** (`https://data.designflow.app` 308-redirected).
- [ ] All 5 product apps (PopDAM, DesignFlow, The Oracle, PopCRM, PopPIM) read their AI models and scoped keys from `core.get_app_ai_runtime_config`, with duplicated model-picker UIs and catalog-fetchers retired.
- [ ] Every repo's CI is green and deployed SHAs match `main`.
- [ ] `STATUS` table in this plan updated to `✅ done` with artifact citations; paired `HANDOFF.d/` file closed cleanly.

### Key risks and rollback
- **Risk: Broken runtime config cutover stops background AI workers (PopDAM tagging, DesignFlow HTS, CRM routing).**
  - *Mitigation & rollback:* Migrate and verify data *before* cutting over readers (Steps 6.1/6.3 before 6.2/6.4); keep last-good in-memory cache fallback; if an app fails after cutover, revert only that app's cutover PR while `pop-admin` and `core.ai_app_*` stay intact.
- **Risk: `AI_KEY_ENCRYPTION_SECRET` mismatch between `pop-admin` and a product worker.**
  - *Mitigation:* Store the single secret in 1Password `vibe_coding` (`key_version = 1`) and verify decryption round-trip in Phase 2/6 staging before cutover.
- **Risk: Broken `data.designflow.app` bookmarks during Phase 5.**
  - *Mitigation:* Keep `apps/db-data-admin/` live until `admin.designflow.app/data-admin` passes live proof and HTTP 308 redirect from `data.designflow.app` is verified.

### Open questions (criteria to resolve)
None — all owner design decisions (combined portal, per-app Step 1 pools & scoped keys, editable OpenRouter Providers tab, Users & Roles move, Data Admin migration, and `u2giants/pop-admin` repository location) are locked as of November 29, 2026.

---

## Mandatory Self-Audit Gate (Verified November 29, 2026)

1. **Could a brand-new AI session with no project knowledge and no context from this conversation execute this plan to perfection, without asking me anything?**
   **Yes.** Sections 1–2 name every repository, stack, URL, and Supabase project ref; Section 5 cites exact verified `file:line` locations across all 6 existing repos; Section 8 records all locked 2026-11-29 rulings (including `u2giants/pop-admin`) and implementation-scoped choices; Section 9 defines 27 concrete, ordered steps across 7 phases with verification gates, `lead-only`/`helper-ok` tags, stop-and-ask triggers, and an Adversarial-Cases Table; Section 12 specifies 1Password vault locations without values. *(No gaps found.)*
2. **Does the plan carry every piece of background, nuance, and reasoning I currently hold — including what we ruled out and why?**
   **Yes.** Section 3 captures the trigger and MG06/Data Admin/Users-and-Roles context; Section 6 explains the Angular-vs-React and private-storage root causes; Section 7 explicitly records all 6 rejected alternatives (npm package, housing in `popdam3`, housing in `shared-db`, single company-wide pool/keys, keeping Users & Roles in DesignFlow, separate admin websites); Section 11 preserves critical repo hazards (`on_auth_user_created_popdam`, `jev-gateway` `ENV_ALLOWLIST`, `data.designflow.app` ownership contract, DesignFlow `GATEKEEPER.md`). *(No gaps found.)*
3. **Is the ultimate goal stated clearly enough that the implementer could make a correct judgment call if a step turns out to be wrong?**
   **Yes.** Section 1 states the plain-English business outcome upfront (one combined admin website for AI Settings Step 1 & 2 with per-app pools/keys, Users & Roles, and Data Admin across all 5 apps) and explicitly instructs: *"If a step conflicts with this goal, the goal wins — stop and flag it."* *(No gaps found.)*

**14-Item Comprehensiveness Checklist:** All 14 items verified **YES** (all 13 sections present; ultimate goal upfront with override rule; zero-context executable; rejected approaches recorded; concrete files + verification gates per step; `lead-only`/`helper-ok` + stop-and-ask triggers + zero model names in steps; adversarial-cases table with tests on every row; locked vs. open labeled; explicit out-of-scope list; named tests; terms/URLs/SHAs defined; secrets by 1Password location only; DoD includes commit/push/CI/deploy; linked bidirectionally with `HANDOFF.d/` without editing root `HANDOFF.md`).

---

## Lead Launch Prompt

```text
You are the Lead session executing the Unified POP Admin Portal implementation plan.

1. Read first:
   - `u2giants/popdam3` `AGENTS.md`
   - `docs/plans/issue-1551-shared-admin-portal.md` (STATUS table, Sections 1, 8, 11, and Phase 1 first)
   - Parent issue https://github.com/u2giants/popdam3/issues/1551 and Phase 1 child issue https://github.com/u2giants/popdam3/issues/1552.
   - Start from the first `⬜ open` phase in the STATUS table. Before starting each subsequent phase, re-read that phase and all downstream phases for drift.

2. Execution & delegation rules:
   - Execute all `lead-only` steps yourself (DB schema/RLS/RPCs, repo setup, key encryption, catalog fault guards, CI/CD, runtime cutovers, doc ownership updates, PR merges, and live proofs).
   - Delegate `helper-ok` steps (Steps 1.4, 2.2, 3.1, 3.2, 4.2, 5.1) ONLY to your helper tier:
     "Your helper is your own tool's smaller model — Haiku (high effort) for Claude Opus, Luna (high) for Sol, GLM Flash for GLM MAX, Mimo Flash for Mimo Pro. Never a full-strength model."
   - Delegation policy reference: https://github.com/popcre/ai-devops/blob/main/templates/system/model-tier-delegation.md
   - Helper rules: every helper must return finished work with concrete verification output or an evidenced blocker; helpers make ZERO design decisions, perform ZERO merges or GitHub posts, and MUST stop and ask you immediately if their step's stop-and-ask trigger fires. Take back any helper task stuck for 30 minutes without progress.

3. Checks & completion:
   - You (the lead) run and verify every test suite, adversarial-cases table test, `ai-doc-health` / `ai-doc-safety`, CI check, deployment SHA verification, and Playwright live proof before closing any child issue (#1552-#1558).
   - Keep `- [ ] live proof` on each child issue until live proof is captured; update the STATUS table in `docs/plans/issue-1551-shared-admin-portal.md` after each phase lands.
```
