-- Work issue popcre/shared-db#8033 (version 20261226020922, supersedes 20261226020012). DATA ONLY, no structure, permission, policy or trigger change.
-- popcre/designflow-frontend#939, decision 18. ColdLion deleted 38 items. Of these:
--   * 33 are tests or placeholders and are deleted here;
--   * 4 (VSZ14NBNE01, 3BC101C, 117T3MV, 17P1GF1) are made inactive, never deleted;
--   * VSZ66NBNX01 waits for an answer and is not touched.
-- Owner approval: Albert Hazan, 2026-12-22, 8:57 PM EST: "18. delete the 33 / so you see VSZ14NBHN01? if so,
-- VSZ14NBNE01 can be inactivated. [...] the other 3 of the 5 can be inactivated." He had the list and the counts.
-- No DesignFlow login may delete an item, hence this route and not an application session (0.0-B). That stays so.
-- Guards, all before the first delete: the 33 are there under their ids and numbers; every row that would go
-- equals the saved copy, by fingerprint; nothing new uses or points at one; no staff edit on a tracker link.
-- A database that never held them is skipped with a NOTICE; one that holds only part refuses.
-- Kept: change history, raw ColdLion copies, archives, picture files, the 8 style tracker rows (only unlinked).
-- Rollback: the previous values of all 865 rows (857 deleted across 15 tables + 8 tracker links) are saved in app.db_data_admin_audit_event (action
-- 'delete_saved_for_reversal') and in Dropbox ai/backups-coldlion-test-items-20261222. The rehearsed undo is undo.sql
-- in popcre/designflow-data-syncing scripts/one-off/remove-test-items-939. The 4 inactive items are undone by that
-- repository's jobs/undo-coldlion-deleted-items.js with run id item-off-20261223020000-939004.

set lock_timeout = '5s';
set statement_timeout = '120s';

do $items$
declare
  v_headers constant integer[] := array[
    15279, 12985, 9922, 9790, 15281, 13699, 13698, 13697, 15959, 13637, 12995,
    12847, 13678, 13677, 13676, 13675, 3138, 3137, 3140, 7903, 12478, 12477,
    12473, 6189, 6831, 12565, 12511, 15282, 7357, 3041, 15963, 3036, 12472];
  v_numbers constant text[] := array[
    '0B2CCBFR01', '0FA2AWBBK01', '33tEST', '3FZ17MVHU01', '8E282CBAD01', 'ABCY03', 'ABCY04', 'ABCY05',
    'CBB2DCBFR01', 'DAM7PNDP01', 'EB4SPNBK01', 'EB92DYTB01', 'EBM7FKBK01', 'EBM7FKBK02', 'EBM7FKBK03', 'EBM7FKBK04',
    'GFU37MVAV02', 'GFU37MVSP03', 'GFU37VMNT02', 'HJZ70VMJJ06', 'JQ1H6DCAD01', 'JTS6C01', 'JW4DDYAD01', 'MDX00NBFC04',
    'PFX25DCBM01', 'SDD2DDYTB01', 'VNA3DCBFR01', 'VNA6CCBAB01', 'VS162SWDS01', 'VS170MVSP03', 'VSZ26SSSS03', 'VSZ2ADCSM02',
    'Y6V07CBDP01'];
  v_items constant uuid[] := array[
    '938988e1-8c8d-4839-80bc-ba655fece7f8', 'eed26076-a29a-487b-b8f0-ae08dfefee48',
    '18e5b906-1329-450a-8768-3e2a6fd07bca', '1b3b6509-bdb7-4f56-83f8-b7ce393078fc',
    '49ce27d8-52e8-4941-a255-8029fdefbe88', 'fea68b8d-ab0d-48c5-93a9-8eb0696bc97c',
    '37030970-e0a2-4c3a-9f15-848d2dd42ab6', '8d20c8cf-e736-4243-874b-a90840a61954',
    'c85995a3-77b4-4f75-88d1-aa297ca59347', '932831fb-c382-49eb-a784-ce2196440d7c',
    '2afcd89a-543b-4ec5-b117-2cf3b8738e76', 'd0c199d6-6baa-4c44-b6b2-fe70c3e5f353',
    '4a9881f3-b0ba-4df6-afb8-b9fe3bb8acd1', '5cf7caab-e720-4b08-966a-8565b6be5734',
    '24f30569-bd96-48df-a596-845d88cbfb6d', 'd5efab83-6a21-46cd-83be-fd7dcc434415',
    'd0ede8f3-f4da-469e-a96d-a817df323789', '02b482d3-30db-4cb8-99ad-6575c1812d6e',
    '58820952-31fc-49ae-a40b-e597c41b1616', 'beb5a572-7997-4d78-85a6-e323fa4e8a75',
    'cb510f01-1e47-4bc9-b469-095013a73ffd', '0b3b83d5-3ee2-4813-9c23-624e60f05c27',
    '96edd87c-7f95-4546-951b-4ec6e83f120f', '354e8571-311e-4fc5-a28a-bf64f439bc53',
    '7250ce7c-aa27-4ab1-bf9b-3a26b3360d6e', '59ed01c5-b53d-4ada-948d-81ddc4bfecc0',
    '8169a389-80d3-4a66-8c37-d0c95f7976c1', '71b2b086-b2ea-4ea0-81da-179921df4cd5',
    '4a96cc4b-e303-4626-af2b-a20eb64d5151', 'f7875d12-9a86-4be0-89d0-b5badf2eabfa',
    'dc4ae584-5cf8-4267-806e-659d3a5ac449', '4443a985-d58b-4770-bd7e-d568b5f45887',
    'abea1bdc-e5bb-42de-b51a-75e11d657652']::uuid[];
  v_steps bigint[];
  v_plm_steps uuid[];
  v_plm_feedbacks uuid[];
  v_rows jsonb;
  v_gone jsonb := '{}';
  v_bad text;
  v_n bigint;
  v_header_total bigint;
  v_item_total bigint;
  r record;
begin
  if to_regclass('dflow_prod."itemHeader"') is null or to_regclass('plm.designflow_item') is null then
    raise notice '#939 test items: tables absent; nothing to do';
    return;
  end if;
  if not exists (select from dflow_prod."itemHeader" t where t.item_id_pk = any (v_headers) or btrim(t.item_num_id) = any (v_numbers))
     and not exists (select from plm.item t where t.id = any (v_items)) then
    raise notice '#939 test items: this database never held them; skipped';
    return;
  end if;
  -- The fingerprint covers timestamps as text.
  perform set_config('TimeZone', 'America/New_York', true);
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception '#939 test items: must run in a read committed transaction';
  end if;

  lock table dflow_prod."itemHeader", dflow_prod."itemAttachment", dflow_prod."licensingStatus",
    dflow_prod."licensingFeedbackReply", dflow_prod.item_character_associations, plm.item, plm.designflow_item,
    plm.licensing_status, plm.licensing_status_assignee, plm.licensing_feedback, plm.licensing_feedback_mention, plm.licensing_attachment, plm.item_custom_value,
    plm.item_merch_group, plm.item_price, plm.style_tracker_item_bridge in share row exclusive mode;
  lock table dflow_prod.comments, dflow_prod."licensingMilestone", dflow_prod.sample, dflow_prod.style_review,
    dflow_prod.style_number_claim, dflow_prod.item_customer_selling, dflow_prod."RFQItem", dflow_prod."ProdOrderDetail",
    dflow_prod.coldlion_inventory_transaction in share mode;

  select count(*) into v_n from unnest(v_headers, v_numbers, v_items) x(header_id, item_number, plm_id)
    join dflow_prod."itemHeader" h on h.item_id_pk = x.header_id and btrim(h.item_num_id) = x.item_number
    join plm.item c on c.id = x.plm_id and btrim(c.item_number) = x.item_number;
  if v_n <> 33 then
    raise exception '#939 test items: % of the 33 items are there under the expected numbers; refusing', v_n;
  end if;

  if not exists (select from dflow_prod."itemHeader" where btrim(item_num_id) = 'VSZ14NBHN01' and item_active_status = 'Y') then
    raise exception '#939 test items: active replacement VSZ14NBHN01 missing; refusing to inactivate VSZ14NBNE01';
  end if;

  -- Hold the parent rows, so no child row can arrive between the comparison and the delete.
  perform 1 from dflow_prod."itemHeader" t where t.item_id_pk = any (v_headers) for update;
  perform 1 from plm.item t where t.id = any (v_items) for update;
  perform 1 from dflow_prod."licensingStatus" t where t.itemheader_id_fk = any (v_headers) for update;
  perform 1 from plm.licensing_status t where t.designflow_source_item_id = any (v_headers) or t.item_id = any (v_items) for update;
  select array_agg(t.id) into v_steps from dflow_prod."licensingStatus" t where t.itemheader_id_fk = any (v_headers);
  select array_agg(t.id) into v_plm_steps from plm.licensing_status t
    where t.designflow_source_item_id = any (v_headers) or t.item_id = any (v_items);
  select array_agg(t.id) into v_plm_feedbacks from plm.licensing_feedback t
    where t.licensing_status_id = any (v_plm_steps);

  with rows(tab, r) as (
    select 'dflow_prod."itemHeader"', to_jsonb(t) from dflow_prod."itemHeader" t where t.item_id_pk in (select unnest(v_headers))
    union all select 'dflow_prod."itemAttachment"', to_jsonb(t) from dflow_prod."itemAttachment" t where t.item_num_id_fk in (select unnest(v_headers))
    union all select 'dflow_prod."licensingStatus"', to_jsonb(t) from dflow_prod."licensingStatus" t where t.id in (select unnest(v_steps))
    union all select 'dflow_prod."licensingFeedbackReply"', to_jsonb(t) from dflow_prod."licensingFeedbackReply" t where t.licensing_status_id_fk in (select unnest(v_steps))
    union all select 'dflow_prod.item_character_associations', to_jsonb(t) from dflow_prod.item_character_associations t where t.item_header_id in (select unnest(v_headers))
    union all select 'plm.item', to_jsonb(t) from plm.item t where t.id in (select unnest(v_items))
    union all select 'plm.designflow_item', to_jsonb(t) from plm.designflow_item t where t.legacy_item_id in (select unnest(v_headers)) or t.canonical_item_id in (select unnest(v_items))
    union all select 'plm.licensing_status', to_jsonb(t) from plm.licensing_status t where t.id in (select unnest(v_plm_steps))
    union all select 'plm.licensing_status_assignee', to_jsonb(t) from plm.licensing_status_assignee t where t.licensing_status_id in (select unnest(v_plm_steps))
    union all select 'plm.licensing_feedback', to_jsonb(t) from plm.licensing_feedback t where t.licensing_status_id in (select unnest(v_plm_steps))
    union all select 'plm.licensing_feedback_mention', to_jsonb(t) from plm.licensing_feedback_mention t where t.licensing_feedback_id in (select unnest(v_plm_feedbacks))
    union all select 'plm.licensing_attachment', to_jsonb(t) from plm.licensing_attachment t where t.licensing_feedback_id in (select unnest(v_plm_feedbacks))
    union all select 'plm.item_custom_value', to_jsonb(t) from plm.item_custom_value t where t.item_id in (select unnest(v_items))
    union all select 'plm.item_merch_group', to_jsonb(t) from plm.item_merch_group t where t.item_id in (select unnest(v_items))
    union all select 'plm.item_price', to_jsonb(t) from plm.item_price t where t.item_id in (select unnest(v_items))
    union all select 'tracker links', jsonb_build_object('style_tracker_row_id', t.style_tracker_row_id, 'plm_item_id', t.plm_item_id)
      from plm.style_tracker_item_bridge t where t.plm_item_id in (select unnest(v_items)))
  select jsonb_object_agg(g.tab, g.list) into v_rows
    from (select rows.tab, jsonb_agg(rows.r order by rows.r::text collate "C") list from rows group by rows.tab) g;
  if md5(v_rows::text) is distinct from 'fb3c8786f5bd34318ca0ad019cd6ad4e' then
    raise exception '#939 test items: the rows differ from the saved copy; refusing';
  end if;

  -- Real work, in tables without a declared link.
  select string_agg(distinct q.t, ', ') into v_bad from (
    select 'comments' from dflow_prod.comments t where t.item_header_id = any (v_headers)
    union all select 'licensingMilestone' from dflow_prod."licensingMilestone" t where t.itemheader_id_fk = any (v_headers)
    union all select 'sample' from dflow_prod.sample t where t.item_id_fk = any (v_headers)
    union all select 'style_review' from dflow_prod.style_review t where t.item_id = any (v_headers)
    union all select 'style_number_claim' from dflow_prod.style_number_claim t where t.item_id = any (v_headers)
    union all select 'item_customer_selling' from dflow_prod.item_customer_selling t where t.item_id = any (v_headers)
    union all select 'RFQItem' from dflow_prod."RFQItem" t where t."rfqItem_source_item_id" = any (v_headers)
      or upper(btrim(t."rfqItem_style_number")) in (select upper(n) from unnest(v_numbers) n)
      or upper(btrim(t."rfqItem_source_item_num")) in (select upper(n) from unnest(v_numbers) n)
    union all select 'ProdOrderDetail' from dflow_prod."ProdOrderDetail" t
      where upper(btrim(t."itemNo")) in (select upper(n) from unnest(v_numbers) n)
    union all select 'coldlion_inventory_transaction' from dflow_prod.coldlion_inventory_transaction t
      where upper(btrim(t.item_no)) in (select upper(n) from unnest(v_numbers) n)) q(t);
  if v_bad is not null then raise exception '#939 test items: an item is now used in %', v_bad; end if;
  -- Every declared link to a row that would go, less the rows that go with it. Covers tables added later.
  for r in select k.conrelid::regclass::text tab, a.attname col, k.confrelid::regclass::text ref, ra.attname refcol
             from pg_catalog.pg_constraint k
             join pg_catalog.pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
             join pg_catalog.pg_attribute ra on ra.attrelid = k.confrelid and ra.attnum = k.confkey[1]
            where k.contype = 'f' and v_rows ? k.confrelid::regclass::text
              and k.conrelid <> 'plm.style_tracker_item_bridge'::regclass loop
    -- Rows pointing at one that would go, less those that go with it.
    execute format('with gone as (select e ->> %L id from jsonb_array_elements($1 -> %L) e)
        select (select count(*) from %s t where t.%I::text in (select id from gone))
             - (select count(*) from jsonb_array_elements(coalesce($1 -> %L, ''[]'')) c where c ->> %L in (select id from gone))',
      r.refcol, r.ref, r.tab, r.col, r.tab, r.col) into v_n using v_rows;
    if v_n <> 0 then raise exception '#939 test items: % rows in % still point at a row that would go', v_n, r.tab; end if;
  end loop;
  -- Clearing a link stamps the row, which would erase who last edited it. None is edited by staff today.
  if exists (select from plm.style_tracker_item_bridge t where t.plm_item_id = any (v_items) and t.updated_by is not null) then
    raise exception '#939 test items: staff edited a tracker link since the backup; refusing';
  end if;

  select count(*) into v_header_total from dflow_prod."itemHeader";
  select count(*) into v_item_total from plm.item;

  insert into app.db_data_admin_audit_event (operation_id, entity_type, entity_id, action, old_snapshot, reason, succeeded)
  select x.id, 'item', x.id, 'delete_saved_for_reversal', v_rows,
         'designflow-frontend#939: 33 test and placeholder items deleted (owner approval 2026-12-22)', true
    from (select gen_random_uuid() id) x;

  update plm.style_tracker_item_bridge t set plm_item_id = null where t.plm_item_id = any (v_items);
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('tracker links', v_n);
  delete from plm.licensing_feedback_mention t where t.licensing_feedback_id = any (v_plm_feedbacks);
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('plm.licensing_feedback_mention', v_n);
  delete from plm.licensing_attachment t where t.licensing_feedback_id = any (v_plm_feedbacks);
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('plm.licensing_attachment', v_n);
  delete from plm.licensing_feedback t where t.licensing_status_id = any (v_plm_steps);
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('plm.licensing_feedback', v_n);
  delete from plm.licensing_status_assignee t where t.licensing_status_id = any (v_plm_steps);
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('plm.licensing_status_assignee', v_n);
  delete from plm.licensing_status t where t.id = any (v_plm_steps);
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('plm.licensing_status', v_n);
  delete from plm.item_custom_value t where t.item_id = any (v_items);
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('plm.item_custom_value', v_n);
  delete from plm.item_merch_group t where t.item_id = any (v_items);
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('plm.item_merch_group', v_n);
  delete from plm.item_price t where t.item_id = any (v_items);
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('plm.item_price', v_n);
  delete from plm.designflow_item t where t.legacy_item_id = any (v_headers) or t.canonical_item_id = any (v_items);
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('plm.designflow_item', v_n);
  delete from plm.item t where t.id = any (v_items);
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('plm.item', v_n);
  delete from dflow_prod."licensingFeedbackReply" t where t.licensing_status_id_fk = any (v_steps);
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('dflow_prod."licensingFeedbackReply"', v_n);
  delete from dflow_prod."licensingStatus" t where t.id = any (v_steps);
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('dflow_prod."licensingStatus"', v_n);
  delete from dflow_prod."itemAttachment" t where t.item_num_id_fk = any (v_headers);
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('dflow_prod."itemAttachment"', v_n);
  delete from dflow_prod.item_character_associations t where t.item_header_id = any (v_headers);
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('dflow_prod.item_character_associations', v_n);
  delete from dflow_prod."itemHeader" t where t.item_id_pk = any (v_headers);
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('dflow_prod."itemHeader"', v_n);

  for r in select b.key, jsonb_array_length(b.value) want from jsonb_each(v_rows) b loop
    if (v_gone ->> r.key)::integer is distinct from r.want then
      raise exception '#939 test items: % rows of % changed, expected %', v_gone ->> r.key, r.key, r.want;
    end if;
  end loop;
  if (select count(*) from dflow_prod."itemHeader") <> v_header_total - 33 or (select count(*) from plm.item) <> v_item_total - 33 then
    raise exception '#939 test items: the item totals did not fall by exactly 33';
  end if;

  -- The 4 inactive items, written and journaled the way the DesignFlow deleted-items step does it.
  with off as (
    update dflow_prod."itemHeader" t set item_active_status = 'N'
      from (values (16314, 'VSZ14NBNE01'), (10046, '3BC101C'), (10048, '117T3MV'), (10056, '17P1GF1')) x(id, num)
     where t.item_id_pk = x.id and t.item_num_id = x.num and t.item_active_status = 'Y'
    returning t.item_id_pk, t.item_num_id)
  insert into dflow_prod."merchGroupRepairJournal"
    (run_id, action, item_id_pk, column_name, previous_desc, previous_active, is_active)
  select 'item-off-20261223020000-939004', 'retire', off.item_id_pk::text, 'item_active_status', off.item_num_id, true, false from off;
  get diagnostics v_n = row_count;
  if v_n <> 4 then raise exception '#939 test items: % items made inactive, expected 4', v_n; end if;

  raise notice '#939 test items: deleted %, 4 items made inactive', v_gone;
end $items$;
