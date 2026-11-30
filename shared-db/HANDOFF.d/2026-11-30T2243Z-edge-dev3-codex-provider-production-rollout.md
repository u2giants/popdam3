---
issue: 7294
status: BLOCKED
owner: codex/7294-production-handoff
---

# Provider routing production handoff

## 0. Business decisions only the owner can make

None. On November 30, 2026, Albert settled the operating policy. Preferences are optional with fallback. A matching blacklist entry is mandatory. Test cheaper active unlisted providers first in controlled synthetic trials and record their scoped outcomes. Re-evaluate blocked providers about every two months. Close [#7294](https://github.com/popcre/shared-db/issues/7294) only after actual production proof for all remaining apps. All open decisions below are technical.

## 1. What this application is

[Shared-db](https://github.com/popcre/shared-db) owns the central OpenRouter provider contract consumed by the POP apps. [DesignFlow backend](https://github.com/popcre/designflow-backend) and [Item Master](https://github.com/popcre/designflow-item-master) run on Cloud Run behind the DesignFlow gateway. [Oracle Brain](https://github.com/u2giants/theoracle) runs on Coolify with its own document database. [CRM](https://github.com/u2giants/popcrm-web) has separate web and host-worker runtimes. [PopDAM's worker](https://github.com/u2giants/popdam3) runs on Railway. [Provider policy](https://github.com/popcre/shared-db/blob/main/docs/ai-provider-registry.md).

## 2. What this session set out to do

Deliver the shared provider policy through production, prove the real DesignFlow image route, and verify each app before closing [#7294](https://github.com/popcre/shared-db/issues/7294). The release proof and blocker list live on that issue. No second tracking issue is needed.

## 3. Current state and exact evidence

- Shared provider rules and application grants reached production through the normal promotion workflow. [Runtime contract #7299](https://github.com/popcre/shared-db/pull/7299), [Item Master grant #7306](https://github.com/popcre/shared-db/pull/7306), [Oracle routing role #7310](https://github.com/popcre/shared-db/pull/7310), [policy #7319](https://github.com/popcre/shared-db/pull/7319), and [cheaper trial planner #7324](https://github.com/popcre/shared-db/pull/7324). [Sandbox-only rehearsal role work #7304](https://github.com/popcre/shared-db/pull/7304). The recurring blocked-provider retest was active at the prior check. Known-good scoped outcomes include Fireworks Flex for plain and structured GLM images and Darkbloom FP4 for plain GLM images. [Trial evidence](https://github.com/popcre/shared-db/issues/7294#issuecomment-7291305121).
- DesignFlow backend production [#710](https://github.com/popcre/designflow-backend/pull/710) ran the synthetic PNG through the real authenticated production gateway and admin Classification Lab. River answered correctly while Relace FP4 and the Sail Research family were excluded. The same route returned 401 unauthenticated and 403 for a signed-in non-admin. The build digest matched the revision carrying all production traffic. [Exact proof](https://github.com/popcre/designflow-backend/issues/677#issuecomment-7293151368). Keep [#677](https://github.com/popcre/designflow-backend/issues/677) open for Item Master.
- PopDAM [#1596](https://github.com/u2giants/popdam3/pull/1596) shipped. The running Railway worker heartbeat matched the deployed revision. The production sample showed 33 successful observations and zero matching blocked providers. [Proof and closed issue #1577](https://github.com/u2giants/popdam3/issues/1577#issuecomment-7293151147). PIM has no OpenRouter caller at the checked revision. [PIM audit](https://github.com/u2giants/popcrm-web/issues/78).
- **Still open, Item Master.** [Draft #338](https://github.com/popcre/designflow-item-master/pull/338) preserves the reviewed branch and exact [candidate](https://github.com/popcre/designflow-item-master/commit/5890bbe749d370899f11c3d180a702119dd733f0). All 1,385 tests passed. The supplemental deployment proof was refused. The required first sandbox is occupied by [#335](https://github.com/popcre/designflow-item-master/pull/335). The second sandbox proved the scoped database access, not the governed app release. [Candidate and blocker proof](https://github.com/popcre/designflow-item-master/pull/338#issuecomment-7293388712).
- **Still open, Oracle.** [#745](https://github.com/u2giants/theoracle/pull/745) merged, 811 tests passed in a clean local fixture, and the [exact Brain image](https://github.com/u2giants/theoracle/actions/runs/46523872600) built. The scoped shared routing role and grant exist. The role cannot log in and the live service lacks the shared routing connection. The live Brain still uses its earlier healthy image. [Runtime blocker and release evidence](https://github.com/u2giants/theoracle/issues/734#issuecomment-7293423446).
- **Still open, CRM.** [#80](https://github.com/u2giants/popcrm-web/pull/80) preserves the reviewed source candidate. Its 487 tests, build, and checks passed. The worker release gate refused generic deployment and requires a supported installation path. The deployed fallback is a disabled retired Twenty key. The internal Fireflies process was healthy, but the public route returned HTTP 503. The active opportunity default uses direct OpenAI. [Runtime blocker and release evidence](https://github.com/u2giants/popcrm-web/issues/78#issuecomment-7293423414).

The remaining Item Master and CRM branches are preserved on GitHub. There is no unpublished implementation to recover for this scope. No production migration or app deployment was applied during wrap-up.

## 4. Attempts that failed

- The ordinary DesignFlow live classification route returned 403 for the GLM test seat because that workflow selects Luna. The admin Lab on the actual production gateway later proved image routing without changing the classification seat. [Failed route](https://github.com/popcre/designflow-backend/issues/677#issuecomment-7291346318).
- The Item Master second sandbox and generic deployment were not admitted as substitutes for the first-sandbox release. Clearing inherited Git config overrides got past the first pre-discovery refusal. The supplemental source proof still failed. Never overwrite the live branch of [#335](https://github.com/popcre/designflow-item-master/pull/335).
- Oracle Coolify's public control plane returned 403. The documented private control plane permitted a scoped read and the Oracle application gate accepted the exact requested release. The separate shared-db production gate explicitly refused activation of the production login. The rollout cannot use Oracle's unrelated document database credentials, which have no shared routing scope. [Evidence](https://github.com/u2giants/theoracle/issues/734#issuecomment-7293423446).
- CRM's web release path excludes its always-on Fireflies worker. The worker's current host was reachable internally but lacked a working public route, with no matching dynamic configuration found at the check. Coolify's standard dynamic-configuration console lacked usable browser access. The worker's disabled key returned 401 and must remain retired. [Earlier diagnosis](https://github.com/u2giants/popcrm-web/issues/78#issuecomment-7288622262), [disabled key](https://github.com/u2giants/popcrm-web/issues/78#issuecomment-7288731056).

## 5. Root causes and key findings

These are three separate controls: exclusive Item Master sandbox custody and exact release admission, Oracle shared credential activation, and CRM worker installation plus public routing and a usable key. Green builds alone do not establish production policy enforcement. The candidate implementations now distinguish a never-loaded policy from a valid empty snapshot, and preserve the last good policy on refresh failure. [Cross-app release ledger](https://github.com/popcre/shared-db/issues/7294#issuecomment-7293439138). Monitor and ai-devops were separate workstreams under the [adoption plan](https://github.com/popcre/shared-db/blob/main/plan_ai-provider-registry-adoption.md). Do not reopen the finished PopDAM rollout or add an OpenRouter caller to PIM.

## 6. Exact next steps and acceptance

1. Reconcile remote state first. Read [#7294](https://github.com/popcre/shared-db/issues/7294), [Item Master #335](https://github.com/popcre/designflow-item-master/pull/335), [Item Master #338](https://github.com/popcre/designflow-item-master/pull/338), [Oracle #734](https://github.com/u2giants/theoracle/issues/734), and [CRM #78](https://github.com/u2giants/popcrm-web/issues/78). Check each exact deployed version before writing or changing anything. Resume in fresh owner-bound worktrees.
2. Item Master. Once first-sandbox custody is free or a replacement target is properly admitted, use the [committed release target](https://github.com/popcre/designflow-item-master/blob/codex/7294-item-provider-release/.ai-devops/application-release-target.json), prove the reviewed source in that sandbox, then follow the [DesignFlow release rules](https://github.com/popcre/designflow-item-master/blob/main/GATEKEEPER.md) through develop and production. Verify the running revision and a real app request obeying the block. Keep #338 draft until sandbox proof permits release. Finish #677 only after that proof.
3. Oracle. Establish the authorized shared production credential provisioning path for the already scoped role. Read the [shared-db production procedure](https://github.com/popcre/shared-db/blob/main/docs/production-promotion-procedure.md) and the [Oracle Brain release runbook](https://github.com/u2giants/theoracle/blob/main/docs/deployment.md). Verify the dedicated connection and its TLS scope. Confirm zero queued or running Brain jobs immediately before the exact immutable Coolify release. Verify the Brain health response and a real synthetic OpenRouter request that skips a blocked provider. Record proof on #734.
4. CRM. Use a permitted worker installation and routing procedure, separate from the web deploy. Restore the public Fireflies listener to the existing worker with the proper host controls and provision a distinct CRM OpenRouter credential through protected runtime configuration. Keep normal direct OpenAI behavior and the current schedules. [CRM deployment](https://github.com/u2giants/popcrm-web/blob/main/docs/deployment.md) and [worker runbook](https://github.com/u2giants/popcrm-web/blob/main/workers/README.md). Verify the exact worker release, public Fireflies health, and a real authorized synthetic OpenRouter call obeying the shared registry. Record proof on #78.
5. Close #7294 only after all three production receipts are linked and the issue's live-proof checklist actually passes.

## 7. Constraints and gotchas

Use installed task gates, exact app targets, normal source releases, and the shared-db automatic promotion workflow for migrations. Respect owner-bound work and branch protection. No manual production database command, host edit, broad shared admin credential, release-gate bypass, or job interruption. Use synthetic images for routing checks. Keep provider keys and licensed content out of reports. Sign GitHub updates and leave any remaining live proof on the same issues.

## 8. Access and environment

GitHub CLI, GCP Cloud Build and Run read access, and the protected database observer were available. Use 1Password vault `vibe_coding` through protected environment injection for existing credentials. The scoped Oracle release token belongs only to the supported Coolify procedure. Resolve protected database identifiers through the toolkit. No credential value belongs in this handoff. [Shared-db credential runbook](https://github.com/popcre/shared-db/blob/main/docs/agents/runbooks-credentials-cli-and-gotchas.md).

## 9. Open questions and risks

All three blockers were rechecked during closeout on November 30, 2026. Owner activity, queue depth, credentials, deployed revisions, provider catalog, and gate behavior may drift. Re-read actual state. The production image proof is for the signed-in admin Lab and a fixed synthetic image. It does not attest an unrelated classification seat or all product-image quality. The public Fireflies route has separate operational proof from worker provider policy. Closed PopDAM #1577 is live-accepted.

## Delegated work

### CRM provider helper

The CRM helper implemented adoption step 5 and returned 483 passing tests and targeted lint in its isolated workspace. It did not publish, deploy, or touch live data. The lead took over the source, published the first implementation, and prepared the updated [#80](https://github.com/u2giants/popcrm-web/pull/80) candidate with 487 tests. The helper is finished. Use #80 and the [CRM blocker receipt](https://github.com/u2giants/popcrm-web/issues/78#issuecomment-7293423414) for continuation.

### Oracle provider helper

The Oracle helper implemented steps 4a–4c and brought in the shared fixtures. It ran focused checks and compilation. It had no test database connection and made no push, merge, deploy, or live write. The lead verified the full source, shipped the build, and landed the later [#745](https://github.com/u2giants/theoracle/pull/745) startup guard. The helper is finished. Use [#734](https://github.com/u2giants/theoracle/issues/734#issuecomment-7293423446) for the remaining production work.

Audit: checked all ten sections, the owner-question sweep, both delegated-work blocks, the three blockers, explicit success checks, production versus sandbox boundaries, and portable references. The issue remains open for live proof.
