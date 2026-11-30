-- OpenRouter provider registry contract tests (#7245, #7247, #7250).
-- Runs in one transaction and ends in ROLLBACK. Every value is invented.
begin;

do $t$
declare v_id bigint; r record;
begin
  -- single-tag, endpoint and family-wildcard slugs are all accepted
  perform core.upsert_ai_provider_rule('zztest/model','zzhost','*','allow','zztest');
  perform core.upsert_ai_provider_rule('zztest/model','zzhost/fp8','*','allow','zztest');
  v_id := core.upsert_ai_provider_rule('zztest/model','zzfam/*','vision_tagging','block','zztest',
            p_image_input => false, p_notes => 'n1', p_evidence_url => 'https://example.invalid/1',
            p_request_tips => '{"no_strict_schema":true}'::jsonb);

  -- a status-only update keeps stored facts
  perform core.upsert_ai_provider_rule('zztest/model','zzfam/*','vision_tagging','allow','zztest2');
  select * into r from core.ai_provider_registry where id = v_id;
  if r.status is distinct from 'allow' or r.reporting_app is distinct from 'zztest2' or r.image_input is distinct from false
     or r.notes is distinct from 'n1' or r.evidence_url is distinct from 'https://example.invalid/1'
     or r.request_tips is distinct from '{"no_strict_schema":true}'::jsonb then
    raise exception 'FAIL: status-only upsert lost stored facts: %', row_to_json(r);
  end if;

  -- a bad slug is refused by the named constraint
  begin
    perform core.upsert_ai_provider_rule('zztest/model','Bad Slug','*','allow','zztest');
    raise exception 'FAIL: bad slug accepted';
  exception when check_violation then
    if sqlerrm not like '%ai_provider_registry_slug_shape%' then raise; end if;
  end;

  -- the rollup counts wildcard-family observations
  perform core.report_ai_provider_observation('zztest/model','zzfam/us','vision_tagging','zztest','schema_invalid');
  perform core.report_ai_provider_observation('zztest/model','zzfam/eu','vision_tagging','zztest','ok');
  perform core.report_ai_provider_observation('zztest/model','zzfamx/us','vision_tagging','zztest','ok');
  select * into r from core.ai_provider_registry_effective where id = v_id;
  if r.calls_7d <> 2 or r.failures_7d <> 1 then
    raise exception 'FAIL: wildcard rollup counted % calls / % failures', r.calls_7d, r.failures_7d;
  end if;
end $t$;

rollback;
