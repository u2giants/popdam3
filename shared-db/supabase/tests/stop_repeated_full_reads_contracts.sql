-- Contracts for 20261226164107 (u2giants/popdam3#804): the provider rollup keeps its
-- numbers and access, and the three indexes exist, are valid and lead with the column
-- their query needs. Ends in ROLLBACK; every value is invented.
begin;

do $t$
declare
  v_exact bigint; v_family bigint; v_scoped bigint; v_idle bigint;
  r record;
  v_seen int := 0;
begin
  v_exact  := core.upsert_ai_provider_rule('zzread/model', 'zzhost', '*', 'allow', 'zztest');
  v_family := core.upsert_ai_provider_rule('zzread/model', 'zzfam/*', '*', 'allow', 'zztest');
  v_scoped := core.upsert_ai_provider_rule('zzread/model', 'zzhost', 'vision_tagging', 'allow', 'zztest');
  v_idle   := core.upsert_ai_provider_rule('zzread/model', 'zzidle', '*', 'allow', 'zztest');

  perform core.report_ai_provider_observation('zzread/model', 'zzhost', 'vision_tagging', 'zztest', 'ok');
  perform core.report_ai_provider_observation('zzread/model', 'zzhost', 'zzother', 'zztest', 'schema_invalid');
  perform core.report_ai_provider_observation('zzread/model', 'zzfam/us', 'zzother', 'zztest', 'schema_invalid');
  perform core.report_ai_provider_observation('zzread/model', 'zzfam/eu', 'vision_tagging', 'zztest', 'ok');
  perform core.report_ai_provider_observation('zzread/model', 'zzfam/eu', 'vision_tagging', 'zztest', 'ok');
  -- older than a week: never counted
  perform core.report_ai_provider_observation('zzread/model', 'zzhost', 'zzold', 'zztest', 'ok');
  update core.ai_provider_observation set observed_at = now() - interval '8 days'
   where model_id = 'zzread/model' and task_scope = 'zzold';

  for r in
    select e.id, e.calls_7d, e.failures_7d, e.failure_rate_7d, x.calls, x.failures, x.rate
    from core.ai_provider_registry_effective e
    join (values (v_exact, 2, 1, 0.500), (v_family, 3, 1, 0.333), (v_scoped, 1, 0, 0.000), (v_idle, 0, 0, null))
      x(id, calls, failures, rate) on x.id = e.id
  loop
    v_seen := v_seen + 1;
    if r.calls_7d <> r.calls or r.failures_7d <> r.failures or r.failure_rate_7d is distinct from r.rate then
      raise exception 'FAIL: rule % counted %/%/%, expected %/%/%',
        r.id, r.calls_7d, r.failures_7d, r.failure_rate_7d, r.calls, r.failures, r.rate;
    end if;
  end loop;
  if v_seen <> 4 then
    raise exception 'FAIL: the rollup returned % of 4 rules', v_seen;
  end if;

  if (select count(*) from core.ai_provider_registry_effective) <> (select count(*) from core.ai_provider_registry) then
    raise exception 'FAIL: the rollup dropped or repeated a rule';
  end if;
  if not coalesce((select 'security_invoker=true' = any (c.reloptions) from pg_class c
                   where c.oid = 'core.ai_provider_registry_effective'::regclass), false) then
    raise exception 'FAIL: the rollup lost security_invoker';
  end if;
  if has_table_privilege('anon', 'core.ai_provider_registry_effective', 'select')
     or not has_table_privilege('service_role', 'core.ai_provider_registry_effective', 'select') then
    raise exception 'FAIL: the rollup grants changed';
  end if;
end $t$;

do $t$
declare r record;
begin
  for r in
    select * from (values
      ('core.ai_provider_observation_recent_idx', 'core.ai_provider_observation', 'observed_at'),
      ('public.idx_sgf_live_preview_created', 'public.style_guide_files', 'created_at'),
      ('plm.item_not_current_candidates_idx', 'plm.item', 'id')) x(idx, tbl, col)
  loop
    if not exists (
      select 1 from pg_index i
      join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
      where i.indexrelid = to_regclass(r.idx) and i.indrelid = to_regclass(r.tbl)
        and i.indisvalid and i.indisready and a.attname = r.col
    ) then
      raise exception 'FAIL: % is missing, invalid or not led by %', r.idx, r.col;
    end if;
  end loop;
end $t$;

rollback;
