-- Contract for the Depth audit rows written by public.log_style_tracker_row_audit
-- (issue #8147, u2giants/popdam3#1858). Rollback-contained; the user is in the CI fixture seed.
begin;

do $test$
declare
  actor uuid := '00000000-7541-4000-8000-000000000001';
  first_depth uuid := gen_random_uuid();
  second_depth uuid := gen_random_uuid();
  tracker_row uuid;
  seen jsonb;
begin
  insert into core.product_depth (id, code, label, status)
  values (first_depth, first_depth::text, 'ZZ Depth audit one', 'active'),
         (second_depth, second_depth::text, 'ZZ Depth audit two', 'active');
  insert into public.style_tracker_rows (source_sheet, tracker_type)
  values ('Depth audit test', 'licensed') returning id into tracker_row;

  perform set_config('request.jwt.claim.sub', actor::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', actor, 'role', 'authenticated')::text, true);

  update public.style_tracker_rows set staged_product_depth_id = first_depth where id = tracker_row;
  update public.style_tracker_rows set staged_product_depth_id = second_depth where id = tracker_row;
  update public.style_tracker_rows set staged_product_depth_id = second_depth where id = tracker_row;
  update public.style_tracker_rows set staged_product_depth_id = null where id = tracker_row;

  select jsonb_agg(jsonb_build_array(old_value, new_value)) into seen
  from public.style_tracker_audit_log
  where style_tracker_row_id = tracker_row and column_letter = 'DEPTH'
    and event_type = 'cell_update' and changed_by = actor and changed_at is not null
    and metadata -> 'copied_to_designflow' = 'false'::jsonb;

  if jsonb_array_length(coalesce(seen, '[]'::jsonb)) <> 3
    or not seen @> '[[null, "ZZ Depth audit one"]]'::jsonb
    or not seen @> '[["ZZ Depth audit one", "ZZ Depth audit two"]]'::jsonb
    or not seen @> '[["ZZ Depth audit two", null]]'::jsonb then
    raise exception 'Depth choice, change and clear must each write one audit row; got %.', seen;
  end if;
end;
$test$;

rollback;
