-- #7506: replace a contact address held in Warner style-guide rows with a fixed
-- marker. PERMANENT DATA CHANGE; runs only when this file is promoted.
-- No value or row id appears here. source_hash / source_row_sha256 are left
-- unchanged: they identify the original incoming row. A database without the
-- value does nothing; anything but the one value in one row per table refuses.
-- derived-from: 20261226020618

set lock_timeout = '5s';
set statement_timeout = '60s';

do $redact$
declare
  c_re constant text := '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}';
  v_guide integer;
  v_link integer;
  v_sl2 integer;
begin
  select count(*) into v_guide from plm.wb_style_guide_normalized t where t::text ~ c_re;
  select count(*) into v_link from plm.wb_asset_style_guide_normalized t where t::text ~ c_re;
  select count(*) into v_sl2 from plm.wb_starlabs2_property_style_guide t where t::text ~ c_re;
  if (v_guide, v_link, v_sl2) not in ((0, 0, 0), (1, 1, 1)) then
    raise exception '#7506: expected the three known rows (1/1/1) or none, found %/%/%; refusing', v_guide, v_link, v_sl2;
  end if;
  -- The three rows must hold one and the same address.
  -- Compared as parsed values: in serialized text an escape would join the address.
  if (with raws as (
        select t.raw from plm.wb_style_guide_normalized t where t::text ~ c_re
        union all select t.raw from plm.wb_asset_style_guide_normalized t where t::text ~ c_re),
      nodes as (select v.node from raws, lateral jsonb_path_query(raws.raw, 'strict $.**') as v(node)),
      texts as (
        select t.label as s from plm.wb_style_guide_normalized t where t::text ~ c_re
        union all select t.fallback_key from plm.wb_style_guide_normalized t where t::text ~ c_re
        union all select t.style_guide_name from plm.wb_starlabs2_property_style_guide t where t::text ~ c_re
        union all select nodes.node #>> '{}' from nodes where jsonb_typeof(nodes.node) = 'string'
        union all select k.key from nodes,
          lateral jsonb_object_keys(case when jsonb_typeof(nodes.node) = 'object' then nodes.node else '{}'::jsonb end) as k(key))
      select count(distinct lower(m[1])) from texts, lateral regexp_matches(texts.s, c_re, 'g') m) > 1 then
    raise exception '#7506: the rows hold different addresses; refusing';
  end if;

  -- A marker row already in the same key scope would silently absorb this one.
  if exists (select 1 from plm.wb_style_guide_normalized t
             join plm.wb_style_guide_normalized o
               on o.id <> t.id and o.source_namespace = t.source_namespace and o.source_id is null
              and o.fallback_key = plm.wb_screen_contact(t.fallback_key)
             where t.source_id is null and t.fallback_key ~ c_re)
     or exists (select 1 from plm.wb_starlabs2_property_style_guide t
             join plm.wb_starlabs2_property_style_guide o
               on o.id <> t.id and o.capture_id = t.capture_id and o.property_uuid = t.property_uuid
              and o.style_guide_name = plm.wb_screen_contact(t.style_guide_name)
             where t.style_guide_name ~ c_re) then
    raise exception '#7506: a redacted row already exists in the same key scope; refusing';
  end if;

  update plm.wb_style_guide_normalized t
     set label = plm.wb_screen_contact(label),
         fallback_key = plm.wb_screen_contact(fallback_key),
         raw = plm.wb_screen_contact_json(raw)
   where t::text ~ c_re;
  update plm.wb_asset_style_guide_normalized t
     set raw = plm.wb_screen_contact_json(raw)
   where t::text ~ c_re;
  update plm.wb_starlabs2_property_style_guide t
     set style_guide_name = plm.wb_screen_contact(style_guide_name)
   where t::text ~ c_re;

  if exists (select 1 from plm.wb_style_guide_normalized t where t::text ~ c_re)
     or exists (select 1 from plm.wb_asset_style_guide_normalized t where t::text ~ c_re)
     or exists (select 1 from plm.wb_starlabs2_property_style_guide t where t::text ~ c_re) then
    raise exception '#7506: a contact address remains; refusing';
  end if;
  raise notice '#7506: redacted %/%/% rows', v_guide, v_link, v_sl2;
end
$redact$;
