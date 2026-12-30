-- DATA ONLY, no structure, permission, policy or trigger change. popcre/designflow-data-syncing#118 (question Q199).
-- Two DesignFlow records that carry only a reference number and never had a SKU requested:
--   * 17013: MG03 Plain (2593) becomes the active None (2577) of the same MG02; id and code text, nothing else;
--   * 17006: a test record, deleted with its 2 placeholder picture rows, 1 empty description row and 2 mirror rows,
--     and with its description history, so that no copy of it is kept.
-- Owner approval: Albert Hazan, 2026-12-30, 11:54 AM EST: "Q199: we have SKUs that exist in designflow but not coldlion?
-- they just have reference numbers and haven't had SKUs requested on them yet? if so, then yes. completely delete
-- 'test spruce'"; and 12:05 PM EST: "if it's a garbage test value, don't back it up. i don't want garbage in my
-- system." It covers these two records only.
-- No DesignFlow login may delete an item, hence this route and not an application session (0.0-B). That stays so.
-- Guards, all before the first write: both records and every row that would go match the reviewed state, by checksum;
-- no SKU, comment, licensing step, sample, style review, SKU claim, selling signal or RFQ line uses either one;
-- no declared link points at a row that would go. A database that never held them is skipped with a NOTICE.
-- Rollback: 17013 only. Its old id and code are in dflow_prod."merchGroupRepairJournal", run id 'q199-20261230'; put
-- them back while it still holds None. The deletion of 17006 is final by the owner's decision.

set lock_timeout = '5s';
set statement_timeout = '120s';

do $items$
declare
  v_delete constant integer := 17006;
  v_recode constant integer := 17013;
  v_plain constant integer := 2593;
  v_none constant integer := 2577;
  v_rows jsonb;
  v_gone jsonb := '{}';
  v_bad text;
  v_n bigint;
  v_history bigint;
  v_header_total bigint;
  v_before jsonb;
  v_after jsonb;
  r record;
begin
  if to_regclass('dflow_prod."itemHeader"') is null or to_regclass('plm.designflow_item') is null then
    raise notice '#118 Q199: tables absent; nothing to do';
    return;
  end if;
  if not exists (select from dflow_prod."itemHeader" t where t.item_id_pk in (v_delete, v_recode)) then
    raise notice '#118 Q199: this database never held the two records; skipped';
    return;
  end if;
  -- The fingerprint covers timestamps as text.
  perform set_config('TimeZone', 'America/New_York', true);
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception '#118 Q199: must run in a read committed transaction';
  end if;

  lock table dflow_prod."itemHeader", dflow_prod."itemAttachment", dflow_prod.item_product_description,
    plm.designflow_item, plm."itemHeader" in share row exclusive mode;
  lock table dflow_prod."merchGroup", dflow_prod.comments, dflow_prod."licensingStatus", dflow_prod."licensingMilestone",
    dflow_prod.sample, dflow_prod.style_review, dflow_prod.style_number_claim, dflow_prod.item_customer_selling,
    dflow_prod."RFQItem" in share mode;
  perform 1 from dflow_prod."itemHeader" t where t.item_id_pk in (v_delete, v_recode) for update;

  with rows(tab, r) as (
    select 'dflow_prod."itemHeader"', to_jsonb(t) from dflow_prod."itemHeader" t where t.item_id_pk = v_delete
    union all select 'dflow_prod."itemAttachment"', to_jsonb(t) from dflow_prod."itemAttachment" t where t.item_num_id_fk = v_delete
    union all select 'dflow_prod.item_product_description', to_jsonb(t) from dflow_prod.item_product_description t where t.item_fk = v_delete
    union all select 'plm.designflow_item', to_jsonb(t) from plm.designflow_item t where t.legacy_item_id = v_delete
    union all select 'plm."itemHeader"', to_jsonb(t) from plm."itemHeader" t where t.item_id_pk = v_delete
    union all select 'recoded', to_jsonb(t) from dflow_prod."itemHeader" t where t.item_id_pk = v_recode)
  select jsonb_object_agg(g.tab, g.list) into v_rows
    from (select rows.tab, jsonb_agg(rows.r order by rows.r::text collate "C") list from rows group by rows.tab) g;
  if md5(v_rows::text) is distinct from '60d77af43c4c39c4ca0059bcea73ec23' then
    raise exception '#118 Q199: the rows differ from the reviewed state; refusing';
  end if;
  if not exists (select from dflow_prod."merchGroup" n join dflow_prod."merchGroup" p
                     on p.parent_id = n.parent_id and p."divisionCode_fk" = n."divisionCode_fk" and p."mgTypeCode" = n."mgTypeCode"
                  where n.mg_id = v_none and p.mg_id = v_plain and n.mg_code = '01' and n.mg_desc = 'None'
                    and n."mgTypeCode" = '03' and n.is_active) then
    raise exception '#118 Q199: None is not an active MG03 beside Plain; refusing';
  end if;

  -- Real work, in tables without a declared link.
  select string_agg(distinct q.t, ', ') into v_bad from (
    select 'itemHeader SKU' from dflow_prod."itemHeader" t where t.item_id_pk in (v_delete, v_recode) and btrim(coalesce(t.item_num_id, '')) <> ''
    union all select 'comments' from dflow_prod.comments t where t.item_header_id in (v_delete, v_recode)
    union all select 'licensingStatus' from dflow_prod."licensingStatus" t where t.itemheader_id_fk in (v_delete, v_recode)
    union all select 'licensingMilestone' from dflow_prod."licensingMilestone" t where t.itemheader_id_fk in (v_delete, v_recode)
    union all select 'sample' from dflow_prod.sample t where t.item_id_fk in (v_delete, v_recode)
    union all select 'style_review' from dflow_prod.style_review t where t.item_id in (v_delete, v_recode)
    union all select 'style_number_claim' from dflow_prod.style_number_claim t where t.item_id in (v_delete, v_recode)
    union all select 'item_customer_selling' from dflow_prod.item_customer_selling t where t.item_id in (v_delete, v_recode)
    union all select 'RFQItem' from dflow_prod."RFQItem" t where t."rfqItem_source_item_id" in (v_delete, v_recode)) q(t);
  if v_bad is not null then raise exception '#118 Q199: a record is now used in %', v_bad; end if;
  -- Every declared link to a row that would go, less the rows that go with it. Covers tables added later.
  for r in select k.conrelid::regclass::text tab, a.attname col, k.confrelid::regclass::text ref, ra.attname refcol
             from pg_catalog.pg_constraint k
             join pg_catalog.pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
             join pg_catalog.pg_attribute ra on ra.attrelid = k.confrelid and ra.attnum = k.confkey[1]
            where k.contype = 'f' and v_rows ? k.confrelid::regclass::text loop
    execute format('with gone as (select e ->> %L id from jsonb_array_elements($1 -> %L) e)
        select (select count(*) from %s t where t.%I::text in (select id from gone))
             - (select count(*) from jsonb_array_elements(coalesce($1 -> %L, ''[]'')) c where c ->> %L in (select id from gone))',
      r.refcol, r.ref, r.tab, r.col, r.tab, r.col) into v_n using v_rows;
    if v_n <> 0 then raise exception '#118 Q199: % rows in % still point at a row that would go', v_n, r.tab; end if;
  end loop;

  select count(*) into v_header_total from dflow_prod."itemHeader";
  v_before := v_rows -> 'recoded' -> 0;

  insert into dflow_prod."merchGroupRepairJournal" (run_id, action, item_id_pk, column_name, from_id, to_id, previous_desc)
  values ('q199-20261230', 'relink', v_recode::text, 'udf_merchgroup03_id', v_plain, v_none, 'A2');

  update dflow_prod."itemHeader" t set udf_merchgroup03_id = v_none, udf_merchgroup03 = '01'
   where t.item_id_pk = v_recode and t.udf_merchgroup03_id = v_plain and t.udf_merchgroup03 = 'A2';
  get diagnostics v_n = row_count;
  if v_n <> 1 then raise exception '#118 Q199: % records recoded, expected 1', v_n; end if;
  select to_jsonb(t) into v_after from dflow_prod."itemHeader" t where t.item_id_pk = v_recode;
  if v_after is distinct from v_before || jsonb_build_object('udf_merchgroup03_id', v_none, 'udf_merchgroup03', '01') then
    raise exception '#118 Q199: another value of the recoded record changed; refusing';
  end if;

  delete from dflow_prod.item_product_description t where t.item_fk = v_delete;
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('dflow_prod.item_product_description', v_n);
  -- The delete above writes a history copy of the row; that copy and any earlier one go too.
  delete from dflow_prod.item_product_description_history t where t.item_fk = v_delete;
  get diagnostics v_history = row_count;
  if v_history <> 2 then raise exception '#118 Q199: % description history rows, expected 2', v_history; end if;
  delete from dflow_prod."itemAttachment" t where t.item_num_id_fk = v_delete;
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('dflow_prod."itemAttachment"', v_n);
  delete from plm.designflow_item t where t.legacy_item_id = v_delete;
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('plm.designflow_item', v_n);
  delete from plm."itemHeader" t where t.item_id_pk = v_delete;
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('plm."itemHeader"', v_n);
  delete from dflow_prod."itemHeader" t where t.item_id_pk = v_delete;
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('dflow_prod."itemHeader"', v_n);

  for r in select b.key, jsonb_array_length(b.value) want from jsonb_each(v_rows - 'recoded') b loop
    if (v_gone ->> r.key)::integer is distinct from r.want then
      raise exception '#118 Q199: % rows of % deleted, expected %', v_gone ->> r.key, r.key, r.want;
    end if;
  end loop;
  if (select count(*) from dflow_prod."itemHeader") <> v_header_total - 1 then
    raise exception '#118 Q199: the item total did not fall by exactly 1';
  end if;
  raise notice '#118 Q199: deleted % and % history rows, 1 record recoded', v_gone, v_history;
end $items$;
