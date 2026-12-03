begin;

-- Test index eligibility even when the CI tables are empty.
set local enable_seqscan = off;

do $test$
declare
  tracker_view constant regclass := 'public.style_tracker_rows_with_bridge'::regclass;
  lookup_plan jsonb;
begin
  if not has_table_privilege('authenticated', tracker_view, 'SELECT')
     or not has_table_privilege('service_role', tracker_view, 'SELECT')
     or has_table_privilege('anon', tracker_view, 'SELECT') then
    raise exception 'The Master Data view has unexpected read access';
  end if;

  -- Keep the predicate needed by a partial index even when CI has the
  -- non-partial expression index from 20260802194100.
  if pg_get_viewdef(tracker_view) !~ $pattern$NULLIF\(TRIM\(BOTH FROM ([[:alnum:]_"]+\.)*"rfqItem_style_number"\), ''::text\) IS NOT NULL$pattern$ then
    raise exception 'The Master Data RFQ lookup must filter out blank RFQ style numbers';
  end if;

  execute 'explain (format json, costs off) '
    'select rfq_groups from public.style_tracker_rows_with_bridge'
    into lookup_plan;

  if not exists (
    select 1
    from jsonb_path_query(lookup_plan, '$.**."Index Cond"') as conditions(condition)
    where condition #>> '{}' like '%upper(%"rfqItem_style_number"%) = upper(%rfq_code%'
  ) then
    raise exception 'The Master Data view must use an index for the RFQ style-number lookup: %',
      lookup_plan;
  end if;
end;
$test$;

rollback;
