import { HOLD_SECONDS, POLL_SECONDS } from './merge-queue-hold.mjs'
// Merge-queue workflow coverage (issue #2530 Phase C Step 7;
// plan_shared_db_popcre_transfer_merge_queue.md).
//
// WHY THIS TEST EXISTS. A required status context that no workflow reports for
// `merge_group` leaves every merge group pending forever — GitHub waits for a
// context that never arrives. So the mapping below is the authority tying every
// required context to the workflow and job that emits it, and proving that
// emission happens for BOTH `pull_request` and `merge_group` events.
//
// The context list is derived from TWO sources and must cover both:
//   1. the committed mirror docs/verification/main-required-status-checks.json
//      (informational only; the guarded merge pre-flight enforces fresh live
//      effective settings, and the mirror cannot authorize a merge);
//   2. KNOWN_LIVE_ADDITIONS below — contexts already live but not yet mirrored.
// The mirror must never shrink this coverage, and this test fails the moment a
// mirrored context has no mapped merge-group-capable emitter.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { emittedJobNames, jobBlockByName, jobBlocks, jobEvents, stepBlock } from './lib/workflow-jobs.mjs'

const readWorkflow = (name) => readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

const MIRROR = JSON.parse(readFileSync(new URL('../docs/verification/main-required-status-checks.json', import.meta.url), 'utf8'))

// Live on main but not yet in the committed mirror. The mirror is rewritten by
// scripts/update-required-checks.mjs from the live read-back; it now equals the
// dated readback artifact below (16 contexts, strict false), so nothing is pending.
const KNOWN_LIVE_ADDITIONS = []
// Contexts still present in the dated mirror but no longer live-required and no
// longer emitted: the Orchestrator marker guard was retired with the role (#3874);
// live branch protection already omitted it (made advisory 2026-09-28).
const RETIRED_MIRROR_CONTEXTS = new Set(['Orchestrator marker guard', 'Agent work contract', 'Migration author lease', 'Migration guarded merge authorization', 'Cross-PR object collision'])

// context -> emitter. kind 'check-run': the workflow job named `job` reports
// the context on whatever commit it runs on, so merge_group coverage means the
// workflow triggers on merge_group. kind 'commit-status': a status is POSTed to
// an explicit SHA — by the guarded merge lane on the reviewed PR head, and by
// the queue gate on the synthetic group SHA.
const CONTEXT_MAP = {
  'Cancelled work guard': { workflow: 'pr-guards.yml', kind: 'check-run', job: 'Cancelled work guard' },
  'Destructive SQL outside migrations': { workflow: 'pr-guards.yml', kind: 'check-run', job: 'Destructive SQL outside migrations' },
  'Domain ownership': { workflow: 'pr-guards.yml', kind: 'check-run', job: 'Domain ownership' },
  'Handoff contract': { workflow: 'pr-guards.yml', kind: 'check-run', job: 'Handoff contract' },
  'Intake pointer guard': { workflow: 'pr-guards.yml', kind: 'check-run', job: 'Intake pointer guard' },
  'Promotion contract tests (offline)': { workflow: 'coldlion-promotion-contract-tests.yml', kind: 'check-run', job: 'Promotion contract tests (offline)' },
  'Queue-sensitive checks (aggregate)': { workflow: 'pr-guards.yml', kind: 'check-run', job: 'Queue-sensitive checks (aggregate)' },
  'SQL migration guards': { workflow: 'shared-supabase-migrations.yml', kind: 'check-run', job: 'SQL migration guards' },
  'supabase/tests against an ephemeral database': { workflow: 'database-contract-tests.yml', kind: 'check-run', job: 'supabase/tests against an ephemeral database' },
  'Tools offline tests': { workflow: 'tools-offline-tests.yml', kind: 'check-run', job: 'Tools offline tests' },
  'Merge queue gate': { workflow: 'merge-queue-gate.yml', kind: 'check-run', job: 'Merge queue gate' },
}

test('every mirrored or known-live required context has a mapped emitter', () => {
  const mirrored = MIRROR.contexts
  assert.ok(Array.isArray(mirrored) && mirrored.length > 0, 'the committed mirror carries no contexts; the required list is unknown')
  for (const context of [...mirrored, ...KNOWN_LIVE_ADDITIONS].filter((name) => !RETIRED_MIRROR_CONTEXTS.has(name))) {
    assert.ok(CONTEXT_MAP[context], `no merge-group-capable emitter is mapped for required context "${context}"`)
  }
})

// Provenance of the mirror (#3562 review M-2): a committed, dated readback of live
// branch protection. The mirror must carry exactly its contexts and strictness.
const READBACK = JSON.parse(readFileSync(new URL('../docs/verification/main-required-status-checks-readback-20260925.json', import.meta.url), 'utf8'))

test('the committed mirror equals the dated live readback artifact', () => {
  assert.deepEqual([...MIRROR.contexts].sort(), [...READBACK.contexts].sort())
  assert.equal(READBACK.contextCount, READBACK.contexts.length)
  assert.equal(MIRROR.strict, READBACK.strict)
  assert.ok(MIRROR.contexts.includes('Queue-sensitive checks (aggregate)'), 'the restored aggregate context left the mirror')
})

// #3562 review M-1: the required context "Destructive SQL outside migrations" must
// actually SCAN on merge_group, not merely run green. Pin the step, its event gate,
// its group base and its fail-closed base resolution.
test('destructive SQL guard scans the queued group against merge_group.base_sha, fail-closed', () => {
  const job = jobBlockByName(readWorkflow('pr-guards.yml'), 'Destructive SQL outside migrations')
  assert.ok(job, 'no job emits Destructive SQL outside migrations')
  const step = stepBlock(job, 'Scan SQL added by the queued group')
  assert.ok(step, 'the merge_group scan step is missing from the Destructive SQL job')
  assert.match(step, /^ {8}if: github\.event_name == 'merge_group'$/m)
  assert.match(step, /^ {10}BASE_SHA: \$\{\{ github\.event\.merge_group\.base_sha \}\}$/m)
  assert.match(step, /git cat-file -e "\$\{BASE_SHA\}\^\{commit\}"/)
  assert.match(step, /exit 1/)
  assert.match(step, /node scripts\/check-destructive-analysis\.mjs --diff-base "\$\{BASE_SHA\}"/)
  assert.match(job, /^ {6}- uses: actions\/checkout@v4\n {8}with:\n {10}fetch-depth: 0$/m, 'the group base must be fetchable (full history)')
})

test('the emitter check matches exact job names, not substrings or comments', () => {
  const names = emittedJobNames([
    'jobs:',
    '  a:',
    '    name: Not Destructive SQL outside migrations',
    '    # name: Destructive SQL outside migrations',
    '  b:',
    "    name: ${{ inputs.lane && format('Tools offline tests [lane {0}]', inputs.lane) || 'Tools offline tests' }}",
  ].join('\n'))
  assert.equal(names.has('Destructive SQL outside migrations'), false)
  assert.equal(names.has('Tools offline tests'), true)
})

test('every check-run emitter triggers on pull_request AND merge_group (bare trigger, no types pin)', () => {
  for (const [context, spec] of Object.entries(CONTEXT_MAP)) {
    if (spec.kind !== 'check-run') continue
    const text = readWorkflow(spec.workflow)
    assert.match(text, /^ {2}pull_request:$/m, `${spec.workflow} (${context}) lost its pull_request trigger`)
    assert.match(text, /^ {2}merge_group:$/m, `${spec.workflow} (${context}) does not trigger for merge_group`)
    // Bare merge_group: — GitHub's official merge-queue CI example uses bare
    // on: merge_group:. A types: [checks_requested] pin is a known dispatch
    // footgun (#2530 canary #4298: zero Actions runs on a valid merge group).
    assert.doesNotMatch(text, /^ {2}merge_group:\r?\n {4}types:/m, `${spec.workflow} (${context}) still pins merge_group types; use bare merge_group:`)
    assert.doesNotMatch(text, /types: \[checks_requested\]/, `${spec.workflow} (${context}) still declares types: [checks_requested]`)
    // Exact object: a job whose display name (literal, or the default branch of a
    // lane-capable name expression) equals the context. A substring or comment is not enough.
    assert.ok(emittedJobNames(text).has(spec.job), `${spec.workflow} does not emit a job named exactly "${spec.job}"`)
    // #3746: the JOB bearing the context must itself admit both events. A
    // file-level trigger is not enough once one file holds many gated jobs.
    assert.deepEqual(requiredJobEventProblems(text, spec.job), [], `${spec.workflow} (${context})`)
  }
})

function requiredJobEventProblems(text, name) {
  const block = jobBlockByName(text, name)
  if (!block) return [`no job emits "${name}"`]
  const events = jobEvents(block)
  if (events === null) return []
  if (!Array.isArray(events)) return [`job "${name}" has an unrecognised job-level if: ${events}`]
  return ['pull_request', 'merge_group'].filter((event) => !events.includes(event)).map((event) => `job "${name}" does not run on ${event}`)
}

test('the job-level event check fails when a required job drops merge_group or pull_request', () => {
  const text = readWorkflow('pr-guards.yml')
  for (const [event] of [['merge_group'], ['pull_request']]) {
    const broken = text.replace(
      /(^ {4}name: Cancelled work guard\n {4}needs: route\n {4}if: \$\{\{ !cancelled\(\) && contains\(fromJSON\('\[)([^\]]*)(\]'\), github\.event_name\) \}\}$)/m,
      (_, head, list, tail) => head + list.split(', ').filter((item) => item !== `"${event}"`).join(', ') + tail,
    )
    assert.notEqual(broken, text, 'the negative fixture did not change the file')
    assert.deepEqual(requiredJobEventProblems(broken, 'Cancelled work guard'), [`job "Cancelled work guard" does not run on ${event}`])
  }
  assert.match(requiredJobEventProblems("jobs:\n  a:\n    name: A\n    if: github.event_name != 'merge_group'\n", 'A')[0], /unrecognised/)
})

test('pr-guards.yml uses default pull_request types: no ready_for_review (#3746 review B2)', () => {
  const text = readWorkflow('pr-guards.yml')
  const onBlock = /^on:\n([\s\S]*?)^\w/m.exec(text)?.[1] ?? ''
  assert.match(onBlock, /^ {2}pull_request:\n {2}merge_group:$/m, 'pull_request must carry no types list')
  assert.ok(!/ready_for_review/.test(onBlock.replace(/^\s*#.*$/gm, '')), 'ready_for_review would start the required aggregate for lane checks it never starts')
  const aggregate = jobEvents(jobBlockByName(text, 'Queue-sensitive checks (aggregate)'))
  assert.deepEqual(aggregate, ['pull_request', 'merge_group'])
})

test('no required-context workflow is path-filtered (a filtered required check stays pending forever)', () => {
  for (const [context, spec] of Object.entries(CONTEXT_MAP)) {
    if (spec.kind !== 'check-run') continue
    const text = readWorkflow(spec.workflow)
    const onBlock = /^on:\n([\s\S]*?)^\w/m.exec(text)?.[1] ?? ''
    assert.ok(!/^ {4}paths(-ignore)?:/m.test(onBlock), `${spec.workflow} (${context}) has a paths filter on a required context`)
    // merge_group must stay bare: on.merge_group does not support paths, and
    // any child key there is a dispatch footgun (#2530).
    assert.doesNotMatch(text, /^ {2}merge_group:\r?\n {4}\S/m, `${spec.workflow} (${context}) has child keys under merge_group; use bare merge_group:`)
  }
})

test('no queue check is cancelled in progress: a re-requested group must never kill its own run', () => {
  for (const [context, spec] of Object.entries(CONTEXT_MAP)) {
    if (spec.kind !== 'check-run') continue
    const text = readWorkflow(spec.workflow)
    const line = /^ {2}cancel-in-progress: (.*)$/m.exec(text)?.[1]?.trim()
    assert.ok(line !== undefined, `${spec.workflow} (${context}) declares no concurrency cancel-in-progress policy`)
    assert.ok(
      line === 'false' || line.includes("!= 'merge_group'") || line.includes("== 'pull_request'"),
      `${spec.workflow} (${context}) may cancel an in-progress merge_group run: cancel-in-progress: ${line}`,
    )
  }
})

test('PR-payload steps defer or re-resolve on merge_group (the payload does not exist there)', () => {
  // Each job defends itself: one job's defence must never satisfy another's (#3746 review M1).
  const guards = jobBlocks(readWorkflow('pr-guards.yml'))
  const units = [
    ...['handoff-contract'].map((id) => [`pr-guards.yml#${id}`, guards.get(id)]),
  ]
  for (const [name, text] of units) {
    assert.ok(text, `${name} is missing`)
    const usesPayload = /github\.event\.pull_request\.|github\.base_ref|GITHUB_BASE_REF/.test(text)
    if (!usesPayload) continue
    const defended =
      /if: github\.event_name != 'merge_group'/.test(text) ||
      /merge-queue-contract\.mjs --resolve-queue-pr/.test(text) ||
      /github\.base_ref \|\| 'main'/.test(text)
    assert.ok(defended, `${name} consumes pull_request payload fields with no merge_group defence`)
  }
})

test('the queue gate keeps only one-PR identity, ascending versions and the preview hold (ai-devops#2172 C2)', () => {
  const text = readWorkflow('merge-queue-gate.yml')
  assert.match(text, /^ {2}pull_request:$/m)
  assert.match(text, /^ {2}merge_group:$/m)
  assert.match(text, /name: Merge queue gate/)
  assert.match(text, /MERGE_GROUP_REF: \$\{\{ github\.event\.merge_group\.head_ref \}\}/)
  assert.ok(text.includes('merge-queue-contract.mjs --resolve-queue-pr'), 'the gate does not resolve the queued PR through the contract')
  assert.ok(text.includes('git merge-base --is-ancestor'), 'the gate does not prove the PR head is an ancestor of the group commit')
  assert.ok(text.includes('node scripts/merge-queue-contract.mjs\n'), 'the gate does not re-check ascending migration versions')
  assert.ok(text.includes('--require-preview-rehearsal'), 'the gate does not hold for the exact-SHA preview rehearsal')
  for (const retired of ['Migration guarded merge authorization', '--authorization-state', '--recheck-interlock', '--acquire-merge', '\n  authorize:', 'statuses: write'])
    assert.ok(!text.includes(retired), `the gate still carries retired ${retired}`)
  assert.match(text, /^ {2}cancel-in-progress: false$/m)
})

// ISSUE #5370. The "Revalidate migration order" step runs the contract's
// no-args ascending-version order check, which resolves its PR number from
// PR_NUMBER or, in merge_group context, from MERGE_GROUP_REF. The step
// historically carried only GH_TOKEN, so the check refused on every merge_group
// run and the guard was silently dead. The step must feed the queued PR
// identity it already resolved, and the order check must still run bare.
function revalidateIdentityProblems(step) {
  if (!step) return ['the Revalidate migration order step is missing']
  const problems = []
  if (!/^ {10}MERGE_GROUP_REF: \$\{\{ github\.event\.merge_group\.head_ref \}\}$/m.test(step)) problems.push('the revalidation step does not feed MERGE_GROUP_REF')
  if (!/^ {10}PR_NUMBER: \$\{\{ steps\.queue\.outputs\.pr \}\}$/m.test(step)) problems.push('the revalidation step does not feed PR_NUMBER')
  if (!/node scripts\/merge-queue-contract\.mjs\n/m.test(step)) problems.push('the bare ascending-version order check is missing')
  return problems
}

test('the queue gate feeds the queued PR identity to the migration-order re-validation (issue #5370)', () => {
  const job = jobBlockByName(readWorkflow('merge-queue-gate.yml'), 'Merge queue gate')
  assert.ok(job, 'no job emits Merge queue gate')
  const step = stepBlock(job, 'Revalidate migration order')
  assert.deepEqual(revalidateIdentityProblems(step), [])
  // Negative fixture: a step that feeds no PR identity must be caught.
  const starved = step.replace(/^ {10}(?:MERGE_GROUP_REF|PR_NUMBER): .*\n/gm, '')
  assert.notEqual(starved, step, 'the negative fixture did not change the step')
  assert.deepEqual(revalidateIdentityProblems(starved), [
    'the revalidation step does not feed MERGE_GROUP_REF',
    'the revalidation step does not feed PR_NUMBER',
  ])
})

// QUEUE INTERLOCK (workflow-refactor closeout §5). The authorize path must own
// the ASYNCHRONOUS MUTATION: acquire the merge lane, re-check authorization and
// the production interlock under that lane, post group-SHA success, and HOLD the
// lane until GitHub lands the merge. Posting success from a pre-wait read and
// releasing the lane is the race this structure exists to close.
// ORDER-TRUST CLASS (governed REVISE). Authorization history must be read from
// the PAGINATED `/statuses` collection via the shared helper, never the
// combined `/status` page with `| first |` or `.at(-1)`. Combined `/status`
// collapses and can omit a freeze failure, so a stale success would win.
test('every authorization status reader uses the shared paginated helper, not combined /status or jq first', () => {
  const workflows = ['merge-queue-gate.yml', 'shared-supabase-migrations.yml']
  for (const name of workflows) {
    const text = readWorkflow(name)
    assert.ok(!/\| first \|/.test(text), `${name} still uses jq first on a status list`)
    assert.ok(!/commits\/\$\{[^}]+\}\/status['"]/.test(text) && !/commits\/\$[A-Z_]+\/status['"]/.test(text),
      `${name} still reads the combined /status page`)
  }
  const migrations = readWorkflow('shared-supabase-migrations.yml')
  assert.ok(!migrations.includes('--authorization-state'), 'production dispatch no longer reads guarded authorization (#2172 C2)')
  assert.ok(!migrations.includes('--authorization-row'), 'the production freeze no longer revokes or restores authorizations (#2172 C2)')
  const contract = readFileSync(new URL('../scripts/merge-queue-contract.mjs', import.meta.url), 'utf8')
  assert.ok(contract.includes('/statuses?per_page=100'), 'the shared reader must use the paginated /statuses collection')
  assert.ok(contract.includes('--paginate') && contract.includes('--slurp'), 'the shared reader must paginate')
})




test('the preview rehearsal publishes the exact rehearsed main SHA, and only on success', () => {
  const text = readWorkflow('shared-supabase-migrations.yml')
  const preview = /^ {2}preview:\n([\s\S]*?)^ {2}[a-z]/m.exec(text)?.[1] ?? ''
  assert.ok(preview, 'the preview job was not found in shared-supabase-migrations.yml')
  assert.match(preview, /^ {6}statuses: write$/m, 'the preview job cannot publish commit statuses')
  assert.ok(preview.includes("context='Post-merge preview rehearsal'"), 'the preview job does not publish the rehearsal status')
  assert.ok(preview.includes('if: success() &&'), 'the rehearsal status is not gated on success() — a failure must never post success')
  // (#5086) The historical-recovery lane posts the SAME exact-SHA release
  // signal. When the claim lane already applied every allowlisted version
  // pre-merge, the hard guard refuses a merged-main apply and directs to
  // historical recovery for fresh evidence at exact main; a lane excluded
  // here deadlocks every later migration group. The posting condition must
  // stay success()-gated and must distinguish the no-write proof in the
  // description the run leaves behind.
  const publish = preview.slice(preview.indexOf('- name: Publish the exact-SHA preview rehearsal status for the merge queue'))
  const condition = /if: success\(\) && inputs\.mode == 'apply' && \(([^)]*)\)/.exec(publish)?.[1] ?? ''
  assert.ok(condition, 'the rehearsal status publishing condition was not found')
  for (const input of ['inputs.merged_preview_source_pr', 'inputs.merged_preview_source_pr_map', 'inputs.historical_preview_source_pr', 'inputs.historical_preview_source_pr_map']) {
    assert.ok(condition.includes(`${input} != ''`), `the rehearsal status publishing condition no longer includes ${input} (#5086): the queue deadlocks when only historical-recovery evidence can exist`)
  }
  assert.match(publish, /IS_MERGED_LANE:/, 'the publishing step must distinguish merged-lane apply from historical no-write proof (#5086)')
  assert.match(publish, /proven on preview by historical recovery run/, 'the historical form must say it proved an already-applied version, not that it applied one (#5086)')
})

test('SQL migration guards fetch the base ref explicitly on merge_group (#3280 governed review)', () => {
  const text = readWorkflow('shared-supabase-migrations.yml')
  const validate = /^ {2}validate:\n([\s\S]*?)^ {2}[a-z]/m.exec(text)?.[1] ?? ''
  assert.ok(validate, 'the validate job was not found in shared-supabase-migrations.yml')
  // Guard B still needs full history; the explicit fetch is belt-and-braces ON
  // TOP of it, not a replacement.
  assert.match(validate, /fetch-depth: 0/, 'the validate job dropped fetch-depth: 0 — Guard B degrades to warning-only')
  const fetchStep = /- name: Fetch the base branch ref explicitly on merge queue runs\n {8}if: github\.event_name == 'merge_group'\n {8}run: git fetch --no-tags origin main/
  assert.match(validate, fetchStep, 'the validate job does not fetch origin/main explicitly on merge_group')
  // The fetch is worthless unless it runs BEFORE every origin/main consumer.
  for (const consumer of ['run: bash scripts/check-sql.sh', 'check-production-verification-sidecars.mjs --base', 'check-applied-migration-edit.mjs --base']) {
    assert.ok(validate.includes(consumer), `the validate job no longer contains expected base consumer "${consumer}"`)
    assert.ok(
      validate.search(fetchStep) < validate.indexOf(consumer),
      `the explicit base fetch must precede "${consumer}" in the validate job`,
    )
  }
})

// CLASS-WIDE answer to the #3280 REVISE verdicts (grok-4.6, then
// muse-spark-1.3-contributor). The finding is not about one job: on ANY
// merge_group run the checkout action is handed the queue group commit SHA, so
// no origin/<branch> remote tracking ref is created, even at fetch-depth: 0
// (the ancestor objects exist; the ref does not). Every guard that resolves a
// base ref BY NAME therefore hard-fails on every queue run.
//
// ROUND 2 CORRECTION. The first version of this test hand-listed two consumers
// and claimed they were the only ones in the repository. They were not:
// check-live-proof-probe.mjs (origin/main hardcoded, no --base to override),
// check-applied-migration-edit.mjs, check-handoff-contract.mjs and
// check-cancelled-work.mjs all resolve a base by name and all run on the queue
// path. A hand-maintained list is the wrong artifact, because it goes stale
// silently and reads as exhaustive when it is not.
//
// So the list is DERIVED. Every base-ref consumer now resolves through
// scripts/lib/resolve-base-ref.mjs, and this test finds them by scanning for
// that import. scripts/check-sql.sh is the one shell consumer and carries the
// same fetch-then-FETCH_HEAD fallback inline; it is named explicitly because a
// shell script cannot import the module. A NEW consumer is picked up the moment
// it imports the resolver, with no edit here.
const SHELL_BASE_REF_CONSUMERS = ['check-sql.sh']

function derivedBaseRefConsumers() {
  const dir = new URL('../scripts/', import.meta.url)
  const names = readdirSync(dir).filter((name) => name.endsWith('.mjs') && !name.endsWith('.test.mjs'))
  const importers = names.filter((name) => readFileSync(new URL(name, dir), 'utf8').includes('lib/resolve-base-ref.mjs'))
  return [...importers, ...SHELL_BASE_REF_CONSUMERS]
}

test('every base-ref consumer resolves through the one shared resolver (#3280 round 2)', () => {
  const consumers = derivedBaseRefConsumers()
  // The four the round-2 review named as missed, plus the two from round 1.
  for (const required of [
    'check-live-proof-probe.mjs',
    'check-applied-migration-edit.mjs',
    'check-handoff-contract.mjs',
    'check-cancelled-work.mjs',
    'check-production-verification-sidecars.mjs',
    // Found by my own round-2 sweep, not by the review: its 'origin/main' feeds
    // local git merge-base/show and it runs on the queue path.
    'check-sql.sh',
  ]) {
    assert.ok(consumers.includes(required), `${required} no longer resolves its base ref through the shared resolver`)
  }
})

test('the shared resolver fetches the branch and still fails closed (#3280 round 2)', () => {
  const text = readFileSync(new URL('../scripts/lib/resolve-base-ref.mjs', import.meta.url), 'utf8')
  assert.ok(text.includes("'fetch', '--no-tags', 'origin', branch"), 'the resolver no longer fetches the branch it was given')
  assert.ok(text.includes('could not resolve base ref'), 'the resolver no longer throws when nothing resolves')
  assert.ok(!/return\s+null/.test(text), 'the resolver must never return a null base instead of throwing')
})

test('every merge_group workflow that resolves an origin/<base> ref also fetches it explicitly (#3280 class fix)', () => {
  // The workflow-level fetch stays as belt-and-braces ON TOP of the resolver, so
  // a queue run does not depend on the fallback firing.
  const consumers = derivedBaseRefConsumers()
  const names = readdirSync(new URL('../.github/workflows/', import.meta.url)).filter((name) => name.endsWith('.yml'))
  let examined = 0
  for (const name of names) {
    const text = readWorkflow(name)
    if (!/^ {2}merge_group:/m.test(text)) continue
    // Matched as INVOCATIONS, not mentions: a comment naming a guard is not a
    // run of it, and running a guard's *.test.mjs is not running the guard.
    const invoked = consumers.filter((consumer) => new RegExp(`(?:node|bash|sh) scripts/${consumer.replace('.', '\.')}(?![a-z.])`).test(text))
    if (invoked.length === 0) continue
    examined += 1
    assert.match(
      text,
      /git fetch (--no-tags )?origin/,
      `${name} triggers on merge_group and invokes base-ref consumer(s) ${invoked.join(', ')}, but never fetches the base explicitly`,
    )
  }
  assert.ok(examined > 0, 'no merge_group workflow with a base-ref consumer was examined - the sweep is not running')
})

test('the EOL guard in check-sql.sh fetches its base and still fails closed (#3280)', () => {
  const sql = readFileSync(new URL('../scripts/check-sql.sh', import.meta.url), 'utf8')
  assert.ok(sql.includes('fetch --quiet --no-tags origin "$eol_base_ref"'), 'the EOL guard no longer fetches the base branch explicitly')
  assert.ok(sql.includes('EOL guard cannot resolve base'), 'the EOL guard no longer fails closed when the base cannot be resolved')
})

// 2026-09-28: the Queue interlock job's own permission block omitted
// `issues: read`, so openClaims() saw only pull requests (53 rows, 0 issues)
// and refused every merge group (merge-queue-gate run on pr-3567). Job-level
// permissions REPLACE the workflow-level block, so the job must name it itself.
// #3536: an explicit replay must inspect the selected PR, never inherited main evidence.




// #4729: the merge-lane hold must outlast the slowest required merge-group check
// (supabase/tests, ~7 minutes) and stay inside its job timeout.
test('preview ordering uses the candidate migration paths and retains the latest first-parent migration target', () => {
  const text = readWorkflow('merge-queue-gate.yml')
  assert.ok(text.includes('--preview-rehearsal-target --base-sha "$BASE_SHA" --group-sha "$GITHUB_SHA"'))
  assert.ok(text.includes('--require-preview-rehearsal --sha "$target"'))
  assert.ok(text.includes('--require-preview-rehearsal --sha "$target" --base-sha "$BASE_SHA"'), 'the hold must name the group base so descendant rehearsals are bounded by it (#4782)')
  assert.ok(!text.includes('--require-preview-rehearsal --sha "$BASE_SHA"'))
})

// popcre/ai-devops#2367: the advisory gate reads the preceding rehearsal once.
// Its 25-minute wait held nothing (the gate is not required) and turned 7 of
// 55 merge groups red on 2026-11-30..12-02 for changes that merged anyway.
test('the preview note reads once, never waits, and stays red only for a failed rehearsal', () => {
  const text = readWorkflow('merge-queue-gate.yml')
  assert.ok(text.includes('PREVIEW_HOLD_MAX_SECONDS=1 node scripts/merge-queue-contract.mjs --require-preview-rehearsal'), 'the preview note must end after one read')
  assert.ok(text.includes("grep -q 'did not complete a successful post-merge preview rehearsal within'"), 'only the not-yet-rehearsed outcome may be downgraded to a notice')
  assert.ok(text.includes('exit "$rc"'), 'a failed rehearsal or a broken read must keep its exit code')
  assert.ok(text.includes('::notice title=Preceding migration not rehearsed yet::'))
  assert.ok(!text.includes('name: Require the latest preceding migration merge'), 'the step no longer requires anything')
})

test('one read of an unrehearsed preceding migration ends at once with the wording the gate downgrades', async () => {
  const { awaitPreviewRehearsal } = await import('./merge-queue-contract.mjs')
  let reads = 0, slept = 0
  await assert.rejects(awaitPreviewRehearsal({
    sha: 'a'.repeat(40), budgetMs: 1000, intervalMs: 15000,
    readStatuses: async () => { reads += 1; return [] }, sleep: async () => { slept += 1 }, log: () => {},
  }), /did not complete a successful post-merge preview rehearsal within/)
  assert.equal(reads, 1)
  assert.equal(slept, 0)
})

test('a failed rehearsal status throws immediately without downgrade and stays red', async () => {
  const { awaitPreviewRehearsal } = await import('./merge-queue-contract.mjs')
  let reads = 0
  const descendantSha = 'c'.repeat(40)
  await assert.rejects(awaitPreviewRehearsal({
    sha: 'b'.repeat(40),
    descendants: [descendantSha],
    budgetMs: 1000,
    intervalMs: 15000,
    readStatuses: async (targetSha) => {
      reads += 1
      if (targetSha === descendantSha) {
        return [{ context: 'Post-merge preview rehearsal', state: 'success', created_at: '2026-12-02T12:00:00Z', id: 2 }]
      }
      return [{ context: 'Post-merge preview rehearsal', state: 'failure', created_at: '2026-12-02T12:00:00Z', id: 1 }]
    },
    sleep: async () => {}, log: () => {},
  }), /is failure; recover preview through the governed procedures/)
  assert.ok(reads > 0)
})

// #4731: queue admission must use the dedicated admission app token, never
// github.token alone (GITHUB_TOKEN-created queue entries start no merge_group
// checks) and never a broad authority secret.

// A full pre-acquisition wait must retain the original post-acquisition margin.
// plan_go-live-lane-prevention.md §9 step 1.1 (#5782): the qualification job
// acquires the promotion merge freeze BEFORE it draws the production-risk
// assessment, so main cannot move between qualification and the production
// apply (the 2026-11-05 seven-refusal starvation). The acquire must name the
// same source PR the production job's always() release names, must fail
// loudly (never continue-on-error), and must never invent a work issue: the
// bound admitted issue resolved by the governed-review step is the only source.
test('the qualification job acquires the promotion merge freeze before qualify-route', () => {
  const text = readWorkflow('shared-supabase-migrations.yml')
  const job = jobBlockByName(text, 'Automatic production qualification and dispatch')
  assert.ok(job, 'the qualification job was not found in shared-supabase-migrations.yml')
  const acquire = stepBlock(job, 'Acquire the promotion merge freeze for this source PR')
  assert.ok(acquire, 'the acquire-freeze step was not found in the qualification job')
  const qualify = job.indexOf('production_business_risk_gate.py qualify-route')
  assert.ok(qualify > 0, 'the qualify-route call was not found in the qualification job')
  assert.ok(job.indexOf(acquire) < qualify, 'the freeze must be acquired before qualify-route draws the risk assessment')
  assert.ok(job.indexOf('work_issue=$WORK_ISSUE" >> "$GITHUB_OUTPUT"') < job.indexOf(acquire), 'the freeze may only run after the bound work issue is resolved')
  assert.match(acquire, /GH_TOKEN: \$\{\{ github\.token \}\}/)
  assert.match(acquire, /SOURCE_PR: \$\{\{ steps\.source_guard\.outputs\.source_pr \|\| steps\.train_source_guard\.outputs\.source_pr \}\}/)
  assert.match(acquire, /WORK_ISSUE: \$\{\{ steps\.governed_review\.outputs\.work_issue \}\}/)
  assert.match(acquire, /--acquire-promotion-freeze/)
  // Step 2.1 completion (#2367): the PR keys the freeze; the issue rides in
  // ISSUE_ARGS only when the resolver found one (a merged PR with no closing
  // link and no title issue tag has none, and step 2.1 removed issue links
  // from promotion conditions).
  assert.match(acquire, /--pr "\$SOURCE_PR" "\$\{ISSUE_ARGS\[@\]\}"/)
  const acquireCommand = acquire.split('\n').find((line) => line.includes('--acquire-promotion-freeze'))
  assert.ok(acquireCommand && !acquireCommand.includes('--issue'), 'the acquire command carries no unconditional issue')
  assert.match(acquire, /--ttl-minutes 45\b/)
  assert.ok(!/continue-on-error/.test(acquire), 'the acquire must fail loudly; qualification never continues without the freeze')
  // The release stays the exact counterpart: same source PR, under always().
  const release = text.indexOf('- name: Release the promotion merge freeze for this source PR')
  assert.ok(release > 0)
  assert.match(text.slice(release, text.indexOf('\n      - name:', release + 10)), /if: always\(\) && inputs\.source_pr != ''/)
})

// Issue #6340: a qualification run that failed AFTER acquiring the promotion
// merge freeze and BEFORE dispatching the production lane left the freeze set
// until its 45-minute TTL — refused twice into 2026-11-15 by the next change's
// qualification. The run that acquires the freeze must release it on every
// exit path that did not hand it off to a dispatched production run; the
// dispatch step IS the hand-off, so the cleanup fires exactly when our own
// acquire succeeded and the dispatch did not. The success path keeps the
// dispatched run's own always() release.
test('the qualification job releases its promotion freeze when it exits without dispatching', () => {
  const text = readWorkflow('shared-supabase-migrations.yml')
  const job = jobBlockByName(text, 'Automatic production qualification and dispatch')
  assert.ok(job, 'the qualification job was not found in shared-supabase-migrations.yml')
  const acquire = stepBlock(job, 'Acquire the promotion merge freeze for this source PR')
  const dispatch = stepBlock(job, 'Dispatch the existing serial production lane')
  assert.ok(dispatch, 'the dispatch step was not found in the qualification job')
  assert.match(acquire, /^ {8}id: acquire_freeze$/m, 'the acquire step must carry the id the cleanup names')
  assert.match(dispatch, /^ {8}id: dispatch_production$/m, 'the dispatch step must carry the id the cleanup names')
  const cleanup = stepBlock(job, 'Release the promotion merge freeze when nothing was dispatched')
  assert.ok(cleanup, 'the no-dispatch freeze release is missing from the qualification job')
  assert.match(cleanup, /^ {8}if: always\(\) && steps\.acquire_freeze\.outcome == 'success' && steps\.dispatch_production\.outcome != 'success'$/m)
  assert.match(cleanup, /continue-on-error: true/)
  assert.match(cleanup, /SOURCE_PR: \$\{\{ steps\.source_guard\.outputs\.source_pr \|\| steps\.train_source_guard\.outputs\.source_pr \}\}/)
  assert.match(cleanup, /--release-promotion-freeze --pr "\$SOURCE_PR"/)
  assert.ok(job.indexOf(cleanup) > job.indexOf(dispatch), 'the release must follow the dispatch attempt')
  // Only this run's own acquire is released, keyed by its source PR.
  assert.ok(!cleanup.includes('--owner'), 'the cleanup must release by source PR, never by owner text')
})

// Issue #6340, second exit path: production-apply's always() release never
// runs when that job is SKIPPED — a skipped job runs no steps at all (seen
// 2026-11-15 07:44 UTC, PR #6246: production-apply-review failed and the
// freeze outlived the run). The notify job is the only job that runs after
// every other job on every outcome, so the production run ends its freeze
// there as a run-end backstop.
test('the production run ends its promotion freeze even when the apply job is skipped', () => {
  const text = readWorkflow('shared-supabase-migrations.yml')
  const job = jobBlockByName(text, 'Nudge the production queue')
  assert.ok(job, 'the notify job was not found in shared-supabase-migrations.yml')
  const backstop = stepBlock(job, 'Release the promotion merge freeze when this production run ends')
  assert.ok(backstop, 'the run-end freeze release is missing from the notify job')
  assert.match(backstop, /^ {8}if: always\(\) && inputs\.target == 'production' && inputs\.mode == 'apply' && inputs\.source_pr != ''$/m)
  assert.match(backstop, /continue-on-error: true/)
  assert.match(backstop, /SOURCE_PR: \$\{\{ inputs\.source_pr \}\}/)
  assert.match(backstop, /--release-promotion-freeze --pr "\$SOURCE_PR"/)
  // A preview run that dispatched production must NOT release at its own end:
  // the freeze has to outlive that run until the production apply finishes.
  assert.ok(!backstop.includes('merged_preview_source_pr'), 'the backstop must never key a preview run\'s own source PR')
  // 2026-11-15 20:26 UTC (PR #6368): the release ran against a missing file
  // because this job never checked out the repository, and the TTL alone
  // ended the freeze. The CLI must be on disk first, gated on its only user.
  const checkout = stepBlock(job, 'Check out the coordination CLI for the run-end freeze release')
  assert.ok(checkout, 'the run-end freeze release has no checkout of the coordination CLI')
  assert.match(checkout, /uses: actions\/checkout@v4/)
  assert.match(checkout, /^ {8}if: always\(\) && inputs\.target == 'production' && inputs\.mode == 'apply' && inputs\.source_pr != ''$/m)
  assert.ok(job.indexOf(checkout) < job.indexOf(backstop), 'the checkout must precede the release that needs it')
})

function declaredNeeds(jobBlock) {
  const inlineArray = /^ {4}needs:\s*\[([^\]]*)\]/m.exec(jobBlock)
  if (inlineArray) {
    return new Set(inlineArray[1].split(',').map((item) => item.trim()).filter(Boolean))
  }
  const single = /^ {4}needs:\s*([A-Za-z0-9_-]+)\s*$/m.exec(jobBlock)
  if (single) return new Set([single[1]])
  const multi = /^ {4}needs:\s*\n((?: {6}- [A-Za-z0-9_-]+\s*\n?)+)/m.exec(jobBlock)
  if (multi) {
    return new Set([...multi[1].matchAll(/^ {6}- ([A-Za-z0-9_-]+)/gm)].map((m) => m[1]))
  }
  return new Set()
}

function undeclaredNeedsProblems(workflowText) {
  const problems = []
  for (const [jobId, block] of jobBlocks(workflowText)) {
    const declared = declaredNeeds(block)
    const nonComment = block.replace(/^\s*#.*$/gm, '')
    for (const [, dep] of nonComment.matchAll(/\bneeds\.([A-Za-z0-9_-]+)\./g)) {
      if (!declared.has(dep)) {
        problems.push(`job "${jobId}" reads needs.${dep}.* without declaring "${dep}" in needs:`)
      }
    }
  }
  return problems
}

function evalBackstopGate(ifExpr, { target, mergedPreviewSourcePr = '', mergedPreviewSourcePrMap = '', automaticProductionPromotionResult }) {
  const body = ifExpr.trim().replace(/^\$\{\{\s*|\s*\}\}$/g, '')
  const js = body
    .replace(/\balways\(\)/g, 'true')
    .replace(/\binputs\.target\b/g, 'target')
    .replace(/\binputs\.merged_preview_source_pr\b/g, 'mergedPreviewSourcePr')
    .replace(/\binputs\.merged_preview_source_pr_map\b/g, 'mergedPreviewSourcePrMap')
    .replace(/\benv\.AUTOMATIC_PRODUCTION_PROMOTION_RESULT\b/g, 'automaticProductionPromotionResult')
    .replace(/'[^']*'|[!=]=/g, (token) => token.startsWith("'") ? token : `${token}=`)
  assert.doesNotMatch(js, /\b(?:inputs|env|needs|steps|github)\./, `unrecognized context in gate expression: ${ifExpr}`)
  const evaluate = new Function('target', 'mergedPreviewSourcePr', 'mergedPreviewSourcePrMap', 'automaticProductionPromotionResult', `return (${js})`)
  return Boolean(evaluate(target, mergedPreviewSourcePr, mergedPreviewSourcePrMap, automaticProductionPromotionResult ?? ''))
}

// #6805 follow-up: when a post-merge preview dispatches nothing, the notify job
// releases only the selector's backstop freeze. Its two steps share the
// promotion result from job-level env, and the job itself runs with always().
test('a failed post-merge preview releases only the selector backstop freeze', () => {
  const text = readWorkflow('shared-supabase-migrations.yml')
  const job = jobBlockByName(text, 'Nudge the production queue')
  assert.ok(job, 'the notify job was not found in shared-supabase-migrations.yml')
  assert.match(job, /^ {4}if: always\(\) && github\.event_name == 'workflow_dispatch'$/m, 'notify-production-queue must keep its job-level always() guarantee')
  assert.ok(declaredNeeds(job).has('automatic-production-promotion'), 'notify-production-queue must declare automatic-production-promotion in needs:')
  assert.match(
    job,
    /^ {4}env:\n(?: {6}.*\n)* {6}AUTOMATIC_PRODUCTION_PROMOTION_RESULT: \$\{\{ needs\.automatic-production-promotion\.result \}\}$/m,
    'notify-production-queue must expose needs.automatic-production-promotion.result via job-level env:',
  )
  const release = stepBlock(job, 'Release the selector backstop freeze when this preview run dispatched no production apply')
  assert.ok(release, 'the failed-preview backstop release is missing from the notify job')
  const gate = /^ {8}if: always\(\) && inputs\.target == 'preview' && \(inputs\.merged_preview_source_pr != '' \|\| inputs\.merged_preview_source_pr_map != ''\) && env\.AUTOMATIC_PRODUCTION_PROMOTION_RESULT != '' && env\.AUTOMATIC_PRODUCTION_PROMOTION_RESULT != 'success'$/m
  assert.match(release, gate)
  assert.match(release, /continue-on-error: true/)
  assert.match(release, /--release-promotion-freeze --owner automatic-promotion-backstop$/m)
  assert.ok(!/--pr\b/.test(release), 'keying the release on the PR could end a qualification-owned freeze')
  const checkout = stepBlock(job, 'Check out the coordination CLI for the failed-preview backstop freeze release')
  assert.ok(checkout && job.indexOf(checkout) < job.indexOf(release), 'the release needs its checkout first')
  assert.match(checkout, gate)

  const releaseIf = /^ {8}if: (.+)$/m.exec(release)?.[1]
  const checkoutIf = /^ {8}if: (.+)$/m.exec(checkout)?.[1]
  assert.equal(checkoutIf, releaseIf, 'checkout and release must share the exact same gate')
  // Success/takeover: qualification dispatched production, so the backstop
  // release must NEVER fire (for either single-PR or multi-PR preview maps).
  assert.equal(evalBackstopGate(releaseIf, { target: 'preview', mergedPreviewSourcePr: '6812', automaticProductionPromotionResult: 'success' }), false)
  assert.equal(evalBackstopGate(releaseIf, { target: 'preview', mergedPreviewSourcePrMap: '{"1":6812}', automaticProductionPromotionResult: 'success' }), false)
  // Missing/empty env must fail closed rather than racing qualification.
  assert.equal(evalBackstopGate(releaseIf, { target: 'preview', mergedPreviewSourcePr: '6812', automaticProductionPromotionResult: '' }), false)
  // Non-success outcomes (failed preview skipped promotion, or qualification failed/cancelled) release the backstop freeze.
  for (const outcome of ['failure', 'cancelled', 'skipped']) {
    assert.equal(evalBackstopGate(releaseIf, { target: 'preview', mergedPreviewSourcePr: '6812', automaticProductionPromotionResult: outcome }), true)
    assert.equal(evalBackstopGate(releaseIf, { target: 'preview', mergedPreviewSourcePrMap: '{"1":6812}', automaticProductionPromotionResult: outcome }), true)
  }
  // Non-preview or non-merged-preview runs never trigger the backstop release.
  assert.equal(evalBackstopGate(releaseIf, { target: 'production', mergedPreviewSourcePr: '6812', automaticProductionPromotionResult: 'failure' }), false)
  assert.equal(evalBackstopGate(releaseIf, { target: 'preview', automaticProductionPromotionResult: 'failure' }), false)
})

test('the backstop gate evaluator preserves fixture text containing operators and context names', () => {
  assert.equal(evalBackstopGate("inputs.target == 'failure != skipped == cancelled'", {
    target: 'failure != skipped == cancelled',
  }), true)
  assert.equal(evalBackstopGate('inputs.target == inputs.merged_preview_source_pr_map', {
    target: 'needs.preview.result',
    mergedPreviewSourcePrMap: 'needs.preview.result',
  }), true)
})

test('shared-supabase-migrations.yml declares every referenced needs.* dependency', () => {
  const text = readWorkflow('shared-supabase-migrations.yml')
  assert.deepEqual(undeclaredNeedsProblems(text), [])

  const stepNeedsFixture = text.replace(
    "env.AUTOMATIC_PRODUCTION_PROMOTION_RESULT != 'success'",
    "needs.automatic-production-promotion.result != 'success'",
  )
  assert.notEqual(stepNeedsFixture, text)
  assert.deepEqual(undeclaredNeedsProblems(stepNeedsFixture), [])

  const missingNeedsFixture = text.replace(
    'needs: [validate, preview, automatic-production-promotion, production-dry-run, production-apply-review, production-apply, index-maintenance]',
    'needs: [validate, preview, production-dry-run, production-apply-review, production-apply, index-maintenance]',
  )
  assert.notEqual(missingNeedsFixture, text)
  assert.equal(undeclaredNeedsProblems(missingNeedsFixture).length, 1)
})

// #5937 behavior 2 / review finding #5958 Finding 1. The freeze check in
// merge-queue-gate.yml is advisory — that gate is not a required context (lean
// required checks, 2026-10-30), so a refusal there never stopped a group from
// landing. The refusal must also land on a REQUIRED context: the
// `SQL migration guards` job of shared-supabase-migrations.yml.
test('the required SQL migration guards job refuses queue merges while a promotion freeze is live', () => {
  const text = readWorkflow('shared-supabase-migrations.yml')
  const job = jobBlockByName(text, 'SQL migration guards')
  assert.ok(job, 'no job emits SQL migration guards')
  const step = stepBlock(job, 'Refuse queue merges while a promotion merge freeze is live')
  assert.ok(step, 'the required-context freeze refusal step is missing from SQL migration guards')
  assert.match(step, /^ {8}if: github\.event_name == 'merge_group'$/m)
  assert.ok(step.includes('merge-queue-contract.mjs --resolve-queue-pr'), 'the step does not resolve the queued PR through the contract')
  assert.ok(step.includes('--check-promotion-freeze --pr'), 'the step does not run the freeze check')
  assert.ok(step.includes('wait-out-promotion-freeze.mjs --'), 'a queued PR must wait out a freeze, not be ejected')
  assert.ok(job.includes('pull-requests: read'), 'the job needs pull-requests: read to read the queued PR file list')
  assert.ok(!/continue-on-error/.test(step), 'the freeze refusal must fail loudly')
  // The advisory gate copy stays: the gate still checks the freeze for its own
  // early message, and the required job is what actually blocks the group.
  const gate = readWorkflow('merge-queue-gate.yml')
  assert.ok(gate.includes('--check-promotion-freeze'), 'the merge queue gate dropped its freeze check')
})
