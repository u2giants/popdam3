-- Claim (see PR "Work issue" line). CURATED DATA, no structure change.
-- Fill the missing licensor-site path for 140 active MG06 properties that already carry their official
-- submission link (core.property.submission_*). The submission step reads core.property_site_path only.
-- Owner instruction: Albert Hazan, 2026-12-19, "Fill in the 140".
-- Shape follows the existing rows (20261201000000, 20261225193400):
--   * names are read from the plm scrapes at apply time; no licensed names in this file;
--   * NBCU uses the portal's own label from its newest capture (its choice-list copy has altered spacing and characters);
--   * Paramount keeps a null site id, as its existing rows do;
--   * Disney OPA also gets the same-name character box, only when exactly one exists; else none.
-- Only inserts: a property that already has a current path is left alone. Idempotent.
-- Rollback: delete from core.property_site_path where source_evidence like 'owner instruction 2026-12-19 site-path fill%';

set lock_timeout = '5s';
set statement_timeout = '2min';

do $fill$
declare
  v_expected int;
  v_inserted int;
  v_missing text;
begin
  create temp table _fill on commit drop as
  with pairs(lic, codes) as (values
    ('DY', array['AD','AN','B2','BU','CC','CP','CR1','CR2','DND','DVN','DY','DY1','EC','ENG','FND','HE','HMM','HPS',
                 'HS2','HS3','JB','KPB','LC','MC1','MCC','MS','NG','NTM','PA','PC','PNC','PX','SU','TGR','TSR','TY',
                 'UT2','WS','WZW','Z1','Z2','Z3']),
    ('MV', array['AD2','BD1','BD2','CM','FFF','GG','PU','RM','SF1','SF2','XM']),
    ('NB', array['55','BK','CE','CG','DZ','FD','FX','G5','GB','GDL','HB','HDL','HG','HH','KP','MY','MYF','SZ','TR']),
    ('SE', array['GA']),
    ('SW', array['BF','E8','HS','PM','S1']),
    ('VM', array['90','AM1','AM2','BB','BH','CU','EP','FB','FE','FG','GE','GRE','HDS','MG1','MG2','MGM','SCM','SM6',
                 'SM7','TNT','TV','TZ1','TZ2','TZ3','WND','YS','ZM']),
    ('WB', array['A7','A9','ADT','AQ','BC','BJ','BV','C1','C6','CD','G0','GN','GN1','GN2','H5','H6','H7','H9','L2',
                 'LT','N2','N3','N8','OGW','RS','SFS','SG','SGT','T0','TB','TJ','TL','WT','WW','XP'])
  )
  select p.id as property_id, l.code as lic, p.code, p.submission_source as src, p.submission_property_id as sid,
         case p.submission_source
           when 'disney_opa' then 'disney_opa'
           when 'warner_product_catalogue' then 'wb'
           when 'nbcu_caf' then 'nbcu'
           when 'sega_submissions' then 'sega'
           when 'paramount_trackerplus' then 'pmt_trackerplus'
         end as site,
         case when p.submission_source = 'nbcu_caf'
           then (select n.property_label from plm.nbcu_property n
                  where n.property_source_id::text = p.submission_property_id
                  order by n.source_captured_at desc nulls last, n.property_label limit 1)
           else p.submission_property_name
         end as label
    from pairs
    join core.licensor l on l.code = pairs.lic
    join core.property p on p.licensor_id = l.id and p.code = any (pairs.codes)
   where p.status = 'active' and p.submission_property_id is not null and p.submission_property_name is not null
     and not exists (select 1 from core.property_site_path s where s.property_id = p.id and s.is_current);

  select count(*) into v_expected from _fill;
  if v_expected = 0 then
    raise notice 'site-path fill: nothing to fill here';
    return;
  end if;

  -- A property the NBCU portal capture does not name is refused, never filled from the altered copy.
  if exists (select 1 from plm.nbcu_property) then
    select string_agg(f.lic || '/' || f.code, ', ' order by f.lic, f.code) into v_missing from _fill f where f.label is null;
    if v_missing is not null then
      raise exception 'site-path fill: no portal name for %', v_missing;
    end if;
  end if;
  delete from _fill where label is null;

  insert into core.property_site_path
    (property_id, licensor_site, site_property_name, site_property_id, site_character_name, site_character_id,
     source_evidence, is_current)
  select f.property_id, f.site, f.label,
         case when f.site = 'pmt_trackerplus' then null else f.sid end,
         case when c.n = 1 then c.cname end,
         case when c.n = 1 then c.cid end,
         'owner instruction 2026-12-19 site-path fill; ' || f.src || ' id ' || f.sid
           || case when c.n = 1 then ' | same-name character' else '' end,
         true
    from _fill f
    left join lateral (
      select count(distinct pc.character_id) as n, min(pc.character_name) as cname, min(pc.character_id::text) as cid
        from plm.opa_property_character pc
       where f.site = 'disney_opa' and pc.licensed_property_id::text = f.sid
         and lower(btrim(replace(pc.character_name, '`', ''''))) = lower(btrim(replace(f.label, '`', '''')))
    ) c on true
  on conflict (property_id, licensor_site, site_property_name, coalesce(site_character_name, '')) do nothing;
  get diagnostics v_inserted = row_count;

  select string_agg(f.lic || '/' || f.code, ', ' order by f.lic, f.code) into v_missing
    from _fill f
   where (select count(*) from core.property_site_path s
           where s.property_id = f.property_id and s.licensor_site = f.site and s.is_current) <> 1;
  if v_missing is not null then
    raise exception 'site-path fill: not exactly one current path for %', v_missing;
  end if;
  raise notice 'site-path fill: % of % paths inserted', v_inserted, v_expected;
end $fill$;
