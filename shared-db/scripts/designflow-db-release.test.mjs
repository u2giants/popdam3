import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { canonicalJson, sha256 } from './db-flow/evidence-bundle.mjs';
import { proposeTrain, trainRecordRef } from './db-flow/migration-train.mjs';
import { manifestDigest } from './lib/designflow-db-release.mjs';
import { isMutatingCall } from './lib/github-transport.mjs';
import { sourceFacts, nonclosingSourceBinding, batchSourceIdentity, assessRelease, runObserver, releasePolicy, dispatchTitle, verifyApplyReceipt, verifyAppliedFiles, workflowRuns, workflowRunsInRange, RUN_SEARCH_CAP, artifactContainsSource, assertObserverSource, publishAppStatus, prepareReleaseReady, productionRunMatches, verifyBatchProductionFiles, batchRunCandidate, validatedTrainRefFromLog, currentLiveRecoveryCommandFrom, command as ghCommand, api as ghApi, assertOperatorApiReserve } from './designflow-db-release.mjs';

const head = 'a'.repeat(40), repository = 'popcre/designflow-tracking';
const path = 'supabase/migrations/20261022194647_synthetic.sql', content = '-- synthetic only\n';
const requirement = { work_issue: 4646, source_pr: 4653, migrations: [{ version: '20261022194647', path,
  sha256: createHash('sha256').update(content).digest('hex') }] };
function fixture() {
  const manifest = { schema_version: 1, repository, production_project_ref: 'qsllyeztdwjgirsysgai', requirements: [structuredClone(requirement)],
    contracts: [{ schema: 'dflow_prod', relation: 'synthetic', columns: ['id'], privileges: [{ role: 'designflow_prod_backend_runtime', privileges: ['SELECT'] }] }] };
  const policy = { schema_version: 1, production_project_ref: manifest.production_project_ref, branch: 'develop',
    repositories: [{ repository, roles: ['designflow_prod_backend_runtime'], schemas: ['dflow_prod'], required_sources: [{ work_issue: 4646, source_pr: 4653 }],
      contract_manifest_sha256: manifestDigest({ ...manifest, requirements: [] }) }] };
  const effects = [];
  const io = { applicationHead: async () => head,
    sourceFacts: async () => ({ repository: 'popcre/shared-db', base_branch: 'main', merged: true, source_pr: 4653, work_issue: 4646,
      head_sha40: 'b'.repeat(40), merge_sha40: 'c'.repeat(40), merge_in_main: true, files: [{ path, content }] }),
    productionEvidence: async () => ({ source_pr: 4653, run_id: 123, artifact_digest: 'sha256:' + 'd'.repeat(64) }),
    workIssue: async () => ({ state: 'open', state_reason: null }),
    promote: async () => { effects.push('promote'); return { state: 'dispatched' }; },
    catalog: async () => { effects.push('catalog'); return { checked_contracts: 1, failures: [] }; },
    manifest: async () => manifest, status: async (...args) => effects.push(args) };
  return { manifest, policy, io, effects };
}
const assess = f => assessRelease({ repository, head, manifest: f.manifest, policy: f.policy }, f.io);

test('exact applied source plus current catalog contracts yields readiness, no dispatch', async () => {
  const f = fixture(), result = await assess(f);
  assert.equal(result.status, 'ready'); assert.equal(result.head_sha, head);
  assert.equal(result.manifest_sha256, manifestDigest(f.manifest));
  assert.deepEqual(f.effects, ['catalog']);
});
test('missing production proof dispatches only native promotion and never reports ready', async () => {
  const f = fixture(); f.io.productionEvidence = async () => null;
  const result = await assess(f); assert.equal(result.status, 'waiting');
  assert.deepEqual(f.effects, ['promote']);
});
test('unmerged or altered canonical migration never dispatches or checks catalog', async () => {
  for (const change of [s => s.merged = false, s => s.files[0].content += 'altered']) {
    const f = fixture(), original = f.io.sourceFacts;
    f.io.sourceFacts = async () => { const s = await original(); change(s); return s; };
    await assert.rejects(assess(f)); assert.deepEqual(f.effects, []);
  }
});
test('omitted baseline migration and weakened central contracts refuse', async () => {
  for (const change of [m => m.requirements = [], m => m.contracts = [], m => m.contracts[0].columns = ['other']]) {
    const f = fixture(); change(f.manifest); await assert.rejects(assess(f)); assert.deepEqual(f.effects, []);
  }
});
test('contract fingerprint does not permit an unapproved role or schema', () => {
  for (const change of [m => m.contracts[0].privileges[0].role = 'postgres', m => m.contracts[0].schema = 'coldlion']) {
    const f = fixture(); change(f.manifest);
    f.policy.repositories[0].contract_manifest_sha256 = manifestDigest({ ...f.manifest, requirements: [] });
    assert.throws(() => releasePolicy(f.manifest, f.policy));
  }
});
test('app repository, exact commit and production target must match', async () => {
  const f = fixture(); await assert.rejects(assessRelease({ repository, head: 'main', manifest: f.manifest, policy: f.policy }, f.io));
  f.manifest.repository = 'popcre/designflow-backend'; await assert.rejects(assess(f));
  f.manifest.production_project_ref = 'xupnyeifmpsacrqahwwm'; await assert.rejects(assess(f));
  assert.deepEqual(f.effects, []);
});
test('head drift before promotion has no side effect', async () => {
  const f = fixture(); let reads = 0;
  f.io.applicationHead = async () => ++reads === 1 ? head : 'e'.repeat(40);
  f.io.productionEvidence = async () => null;
  await assert.rejects(assess(f), /changed before promotion/); assert.deepEqual(f.effects, []);
});
test('head drift after catalog cannot publish readiness', async () => {
  const f = fixture(); let reads = 0;
  f.io.applicationHead = async () => ++reads === 1 ? head : 'e'.repeat(40);
  await assert.rejects(assess(f), /changed before readiness/); assert.deepEqual(f.effects, ['catalog']);
});
test('catalog failure cannot produce a successful status', async () => {
  const f = fixture(); f.io.catalog = async () => { throw Error('column absent'); };
  const results = await runObserver(f.policy, f.io);
  assert.equal(results[0].status, 'blocked');
  assert.equal(f.effects.at(-1)[2], 'failure');
  assert.ok(!f.effects.some(x => Array.isArray(x) && x[2] === 'success'));
});
test('source unavailability fails closed while other repositories still receive assessment', async () => {
  const f = fixture(); f.policy.repositories.unshift({ repository: 'popcre/designflow-backend' });
  f.io.applicationHead = async repo => { if (repo.endsWith('backend')) throw Error('unavailable'); return head; };
  const results = await runObserver(f.policy, f.io);
  assert.deepEqual(results.map(x => x.status), ['blocked', 'ready']);
});
test('waiting never creates success and an applied repeat does not dispatch twice', async () => {
  const f = fixture(); f.io.productionEvidence = async () => null;
  assert.equal((await runObserver(f.policy, f.io))[0].status, 'waiting');
  assert.equal(f.effects.at(-1)[2], 'pending');
  const fresh = fixture(); await assess(fresh); await assess(fresh);
  assert.deepEqual(fresh.effects, ['catalog', 'catalog']);
});
test('dispatch correlation is deterministic and admits only bounded preview inputs', () => {
  const m = { target: 'preview', commit_sha: head, merged_preview_source_pr: '4653', preview_allowlist: '20261022194647' };
  assert.equal(dispatchTitle(m, 'apply'), `DB preview apply ${head} PR4653 20261022194647`);
  for (const change of [x => x.target = 'production', x => x.commit_sha = 'main', x => x.preview_allowlist += '\n', x => x.merged_preview_source_pr = '-1']) {
    const x = { ...m }; change(x); assert.throws(() => dispatchTitle(x, 'apply'));
  }
  assert.throws(() => dispatchTitle(m, 'production'));
});

test('main requires an authenticated develop-to-main source tree and cannot initiate promotion', async () => {
  const f = fixture();
  await assert.rejects(assessRelease({ repository, head, manifest: f.manifest, policy: f.policy, branch: 'main' }, f.io), /source tree/);
  assert.deepEqual(f.effects, []);
  f.io.sourceAllowed = async () => true; f.io.productionEvidence = async () => null;
  const result = await assessRelease({ repository, head, manifest: f.manifest, policy: f.policy, branch: 'main' }, f.io);
  assert.equal(result.status, 'waiting'); assert.deepEqual(f.effects, []);
});
test('develop and main readiness are independently checked and published', async () => {
  const f = fixture(); f.policy.release_branches = ['develop', 'main']; f.io.sourceAllowed = async () => true;
  const result = await runObserver(f.policy, f.io);
  assert.deepEqual(result.map(r => [r.branch, r.status]), [['develop', 'ready'], ['main', 'ready']]);
  assert.equal(f.effects.filter(x => Array.isArray(x) && x[2] === 'success').length, 2);
});
test('open release PRs into main get their own verify-only status', async () => {
  const f = fixture(); const pr = 'f'.repeat(40);
  f.io.mainPullHeads = async () => [{ number: 7, head: pr }]; f.io.pullHead = async () => pr;
  const result = await runObserver(f.policy, f.io);
  assert.deepEqual(result.map(r => [r.branch, r.status]), [['develop', 'ready'], ['main-pr', 'ready']]);
  assert.ok(f.effects.some(x => Array.isArray(x) && x[1] === pr && x[2] === 'success'));
  const w = fixture(); w.io.mainPullHeads = async () => [{ number: 7, head: pr }]; w.io.pullHead = async () => pr;
  w.io.productionEvidence = async () => null;
  const waiting = await runObserver(w.policy, w.io);
  assert.equal(waiting[1].status, 'waiting'); assert.equal(w.effects.filter(x => x === 'promote').length, 1);
  const d = fixture(); d.io.mainPullHeads = async () => [{ number: 7, head: pr }]; d.io.pullHead = async () => 'e'.repeat(40);
  const drift = await runObserver(d.policy, d.io);
  assert.equal(drift[1].status, 'blocked'); assert.ok(!d.effects.some(x => Array.isArray(x) && x[1] === pr && x[2] === 'success'));
});
test('a head whose status cannot be written stays blocked and does not stop the rest', async () => {
  const f = fixture(); const pr = 'f'.repeat(40), status = f.io.status;
  f.io.mainPullHeads = async () => [{ number: 7, head: pr }]; f.io.pullHead = async () => pr;
  f.io.status = async (repo, sha, ...rest) => {
    if (sha === head) throw Error('This SHA and context has reached the maximum number of statuses.');
    return status(repo, sha, ...rest);
  };
  const result = await runObserver(f.policy, f.io);
  assert.deepEqual(result.map(r => [r.branch, r.status]), [['develop', 'blocked'], ['main-pr', 'ready']]);
  assert.ok(f.effects.some(x => Array.isArray(x) && x[1] === pr && x[2] === 'success'));
  assert.ok(!f.effects.some(x => Array.isArray(x) && x[1] === head));
});
test('a cherry-picked main tip is verified, not failed', async () => {
  const f = fixture(); f.policy.release_branches = ['develop', 'main']; f.io.sourceAllowed = async () => false;
  const result = await runObserver(f.policy, f.io);
  assert.deepEqual(result.map(r => [r.branch, r.status]), [['develop', 'ready'], ['main', 'ready']]);
  f.io.productionEvidence = async () => null; f.effects.length = 0;
  const waiting = await runObserver(f.policy, f.io);
  assert.equal(waiting[1].status, 'waiting'); assert.equal(f.effects.filter(x => x === 'promote').length, 1);
});

async function receiptFixture() {
  const f = fixture(), facts = await f.io.sourceFacts();
  const version = requirement.migrations[0].version, fingerprint = '9'.repeat(64);
  const ledger = { [version]: fingerprint };
  const receipt = { schema_version: 1, work_issue: 4646, source_pr: 4653,
    source_head_sha: facts.head_sha40, source_merge_sha: facts.merge_sha40,
    production_main_sha: 'f'.repeat(40), production_run_id: 123, production_run_attempt: 1,
    artifact_id: 456, artifact_digest: 'sha256:' + '8'.repeat(64),
    migration_hashes: { [version]: requirement.migrations[0].sha256 }, ledger_fingerprints: ledger,
    catalog_sha256: '7'.repeat(64), captured_at: '2020-01-01T00:00:00.000Z' };
  return { facts, ledger, receipt, version };
}
test('preserved exact-source apply receipt survives artifact retention without waiving ledger drift', async () => {
  const f = await receiptFixture();
  assert.equal(verifyApplyReceipt(requirement, f.facts, f.receipt, f.ledger).run_id, 123);
  assert.throws(() => verifyApplyReceipt(requirement, f.facts, f.receipt, { [f.version]: '6'.repeat(64) }), /fingerprint changed/);
});
test('apply receipt refuses altered source, missing/extra migrations, wrong identities and future proof', async () => {
  const mutations = [
    r => r.source_head_sha = 'e'.repeat(40), r => r.source_merge_sha = 'e'.repeat(40),
    r => r.work_issue++, r => r.source_pr++, r => r.production_run_id = 0,
    r => r.production_run_attempt = 0, r => r.artifact_digest = 'unhashed',
    r => r.migration_hashes[requirement.migrations[0].version] = '1'.repeat(64),
    r => r.ledger_fingerprints = {}, r => r.migration_hashes.extra = '2'.repeat(64),
    r => r.captured_at = '9999-01-01T00:00:00.000Z', r => r.authorized = true,
  ];
  for (const mutate of mutations) {
    const f = await receiptFixture(); mutate(f.receipt);
    assert.throws(() => verifyApplyReceipt(requirement, f.facts, f.receipt, f.ledger));
  }
});

function appliedFiles() {
  const version = requirement.migrations[0].version, baseline = '20200101000000';
  return new Map([
    ['migration-content-manifest.json', JSON.stringify({ [baseline]: '1'.repeat(64), [version]: requirement.migrations[0].sha256 })],
    ['production-catalog-verification.json', JSON.stringify({ enforcing: true, errors: [], allowlist: [version] })],
    ['production-ledger-before.txt', ` ${baseline} | ${baseline} | old\n`],
    ['production-ledger-after.txt', ` ${baseline} | ${baseline} | old\n ${version} | ${version} | new\n`],
  ]);
}
test('real apply file shape includes historical manifest hashes but only exact required ledger additions', () => {
  assert.deepEqual(verifyAppliedFiles(requirement, appliedFiles()), { [requirement.migrations[0].version]: requirement.migrations[0].sha256 });
});
test('apply files refuse changed hashes, unexpected ledger changes and unenforced catalog', () => {
  const mutations = [
    f => f.set('migration-content-manifest.json', '{}'),
    f => f.set('production-ledger-after.txt', f.get('production-ledger-after.txt') + ' 20210101000000 | 20210101000000 | extra\n'),
    f => f.set('production-ledger-after.txt', f.get('production-ledger-after.txt').split('\n').slice(1).join('\n')),
    f => f.set('production-catalog-verification.json', JSON.stringify({ enforcing: false, errors: [], allowlist: [requirement.migrations[0].version] })),
    f => f.set('production-catalog-verification.json', JSON.stringify({ enforcing: true, errors: ['failed'], allowlist: [requirement.migrations[0].version] })),
    f => f.set('production-catalog-verification.json', JSON.stringify({ enforcing: true, errors: [], allowlist: ['20200101000000'] })),
  ];
  for (const mutate of mutations) { const f = appliedFiles(); mutate(f); assert.throws(() => verifyAppliedFiles(requirement, f)); }
});


test('producer discovery reads subsequent pages and refuses truncated history', () => {
  const visited=[];
  const read=url=>{visited.push(url);return {total_count:101,workflow_runs: url.endsWith('page=1') ? Array.from({length:100},(_,i)=>({id:i+1})) : [{id:101}]};};
  assert.equal(workflowRuns(read,'runs?event=workflow_dispatch').at(-1).id,101);
  assert.equal(visited.length,2);
  assert.throws(()=>workflowRuns(()=>({total_count:10000,workflow_runs:Array(100).fill({id:1})}),'runs',2),/incomplete/);
  assert.throws(()=>workflowRuns(()=>({}),'runs'),/unreadable/);
});
test('producer discovery proves completeness against the counted total beyond five pages', () => {
  const read=url=>{const page=Number(url.match(/[?&]page=(\d+)/)[1]);const start=(page-1)*100;
    return {total_count:534,workflow_runs:Array.from({length:Math.min(100,534-start)},(_,i)=>({id:start+i+1}))};};
  const runs=workflowRuns(read,'runs?event=workflow_dispatch');
  assert.equal(runs.length,534);
  assert.equal(runs.at(-1).id,534);
  const full=()=>({total_count:500,workflow_runs:Array.from({length:100},(_,i)=>({id:i+1}))});
  assert.equal(workflowRuns(full,'runs',5).length,500);
  assert.throws(()=>workflowRuns(()=>({total_count:534,workflow_runs:Array.from({length:100},(_,i)=>({id:i+1}))}),'runs',3),/incomplete/);
  assert.throws(()=>workflowRuns(()=>({total_count:500,workflow_runs:Array.from({length:50},(_,i)=>({id:i+1}))}),'runs'),/before the counted total/);
  assert.throws(()=>workflowRuns(()=>({total_count:'500',workflow_runs:[]}),'runs'),/count is unreadable/);
  assert.throws(()=>workflowRuns(()=>({total_count:1,workflow_runs:Array.from({length:2},(_,i)=>({id:i+1}))}),'runs'),/count is unreadable/);
});
test('unrelated production artifacts cannot block or supply a required source', () => {
  const files = new Map([['migration-content-manifest.json',JSON.stringify({'20261022194647':'0'.repeat(64)})], ['production-catalog-verification.json',JSON.stringify({allowlist:['20261022194647']})]]);
  assert.equal(artifactContainsSource(requirement,files),false);
  files.set('migration-content-manifest.json',JSON.stringify({[requirement.migrations[0].version]:requirement.migrations[0].sha256,other:'historical'}));
  assert.equal(artifactContainsSource(requirement,files),true);
  files.set('production-catalog-verification.json',JSON.stringify({allowlist:['20261022194648']}));
  assert.equal(artifactContainsSource(requirement,files),false);
});


test('observer execution is bound to its exact producer commit and designated App, no fallback', () => {
  const env={GITHUB_REPOSITORY:'popcre/shared-db',GITHUB_REF:'refs/heads/main',GITHUB_SHA:head,DFLOW_READINESS_STATUS_TOKEN:'synthetic-fixture-token',DFLOW_READINESS_APP_SLUG:'pop-ai-watchers'};
  assert.doesNotThrow(()=>assertObserverSource(env,head));
  for(const change of [e=>e.GITHUB_SHA='b'.repeat(40),e=>e.GITHUB_REPOSITORY='fork/shared-db',e=>e.GITHUB_REF='refs/heads/unreviewed',e=>delete e.DFLOW_READINESS_STATUS_TOKEN,e=>e.DFLOW_READINESS_APP_SLUG='another-app']){
    const changed={...env};change(changed);assert.throws(()=>assertObserverSource(changed,head));
  }
});
test('readiness statuses require designated App identity and exact bounded application', () => {
  const body={state:'success',context:'database/production-ready'},calls=[];
  const send=(endpoint,value,options)=>{calls.push({endpoint,value,options});return {...value,creator:{login:'pop-ai-watchers[bot]'}};};
  assert.equal(publishAppStatus(repository,head,body,'synthetic-token',send).state,'success');
  assert.equal(calls[0].options.token,'synthetic-token');
  for(const [repo,sha,token] of [['fork/designflow-tracking',head,'fixture'],[repository,'main','fixture'],[repository,head,'']])assert.throws(()=>publishAppStatus(repo,sha,body,token,send));
  assert.equal(calls.length,1);
  assert.throws(()=>publishAppStatus(repository,head,body,'fixture',()=>({...body,creator:{login:'u2giants'}})),/designated App/);
  assert.throws(()=>publishAppStatus(repository,head,body,'fixture',()=>({...body,state:'pending',creator:{login:'pop-ai-watchers[bot]'}})),/designated App/);
});

test('a failed tracking prerequisite does not hold an unrelated backend release', async () => {
  const f=fixture(), other=structuredClone(f.manifest);
  other.repository='popcre/designflow-backend'; other.requirements=[];
  f.policy.repositories.push({repository:other.repository,roles:['designflow_prod_backend_runtime'],schemas:['dflow_prod'],required_sources:[],contract_manifest_sha256:manifestDigest({...other,requirements:[]})});
  f.io.manifest=async repo=>repo===repository?f.manifest:other;
  f.io.sourceFacts=async()=>{throw Error('Tracking source is not merged');};
  const results=await runObserver(f.policy,f.io);
  assert.equal(results.find(r=>r.repository===repository).status,'blocked');
  assert.equal(results.find(r=>r.repository===other.repository).status,'ready');
  assert.equal(f.effects.filter(x=>x==='catalog').length,1);
  assert.ok(!f.effects.includes('promote'));
});

// Compose real admission and native preview preparation over synthetic GitHub IO.
function nativeReleaseFixture() {
  const refs=new Map(), events=[], effects=[];
  const state={closed:false,sql:'create table core.synthetic(id bigint);',linked:4646,race:null};
  const current={issue:4646,pr:4653,head_sha:'b'.repeat(40),bundle_id:'d'.repeat(64),route:'merged_rehearsal',route_context:head,
    manifest:{target:'preview',commit_sha:head,merged_preview_source_pr:'4653',preview_allowlist:requirement.migrations[0].version}};
  const body=['```db-work-scope','status: ready','work_type: structural','route: claim-first','service_class: standard-application','change_type: migration','application_return_to: popcre/designflow-tracking','live_assertion: synthetic full-triple read succeeds','generated_types: not-applicable','priority: 5','depends_on:','writes:','  - table core.synthetic','```'].join('\n');
  const flow={resolveMarker:()=>({live:true,task:'release',calling_task:'release'}),selectCurrent:()=>current,
    actor:()=> 'release',now:()=> '2026-10-22T00:00:00.000Z',events:()=>events,
    readRef:r=>refs.get(r),createRef:(r,d,record)=>{effects.push('ref');if(refs.has(r))return false;refs.set(r,{digest:d,record});return true;},
    listReady:()=>[...refs].filter(([r])=>r.startsWith('refs/db-preview-ready/')).map(([,v])=>v),
    withMutex:fn=>{effects.push('mutex');state.race?.();return fn();}};
  const native={getIssue:()=>({number:4646,state:state.closed?'closed':'open',body,createdAt:'2026-10-22T00:00:00Z'}),
    getPr:()=>({head:{sha:'b'.repeat(40)},merged_at:'2026-10-22T00:00:00Z'}),closingIssuesForPr:()=>[{number:state.linked}],
    getPrFiles:()=>[{filename:requirement.migrations[0].path,status:'added'}],getFileAt:()=>state.sql,
    issueComments:()=>[],updateIssue:()=>{effects.push('ISSUE_UPDATE');throw Error('unexpected issue update');},
    commentIssue:(_issue,body)=>{const json=body.match(/```db-coordination-event\s*([\s\S]*?)```/);if(!json)throw Error('unexpected non-ready comment');events.push(JSON.parse(json[1]));effects.push('event');},
    flowAdapter:()=>flow};
  return {native,flow,state,current,refs,events,effects};
}
test('native release preparation emits exactly one event/ref across repeat and two-app calls without issue mutations',()=>{
 const f=nativeReleaseFixture();const first=prepareReleaseReady(requirement,f.native);
 const before=f.effects.slice();assert.equal(prepareReleaseReady(structuredClone(requirement),f.native).ready_id,first.ready_id);
 assert.deepEqual(f.effects,before);assert.deepEqual(f.effects,['mutex','event','ref']);assert.equal(f.events.length,1);assert.equal(f.refs.size,1);
});
test('under-lock competing application preparation converges on one native ready identity',()=>{
 const f=nativeReleaseFixture();let raced=false;
 f.state.race=()=>{if(raced)return;raced=true;f.state.race=null;prepareReleaseReady(requirement,f.native);};
 const ready=prepareReleaseReady(requirement,f.native);assert.ok(ready.ready_id);assert.equal(f.events.length,1);assert.equal(f.refs.size,1);assert.equal(f.effects.filter(x=>x==='event').length,1);
});
test('real admission refuses closed unfinished and wrong exact source PR without writes',()=>{
 for(const mutate of [f=>f.state.closed=true,f=>f.state.linked=999,f=>f.state.sql='create table core.undeclared(id bigint);']){
  const f=nativeReleaseFixture();mutate(f);assert.throws(()=>prepareReleaseReady(requirement,f.native));assert.deepEqual(f.effects,[]);
 }
});
test('candidate source versions and route must match requirement before native writes',()=>{
 for(const mutate of [f=>f.current.pr++,f=>f.current.manifest.preview_allowlist='20200101000000',f=>f.current.route='ordinary_preview_apply']){
  const f=nativeReleaseFixture();mutate(f);assert.throws(()=>prepareReleaseReady(requirement,f.native));assert.deepEqual(f.effects,[]);
 }
});
test('corrupt stored ready digest or missing/duplicate event fails without mutex or writes',()=>{
 for(const mutate of [f=>[...f.refs.values()][0].digest='0'.repeat(64),f=>[...f.refs.values()][0].record.head_sha='e'.repeat(40),f=>f.events.length=0,f=>f.events.push({...f.events[0]})]){
  const f=nativeReleaseFixture();prepareReleaseReady(requirement,f.native);mutate(f);const before=f.effects.slice();assert.throws(()=>prepareReleaseReady(requirement,f.native));assert.deepEqual(f.effects,before);
 }
});
test('orphan native event without immutable ready refuses rather than appending another',()=>{
 const f=nativeReleaseFixture();prepareReleaseReady(requirement,f.native);f.refs.clear();const count=f.events.length;
 assert.throws(()=>prepareReleaseReady(requirement,f.native),/reconciliation/);assert.equal(f.events.length,count);assert.equal(f.refs.size,0);
});
test('production discovery compares exact unique version sets independent of ordering',()=>{
 const req={...requirement,migrations:[...requirement.migrations,{version:'20261022194648'}]};
 const prefix=`DB production apply ${head} PR4653 `;
 assert.equal(productionRunMatches(prefix+'20261022194648,20261022194647',req),true);
 for(const versions of ['20261022194647','20261022194647,20261022194647','20261022194647,20261022194649','20261022194647,20261022194648,20261022194649'])assert.equal(productionRunMatches(prefix+versions,req),false);
 assert.equal(productionRunMatches(prefix.replace('PR4653','PR4654')+'20261022194647,20261022194648',req),false);
 assert.equal(productionRunMatches(undefined,req),false);
});
test('admission and session authority are rechecked under mutex before any ready writes',()=>{
 for(const mutate of [f=>f.state.closed=true,f=>f.state.sql='create table core.foreign_source(id bigint);',f=>f.flow.resolveMarker=()=>({live:true,task:'other',calling_task:'release'})]){
  const f=nativeReleaseFixture();f.state.race=()=>{f.state.race=null;mutate(f);};
  assert.throws(()=>prepareReleaseReady(requirement,f.native));assert.deepEqual(f.effects,['mutex']);assert.equal(f.events.length,0);assert.equal(f.refs.size,0);
 }
});

test('sealed protection requests use one GitHub status-check schema and preserve exact enforcement',()=>{
 const policy=JSON.parse(readFileSync(new URL('../config/designflow-db-releases.json',import.meta.url),'utf8'));
 assert.equal(policy.repositories.length,6);
 for(const app of policy.repositories){
  const {baseline,baseline_sha256,settings}=app.main_protection;
  assert.equal(baseline_sha256,sha256(canonicalJson(baseline)));
  // GitHub oneOf rejects contexts and checks together, even when contexts is empty.
  assert.equal(Object.hasOwn(settings.required_status_checks,'contexts'),false);
  assert.deepEqual(settings.required_status_checks,{strict:true,checks:[{context:policy.status_context,app_id:5112061}]});
  assert.equal(settings.enforce_admins,true);assert.equal(settings.allow_force_pushes,false);assert.equal(settings.allow_deletions,false);
  assert.equal(settings.required_pull_request_reviews.required_approving_review_count,app.repository.endsWith('frontend')?1:0);
  assert.deepEqual(settings.required_pull_request_reviews.bypass_pull_request_allowances,{users:[],teams:[],apps:[]});
 }
});


function batchFixture() {
 const f=fixture();const second={work_issue:requirement.work_issue,source_pr:4654,migrations:[{version:'20261022194648',path:'supabase/migrations/20261022194648_companion.sql',sha256:sha256('-- companion\n')}]};
 const sources=[{requirement:structuredClone(requirement),facts:{repository:'popcre/shared-db',base_branch:'main',merged:true,source_pr:4653,work_issue:4646,head_sha40:'b'.repeat(40),merge_sha40:'c'.repeat(40),merge_in_main:true,files:[{path,content}]}},
  {requirement:second,facts:{repository:'popcre/shared-db',base_branch:'main',merged:true,source_pr:4654,work_issue:4646,head_sha40:'d'.repeat(40),merge_sha40:'e'.repeat(40),merge_in_main:true,files:[{path:second.migrations[0].path,content:'-- companion\n'}]}}];
 const proposed=proposeTrain({target:'production',target_identity:'qsllyeztdwjgirsysgai',base_main_sha:head,entries:sources.flatMap(s=>s.requirement.migrations.map(m=>({version:m.version,file_sha256:m.sha256,source_pr:s.requirement.source_pr,merge_sha:s.facts.merge_sha40,dependencies:[],risk_class:'material_access_change',role:'synthetic_role',preview_assertion:'synthetic preview',production_assertion:'synthetic production'})))});
 const record={...proposed,state:'dispatched',generation:3};
 const run={id:123,run_attempt:1,head_sha:head,path:'.github/workflows/shared-supabase-migrations.yml',event:'workflow_dispatch',status:'completed',conclusion:'success',repository:{id:1275568548,full_name:'popcre/shared-db'},head_repository:{id:1275568548}};
 const jobs={jobs:['SQL migration guards','Production apply review (immutable evidence + hard guards)','Production apply (automatic evidence gates)'].map(name=>({id:1,name,run_id:123,run_attempt:1,status:'completed',conclusion:'success',steps:name==='SQL migration guards'?[{name:'Refuse a migration-train dispatch that is not the exact recorded train',conclusion:'success'}]:[]}))};
 const files=appliedFiles();files.set('production-apply.txt','Applied synthetic batch');
 const versions=record.entries.map(e=>e.version);files.set('migration-content-manifest.json',JSON.stringify(Object.fromEntries(record.entries.map(e=>[e.version,e.file_sha256]))));
 files.set('production-catalog-verification.json',JSON.stringify({enforcing:true,errors:[],allowlist:versions}));
 files.set('production-ledger-after.txt',files.get('production-ledger-after.txt')+` ${versions[1]} | ${versions[1]} | companion\n`);
 const ledger=Object.fromEntries(versions.map(v=>[v,'f'.repeat(64)]));
 return {f,second,files,proof:{run,jobs,record,train_ref:trainRecordRef(record),train_sha:'9'.repeat(40),sources,ledger}};
}
const batchVerify=b=>verifyBatchProductionFiles(requirement,b.proof.sources[0].facts,b.files,b.proof);

test('authenticated native batch proves each original requirement without relabeling a companion receipt',()=>{
 const b=batchFixture(),proof=batchVerify(b);assert.equal(proof.source_map.length,2);
 assert.equal(proof.source_map[0].source_pr,4653);assert.equal(proof.source_map[1].source_pr,4654);
 assert.equal(verifyBatchProductionFiles(b.second,b.proof.sources[1].facts,b.files,b.proof).train_id,proof.train_id);
 assert.equal(batchRunCandidate(`DB production apply ${head} PR4654 20261022194647,20261022194648`,requirement),true);
});
test('batch proof refuses absent map, forged source, changed hash, wrong producer, partial apply and stale source',()=>{
 const changes=[
 b=>b.proof.sources=[],b=>b.proof.sources.pop(),b=>b.proof.sources[1].requirement.source_pr=4653,
 b=>b.proof.record.entries[1].source_pr=4653,b=>b.proof.record.entries[1].file_sha256='0'.repeat(64),
 b=>b.proof.run.repository.full_name='fork/shared-db',b=>b.proof.run.head_repository.id=1,
 b=>b.proof.run.path='.github/workflows/foreign.yml',b=>b.proof.run.conclusion='failure',
 b=>b.proof.jobs.jobs[0].steps[0].conclusion='skipped',b=>b.proof.jobs.jobs[0].run_attempt=2,
 b=>b.proof.sources[1].facts.merge_sha40='0'.repeat(40),
 b=>b.proof.sources[1].facts.merge_in_main=false,b=>b.proof.sources[1].facts.files[0].content+='changed',
 b=>b.files.set('production-ledger-after.txt',b.files.get('production-ledger-after.txt').split(' 20261022194648')[0]),
 b=>b.files.set('production-catalog-verification.json',JSON.stringify({enforcing:true,errors:[],allowlist:['20261022194647']})),
 b=>b.files.set('production-apply.txt',''),b=>delete b.proof.ledger['20261022194648'],
 b=>b.proof.train_ref=b.proof.train_ref.replace('dispatched','authorized')];
 for(const change of changes){const b=batchFixture();change(b);assert.throws(()=>batchVerify(b));}
});
test('batch receipt requires independently reauthenticated full train proof and current source',()=>{
 const b=batchFixture(),batch=batchVerify(b),facts=b.proof.sources[0].facts;
 const ledger={'20261022194647':'f'.repeat(64)};
 const receipt={schema_version:2,work_issue:4646,source_pr:4653,source_head_sha:facts.head_sha40,source_merge_sha:facts.merge_sha40,production_main_sha:head,production_run_id:123,production_run_attempt:1,artifact_id:9,artifact_digest:'sha256:'+'7'.repeat(64),migration_hashes:{'20261022194647':requirement.migrations[0].sha256},ledger_fingerprints:ledger,catalog_sha256:batch.catalog_sha256,captured_at:new Date().toISOString(),batch};
 assert.equal(verifyApplyReceipt(requirement,facts,receipt,ledger,batch).source_pr,4653);
 assert.throws(()=>verifyApplyReceipt(requirement,facts,receipt,ledger));
 assert.throws(()=>verifyApplyReceipt(b.second,b.proof.sources[1].facts,receipt,ledger,batch));
 assert.throws(()=>verifyApplyReceipt(requirement,{...facts,head_sha40:'0'.repeat(40)},receipt,ledger,batch));
 const changed=structuredClone(batch);changed.source_map[1].source_pr=999;
 assert.throws(()=>verifyApplyReceipt(requirement,facts,receipt,ledger,changed));
});
test('pending companions await the existing qualified train and never dispatch single-source promotion',async()=>{
 const b=batchFixture();b.f.manifest.requirements.push(b.second);
 b.f.policy.repositories[0].required_sources.push({work_issue:b.second.work_issue,source_pr:b.second.source_pr});
 b.f.io.sourceFacts=async r=>structuredClone(b.proof.sources.find(s=>s.requirement.source_pr===r.source_pr).facts);
 b.f.io.productionEvidence=async()=>null;
 const result=await assess(b.f);assert.equal(result.progress.state,'qualified-migration-train-required');
 assert.deepEqual(result.progress.source_prs,[4653,4654]);assert.deepEqual(b.f.effects,[]);
});


test('native train input extraction refuses missing, guessed and ambiguous map provenance',()=>{
 const ref=`refs/db-migration-trains/${'a'.repeat(64)}/000003-dispatched`;
 const line=`2026-10-23T09:00:00.0000000Z   TRAIN_REF: ${ref}\n`;
 assert.equal(validatedTrainRefFromLog(line+line),ref);assert.equal(validatedTrainRefFromLog(line.replace('\n','\r\n')),ref);
 for(const log of ['',`TRAIN_REF: ${ref}`,line.replace('dispatched','authorized'),line+line.replace('a'.repeat(64),'b'.repeat(64))])assert.throws(()=>validatedTrainRefFromLog(log));
});
test('both applied companions yield readiness without another promotion',async()=>{
 const b=batchFixture();b.f.manifest.requirements.push(b.second);
 b.f.policy.repositories[0].required_sources.push({work_issue:b.second.work_issue,source_pr:b.second.source_pr});
 b.f.io.sourceFacts=async r=>structuredClone(b.proof.sources.find(s=>s.requirement.source_pr===r.source_pr).facts);
 b.f.io.productionEvidence=async(r,facts)=>{verifyBatchProductionFiles(r,facts,b.files,b.proof);return {source_pr:r.source_pr,run_id:b.proof.run.id};};
 const result=await assess(b.f);assert.equal(result.status,'ready');assert.equal(result.requirements.length,2);assert.deepEqual(b.f.effects,['catalog']);
});

test('canonical tracking/frontend baselines require the actual successor and reject original-only manifests',()=>{
 const policy=JSON.parse(readFileSync(new URL('../config/designflow-db-releases.json',import.meta.url),'utf8'));
 for(const repository of ['popcre/designflow-tracking','popcre/designflow-frontend']){
  const app=policy.repositories.find(a=>a.repository===repository);
  assert.deepEqual(app.required_sources.filter(r=>r.work_issue===3869),[{work_issue:3869,source_pr:4735}]);
  const manifest={schema_version:1,repository,production_project_ref:policy.production_project_ref,contracts:[],requirements:app.required_sources.map((r,i)=>({...r,migrations:[{version:`2026102500000${i}`,path:`supabase/migrations/2026102500000${i}_fixture.sql`,sha256:'a'.repeat(64)}]}))};
  const isolated={...policy,repositories:[{...app,contract_manifest_sha256:manifestDigest({...manifest,requirements:[]})}]};
  assert.equal(releasePolicy(manifest,isolated).requirements.some(r=>r.source_pr===4735),true);
  const old=structuredClone(manifest);old.requirements=old.requirements.filter(r=>r.work_issue!==3869);
  for(const [i,source_pr]of [4648,4673].entries())old.requirements.push({work_issue:3869,source_pr,migrations:[{version:`2026102500010${i}`,path:`supabase/migrations/2026102500010${i}_old.sql`,sha256:'b'.repeat(64)}]});
  assert.throws(()=>releasePolicy(old,isolated),/Required baseline migration was omitted/);
 }
 assert.deepEqual(policy.repositories.find(a=>a.repository==='popcre/designflow-backend').required_sources,[
  {work_issue:4638,source_pr:4640},
  {work_issue:4634,source_pr:4636},
  {work_issue:7607,source_pr:7608},
 ]);
});

import {parseOriginalUpload,authenticatedMissingArtifact} from './designflow-db-release.mjs';
test('original upload requires exactly one authenticated log identity',()=>{
 const sha='a'.repeat(40),hex='b'.repeat(64),log=`Artifact ID 12\nSHA256 digest of uploaded artifact zip is ${hex}\nArtifact production-migration-apply-${sha}.zip successfully finalized\n`;
 assert.equal(parseOriginalUpload(log,{head_sha:sha},3).artifact_id,12);
 for(const text of ['',log+'Artifact ID 13\n',log+`SHA256 digest of uploaded artifact zip is ${'c'.repeat(64)}\n`,log.replace(sha,'d'.repeat(40))])assert.throws(()=>parseOriginalUpload(text,{head_sha:sha},3));
});
test('artifact absence accepts authenticated exact404 only, never transport/auth failures',()=>{
 const error={stdout:'HTTP/2.0 404 Not Found\r\nContent-Type: application/json\r\n\r\n{"message":"Not Found","status":"404"}'};
 assert.equal(authenticatedMissingArtifact(error),true);
 for(const e of [{}, {...error,transientTransport:true},{...error,rateLimitExhausted:true},{stdout:error.stdout.replace('404 Not Found','403 Forbidden')},{stdout:error.stdout.replace('Not Found\",','Unauthorized\",')},{stdout:'HTTP/2 404\n\nnot json'},{stdout:'HTTP/2 200\n\n'+error.stdout}])assert.throws(()=>authenticatedMissingArtifact(e));
});

import {parseCurrentLiveInputs} from './designflow-db-release.mjs';
function currentLiveInputs(){return {mode:'current-live-reverification',source_pr:'4735',work_issue:'3869',original_attempt:'1',original_artifact_id:'30',main_sha:'a'.repeat(40),apply_main_sha:'b'.repeat(40),ordered_allowlist:'20261024234538',apply_run_id:'10',apply_artifact_digest:'sha256:'+'c'.repeat(64)}}
test('workflow JSON inputs preserve quoted values and reject duplicate/unknown identity keys',()=>{
 const input=currentLiveInputs();assert.equal(parseCurrentLiveInputs(JSON.stringify(input)).original_run_id,10);
 for(const raw of [JSON.stringify({...input,source_pr:'4735","main_sha":"'+'d'.repeat(40)}),JSON.stringify(input).replace('"source_pr":"4735"','"source_pr":"4735","source_pr":"4736"'),JSON.stringify(input).replace('"main_sha":','"m\\u0061in_sha":"'+'d'.repeat(40)+'","main_sha":'),JSON.stringify({...input,unknown:'value'}),JSON.stringify({...input,mode:'legacy-catalog-failure'}),JSON.stringify({...input,work_issue:3869}),JSON.stringify({...input,source_pr:'1e3'}),JSON.stringify(input).slice(0,-1)+',}'])assert.throws(()=>parseCurrentLiveInputs(raw));
});

function sourceBindingFixture(){
 const migration='supabase/migrations/20261025125632_dflow_prod_milestone_schedule.sql';
 const pr={number:4752,merged:true,merged_at:'2026-10-25T15:44:37Z',body:'Work issue #4646',head:{sha:'a'.repeat(40),ref:'codex/issue-4646-milestone'},base:{ref:'main',repo:{full_name:'popcre/shared-db'}},merge_commit_sha:'b'.repeat(40),changed_files:3};
 const contract={schema_version:1,generation:1,work_issue:4646};
 const completion={work_issue:4646,pr:4752,migration_versions:['20261025125632']};
 const state={pr,linked:[],issueState:'open',reserved:true,completion};
 const files=[{filename:'.agent/contract.json',status:'added'},{filename:'.agent/completion.json',status:'added'},{filename:migration,status:'added'}];
 const githubIo={closingIssuesForPr:()=>state.linked,getPr:()=>state.pr,getIssue:n=>({number:n,state:state.issueState}),getPrFiles:()=>files,getFileAt:p=>JSON.stringify(p.endsWith('/completion.json')?state.completion:contract),readRef:()=>state.reserved?'c'.repeat(40):null};
 const io={githubIo,api:p=>{if(p.endsWith('/pulls/4752'))return state.pr;if(p.endsWith('/commits/main'))return{sha:'d'.repeat(40)};if(p.includes('/compare/'))return{status:'ahead',behind_by:0};throw Error(p)},pages:()=>files,content:()=> '-- unchanged migration'};
 return{state,io,required:{work_issue:4646,source_pr:4752,migrations:[]}};
}
test('actual sourceFacts accepts a rigorously verified merged reference-only work issue',()=>{
 const f=sourceBindingFixture();const facts=sourceFacts(f.required,f.io);
 assert.equal(facts.work_issue,4646);assert.equal(facts.source_pr,4752);assert.equal(facts.merge_in_main,true);assert.equal(facts.files.length,1);
});
test('release source requires every production migration and excludes only registered foreign targets', () => {
  const { state, io, required } = sourceBindingFixture();
  state.linked = [{ number: required.work_issue }];
  const production = 'supabase/migrations/20261225171839_designflow_factory_management.sql';
  const sandbox = 'supabase/migrations/20261225171840_sandbox_catchup_factory_management.sql';
  const unregistered = 'supabase/migrations/20990101000000_sandbox_named.sql';
  const files = [production, sandbox, unregistered];
  io.pages = () => files.map(filename => ({ filename, status: 'added' }));
  io.content = () => '-- unchanged migration';

  assert.deepEqual(sourceFacts(required, io).files.map(file => file.path), [production, unregistered]);

  io.content = (_repo, path, ref) => path === sandbox && ref === state.pr.head.sha
    ? '-- changed sandbox migration' : '-- unchanged migration';
  assert.throws(() => sourceFacts(required, io), /changed after source approval/);
});
test('actual sourceFacts preserves real links and refuses conflicting or invalid fallback evidence',()=>{
 const linked=sourceBindingFixture();linked.state.linked=[{number:4646}];assert.equal(sourceFacts(linked.required,linked.io).work_issue,4646);
 for(const mutate of [f=>f.state.linked=[{number:99}],f=>f.state.linked=[{number:4646},{number:99}],f=>f.state.pr.body='Refs #4646',f=>f.state.pr.merged_at=null,f=>f.state.issueState='unknown',f=>f.state.completion.work_issue=99,f=>f.state.completion.migration_versions=[],f=>f.state.reserved=false]){const f=sourceBindingFixture();mutate(f);assert.throws(()=>sourceFacts(f.required,f.io));}
 const changed=sourceBindingFixture();let reads=0;changed.io.content=()=>++reads===1?'original':'modified';assert.throws(()=>sourceFacts(changed.required,changed.io),/changed after source approval/);
});

function nonclosingFixture() {
  const f = sourceBindingFixture();
  const version = '20261025125632';
  const path = `supabase/migrations/${version}_dflow_prod_milestone_schedule.sql`;
  const scope = [
    '```db-work-scope', 'status: ready', 'work_type: structural', 'route: claim-first',
    'priority: 1', 'writes:', '  - table plm.designflow_item', '```',
  ].join('\n');
  const body = '-- #4646: original scoped migration\nselect 1;\n';
  const repository = 'popcre/designflow-data-syncing';
  f.state.pr.body = 'Tracks #4646';
  f.state.pr.head.repo = {full_name: 'popcre/shared-db'};
  f.state.pr.changed_files = 1;
  f.io.pages = () => [{filename: path, status: 'added'}];
  f.io.content = () => body;
  f.io.githubIo.getIssue = number => ({number, state: f.state.issueState, body: scope});
  const binding = {
    work_issue: f.required.work_issue,
    source_pr: f.required.source_pr,
    migration_hashes: {[version]: createHash('sha256').update(body).digest('hex')},
  };
  const policy = {repositories: [{repository, nonclosing_sources: [binding]}]};
  return {...f, repository, binding, policy, version};
}

test('reviewed non-closing source binding verifies immutable C2 bytes without legacy evidence', () => {
  const f = nonclosingFixture();
  const binding = nonclosingSourceBinding(f.policy, f.repository, f.required);
  assert.equal(sourceFacts(f.required, f.io, binding).work_issue, f.required.work_issue);
  f.state.issueState = 'closed';
  assert.equal(sourceFacts(f.required, f.io, binding).work_issue, f.required.work_issue);
  assert.equal(nonclosingSourceBinding(f.policy, 'popcre/designflow-tracking', f.required), null);
  assert.equal(nonclosingSourceBinding(f.policy, f.repository, {...f.required, source_pr: 17}), null);
  assert.throws(() => sourceFacts(f.required, f.io), /Work issue/);
  f.policy.repositories[0].nonclosing_sources.push(f.binding);
  assert.throws(() => nonclosingSourceBinding(f.policy, f.repository, f.required), /Ambiguous/);
});

test('native train source identity accepts exact reviewed sources and preserves other real closing links', () => {
  const {binding} = nonclosingFixture();
  const {source_pr, work_issue} = binding;
  assert.deepEqual(batchSourceIdentity(source_pr, [], [binding]), {work_issue, binding});
  assert.deepEqual(batchSourceIdentity(source_pr, [{number: work_issue}], [binding]), {work_issue, binding});
  assert.deepEqual(batchSourceIdentity(18, [{number: 17}], [binding]), {work_issue: 17, binding: null});
  assert.throws(() => batchSourceIdentity(18, [], [binding]), /ambiguous/);
  assert.throws(() => batchSourceIdentity(source_pr, [{number: 17}], [binding]), /conflicts/);
  assert.throws(() => batchSourceIdentity(source_pr, [], [binding, binding]), /ambiguous/);
  assert.throws(() => batchSourceIdentity(source_pr, null, [binding]), /ambiguous/);
});

test('non-closing source binding refuses wrong workflow scope, unreserved or forged source', () => {
  for (const change of [
    f => {f.state.linked = [{number: 17}];},
    f => {f.state.linked = null;},
    f => {f.state.pr.merged = false;},
    f => {f.state.pr.head.repo.full_name = 'untrusted/shared-db';},
    f => {f.state.pr.changed_files = 2;},
    f => {f.state.reserved = false;},
    f => {f.state.issueState = 'unknown';},
    f => {f.io.githubIo.getIssue = number => ({number, state: 'open', body: ''});},
    f => {const get = f.io.githubIo.getIssue; f.io.githubIo.getIssue = number => {
      const work = get(number);
      return {...work, body: work.body.replace('status: ready', 'status: blocked')};
    };},
    f => {f.binding.migration_hashes[f.version] = '0'.repeat(64);},
    f => {
      const bad = '-- #17: unrelated migration\nselect 1;\n';
      f.io.content = () => bad;
      f.binding.migration_hashes[f.version] = createHash('sha256').update(bad).digest('hex');
    },
    f => {
      const original = f.io.content();
      f.io.content = (_repo, _path, ref) => ref === f.state.pr.head.sha ? original : 'different main bytes';
    },
  ]) {
    const f = nonclosingFixture();
    change(f);
    assert.throws(() => sourceFacts(f.required, f.io, f.binding));
  }
});

test('sourceFacts retains historical identity after reference-only work is genuinely closed',()=>{
 const f=sourceBindingFixture();f.state.issueState='closed';assert.equal(sourceFacts(f.required,f.io).work_issue,4646);
});

test('closed completed work with verified production evidence is ready without admission or reopening', async () => {
  const f = fixture();
  f.io.workIssue = async () => { f.effects.push('workIssue'); return { state: 'closed', state_reason: 'completed' }; };
  const result = await assess(f);
  assert.equal(result.status, 'ready');
  assert.deepEqual(f.effects, ['catalog']);
});

test('closed completed work without production evidence waits for current-live proof and never promotes', async () => {
  const f = fixture();
  f.io.productionEvidence = async () => null;
  f.io.workIssue = async () => ({ state: 'closed', state_reason: 'completed' });
  const result = await assess(f);
  assert.equal(result.status, 'waiting');
  assert.deepEqual(result.progress, { state: 'current-live-reverification-required', source_pr: 4653 });
  assert.deepEqual(f.effects, []);
});

test('closed completed work carries a paste-ready recovery command when one can be recovered', async () => {
  const f = fixture();
  f.io.productionEvidence = async () => null;
  f.io.workIssue = async () => ({ state: 'closed', state_reason: 'completed' });
  f.io.currentLiveRecovery = async () => 'gh workflow run example';
  const result = await assess(f);
  assert.equal(result.status, 'waiting');
  assert.deepEqual(result.progress, { state: 'current-live-reverification-required', source_pr: 4653,
    recovery_command: 'gh workflow run example' });
  assert.deepEqual(f.effects, []);
});

test('observer names the recovery command location only when a command is recovered', async () => {
  const descriptions = [], statuses = async (repo, sha, state, description) => descriptions.push(description);
  const waiting = fixture();
  waiting.io.productionEvidence = async () => null;
  waiting.io.workIssue = async () => ({ state: 'closed', state_reason: 'completed' });
  waiting.io.status = statuses;
  await runObserver(waiting.policy, waiting.io);
  assert.equal(descriptions.at(-1), 'Required database promotion remains pending');
  descriptions.length = 0;
  waiting.io.currentLiveRecovery = async () => 'gh workflow run example';
  await runObserver(waiting.policy, waiting.io);
  assert.equal(descriptions.at(-1), 'Current-live reverification required; exact recovery command in run summary');
});

test('recovery command binds the exact recorded producer inputs and refuses malformed bindings', () => {
  const binding = { producer: { original: { id: 40151562831, run_attempt: 1, head_sha: 'a'.repeat(40) },
    upload: { artifact_id: 12582751899, digest: 'sha256:' + 'b'.repeat(64) } } };
  const command = currentLiveRecoveryCommandFrom(binding, requirement);
  assert.ok(command.startsWith('gh workflow run production-catalog-verification-recovery.yml --repo popcre/shared-db --ref main '));
  for (const token of [' -f mode=current-live-reverification', ' -f source_pr=4653', ' -f work_issue=4646',
    ' -f original_attempt=1', ' -f original_artifact_id=12582751899', ` -f apply_main_sha=${'a'.repeat(40)}`,
    ' -f ordered_allowlist=20261022194647', ' -f apply_run_id=40151562831',
    ` -f apply_artifact_digest=sha256:${'b'.repeat(64)}`,
    ' -f main_sha=$(gh api repos/popcre/shared-db/commits/main --jq .sha)']) assert.ok(command.includes(token), token);
  for (const bad of [undefined, {}, { producer: {} },
    { producer: { original: { id: 40151562831, run_attempt: 1, head_sha: 'not-a-sha' }, upload: binding.producer.upload } },
    { producer: { original: binding.producer.original, upload: { artifact_id: 1, digest: 'b'.repeat(64) } } }])
    assert.throws(() => currentLiveRecoveryCommandFrom(bad, requirement), /Malformed current-live recovery binding/);
  assert.throws(() => currentLiveRecoveryCommandFrom(binding, { ...requirement, migrations: [{ version: 'nope' }] }),
    /Malformed current-live recovery binding/);
});

test('closed unfinished work without production evidence still refuses admission', async () => {
  for (const state_reason of ['not_planned', null, 'reopened']) {
    const f = fixture();
    f.io.productionEvidence = async () => null;
    f.io.workIssue = async () => ({ state: 'closed', state_reason });
    await assert.rejects(assess(f), /issue #4646 is closed and cannot be admitted/);
    assert.deepEqual(f.effects, []);
  }
});

test('open work without production evidence still promotes', async () => {
  const f = fixture();
  f.io.productionEvidence = async () => null;
  const result = await assess(f);
  assert.equal(result.status, 'waiting');
  assert.deepEqual(f.effects, ['promote']);
});

test('trustedPathsMatch treats a certificate missing a newer trusted file as stale, not fatal', async () => {
  const { trustedPathsMatch } = await import('./designflow-db-release.mjs');
  const OLD = '1'.repeat(40), MAIN = '2'.repeat(40);
  const tree = { [MAIN]: { a: 'x', b: 'y' }, [OLD]: { a: 'x' } };
  const read = (_repo, p, ref) => { const v = tree[ref]?.[p]; if (typeof v !== 'string') throw Error('Source content is absent or exceeds the bounded file size'); return v; };
  assert.equal(trustedPathsMatch(OLD, MAIN, read, ['a', 'b']), false);
  assert.equal(trustedPathsMatch(MAIN, MAIN, read, ['a', 'b']), true);
  tree[OLD].b = 'changed';
  assert.equal(trustedPathsMatch(OLD, MAIN, read, ['a', 'b']), false);
  assert.throws(() => trustedPathsMatch(OLD, MAIN, read, ['a', 'missing-on-main']), /absent/);
});

test('stale current-live certificates dispatch one read-only reverification on current main', async () => {
  const { dispatchCurrentLiveReverification } = await import('./designflow-db-release.mjs');
  const inputs = { source_pr: '4735', work_issue: '3869', original_attempt: '1', original_artifact_id: '9',
    apply_main_sha: 'a'.repeat(40), apply_run_id: '7', ordered_allowlist: '20261024234538', apply_artifact_digest: 'sha256:' + 'b'.repeat(64) };
  const main = 'c'.repeat(40);
  const reads = (active = [], done = []) => endpoint => endpoint.endsWith('/commits/main') ? { sha: main }
    : endpoint.includes('status=') ? { workflow_runs: endpoint.includes('status=in_progress') ? active : [] } : { workflow_runs: done };
  const writes = [];
  const r = dispatchCurrentLiveReverification({ command: 'cmd', inputs }, reads(), (e, b) => writes.push([e, b]));
  assert.equal(r.dispatched, true);
  assert.deepEqual(writes[0][1], { ref: 'main', inputs: { mode: 'current-live-reverification', ...inputs, main_sha: main } });
  assert.equal(dispatchCurrentLiveReverification({ command: 'cmd', inputs }, reads([{ id: 1 }]), () => assert.fail()).dispatched, false);
  assert.equal(dispatchCurrentLiveReverification({ command: 'cmd', inputs },
    reads([], [{ status: 'completed', conclusion: 'failure', head_sha: main }]), () => assert.fail()).dispatched, false);
  assert.equal(dispatchCurrentLiveReverification(null, reads(), () => assert.fail()).command, null);
});

test('operator-allowance reserve preflight checks the operator credential even when DFLOW_GITHUB_READ_TOKEN is set', () => {
  const prevReadToken = process.env.DFLOW_GITHUB_READ_TOKEN;
  process.env.DFLOW_GITHUB_READ_TOKEN = 'read-token-full-quota';
  try {
    const tokensSeen = [];
    const spawnFor = remainingByToken => (_file, args, options) => {
      assert.deepEqual(args, ['api', 'rate_limit']);
      const token = options.env?.GH_TOKEN;
      tokensSeen.push(token);
      const remaining = remainingByToken.get(token);
      return JSON.stringify({ resources: { core: { remaining } } });
    };
    const readWith = spawn => (endpoint, body, opts) => ghApi(endpoint, body, { ...opts, spawn });

    const quotas = new Map([
      ['read-token-full-quota', 5000],
      ['operator-gh-token', 999],
      ['operator-sync-token', 500],
      ['operator-healthy-token', 1000],
      [undefined, 999],
    ]);

    assert.throws(
      () => assertOperatorApiReserve({
        env: { GH_TOKEN: 'operator-gh-token', DFLOW_GITHUB_READ_TOKEN: 'read-token-full-quota' },
        read: readWith(spawnFor(quotas)),
      }),
      /GitHub API reserve is unavailable/,
    );
    assert.throws(
      () => assertOperatorApiReserve({
        env: { SYNC_TOKEN: 'operator-sync-token', DFLOW_GITHUB_READ_TOKEN: 'read-token-full-quota' },
        read: readWith(spawnFor(quotas)),
      }),
      /GitHub API reserve is unavailable/,
    );
    assert.throws(
      () => assertOperatorApiReserve({
        env: { DFLOW_GITHUB_READ_TOKEN: 'read-token-full-quota' },
        read: readWith(spawnFor(quotas)),
      }),
      /GitHub API reserve is unavailable/,
    );
    assert.equal(
      assertOperatorApiReserve({
        env: { GH_TOKEN: 'operator-healthy-token', DFLOW_GITHUB_READ_TOKEN: 'read-token-full-quota' },
        read: readWith(spawnFor(quotas)),
      }),
      1000,
    );
    assert.deepEqual(tokensSeen, ['operator-gh-token', 'operator-sync-token', undefined, 'operator-healthy-token']);
  } finally {
    if (prevReadToken === undefined) delete process.env.DFLOW_GITHUB_READ_TOKEN;
    else process.env.DFLOW_GITHUB_READ_TOKEN = prevReadToken;
  }
});

test('read-token, explicit-token, and mutation routing are consistent across command/api and direct reads', () => {
  const calls = [];
  const fakeRun = (args, opts) => {
    calls.push({ args, opts });
    return JSON.stringify({ ok: true });
  };

  // Default read leaves executor undefined so runGitHubCommand applies DFLOW_GITHUB_READ_TOKEN.
  assert.deepEqual(ghApi('repos/popcre/shared-db/commits/main', undefined, { run: fakeRun }), { ok: true });
  assert.equal(calls[0].opts.executor, undefined);
  assert.equal(calls[0].opts.input, undefined);
  assert.equal(isMutatingCall(calls[0].args), false);

  // Explicit token binds an executor with GH_TOKEN so DFLOW_GITHUB_READ_TOKEN is bypassed.
  const spawned = [];
  const fakeSpawn = (file, argv, options) => { spawned.push({ file, argv, token: options.env.GH_TOKEN }); return '{"ok":true}'; };
  ghCommand(['api', 'repos/popcre/shared-db'], { token: 'explicit-token', env: { GH_TOKEN: 'ambient' }, run: fakeRun, spawn: fakeSpawn });
  assert.equal(typeof calls[1].opts.executor, 'function');
  calls[1].opts.executor('gh', calls[1].args, {});
  assert.deepEqual(spawned, [{ file: 'gh', argv: ['api', 'repos/popcre/shared-db'], token: 'explicit-token' }]);

  // Mutating api() calls set POST + input so runGitHubCommand never routes them to the read token.
  ghApi('repos/popcre/shared-db/actions/workflows/x.yml/dispatches', { ref: 'main' }, { run: fakeRun });
  assert.deepEqual(calls[2].args, ['api', 'repos/popcre/shared-db/actions/workflows/x.yml/dispatches', '--method', 'POST', '--input', '-']);
  assert.equal(calls[2].opts.input, '{"ref":"main"}');
  assert.equal(isMutatingCall(calls[2].args), true);

  // Direct runGitHubCommand artifact reads share the non-mutating classification.
  assert.equal(isMutatingCall(['api', 'repos/popcre/shared-db/actions/artifacts/1/zip']), false);
  assert.equal(isMutatingCall(['api', '-i', 'repos/popcre/shared-db/actions/artifacts/1']), false);
});

test('workflowRunsInRange splits a date range GitHub would cap at 1000 runs and still reads every run once', () => {
  // 2500 fake runs, one per minute; any query matching more than the cap only serves its first 1000.
  const start = Date.parse('2026-10-01T00:00:00Z');
  const all = Array.from({ length: 2500 }, (_, i) => ({ id: i + 1, created: start + i * 60000 }));
  const read = (url) => {
    const q = new URLSearchParams(url.split('?')[1]);
    const [f, t] = q.get('created').split('..').map(Date.parse);
    const hits = all.filter(r => r.created >= f && r.created <= t).sort((x, y) => y.created - x.created);
    const per = Number(q.get('per_page')), page = Number(q.get('page'));
    const served = hits.slice(0, RUN_SEARCH_CAP);
    return { total_count: hits.length, workflow_runs: served.slice((page - 1) * per, page * per) };
  };
  const runs = workflowRunsInRange(read, 'runs?event=workflow_dispatch', '2026-10-01T00:00:00Z', '2026-10-03T00:00:00Z');
  assert.equal(runs.length, 2500);
  assert.equal(new Set(runs.map(r => r.id)).size, 2500);
  assert.throws(() => workflowRunsInRange(read, 'runs', 'nope', '2026-10-03T00:00:00Z'), /unreadable/);
});
