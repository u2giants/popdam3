# Handoff: Unified POP Admin Portal Plan (AI Settings Step 1 & 2, Users & Roles, Data Admin)

- **Written:** November 29, 2026, 10:42 PM EST (`2026-11-30T0342Z`) on `edge-dev` by Antigravity (session `ddca41a4`).
- **Status:** Planning complete; implementation has not started.
- **Canonical Implementation Plan:** [docs/plans/issue-1551-shared-admin-portal.md](../docs/plans/issue-1551-shared-admin-portal.md) (read its `STATUS` table first).
- **Parent Epic Issue:** https://github.com/u2giants/popdam3/issues/1551
- **Child Phase Issues (linked as GitHub sub-issues under `#1551`):**
  1. Phase 1 (Shared DB contracts): https://github.com/u2giants/popdam3/issues/1552
  2. Phase 2 (New shared repo, portal shell, SSO, Coolify): https://github.com/u2giants/popdam3/issues/1553
  3. Phase 3 (Unified AI Settings — Step 1 Pool & Step 2 Features): https://github.com/u2giants/popdam3/issues/1554
  4. Phase 4 (Unified Users & Roles — closes `popdam3#566`): https://github.com/u2giants/popdam3/issues/1555
  5. Phase 5 (Migrate Data Admin into combined portal): https://github.com/u2giants/popdam3/issues/1556
  6. Phase 6 (Cut over PopDAM & DesignFlow): https://github.com/u2giants/popdam3/issues/1557
  7. Phase 7 (Onboard PopCRM, PopPIM, and The Oracle): https://github.com/u2giants/popdam3/issues/1558

## Locked Owner Rulings (Albert Hazan, November 29, 2026)

1. **One combined admin website** (`https://admin.designflow.app`) hosting **AI Settings**, **Users & Roles**, **Data Admin**, and future shared modules.
2. **Per-app Step 1 Model Pool & per-app scoped API keys:** PopDAM, DesignFlow, The Oracle, PopCRM, and PopPIM each keep their own provider keys, Step 1 pool, and Step 2 assignments inside the shared UI.
3. **Separate shared platform repository** (`popcre/pop-admin`, pending final confirmation vs. `u2giants/pop-admin` before Phase 2), while database structure/migrations stay in `popcre/shared-db`.
4. **Data Admin remains active** (MG06 was only a one-time cleanup) and moves from `popdam3/apps/db-data-admin/` into the combined portal.
5. **Users & Roles moves out of DesignFlow** into the combined portal alongside centralized Microsoft/Supabase SSO.
6. **OpenRouter provider list lives inside AI Settings:** The company-wide OpenRouter `allow` / `block` / `prefer` host registry (`core.ai_provider_registry`) is an editable sub-tab (`OpenRouter Providers`) inside the shared AI Settings module, backed by `core.admin_upsert_ai_provider_rule`.

## Open Non-Blocking Question

- Confirm before Phase 2 (`#1553`) whether the new shared portal repository should be created under `popcre/pop-admin` (default) or `u2giants/pop-admin`.

## Where the Next Session Starts

Start at **Phase 1** ([u2giants/popdam3#1552](https://github.com/u2giants/popdam3/issues/1552)) in `popcre/shared-db`, using the Lead Launch Prompt at the bottom of [docs/plans/issue-1551-shared-admin-portal.md](../docs/plans/issue-1551-shared-admin-portal.md).
