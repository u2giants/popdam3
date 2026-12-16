import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import expected from './2873-contract.json' with { type:'json' };
import { validateCatalog,validateEnvironment,queryCatalog,buildObservation,main,WORKFLOW } from './shared-db-2873-observation.mjs';
import { QUERY_URL,digest } from './shared-db-2870-observation.mjs';
const rows=()=>[{catalog:structuredClone(expected.catalog)}];
const env=()=>({GITHUB_REPOSITORY:'popcre/shared-db',GITHUB_REF:'refs/heads/main',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_WORKFLOW_REF:`popcre/shared-db/${WORKFLOW}@refs/heads/main`,GITHUB_SHA:'a'.repeat(40),APPLICATION_COMMIT_SHA:'b'.repeat(40),GITHUB_RUN_ID:'123',GITHUB_RUN_ATTEMPT:'1',SUPABASE_ACCESS_TOKEN:'fixture-only'});
const fail=/SHARED_DB_2873_OBSERVATION_REFUSED/;
test('each exact role/matrix/refusal field is mandatory',()=>{
 assert.deepEqual(validateCatalog(rows()),rows());
 for(const key of Object.keys(expected.catalog)){
  const r=rows(); r[0].catalog[key]=typeof r[0].catalog[key]==='boolean'?false:r[0].catalog[key]+1;
  assert.throws(()=>validateCatalog(r),fail);
 }
 const r=rows();r[0].catalog.extra=true;assert.throws(()=>validateCatalog(r),fail);
});
test('producer repository, branch, event, workflow, commits and attempt are exact',()=>{
 assert.equal(validateEnvironment(env()).producer_run_id,123);
 for(const [key,value] of Object.entries({GITHUB_REPOSITORY:'other/repo',GITHUB_REF:'refs/heads/feature',GITHUB_EVENT_NAME:'pull_request',GITHUB_WORKFLOW_REF:'popcre/shared-db/.github/workflows/other.yml@refs/heads/main',GITHUB_SHA:'a',APPLICATION_COMMIT_SHA:'b',GITHUB_RUN_ID:'0',GITHUB_RUN_ATTEMPT:'0'}))assert.throws(()=>validateEnvironment({...env(),[key]:value}));
});
test('request is bounded read-only on the one fixed production target',async()=>{
 let calls=0;
 const fetchImpl=async(url,options)=>{calls++;assert.equal(url,QUERY_URL);assert.equal(options.redirect,'error');assert.deepEqual(JSON.parse(options.body),{query:'SELECT fixture',read_only:true});return new Response(JSON.stringify(rows()),{status:200});};
 assert.deepEqual(await queryCatalog('SELECT fixture','fixture-only',{fetchImpl}),rows());assert.equal(calls,1);
 assert.deepEqual(await queryCatalog('SELECT fixture','fixture-only',{fetchImpl:async()=>new Response(JSON.stringify(rows()),{status:201})}),rows());
 await assert.rejects(queryCatalog('SELECT fixture','bad\nkey',{fetchImpl}),fail);assert.equal(calls,1);
 for(const response of [new Response('{}',{status:403}),new Response('[{"catalog":{},"catalog":{}}]',{status:200}),new Response(JSON.stringify([{catalog:{}}]),{status:200})])await assert.rejects(queryCatalog('SELECT fixture','fixture-only',{fetchImpl:async()=>response}),fail);
 await assert.rejects(queryCatalog('SELECT fixture','fixture-only',{fetchImpl:()=>new Promise(()=>{}),timeoutMs:5}),fail);
});
test('envelope binds exact issue, catalog, query/contract hashes and application SHA',async()=>{
 const sqlBytes=await readFile(new URL('./2873-catalog.sql',import.meta.url));const contractBytes=await readFile(new URL('./2873-contract.json',import.meta.url));const args={rows:rows(),env:env(),sqlBytes,contractBytes,observedAt:'2026-10-06T21:00:00.000Z'};
 const o=JSON.parse(buildObservation(args));assert.equal(o.work_issue,2873);assert.equal(o.sql_sha256,digest(sqlBytes));assert.equal(o.contract_sha256,digest(contractBytes));assert.equal(o.application_commit_sha,env().APPLICATION_COMMIT_SHA);assert.deepEqual(o.catalog,rows());
 const bad=structuredClone(expected);bad.work_issue=2870;assert.throws(()=>buildObservation({...args,contractBytes:Buffer.from(JSON.stringify(bad))}),fail);assert.throws(()=>buildObservation({...args,observedAt:'2026-10-06T21:00:00Z'}),fail);
});
test('main writes only fresh authenticated metadata and refuses stale directory and wrong context before network',async()=>{
 const temp=await mkdtemp(join(tmpdir(),'2873-observation-test-'));let calls=0;const options={fetchImpl:async()=>{calls++;return new Response(JSON.stringify(rows()),{status:200});},log:()=>{},error:()=>{}};
 try{
 assert.equal(await main({...env(),RUNNER_TEMP:temp},options),0);const o=JSON.parse(await readFile(join(temp,'shared-db-2873-observation/observation.json'),'utf8'));assert.equal(o.work_issue,2873);
 assert.equal(await main({...env(),RUNNER_TEMP:temp},options),1);const before=calls;
 assert.equal(await main({...env(),RUNNER_TEMP:temp,GITHUB_REF:'refs/heads/feature'},options),1);assert.equal(calls,before);
 }finally{await rm(temp,{recursive:true,force:true,maxRetries:10,retryDelay:100});}
});

test('complete profile fits the original 8192-byte artifact bound and the query reads only catalog metadata',async()=>{
 const sqlBytes=await readFile(new URL('./2873-catalog.sql',import.meta.url));const contractBytes=await readFile(new URL('./2873-contract.json',import.meta.url));
 assert.ok(buildObservation({rows:rows(),env:env(),sqlBytes,contractBytes,observedAt:'2026-10-06T21:00:00.000Z'}).length<=8192);
 const sql=sqlBytes.toString();assert.match(sql,/WITH expected/);assert.doesNotMatch(sql,/^\s*(?:INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|GRANT|REVOKE)\b/im);
 assert.equal(expected.catalog.role_count,8);assert.equal(expected.catalog.matrix_entries,528);
});

// #2873: Supabase's non-superuser postgres receives PostgreSQL 16+'s implicit creator
// membership in every role it creates. Both the migration post-check and the observer
// may exempt exactly that grant; each condition is load-bearing and pinned here.
test('implicit creator membership exemption is exact in migration and observer',async()=>{
 const migration=await readFile(new URL('../../supabase/migrations/20261008025618_dflow_prod_service_identities_forward_2.sql',import.meta.url),'utf8');
 const observer=await readFile(new URL('./2873-catalog.sql',import.meta.url),'utf8');
 const norm=t=>t.toLowerCase().replace(/\s+/g,' ');
 const m=norm(migration),o=norm(observer);
 // The whole exemption clause, verbatim, exactly once in each surface: dropping or
 // weakening any condition changes the clause and fails here.
 const clause="not (m.member='postgres'::regrole and m.admin_option and not m.inherit_option and not m.set_option and exists (select 1 from pg_roles g where g.oid=m.grantor and g.rolsuper)";
 const count=(t)=>t.split(clause).length-1;
 assert.equal(count(m),1,'migration exemption clause');
 assert.equal(count(o.replace(/exists\(/g,'exists (')),1,'observer exemption clause');
 assert.equal((m.match(/'postgres'::regrole/g)||[]).length,1);
 assert.equal((o.match(/'postgres'::regrole/g)||[]).length,1);
 assert.ok(o.includes("when 'v' then 'view'"),'observer must distinguish views from tables');
});

// #2873: every role inherits TRUNCATE on pg_net's net tables from Supabase's PUBLIC grant
// (owner-accepted 2026-09-23). Only that inherited PUBLIC grant on schema net is exempt.
test('global_no_truncate exempts only PUBLIC-inherited TRUNCATE in schema net',async()=>{
 const o=(await readFile(new URL('./2873-catalog.sql',import.meta.url),'utf8')).replace(/\s+/g,' ');
 const clause="AND NOT (n.nspname='net' AND EXISTS(SELECT 1 FROM aclexplode(c.relacl) pa WHERE pa.grantee=0 AND pa.privilege_type='TRUNCATE') AND NOT EXISTS(SELECT 1 FROM aclexplode(c.relacl) da WHERE da.grantee IN(SELECT oid FROM roles)))";
 assert.equal(o.split(clause).length-1,1);
 assert.equal((o.match(/nspname='net'/g)||[]).length,1);
});


test('both exact matrices contain the exact prerequisite and tracking-access relation privileges', async()=>{
 const parse=sql=>{
  const values=sql.replace(/--[^\n]*/g,'').match(/(?:WITH expected\(grantee,kind,name,priv\) AS \(VALUES|insert into t2873_expected values)\n([\s\S]*?)(?=\n\), role_names AS|;)/)?.[1];
  assert.ok(values,'expected grant matrix');
  return [...values.matchAll(/\('([^']+)','([^']+)','([^']+)','([^']+)'\)/g)].map(m=>m.slice(1));
 };
 const matrices=await Promise.all(['2873-catalog.sql','2873-role-contract.sql'].map(async name=>parse(await readFile(new URL(name,import.meta.url),'utf8'))));
 for(const rows of matrices){
  assert.equal(rows.length,expected.catalog.matrix_entries);
  assert.deepEqual(rows.filter(r=>r[2]==='dflow_prod.externalCustomer').sort(),
   ['data_sync','tracking'].map(service=>['designflow_prod_'+service+'_grants','view','dflow_prod.externalCustomer','SELECT']));
  assert.deepEqual(rows.filter(r=>r[2]==='dflow_prod.externalCustomer_id_seq'),[]);
  assert.deepEqual(rows.filter(r=>r[2].startsWith('coldlion.')).sort(),[['designflow_prod_backend_runtime','table','coldlion.merch_group_event_log','INSERT'],['designflow_prod_backend_runtime','table','coldlion.merch_group_event_log','SELECT'],['designflow_prod_data_sync_runtime','table','coldlion.merch_group_event_log','INSERT'],['designflow_prod_data_sync_runtime','table','coldlion.merch_group_event_log','SELECT'],['designflow_prod_tracking_grants','table','coldlion.order_history_line','SELECT'],['designflow_prod_tracking_grants','table','coldlion.prod_history_line','SELECT']]);
  assert.deepEqual(rows.filter(r=>r[2]==='dflow_prod.v_prod_order_sales_order_link'),[['designflow_prod_tracking_grants','view','dflow_prod.v_prod_order_sales_order_link','SELECT']]);assert.deepEqual(rows.filter(r=>r[2].startsWith('dflow_prod.prod_order_sales_order_link')).map(r=>[r[0],r[1],r[2].replace(/\(integer\[\]\)$/,''),r[3]]),[['designflow_prod_tracking_grants','function','dflow_prod.prod_order_sales_order_link','EXECUTE']]);assert.equal(new Set(rows.map(JSON.stringify)).size,rows.length);
  assert.deepEqual(rows.filter(r=>r[2]==='dflow_prod.user_roles').sort(),['DELETE','INSERT','SELECT','UPDATE'].map(priv=>['designflow_prod_backend_grants','table','dflow_prod.user_roles',priv]));
  assert.deepEqual(rows.filter(r=>r[2]==='dflow_prod.item_detail_upc'),[['designflow_prod_item_master_grants','view','dflow_prod.item_detail_upc','SELECT']]);
  assert.deepEqual(rows.filter(r=>r[2]==='dflow_prod.prod_order_milestone_schedule').sort(),['INSERT','SELECT','UPDATE'].map(priv=>['designflow_prod_tracking_grants','table','dflow_prod.prod_order_milestone_schedule',priv]));
  assert.deepEqual(rows.filter(r=>r[2]==='dflow_prod.prod_order_milestone_schedule_id_seq'),[]);
  for(const table of ['prod_order_shipment','prod_order_shipment_item','prod_order_qc_photo']){
   const name='dflow_prod.'+table;
   assert.deepEqual(rows.filter(r=>r[2]===name).sort(),['DELETE','INSERT','SELECT','UPDATE'].map(priv=>['designflow_prod_tracking_grants','table',name,priv]));
   assert.deepEqual(rows.filter(r=>r[2]===name+'_id_seq').sort(),['SELECT','USAGE'].map(priv=>['designflow_prod_tracking_grants','sequence',name+'_id_seq',priv]));
  }
 }
 // The observer pins function signatures; the SQL role contract resolves names.
 const normalized=rows=>rows.map(([role,kind,name,priv])=>JSON.stringify([role,kind,kind==='function'?name.replace(/\(.*$/,''):name,priv])).sort();
 assert.deepEqual(normalized(matrices[0]),normalized(matrices[1]));
 const source=await readFile(new URL('../../supabase/migrations/20261022182809_dflow_prod_application_model_prerequisites.sql',import.meta.url),'utf8');
 assert.match(source,/GRANT SELECT, INSERT, UPDATE, DELETE ON dflow_prod\.user_roles TO designflow_prod_backend_grants;/);
 assert.match(expected.live_assertion,/thirteen underlying dflow_prod\.itemDetail fields/);
 assert.match(expected.live_assertion,/#6912 additionally permits tracking_grants SELECT on the 164 approved columns of dflow_prod\.itemDetail, inherited by tracking_runtime\./);
 const grantMigration=await readFile(new URL('../../supabase/migrations/20261225070000_dflow_prod_tracking_itemdetail_select.sql',import.meta.url),'utf8');
 const persistentTest=await readFile(new URL('../../supabase/tests/dflow_prod_tracking_itemdetail_select_contracts.sql',import.meta.url),'utf8');
 const grantColumns=grantMigration.match(/GRANT SELECT \(([\s\S]*?)\) ON TABLE dflow_prod\."itemDetail"/)?.[1];
 const testColumns=persistentTest.match(/expected_columns text\[\] := array\[([\s\S]*?)\];/)?.[1];
 assert.ok(grantColumns&&testColumns,'#6912 grant and persistent test allowlists');
 const columnNames=text=>[...text.matchAll(/"([^"\n]+)"|'([^'\n]+)'/g)].map(match=>match[1]??match[2]).sort();
 assert.equal(grantColumns.split(',').length,164);
 assert.deepEqual(columnNames(grantColumns),columnNames(testColumns));
 assert.match(persistentTest,/has_column_privilege\('designflow_prod_tracking_runtime'/);
 assert.match(persistentTest,/has_table_privilege\('designflow_prod_tracking_grants'/);
 assert.equal(expected.catalog.memberships_exact,true);assert.equal(expected.catalog.effective_relations_exact,true);assert.equal(expected.catalog.effective_function_extras_exact,true);
});

test('the metadata observer and executable proof use the same event log checks',async()=>{
 const [catalog,roleProof]=await Promise.all(['2873-catalog.sql','2873-role-contract.sql'].map(name=>readFile(new URL(name,import.meta.url),'utf8')));
 const checks=sql=>sql.match(/event_log AS \([\s\S]*?\n\)(?=\nSELECT)/)?.[0];
 assert.ok(checks(catalog));
 assert.equal(checks(catalog),checks(roleProof));
 for(const [field,column] of [['event_log_updates_exact','updates_exact'],['event_log_policies_exact','policies_exact']]){
  assert.equal(expected.catalog[field],true);
  assert.ok(catalog.includes(`'${field}',(SELECT ${column} FROM event_log_checks)`));
 }
});

// #4646: scoped inherited backend exception must not expand history access or other objects.
test('milestone inherited backend allowance is exactly three rights on one table',async()=>{
 const sql=(await readFile(new URL('./2873-catalog.sql',import.meta.url),'utf8')).replace(/\s+/g,' ');
 const clause="(r.rolname='designflow_prod_backend_runtime' AND v.priv IN ('SELECT','INSERT','UPDATE') AND e.grantee='designflow_prod_tracking_grants' AND e.name='dflow_prod.prod_order_milestone_schedule' AND e.name=n.nspname||'.'||c.relname AND e.priv=v.priv)";
 assert.equal(sql.split(clause).length-1,1);
 assert.ok(sql.includes("v.priv='SELECT' AND e.grantee='designflow_prod_tracking_grants' AND e.priv='SELECT'"),'existing history exception stays SELECT only');
 assert.match(expected.live_assertion,/#4646.*No DELETE or direct identity sequence rights/);
});
