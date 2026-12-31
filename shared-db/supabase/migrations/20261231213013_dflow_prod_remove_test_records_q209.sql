-- DATA ONLY, no structure, permission, policy or trigger change. popcre/designflow-data-syncing#118 (question Q209).
-- Deletes owner-approved test records from DesignFlow, by explicit id, with their own rows and mirror rows:
-- 104 items, 7 quotes, factory 67 with its login 176, and product nicknames 2 and 4. 529 rows in 24 tables.
-- Reissue of 20261231203923, which refused on production before its first write and is retired: it had left out the company
-- catalog's copy of the picture on item 16556's own reply (one plm.licensing_attachment row and its app.file_object row).
-- Owner approval: Albert Hazan, 2026-12-31, 12:18 PM EST: "Q209: A", where A reads "Yes, delete all of these, and send
-- the four to Jamielynn." The question stated: permanently, no backup copy, cannot be undone. It covers these ids only.
-- No DesignFlow login may delete an item, hence this route and not an application session (0.0-B). That stays so.
-- Guards, all before the first write: every row that would go equals the reviewed state, by count and checksum per table;
-- no order, sample, style review, SKU claim, selling signal, milestone or quote uses a record; no declared link points at
-- a row that would go. Any difference raises and nothing is deleted. A database without the items is skipped.
-- "vendor_id_fk = 176" elsewhere is Factory 176, a real factory; only login row vendor.vendor_id 176 is touched here.
-- Kept: the change log, the merch-group repair journal and frozen evidence copies.
-- Rollback: none, by owner decision; no copy of the deleted rows is kept.

set lock_timeout = '5s';
set statement_timeout = '120s';

do $q209$
declare
  v_items constant integer[] := '{11568,11569,11570,11571,11572,11573,11574,11589,11590,11591,11592,12074,12082,12088,12089,12090,12091,12092,
    12093,12094,12095,12096,12097,12098,12099,12100,12101,12102,12103,12104,12105,12106,12107,12108,12109,12110,
    12111,12112,12113,12114,12115,12118,12119,12120,12121,12122,12123,12124,12125,12126,12127,12128,12129,12130,
    12131,12132,12133,12134,12137,12141,12142,12143,12144,12145,12148,12149,12153,12160,12161,12162,12165,12340,
    12382,12384,12405,12406,12408,12474,12475,12476,14549,14550,15020,15133,15134,15135,15136,15436,15437,15482,
    15483,16546,16547,16548,16549,16550,16551,16552,16553,16554,16555,16556,16583,16585}';
  v_quotes constant integer[] := '{10608,11397,11398,12202,14432,14433,14434}';
  v_want constant jsonb := jsonb_build_object(
    'dflow_prod."licensingFeedbackReply"', '[3, "f56465783075552fd2f8297cfe1e38f0"]'::jsonb,
    'dflow_prod."licensingStatus"', '[6, "1b528834d6e07686999efb21ff2364e6"]'::jsonb,
    'dflow_prod.comments', '[7, "02a383bba7c6191b964cdb92646500a4"]'::jsonb,
    'dflow_prod."itemAttachment"', '[119, "fdd6b848bb534e2b24f2bc99224e5f85"]'::jsonb,
    'dflow_prod."itemDetail"', '[1, "e6956c1b8f491769ca4636d803474c4f"]'::jsonb,
    'plm.licensing_feedback_mention', '[5, "aea49cd8047e5c25e1da6870a2cc31c9"]'::jsonb,
    'plm.licensing_attachment', '[1, "850546033453c29d23899a24520d91a2"]'::jsonb,
    'app.file_object', '[1, "a844dc81c81de3e8b64ceea2221a4d99"]'::jsonb,
    'plm.licensing_feedback', '[3, "887cb3ec3c0d85033b936c65e152f09a"]'::jsonb,
    'plm.licensing_status_assignee', '[4, "d5057641b3b7c48836442bef2bc5fcaa"]'::jsonb,
    'plm.licensing_status', '[6, "3d1aa2b90f45f2a2837b2557a7af0861"]'::jsonb,
    'plm."licensingFeedbackReply"', '[3, "f56465783075552fd2f8297cfe1e38f0"]'::jsonb,
    'plm."licensingStatus"', '[5, "88a7a45371c2e8c15b63ea3d9bf34ef7"]'::jsonb,
    'plm.designflow_item', '[93, "6e30edb0bff268b406105f1907eacd2c"]'::jsonb,
    'plm."itemHeader"', '[104, "2231fdce49a11df76adc359083cec88d"]'::jsonb,
    'dflow_prod."itemHeader"', '[104, "a3b90dd21183f51b5a6629eb8fba5a5c"]'::jsonb,
    'dflow_prod."RFQVendor"', '[3, "2efb1d44f33aa81b0001b261d7b25c98"]'::jsonb,
    'dflow_prod."RFQItem"', '[7, "e0e167a894db530ebefce80886960d36"]'::jsonb,
    'plm."RFQVendor"', '[3, "91a228b10cd8b05f191ef99d8281d4e7"]'::jsonb,
    'plm."RFQItem"', '[7, "6af2f6c3f1abf43d676a7fa8898bfdeb"]'::jsonb,
    'plm.rfq_item_price', '[40, "69365cabb31895b7425738d535c48557"]'::jsonb,
    'dflow_prod.vendor', '[1, "b37d8af211c21bd860bd46df4630dca3"]'::jsonb,
    'dflow_prod."Factory"', '[1, "c8268364b842417695f53b0ff4d8f1d5"]'::jsonb,
    'dflow_prod."ProductNickname"', '[2, "ed8a7fff4b21c2acdec7a4662642fe34"]'::jsonb);
  v_rows jsonb;
  v_gone jsonb := '{}';
  v_bad text;
  v_n bigint;
  v_header_total bigint;
  r record;
begin
  if to_regclass('dflow_prod."itemHeader"') is null or to_regclass('plm.designflow_item') is null then
    raise notice '#118 Q209: tables absent; nothing to do';
    return;
  end if;
  if not exists (select from dflow_prod."itemHeader" t where t.item_id_pk = any(v_items)) then
    raise notice '#118 Q209: this database never held the items; skipped';
    return;
  end if;
  -- The checksums cover timestamps as text.
  perform set_config('TimeZone', 'America/New_York', true);
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception '#118 Q209: must run in a read committed transaction';
  end if;
  if cardinality(v_items) <> 104 or cardinality(v_quotes) <> 7 then raise exception '#118 Q209: wrong id lists'; end if;

  lock table dflow_prod."licensingFeedbackReply", dflow_prod."licensingStatus", dflow_prod.comments,
    dflow_prod."itemAttachment", dflow_prod."itemDetail", plm.licensing_feedback_mention, plm.licensing_feedback,
    plm.licensing_status_assignee, plm.licensing_status, plm."licensingFeedbackReply", plm."licensingStatus",
    plm.designflow_item, plm."itemHeader", dflow_prod."itemHeader", dflow_prod."RFQVendor", dflow_prod."RFQItem",
    plm."RFQVendor", plm."RFQItem", plm.rfq_item_price, dflow_prod.vendor, dflow_prod."Factory",
    dflow_prod."ProductNickname", plm.licensing_attachment, app.file_object in share row exclusive mode;
  lock table dflow_prod.sample, dflow_prod.style_review, dflow_prod.style_number_claim, dflow_prod.item_customer_selling,
    dflow_prod."licensingMilestone", dflow_prod.item_prod_order_detail_associations, plm."licensingMilestone",
    plm.designflow_relink_log, dflow_prod."RFQItemDivision", dflow_prod.sample_factory_group,
    dflow_prod."StandardizedVendor", dflow_prod.vendor_wechat_identity, dflow_prod."DesignTeamTimes",
    dflow_prod."FactoryTimes", dflow_prod."vendorGroup" in share mode;

  with rows(tab, r) as (
    select 'dflow_prod."licensingFeedbackReply"', to_jsonb(t) from dflow_prod."licensingFeedbackReply" t where t.licensing_status_id_fk in (select l.id from dflow_prod."licensingStatus" l where l.itemheader_id_fk = any(v_items))
    union all select 'dflow_prod."licensingStatus"', to_jsonb(t) from dflow_prod."licensingStatus" t where t.itemheader_id_fk = any(v_items)
    union all select 'dflow_prod.comments', to_jsonb(t) from dflow_prod.comments t where t.item_header_id = any(v_items)
    union all select 'dflow_prod."itemAttachment"', to_jsonb(t) from dflow_prod."itemAttachment" t where t.item_num_id_fk = any(v_items)
    union all select 'dflow_prod."itemDetail"', to_jsonb(t) from dflow_prod."itemDetail" t where t.item_num_id in (select h.item_num_id from dflow_prod."itemHeader" h where h.item_id_pk = any(v_items) and btrim(h.item_num_id) <> '')
    union all select 'plm.licensing_feedback_mention', to_jsonb(t) from plm.licensing_feedback_mention t where t.licensing_feedback_id in (select f.id from plm.licensing_feedback f join plm.licensing_status l on l.id = f.licensing_status_id where l.designflow_source_item_id = any(v_items))
    union all select 'plm.licensing_attachment', to_jsonb(t) from plm.licensing_attachment t where t.id = 'ddfc9a9b-bbec-4b3e-b83f-81a57dbcb788'
    union all select 'app.file_object', to_jsonb(t) from app.file_object t where t.id = 'f901bc0a-2967-4f3d-9acd-18ca01e424ee'
    union all select 'plm.licensing_feedback', to_jsonb(t) from plm.licensing_feedback t where t.licensing_status_id in (select l.id from plm.licensing_status l where l.designflow_source_item_id = any(v_items))
    union all select 'plm.licensing_status_assignee', to_jsonb(t) from plm.licensing_status_assignee t where t.licensing_status_id in (select l.id from plm.licensing_status l where l.designflow_source_item_id = any(v_items))
    union all select 'plm.licensing_status', to_jsonb(t) from plm.licensing_status t where t.designflow_source_item_id = any(v_items)
    union all select 'plm."licensingFeedbackReply"', to_jsonb(t) from plm."licensingFeedbackReply" t where t.licensing_status_id_fk in (select l.id from plm."licensingStatus" l where l.itemheader_id_fk = any(v_items))
    union all select 'plm."licensingStatus"', to_jsonb(t) from plm."licensingStatus" t where t.itemheader_id_fk = any(v_items)
    union all select 'plm.designflow_item', to_jsonb(t) from plm.designflow_item t where t.legacy_item_id = any(v_items)
    union all select 'plm."itemHeader"', to_jsonb(t) from plm."itemHeader" t where t.item_id_pk = any(v_items)
    union all select 'dflow_prod."itemHeader"', to_jsonb(t) from dflow_prod."itemHeader" t where t.item_id_pk = any(v_items)
    union all select 'dflow_prod."RFQVendor"', to_jsonb(t) from dflow_prod."RFQVendor" t where t."RFQitem_id_fk" = any(v_quotes)
    union all select 'dflow_prod."RFQItem"', to_jsonb(t) from dflow_prod."RFQItem" t where t."rfqItem_id" = any(v_quotes)
    union all select 'plm."RFQVendor"', to_jsonb(t) from plm."RFQVendor" t where t."RFQitem_id_fk" = any(v_quotes)
    union all select 'plm."RFQItem"', to_jsonb(t) from plm."RFQItem" t where t."rfqItem_id" = any(v_quotes)
    union all select 'plm.rfq_item_price', to_jsonb(t) from plm.rfq_item_price t where t.source_rfq_item_id = any(v_quotes::text[])
    union all select 'dflow_prod.vendor', jsonb_build_object('vendor_id', t.vendor_id, 'factory_id_fk', t.factory_id_fk, 'vendor_status', t.vendor_status) from dflow_prod.vendor t where t.vendor_id = 176 and t.factory_id_fk = 67
    union all select 'dflow_prod."Factory"', to_jsonb(t) from dflow_prod."Factory" t where t.id = 67
    union all select 'dflow_prod."ProductNickname"', to_jsonb(t) from dflow_prod."ProductNickname" t where t.id in (2, 4))
  select jsonb_object_agg(g.tab, g.list) into v_rows
    from (select rows.tab, jsonb_agg(rows.r order by rows.r::text collate "C") list from rows group by rows.tab) g;
  select string_agg(w.key, ', ' order by w.key) into v_bad from jsonb_each(v_want) w
   where jsonb_array_length(coalesce(v_rows -> w.key, '[]')) <> (w.value ->> 0)::integer
      or md5((v_rows -> w.key)::text) is distinct from w.value ->> 1;
  if v_bad is not null then raise exception '#118 Q209: rows differ from the reviewed state in %; refusing', v_bad; end if;

  -- Real work, in tables without a declared link.
  select string_agg(distinct q.t, ', ') into v_bad from (
    select 'dflow_prod.sample (item)' from dflow_prod.sample t where t.item_id_fk = any(v_items)
    union all select 'dflow_prod.style_review (item)' from dflow_prod.style_review t where t.item_id = any(v_items)
    union all select 'dflow_prod.style_number_claim (item)' from dflow_prod.style_number_claim t where t.item_id = any(v_items)
    union all select 'dflow_prod.item_customer_selling (item)' from dflow_prod.item_customer_selling t where t.item_id = any(v_items)
    union all select 'dflow_prod."licensingMilestone" (item)' from dflow_prod."licensingMilestone" t where t.itemheader_id_fk = any(v_items)
    union all select 'dflow_prod.item_prod_order_detail_associations (item)' from dflow_prod.item_prod_order_detail_associations t where t.item_header_id = any(v_items)
    union all select 'dflow_prod."RFQItem" (item)' from dflow_prod."RFQItem" t where t."rfqItem_source_item_id" = any(v_items)
    union all select 'plm."licensingMilestone" (item)' from plm."licensingMilestone" t where t.itemheader_id_fk = any(v_items)
    union all select 'plm.designflow_relink_log (item)' from plm.designflow_relink_log t where t.legacy_item_id = any(v_items)
    union all select 'dflow_prod."RFQItemDivision" (quote)' from dflow_prod."RFQItemDivision" t where t."RFQItem_id_fk" = any(v_quotes)
    union all select 'dflow_prod."RFQVendor" (factory)' from dflow_prod."RFQVendor" t where t.vendor_id_fk = 67
    union all select 'dflow_prod."RFQItem" (factory)' from dflow_prod."RFQItem" t where t."rfqItem_choosen_vendor" = 67
    union all select 'dflow_prod.vendor (factory)' from dflow_prod.vendor t where t.factory_id_fk = 67 and t.vendor_id is distinct from 176
    union all select 'dflow_prod."vendorGroup" (factory)' from dflow_prod."vendorGroup" t where 67 = any(t.factory_ids)
    union all select 'dflow_prod.sample (factory)' from dflow_prod.sample t where t.factory_id_fk = 67
    union all select 'dflow_prod.sample_factory_group (factory)' from dflow_prod.sample_factory_group t where t.factory_id_fk = 67
    union all select 'dflow_prod."StandardizedVendor" (factory)' from dflow_prod."StandardizedVendor" t where t.factory_id_fk = 67
    union all select 'plm."RFQVendor" (factory)' from plm."RFQVendor" t where t.vendor_id_fk = 67
    union all select 'plm."RFQItem" (factory)' from plm."RFQItem" t where t."rfqItem_choosen_vendor" = 67
    union all select 'dflow_prod.vendor_wechat_identity (login)' from dflow_prod.vendor_wechat_identity t where t.vendor_id = 176
    union all select 'dflow_prod."DesignTeamTimes" (nickname)' from dflow_prod."DesignTeamTimes" t where t.nickname_id_fk in (2, 4)
    union all select 'dflow_prod."FactoryTimes" (nickname)' from dflow_prod."FactoryTimes" t where t.nickname_id_fk in (2, 4)) q(t);
  if v_bad is not null then raise exception '#118 Q209: a record is now used in %', v_bad; end if;
  -- Every declared link to a row that would go, less the rows that go with it. Covers tables added later.
  for r in select k.conrelid::regclass::text tab, a.attname col, k.confrelid::regclass::text ref, ra.attname refcol
             from pg_catalog.pg_constraint k
             join pg_catalog.pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
             join pg_catalog.pg_attribute ra on ra.attrelid = k.confrelid and ra.attnum = k.confkey[1]
            where k.contype = 'f' and v_rows ? k.confrelid::regclass::text
            order by k.conrelid, k.oid loop
    -- Keep new assignments out from the count through the last delete.
    execute format('lock table %s in share mode', r.tab);
    execute format('with gone as (select e ->> %L id from jsonb_array_elements($1 -> %L) e)
        select (select count(*) from %s t where t.%I::text in (select id from gone))
             - (select count(*) from jsonb_array_elements(coalesce($1 -> %L, ''[]'')) c where c ->> %L in (select id from gone))',
      r.refcol, r.ref, r.tab, r.col, r.tab, r.col) into v_n using v_rows;
    if v_n <> 0 then raise exception '#118 Q209: % rows in % still point at a row that would go', v_n, r.tab; end if;
  end loop;

  select count(*) into v_header_total from dflow_prod."itemHeader";

  delete from dflow_prod."licensingFeedbackReply" t where t.licensing_status_id_fk in (select l.id from dflow_prod."licensingStatus" l where l.itemheader_id_fk = any(v_items));
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('dflow_prod."licensingFeedbackReply"', v_n);
  delete from dflow_prod."licensingStatus" t where t.itemheader_id_fk = any(v_items);
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('dflow_prod."licensingStatus"', v_n);
  delete from dflow_prod.comments t where t.item_header_id = any(v_items);
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('dflow_prod.comments', v_n);
  delete from dflow_prod."itemAttachment" t where t.item_num_id_fk = any(v_items);
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('dflow_prod."itemAttachment"', v_n);
  delete from dflow_prod."itemDetail" t where t.item_num_id in (select h.item_num_id from dflow_prod."itemHeader" h where h.item_id_pk = any(v_items) and btrim(h.item_num_id) <> '');
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('dflow_prod."itemDetail"', v_n);
  delete from plm.licensing_feedback_mention t where t.licensing_feedback_id in (select f.id from plm.licensing_feedback f join plm.licensing_status l on l.id = f.licensing_status_id where l.designflow_source_item_id = any(v_items));
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('plm.licensing_feedback_mention', v_n);
  delete from plm.licensing_attachment t where t.id = 'ddfc9a9b-bbec-4b3e-b83f-81a57dbcb788';
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('plm.licensing_attachment', v_n);
  delete from app.file_object t where t.id = 'f901bc0a-2967-4f3d-9acd-18ca01e424ee';
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('app.file_object', v_n);
  delete from plm.licensing_feedback t where t.licensing_status_id in (select l.id from plm.licensing_status l where l.designflow_source_item_id = any(v_items));
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('plm.licensing_feedback', v_n);
  delete from plm.licensing_status_assignee t where t.licensing_status_id in (select l.id from plm.licensing_status l where l.designflow_source_item_id = any(v_items));
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('plm.licensing_status_assignee', v_n);
  delete from plm.licensing_status t where t.designflow_source_item_id = any(v_items);
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('plm.licensing_status', v_n);
  delete from plm."licensingFeedbackReply" t where t.licensing_status_id_fk in (select l.id from plm."licensingStatus" l where l.itemheader_id_fk = any(v_items));
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('plm."licensingFeedbackReply"', v_n);
  delete from plm."licensingStatus" t where t.itemheader_id_fk = any(v_items);
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('plm."licensingStatus"', v_n);
  delete from plm.designflow_item t where t.legacy_item_id = any(v_items);
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('plm.designflow_item', v_n);
  delete from plm."itemHeader" t where t.item_id_pk = any(v_items);
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('plm."itemHeader"', v_n);
  delete from dflow_prod."itemHeader" t where t.item_id_pk = any(v_items);
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('dflow_prod."itemHeader"', v_n);
  delete from dflow_prod."RFQVendor" t where t."RFQitem_id_fk" = any(v_quotes);
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('dflow_prod."RFQVendor"', v_n);
  delete from dflow_prod."RFQItem" t where t."rfqItem_id" = any(v_quotes);
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('dflow_prod."RFQItem"', v_n);
  delete from plm."RFQVendor" t where t."RFQitem_id_fk" = any(v_quotes);
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('plm."RFQVendor"', v_n);
  delete from plm."RFQItem" t where t."rfqItem_id" = any(v_quotes);
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('plm."RFQItem"', v_n);
  delete from plm.rfq_item_price t where t.source_rfq_item_id = any(v_quotes::text[]);
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('plm.rfq_item_price', v_n);
  delete from dflow_prod.vendor t where t.vendor_id = 176 and t.factory_id_fk = 67;
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('dflow_prod.vendor', v_n);
  delete from dflow_prod."Factory" t where t.id = 67;
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('dflow_prod."Factory"', v_n);
  delete from dflow_prod."ProductNickname" t where t.id in (2, 4);
  get diagnostics v_n = row_count; v_gone := v_gone || jsonb_build_object('dflow_prod."ProductNickname"', v_n);

  for r in select w.key, (w.value ->> 0)::integer want from jsonb_each(v_want) w loop
    if (v_gone ->> r.key)::integer is distinct from r.want then
      raise exception '#118 Q209: % rows of % deleted, expected %', v_gone ->> r.key, r.key, r.want;
    end if;
  end loop;
  if (select count(*) from dflow_prod."itemHeader") <> v_header_total - 104 then
    raise exception '#118 Q209: the item total did not fall by exactly 104';
  end if;
  raise notice '#118 Q209: deleted %', v_gone;
end $q209$;
