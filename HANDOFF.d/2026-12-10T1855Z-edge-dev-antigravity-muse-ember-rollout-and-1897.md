---
issue: 1897
status: OPEN
owner: antigravity/muse-ember-rollout-and-1897
summary: Open handoff for resolving Issue #1897 blocking review findings on PR #1896 (generic meta-direct routing), shipping Bridge Agent update, and completing live production proof for the 4 remaining switched Muse Ember 1.1 tasks.
kind: handoff
read-when: Fixing Issue #1897 or verifying live production proof for Muse Ember 1.1 across text_classification, rich_pdf_extraction, pdf_extraction, and pdf_sample_vision.
repo: u2giants/popdam3
---

# Handoff — Issue #1897 Blocking Fixes & Remaining Muse Ember 1.1 Live Proof

- **Issue:** [u2giants/popdam3#1897](https://github.com/u2giants/popdam3/issues/1897) (`review-finding`, `fixer-failed`)
- **Decision record:** [docs/bake-offs/2026-12-09-muse-ember-1-1-evaluation.md](https://github.com/u2giants/popdam3/blob/main/docs/bake-offs/2026-12-09-muse-ember-1-1-evaluation.md)
- **Sibling workstream (separate prompt / plan):** [plan_popsg_prompt_alignment.md](https://github.com/u2giants/popdam3/blob/main/plan_popsg_prompt_alignment.md)

---

## 0. BUSINESS DECISIONS ONLY THE OWNER CAN MAKE

None — nothing in this workstream needs the owner.

### Already settled — do NOT re-ask
- **2026-12-09 (Albert):** Where `meta-direct/muse-ember-1.1` clearly beat incumbents, make it the default via the Model Pool and Settings dropdowns with zero code hardwiring (`vision_tagging`, `pdf_extraction`, `pdf_sample_vision`, `rich_pdf_extraction`, `text_classification`).
- **2026-12-07 (Owner ruling):** When answering AI review findings, fix only **Blocking** findings with the smallest new code; move **Notes** into a follow-up issue rather than expanding scope.
- **2026-10-29 (Owner ruling):** Reviews are advice only and never require human approval to fix technical bugs or deploy.

---

## 1. What This Application Is

PopDAM (`https://dam.designflow.app`, repo [u2giants/popdam3](https://github.com/u2giants/popdam3)) is POP Creations' digital asset management web app, paired with PopSG (`https://sg.designflow.app`) for style-guide browsing. The stack consists of:
- Vite/React frontend deployed via GitHub Actions (`Publish Frontend Image`).
- Supabase Edge Functions (`admin-api`, `agent-api`, etc.) on shared Supabase project `qsllyeztdwjgirsysgai` (deployed via `Deploy Supabase Edge Functions`; all DDL belongs exclusively to `popcre/shared-db`).
- Railway cloud worker (`apps/worker/`) executing background operations (`ai-tag`, `erp-classify`, `rich-pdf-extract`, `ai-tag-popsg`).
- On-prem Synology Bridge Agent (`apps/bridge-agent/`, host `synology-bridge-1`) and Windows Render Agent (`apps/windows-agent/`, host `windows-render-agent`) running PDF text extraction and PDF AI vision fallback (`pdf-text-sampler.ts`).

---

## 2. What We Set Out To Do This Session, and Why

1. Benchmark `meta-direct/muse-ember-1.1` across all 8 PopDAM/PopSG AI tasks (960 frozen items, 1,920 blind evaluations).
2. Add generic `meta-direct/*` routing (zero model-ID hardwiring) to the tasks that lacked it (`erp.ts`, `rich-pdf.ts`, `pdf-ai-vision.ts`, `agent-api`, Bridge/Windows agents) and connect `rich_pdf_extraction` in Settings.
3. Add `meta-direct/muse-ember-1.1` to the live Model Pool and select it for the 5 clearly winning tasks (`vision_tagging`, `pdf_extraction`, `pdf_sample_vision`, `rich_pdf_extraction`, `text_classification`).
4. **Why this handoff exists:** Before closing, [Issue #1897](https://github.com/u2giants/popdam3/issues/1897) opened automatically on [PR #1896](https://github.com/u2giants/popdam3/pull/1896) (`review-fixer` failed), Bridge Agent on `synology-bridge-1` has not auto-updated because `package.json` version stayed at `1.17.14`, and live runtime execution has only been observed on `vision_tagging` so far — leaving live proof pending on the other 4 switched tasks.

---

## 3. Current State — What Is True Right Now (Verified 2026-12-10 1:53 PM EST)

### Merged & Deployed Code
- [PR #1896](https://github.com/u2giants/popdam3/pull/1896) (`feat: generic meta-direct provider routing for ERP, Rich PDF, and PDF vision`) merged at [`8d7d3c3c`](https://github.com/u2giants/popdam3/commit/8d7d3c3c0974cb09a3e92949079844e8aea263c7).
- [PR #1898](https://github.com/u2giants/popdam3/pull/1898) (`fix(test): expect Rich PDF Extraction combobox now that feature is connected`) merged at [`c40f9eac`](https://github.com/u2giants/popdam3/commit/c40f9eac589d2ad9ab4b3e7aeb4d50b77f0612f5) — **this already fixed Issue #1897 Blocking Finding #7.**
- **Frontend (`dam.designflow.app`):** Live `/version.json` is at `ca30e367` (descendant of PR #1898).
- **Railway worker (`WORKER_HEARTBEAT` in `admin_config`):** Live at SHA [`339636782`](https://github.com/u2giants/popdam3/commit/339636782d1e126350691374e3f44d310cc42c62) (includes PR #1896 and PR #1898).
- **Windows Render Agent (`windows-render-agent`):** Live at version `0.17.4.251`, `build_sha` `c213ad26`.
- **Synology Bridge Agent (`synology-bridge-1`):** Still running `1.17.14` (`build_sha` `f3453d76`, deployed `2026-12-09 12:21 PM EST`) — **pre-#1896** because `apps/bridge-agent/package.json#L3` still declares `1.17.14` (Issue #1897 Finding #6).

### Live Config State (`admin_config` + Central `core` DB)
- `meta-direct/muse-ember-1.1` is present in `admin_config.AI_MODEL_POOL.meta-direct` AND `core.ai_app_model_pool` (`app_slug = 'popdam'`).
- Selected in both `admin_config` and `core.ai_app_feature_assignment` (`popdam`):
  - `vision_tagging`: `meta-direct/muse-ember-1.1` (fallback `z-ai/glm-5.3-flash`)
  - `pdf_extraction`: `meta-direct/muse-ember-1.1` (fallback `z-ai/glm-5.3-flash`)
  - `pdf_sample_vision`: `meta-direct/muse-ember-1.1`
  - `rich_pdf_extraction`: `meta-direct/muse-ember-1.1`
  - `text_classification`: `meta-direct/muse-ember-1.1`
- `core.rpc('get_app_ai_runtime_config', { p_app_slug: 'popdam' })` verified `model_pool_refusals = []`.

### Live Runtime Proof Status
- **`vision_tagging`: PROVEN LIVE** — `103` production `assets` rows tagged with `ai_model = 'meta-direct/muse-ember-1.1'` (latest `2026-12-10 1:10 PM EST`).
- **`text_classification`: PENDING LIVE PROOF** — `0` recent rows observed on `muse-ember-1.1`.
- **`rich_pdf_extraction`: PENDING LIVE PROOF** — `0` `style_groups.rich_metadata_updated_at` writes since switch (`2026-12-09T18:30:00Z`).
- **`pdf_extraction` / `pdf_sample_vision`: PENDING LIVE PROOF** — `0` `pdf_text_samples` rows with `extraction_method = 'ai_vision'` since switch.
- **Settings UI (`Rich PDF Extraction` + `Muse Ember 1.1`):** PENDING visual check in browser / Playwright or verified render.

---

## 4. Everything We Tried That Did NOT Work

1. **Automated `review-fixer` on Issue #1897:** GitHub Actions workflow run `48372688305` failed with `Automatic fixer failed: commit failed`, leaving [Issue #1897](https://github.com/u2giants/popdam3/issues/1897) open with label `fixer-failed`.
2. **Initial PR #1896 CI `lint-test-build` run:** Connecting `rich_pdf_extraction` in `ai-features-registry.ts` broke [src/test/ai-settings-features.test.tsx#L133](https://github.com/u2giants/popdam3/blob/main/src/test/ai-settings-features.test.tsx#L133) because it previously asserted `"Not switched over yet"`. Resolved in PR #1898.
3. **Bridge auto-update after PR #1896:** Even though `Publish Bridge Agent` succeeded after PR #1896, `synology-bridge-1` stayed on `1.17.14` because `apps/bridge-agent/package.json#L3` was not bumped (#1897 Finding #6).

---

## 5. Root Causes and Exact Issue #1897 Targets

Of the 10 items in [Issue #1897](https://github.com/u2giants/popdam3/issues/1897), Finding #7 is already fixed (PR #1898), Notes #8–#10 move to a follow-up issue (per the 2026-12-07 owner ruling), and **6 Blocking findings require the smallest targeted fixes**:

1. **Blocking #1 — Heartbeat Meta API key exposure (`supabase/functions/agent-api`):**
   [agent-api/index.ts#L942](https://github.com/u2giants/popdam3/blob/main/supabase/functions/agent-api/index.ts#L942) currently returns the reusable Meta key on every bridge/Windows heartbeat, even when Meta is unselected and without a PDF lease. Remove the raw key from the heartbeat payload and proxy non-leased DAM PDF transcription through an authorized server-side `agent-api` route (matching PopSG's lease pattern, updating [apps/bridge-agent](https://github.com/u2giants/popdam3/tree/main/apps/bridge-agent/src) and [apps/windows-agent](https://github.com/u2giants/popdam3/tree/main/apps/windows-agent/src) callers cleanly).
2. **Blocking #2 — SubQ key sent to OpenRouter in `erp.ts`:**
   [apps/worker/src/handlers/erp.ts#L609](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/handlers/erp.ts#L609) loads `keyFor(classificationModel)` (`subq-direct/*`) while only `directMeta` changes per-item transport, sending a SubQ Bearer key to OpenRouter's `getRuntimeModelCapabilities`. Route model and credential together, or fail closed on unsupported per-item providers before calling OpenRouter.
3. **Blocking #3 — Rich PDF batch recovery model mismatch & pool bypass:**
   [apps/worker/src/handlers/rich-pdf.ts#L549](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/handlers/rich-pdf.ts#L549) and [`#L587`](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/handlers/rich-pdf.ts#L587) substitute default Claude model when recovering pending Anthropic batches after switching to Meta, bypassing the Model Pool check on the recovery model and misattributing the saved model. Persist the submission model with the pending batch, attribute completed results to the actual response model, and validate the recovery model against the Model Pool before any call.
4. **Blocking #4 — Rich PDF Meta batch size enforcement:**
   [apps/worker/src/handlers/rich-pdf.ts#L626](https://github.com/u2giants/popdam3/blob/main/apps/worker/src/handlers/rich-pdf.ts#L626) only checks target count between 1,000-row scan windows (`gatherWork`), potentially starting hundreds of direct calls in one tick. Cap collected items strictly within each window and advance the cursor only past consumed rows.
5. **Blocking #5 — PopSG lease callback ignores `pdf_sample_vision` fallback:**
   [packages/agent-common/src/pdf-ai-vision.ts#L215](https://github.com/u2giants/popdam3/blob/main/packages/agent-common/src/pdf-ai-vision.ts#L215) falls back to `pdf_extraction.ai_vision_model_id` when `pdf_extraction` task model is blank, while [agent-api/index.ts#L4055](https://github.com/u2giants/popdam3/blob/main/supabase/functions/agent-api/index.ts#L4055) reads only `pdf_extraction`. Align the server and client model resolution for PopSG lease transcription and cover it with tests.
6. **Blocking #6 — Bridge Agent package version bump:**
   [apps/bridge-agent/package.json#L3](https://github.com/u2giants/popdam3/blob/main/apps/bridge-agent/package.json#L3) still says `1.17.14`. Bump to `1.17.15` so `Publish Bridge Agent` publishes a newer version and `synology-bridge-1` can update and confirm success.

*(Notes #8 `ai-features-registry.ts#L166`, #9 empty-key cache clearing in `bridge-agent`/`windows-agent`, and #10 `rich-pdf.ts#L458` fallback error handling go into one follow-up GitHub issue per the 2026-12-07 owner ruling.)*

---

## 6. Exact Next Steps

1. **Create a fresh worktree off `origin/main`** in `u2giants/popdam3` and verify `git var GIT_COMMITTER_IDENT` shows `Albert Hazan <u2giants@users.noreply.github.com>`.
   - *Verified when:* clean worktree is active on a new feature branch.
2. **Open one follow-up GitHub issue** for Issue #1897 Notes #8, #9, and #10 (signed with `ai-gh-signature`).
   - *Verified when:* follow-up issue URL exists and references Issue #1897.
3. **Implement minimal fixes + unit tests for Blocking Findings #1–#6** (`agent-api/index.ts`, `packages/agent-common/src/pdf-ai-vision.ts`, `apps/bridge-agent`, `apps/windows-agent`, `apps/worker/src/handlers/erp.ts`, `apps/worker/src/handlers/rich-pdf.ts`, `apps/bridge-agent/package.json` → `1.17.15`). Keep zero hardcoded model IDs and zero DDL.
   - *Verified when:* `npm run typecheck`, root Vitest suite, `cd apps/worker && npm run build && npm test`, `apps/bridge-agent` tests, `apps/windows-agent` tests, and Deno format/check pass.
4. **Open PR referencing `Fixes #1897`, pass CI, merge (`--merge --delete-branch`), and verify deployments:**
   - Check `Deploy Supabase Edge Functions`, `Publish Bridge Agent`, `Publish Windows Agent`, and `CI` green on `main`.
   - Confirm Railway worker `admin_config.WORKER_HEARTBEAT` reaches the merge SHA and `synology-bridge-1` (`agent_registrations`) updates from `1.17.14` to `1.17.15` (and trigger update if needed).
   - *Verified when:* merge commit is live on Edge Functions, Railway worker, Windows Render Agent, and `synology-bridge-1` reports `version = 1.17.15`.
5. **Complete live runtime proof across the 4 remaining switched Muse Ember 1.1 tasks + Settings UI:**
   - Run/observe bounded real production calls (no mock-only proof) for:
     - `text_classification` (at least 1 ERP per-item row processed using `meta-direct/muse-ember-1.1` when enabled or bounded test item)
     - `rich_pdf_extraction` (at least 1 `style_groups` rich metadata extraction written via `meta-direct/muse-ember-1.1`)
     - `pdf_extraction` / `pdf_sample_vision` (at least 1 PDF AI vision fallback call after Indra returning `<100` chars completing cleanly via `meta-direct/muse-ember-1.1`)
   - Visually inspect `https://dam.designflow.app` Settings → AI Settings (`Rich PDF Extraction` + `Muse Ember 1.1` selected cleanly with zero console/save errors).
   - *Verified when:* real production rows / UI screenshot confirm all 5 switched Muse Ember 1.1 tasks work end-to-end.
6. **Closeout:** Delete this handoff file (`HANDOFF.d/2026-12-10T1855Z-edge-dev-antigravity-muse-ember-rollout-and-1897.md`), update [docs/bake-offs/2026-12-09-muse-ember-1-1-evaluation.md](https://github.com/u2giants/popdam3/blob/main/docs/bake-offs/2026-12-09-muse-ember-1-1-evaluation.md) with live-proof verification, run `ai-doc-health --repo . --fix-index`, close [Issue #1897](https://github.com/u2giants/popdam3/issues/1897), and verify `gh issue view 1897` is `CLOSED`.

---

## 7. Constraints and Gotchas in Force

- **Public repo:** NEVER put real licensor, property, character names, SKUs, or NAS paths in code, tests, docs, PRs, or issues. Always run `ai-doc-safety`.
- **Zero hardcoded model IDs:** Always read configured pooled IDs via `requirePooledModel` (`docs/MODEL_RULES.md`).
- **Model Pool & Central Admin precedence:** `core.get_app_ai_runtime_config('popdam')` takes precedence over `admin_config`; update both when testing settings changes, and never commit DDL in `u2giants/popdam3` (`popcre/shared-db` owns structure).
- **Never push to `main` directly; never `--admin` or `--squash`;** sign GitHub posts with `ai-gh-signature`; quote all human-facing times in EST.
- **Keep the canonical `popdam3` checkout landing-only** and use an isolated worktree off `origin/main`. Note: `apps/worker` npm test commands need `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` set in PowerShell on Windows.

---

## 8. Access and Environment

- **Repo:** [u2giants/popdam3](https://github.com/u2giants/popdam3) (`gh` authenticated as `u2giants`).
- **Supabase project:** `qsllyeztdwjgirsysgai` (Service Role Key in 1Password vault `vibe_coding`, item `"Supabase Runtime Keys - shared POP database (production)"` — never print secret values).
- **Live web app:** `https://dam.designflow.app`.
- **Railway CLI / MCP & Agent registrations (`agent_registrations`):** inspect worker SHA (`admin_config.WORKER_HEARTBEAT`) and agent versions (`synology-bridge-1`, `windows-render-agent`).

---

## 9. Open Questions and Risks

- **Open business questions:** None (settled in §0).
- **Risk — Agent backward compatibility during deploy:** Removing the raw Meta key from `agent-api` heartbeat must not break already-running agents during rollout before `synology-bridge-1` / `windows-render-agent` auto-update; deploy the new server-side transcription route before/alongside removing legacy fallback cleanly or ensure both agents auto-update promptly.
- **Risk — Rich PDF batch state in flight:** Inspect whether any `pending` Anthropic Message Batch jobs currently exist in Supabase before changing `rich-pdf.ts` batch recovery so in-flight batches recover cleanly without `MODEL_NOT_IN_POOL` failures.

---

## Completeness Self-Audit (Mandatory Gate)

1. **Comprehensive enough for a brand-new developer with no project knowledge and no chat context?**
   **Yes.** Sections 1–3 define the repo, apps, Railway/agent/edge topology, live DB/config state, and exact PR/commit/deployment SHAs via GitHub URLs; §5 maps every remaining Issue #1897 Blocking finding and Note cleanly to `blob/main` lines; §6 gives sequential verifiable steps.
2. **Detailed enough to continue as effectively as this session?**
   **Yes.** Records what already landed (PR #1896, PR #1898 fixing Finding #7, 103 live `vision_tagging` rows), what failed (`review-fixer` run `48372688305`, missing `apps/bridge-agent/package.json` bump leaving `synology-bridge-1` on `1.17.14`), Windows PowerShell env quirk, and pending live proofs on the remaining 4 tasks.
3. **Every relevant detail included?**
   **Yes.** Includes background, goal, current verified state, dead ends, root causes, ordered next steps with verification gates, constraints, vault/access locations (zero secret values), risks, and §0 owner sweep.
