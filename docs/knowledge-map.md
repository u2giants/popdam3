---
summary: Decision sources and workflow boundaries for this project.
kind: living
status: current
read-when: Starting work or recovering a decision
---

# Engineering decisions

Check the linked section and its exceptions before applying a decision.

- [ag grid license not purchased](../docs/decisions/2026-10-11-ag-grid-license-not-purchased.md#no-ag-grid-license-purchase) — Albert will not buy an AG Grid license; ignore the warning and keep existing grid features (2026-10-11, issue #196).
- [albert is never the technical reviewer](../docs/decisions/2026-09-30-albert-is-never-the-technical-reviewer.md#albert-is-never-the-technical-reviewer) — Technical risk acceptance is routed to an AI reviewer, never to Albert (2026-09-30).
- [batch operations run in railway worker](../docs/decisions/2026-07-29-batch-operations-run-in-railway-worker.md#batch-operations-live-in-the-railway-worker) — Long-running batch operations are Railway worker handlers; Supabase edge functions are request-response only.
- [bridge self updater do not modify](../docs/decisions/2026-06-09-bridge-self-updater-do-not-modify.md#do-not-modify-the-bridge-self-updater) — Do not modify the bridge agent Docker self-update logic; detect drift by build SHA instead.
- [dam schema reached through public wrappers](../docs/decisions/2026-10-25-dam-schema-reached-through-public-wrappers.md#dam-schema-is-reached-through-public-wrappers) — The dam schema is not exposed to PostgREST; edge and worker calls use public SECURITY DEFINER wrappers (D2).
- [dc harry potter under warner](../docs/decisions/2026-11-01-dc-harry-potter-under-warner.md#dc-and-harry-potter-belong-to-warner-bros) — DC and Harry Potter are properties under the Warner Bros licensor, never licensors of their own (owner ruling 2026-11-01).
- [deploys go through coolify api never ssh](../docs/decisions/2026-05-15-deploys-go-through-coolify-api-never-ssh.md#deploys-use-the-coolify-api-never-ssh) — Frontend deploy is triggered through the Coolify API; CI never SSHes into the production server.
- [fix root cause no workarounds](../docs/decisions/2026-07-08-fix-root-cause-no-workarounds.md#no-workarounds-fix-the-root-cause) — When a tool or connection is missing, fix the root cause or say so; never silently substitute a lesser check.
- [gpu poller is the durable embedding runner](../docs/decisions/2026-11-04-gpu-poller-is-the-durable-embedding-runner.md#gpu-poller-is-the-durable-embedding-runner) — The GPU poller on edge-dev with its own database login is the durable embedding runner for both DAM and PopSG (D3, O1).
- [helper storage chosen per machine by region](../docs/decisions/2026-06-07-helper-storage-chosen-per-machine-by-region.md#helper-storage-provider-is-per-machine-by-region) — Helper checkout transport is chosen per machine by region (Brazil Seafile, USA Synology SMB), not by a global flag.
- [legacy ai tag edge function removed](../docs/decisions/2026-07-14-legacy-ai-tag-edge-function-removed.md#legacy-ai-tag-edge-function-stays-removed) — The legacy ai-tag edge function was deleted and must not be recreated; batch tagging belongs in the Railway worker.
- [licensing answers from scrapes](../docs/decisions/2026-10-11-licensing-answers-from-scrapes.md#licensing-questions-are-answered-from-licensor-scrapes) — Use authorized submission scrapes within their coverage and check companywide licensing source authority for exceptions.
- [no rotation for on machine exposure](../docs/decisions/2026-10-27-no-rotation-for-on-machine-exposure.md#redact-on-machine-exposure-do-not-rotate) — A credential exposed only on this computer is redacted where it appeared, never rotated (owner ruling 2026-10-27).
- [one embedding mechanism siglip2](../docs/decisions/2026-10-23-one-embedding-mechanism-siglip2.md#one-embedding-mechanism-siglip2-768) — One embedding mechanism, SigLIP2 768, serves both the DAM and PopSG corpora (D1, #4664).
- [one packaging list](../docs/decisions/2026-11-22-one-packaging-list.md#one-packaging-list-for-designflow-and-popdam) — DesignFlow and PopDAM use one packaging-type list, core.packaging_type, with DesignFlow spellings kept for merged duplicates.
- [pdf backfill runs on prem agent](../docs/decisions/2026-06-10-pdf-backfill-runs-on-prem-agent.md#pdf-text-backfill-runs-on-the-on-prem-agent) — PDF and .ai text backfill runs on the on-prem Windows agent (bridge agent as fallback), never in the cloud.
- [popdam needs no reviewers](../docs/decisions/2026-10-14-popdam-needs-no-reviewers.md#this-repo-no-longer-needs-reviewers) — PopDAM repo needs no AI reviewer approval before production actions (Albert, 2026-10-14).
- [popdam review and cleanup rulings](../docs/decisions/2026-10-14-popdam-review-and-cleanup-rulings.md#review-and-cleanup-rulings-2026-10-14) — Owner rulings of 2026-10-14 on review slots, reviewer models, damaged PSD previews, conflict copies and enforce_admins.
- [reviews advisory only](../docs/decisions/2026-10-29-reviews-advisory-only.md#reviews-are-advisory-only) — AI reviews are advice only and never gate a merge or production step (owner ruling 2026-10-29).
- [rich pdf and cacheable batches use direct api](../docs/decisions/2026-07-15-rich-pdf-and-cacheable-batches-use-direct-api.md#cacheable-batches-use-the-direct-provider-api) — High-volume LLM batches with a repeated prompt prefix use the provider's direct API, not OpenRouter; rich-PDF extraction originally used DeepSeek direct.
- [shared db structural work is claim first](../docs/decisions/2026-09-30-shared-db-structural-work-is-claim-first.md#shared-db-work-is-claim-first) — Shared-db structural work is claim-first on the existing issue; there is no db coordinator or orchestrator to wait on.
- [style guide sources from licensing pdfs only](../docs/decisions/2026-06-10-style-guide-sources-from-licensing-pdfs-only.md#style-guide-sources-come-from-licensing-pdfs-only) — Style Guide Sources (sku_files_used) are populated only from licensing sheet and tech pack PDFs.
- [user permissions owned by designflow](../docs/decisions/2026-10-28-user-permissions-owned-by-designflow.md#designflow-is-the-single-home-for-user-roles-and-permissions) — DesignFlow backend is the sole writer of user roles and app access; DAM Settings is only a frontend (owner ruling 2026-10-28).
- [worker is sole embedding lease claimer](../docs/decisions/2026-08-24-worker-is-sole-embedding-lease-claimer.md#worker-is-the-sole-embedding-lease-claimer) — The Railway worker is the only claimer of search-embedding leases; dam-search-ai embeds only a lease it is handed.
- [Artwork and style guides](../docs/POPSG.md#what-is-popsg) — PopSG is a read-only style guide library organized by licensor, property and folder
