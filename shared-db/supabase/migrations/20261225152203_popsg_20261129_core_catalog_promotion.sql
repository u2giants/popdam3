-- Issue popcre/shared-db#7232 (claim #7248):
-- Promote refreshed 2026-11-29 portal catalog captures (plm.* -> core.*)
-- Zero licensed entity names; set-based, idempotent, safe on empty ephemeral CI.
--
-- derived-from: 20261225152000

-- ============================================================================
-- 1. Link active SW / MV / DY core.property rows -> plm.opa_property
-- ============================================================================
with lic as (
  select id, code from core.licensor where code in ('DY', 'MV', 'SW')
),
pairs (lic_code, property_id, opa_id) as (
  values
  ('MV', '2be6ea98-3bb8-452a-bcc6-30d51b8beea8'::uuid, '709'),
  ('MV', 'ceeec50b-3b5a-4ea4-9f0f-81640908f939'::uuid, '1071'),
  ('MV', 'a5e1bf0e-637a-4dfa-b876-736fa6c160a9'::uuid, '1108'),
  ('MV', 'aed914ed-2d23-496b-88e7-97e7202d5e82'::uuid, '1159142150'),
  ('MV', '324c7dff-f984-495b-8c48-500a024757b2'::uuid, '1094'),
  ('MV', 'bafff40f-dfaa-43de-a5d9-8a002cf89464'::uuid, '629'),
  ('MV', 'ba64e119-517e-41c2-9679-650e62ca4287'::uuid, '634'),
  ('MV', '7d31f38b-f65a-4558-b225-4cf2fe6219d2'::uuid, '1111'),
  ('MV', '9a46a47f-8223-44d9-bcd3-e5cb67858af4'::uuid, '1159114229'),
  ('SW', '273bcc6b-33f7-4256-95e3-862321ec3968'::uuid, '1159121491'),
  ('SW', 'a35ae775-a860-4e51-8429-762c621d07cb'::uuid, '1159121470'),
  ('SW', '01976f59-be0e-41b0-a68a-d3ec9a914b45'::uuid, '1095'),
  ('SW', 'c0b68009-954c-4cee-8f66-b2138ddb8308'::uuid, '1159082095'),
  ('SW', '7a671efa-7bda-4f4b-8b7f-9c78c68912f4'::uuid, '917'),
  ('SW', '0b33898a-00af-40c5-87c7-1a9b0a7659e2'::uuid, '1159065281'),
  ('SW', 'd7638191-2b1f-4660-84cc-5838b3cf6778'::uuid, '1159089281'),
  ('SW', '09b51b5a-0307-4c14-b675-d106ae3052aa'::uuid, '951'),
  ('SW', '686e2216-7c01-4700-a193-60c9c98bdccc'::uuid, '919'),
  ('SW', 'f85b9e72-fa4b-4027-bf7e-3d5a258256c7'::uuid, '1055'),
  ('SW', 'e03db9bb-3065-4d01-9974-f955b17880ca'::uuid, '913'),
  ('SW', '7d328b9c-3cf5-424a-a1a6-8ded8d7e1f1f'::uuid, '1159141289'),
  ('SW', '9243cc30-1292-46a8-a331-6a2a719bf65e'::uuid, '908'),
  ('SW', '60c7a62d-ca29-43ab-844c-f0dd3def7efd'::uuid, '916'),
  ('DY', '09316aa5-445e-4a63-9e76-70b99c6a8270'::uuid, '1159097334'),
  ('DY', '9d8aae5e-7603-4360-9fed-9e2746ec271c'::uuid, '176'),
  ('DY', '635488f5-c9ea-4e71-ac06-d844b0e5f2cf'::uuid, '118'),
  ('DY', '6b93560c-6ba0-4990-9be8-e55100e718c0'::uuid, '518'),
  ('DY', 'e64a6126-cc4e-4cb0-b8c8-bddeb9076856'::uuid, '588'),
  ('DY', '5f53411a-0b9a-43fe-a43a-c45e5cfbfcbd'::uuid, '57'),
  ('DY', '048df4ac-fc96-4fe3-974a-46efa6f19793'::uuid, '38'),
  ('DY', '2baa138b-bd0f-411a-88ae-f0e7653366d3'::uuid, '1159075393'),
  ('DY', '07cf2941-abf3-4394-a7cb-c804c524b9e1'::uuid, '397'),
  ('DY', '14100662-0a34-4a02-88b2-1b964b2a344d'::uuid, '449'),
  ('DY', '2a83c3d9-794d-41cc-8467-f53a27ddb625'::uuid, '137'),
  ('DY', '46be5003-d83b-4bec-9143-ee9632f1b688'::uuid, '1159151809'),
  ('DY', '3d81105a-c90b-43b7-8410-0313a468268b'::uuid, '260'),
  ('DY', '34b067a7-dbce-4320-bebe-3c28ff012932'::uuid, '401'),
  ('DY', '395f828d-f4ae-46ef-8aae-f0de1d17d35d'::uuid, '376'),
  ('DY', 'c2add690-3f96-4649-adea-556f19f0a8df'::uuid, '180'),
  ('DY', 'd794c6fb-9227-47fc-90ef-55d7569ef495'::uuid, '1159074933'),
  ('DY', '43298ef6-0852-421c-80ba-eabc266b7baf'::uuid, '754'),
  ('DY', '213ed67d-438f-4f5f-bb24-44f79b770704'::uuid, '52'),
  ('DY', 'b6c39c03-6f34-43f3-b84e-87aba615ac45'::uuid, '944'),
  ('DY', 'bae689d1-f309-4747-8b9e-f34ccb2a1942'::uuid, '400'),
  ('DY', 'ac30920a-ed79-4f75-8dfa-7fd206dff05b'::uuid, '499'),
  ('DY', '90a39bf4-f711-491d-9308-b7b14278b2cf'::uuid, '512')
)
insert into core.taxonomy_source_ref (
  entity_schema, entity_table, entity_id,
  source_system, source_table, source_id,
  source_licensor_id, first_seen_at, last_seen_at
)
select
  'core', 'property', p.id,
  'disney_opa', 'plm.opa_property', pairs.opa_id,
  p.licensor_id, now(), now()
from pairs
join lic on lic.code = pairs.lic_code
join core.property p on p.id = pairs.property_id and p.licensor_id = lic.id
join plm.opa_property op on op.licensed_property_id::text = pairs.opa_id
where not exists (
  select 1 from core.taxonomy_source_ref r
  where r.source_system = 'disney_opa' and r.source_table = 'plm.opa_property' and r.source_id = pairs.opa_id
)
on conflict (source_system, source_table, source_id) do nothing;

-- ============================================================================
-- 2. Promote plm.opa_property_character -> core.character & prop-char edges
-- ============================================================================
-- 2a. Missing characters from synced OPA pairs on mapped DY/MV/SW properties
with mapped_props as (
  select distinct r.entity_id as property_id, r.source_licensor_id as licensor_id, r.source_id::bigint as licensed_property_id
  from core.taxonomy_source_ref r
  join core.property p on p.id = r.entity_id and p.licensor_id = r.source_licensor_id
  join core.licensor l on l.id = p.licensor_id and l.code in ('DY', 'MV', 'SW')
  where r.entity_schema = 'core' and r.entity_table = 'property'
    and r.source_table = 'plm.opa_property' and r.missing_since is null
    and r.source_id ~ '^[0-9]+$'
    and coalesce(p.status::text, '') not in ('archived', 'deleted')
),
needed_chars as (
  select distinct on (mp.licensor_id, lower(btrim(opc.character_name)))
    mp.licensor_id,
    btrim(opc.character_name) as char_name,
    opc.character_id::text as opa_char_id
  from mapped_props mp
  join plm.opa_property_character opc on opc.licensed_property_id = mp.licensed_property_id
  where opc.option_source_id in (1007, 7, 15)
    and btrim(coalesce(opc.character_name, '')) <> ''
    and not exists (
      select 1 from core.taxonomy_source_ref rc
      where rc.source_system = 'disney_opa' and rc.source_table = 'plm.opa_character'
        and rc.source_id = opc.character_id::text
    )
    and not exists (
      select 1 from core.character cc
      where cc.licensor_id = mp.licensor_id
        and lower(btrim(cc.name)) = lower(btrim(opc.character_name))
        and coalesce(cc.status::text, '') not in ('archived', 'deleted')
    )
  order by mp.licensor_id, lower(btrim(opc.character_name)), opc.character_id
)
insert into core.character (licensor_id, name, status, metadata)
select nc.licensor_id, nc.char_name, 'active',
  jsonb_build_object('source', 'disney_opa', 'issue', 'popcre/shared-db#7232')
from needed_chars nc;

-- 2b. Attach taxonomy_source_ref for plm.opa_character matched by licensor + normalized name
with mapped_props as (
  select distinct r.source_licensor_id as licensor_id, r.source_id::bigint as licensed_property_id
  from core.taxonomy_source_ref r
  join core.property p on p.id = r.entity_id and p.licensor_id = r.source_licensor_id
  join core.licensor l on l.id = p.licensor_id and l.code in ('DY', 'MV', 'SW')
  where r.entity_schema = 'core' and r.entity_table = 'property'
    and r.source_table = 'plm.opa_property' and r.missing_since is null
    and r.source_id ~ '^[0-9]+$'
),
char_candidates as (
  select distinct on (opc.character_id)
    cc.id as character_id, cc.licensor_id, opc.character_id::text as opa_char_id
  from mapped_props mp
  join plm.opa_property_character opc on opc.licensed_property_id = mp.licensed_property_id
  join core.character cc
    on cc.licensor_id = mp.licensor_id
   and lower(btrim(cc.name)) = lower(btrim(opc.character_name))
   and coalesce(cc.status::text, '') not in ('archived', 'deleted')
  where opc.option_source_id in (1007, 7, 15)
    and not exists (
      select 1 from core.taxonomy_source_ref rc
      where rc.source_system = 'disney_opa' and rc.source_table = 'plm.opa_character'
        and rc.source_id = opc.character_id::text
    )
  order by opc.character_id, cc.created_at
)
insert into core.taxonomy_source_ref (
  entity_schema, entity_table, entity_id,
  source_system, source_table, source_id,
  source_licensor_id, first_seen_at, last_seen_at
)
select
  'core', 'character', cc.character_id,
  'disney_opa', 'plm.opa_character', cc.opa_char_id,
  cc.licensor_id, now(), now()
from char_candidates cc
on conflict (source_system, source_table, source_id) do nothing;

-- 2c. Direct source edges + canonical property_character_associations for OPA
with opa_edges as (
  select distinct on (rp.entity_id, rc.entity_id, p.licensor_id)
    rp.entity_id as property_id,
    rc.entity_id as character_id,
    p.licensor_id,
    opc.licensed_property_id::text || ':' || opc.character_id::text as source_id
  from core.taxonomy_source_ref rp
  join core.property p on p.id = rp.entity_id
  join core.licensor l on l.id = p.licensor_id and l.code in ('DY', 'MV', 'SW')
  join plm.opa_property_character opc on opc.licensed_property_id::text = rp.source_id
  join core.taxonomy_source_ref rc
    on rc.entity_schema = 'core' and rc.entity_table = 'character'
   and rc.source_system = 'disney_opa' and rc.source_table = 'plm.opa_character'
   and rc.source_id = opc.character_id::text and rc.missing_since is null
  join core.character ch on ch.id = rc.entity_id and ch.licensor_id = p.licensor_id
  where rp.entity_schema = 'core' and rp.entity_table = 'property'
    and rp.source_table = 'plm.opa_property' and rp.missing_since is null
    and opc.option_source_id in (1007, 7, 15)
    and coalesce(p.status::text, '') not in ('archived', 'deleted')
    and coalesce(ch.status::text, '') not in ('archived', 'deleted')
  order by rp.entity_id, rc.entity_id, p.licensor_id, opc.licensed_property_id, opc.character_id
)
insert into core.property_character_source_edge (
  property_id, character_id, licensor_id, source_system, source_id,
  source_evidence, evidence_kind,
  observation_count, confidence, is_current, created_by
)
select
  e.property_id, e.character_id, e.licensor_id, 'disney_opa', e.source_id,
  'plm.opa_property_character (option_source_id in (1007, 7, 15))',
  'direct_source_assertion', 0, null, true, 'shared-db migration 20261225152203'
from opa_edges e
where not exists (
  select 1 from core.property_character_source_edge cur
  where cur.property_id = e.property_id and cur.character_id = e.character_id
    and cur.licensor_id = e.licensor_id and cur.source_system = 'disney_opa'
    and cur.evidence_kind = 'direct_source_assertion' and cur.is_current
);

insert into core.property_character_associations (property_id, character_id, is_current)
select distinct e.property_id, e.character_id, true
from core.property_character_source_edge e
join core.licensor l on l.id = e.licensor_id and l.code in ('DY', 'MV', 'SW')
where e.source_system = 'disney_opa'
  and e.evidence_kind = 'direct_source_assertion'
  and e.is_current
  and not exists (
    select 1 from core.property_character_associations a
    where a.property_id = e.property_id and a.character_id = e.character_id
  );

-- ============================================================================
-- 3. MV DCP: unambiguous single-match last-segment plm.marvel_dcp_character
-- ============================================================================
with mv as (select id from core.licensor where code = 'MV'),
norm_core as (
  select c.id as character_id, c.licensor_id,
    regexp_replace(lower(c.name), '[^a-z0-9]+', '', 'g') as norm_name,
    count(*) over (partition by regexp_replace(lower(c.name), '[^a-z0-9]+', '', 'g')) as name_cnt
  from core.character c
  join mv on mv.id = c.licensor_id
  where coalesce(c.status::text, '') not in ('archived', 'deleted')
)
insert into core.taxonomy_source_ref (
  entity_schema, entity_table, entity_id,
  source_system, source_table, source_id,
  source_licensor_id, first_seen_at, last_seen_at
)
select
  'core', 'character', nc.character_id,
  'marvel_dcpvault', 'plm.marvel_dcp_character', mc.source_id,
  nc.licensor_id, now(), now()
from plm.marvel_dcp_character mc
join norm_core nc
  on nc.name_cnt = 1
 and nc.norm_name <> ''
 and nc.norm_name = regexp_replace(lower(regexp_replace(mc.source_id, '^.*[:/]', '')), '[^a-z0-9]+', '', 'g')
where not exists (
  select 1 from core.taxonomy_source_ref r
  where r.source_system = 'marvel_dcpvault' and r.source_table = 'plm.marvel_dcp_character'
    and r.source_id = mc.source_id
)
on conflict (source_system, source_table, source_id) do nothing;

-- ============================================================================
-- 4. PN (Peanuts): missing char (#77), style_guide refs, style_guide_character,
--    and asset-evidenced UT vs CBR property links
-- ============================================================================
-- 4a. Latest complete Peanuts capture
with pn as (select id from core.licensor where code = 'PN'),
pn_cap as (
  select id from plm.peanuts_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
),
missing_chars as (
  select distinct on (lower(btrim(pc.value_label)))
    pn.id as licensor_id, btrim(pc.value_label) as char_name, pc.value_key
  from pn_cap cap
  cross join pn
  join plm.peanuts_character pc on pc.capture_id = cap.id
  where btrim(coalesce(pc.value_label, '')) <> ''
    and not exists (
      select 1 from core.taxonomy_source_ref r
      where r.entity_schema = 'core' and r.entity_table = 'character'
        and r.source_table = 'plm.peanuts_character' and r.source_id = pc.value_key and r.missing_since is null
    )
    and not exists (
      select 1 from core.character cc
      where cc.licensor_id = pn.id and lower(btrim(cc.name)) = lower(btrim(pc.value_label))
        and coalesce(cc.status::text, '') not in ('archived', 'deleted')
    )
  order by lower(btrim(pc.value_label)), pc.asset_count desc nulls last, pc.value_key
)
insert into core.character (licensor_id, name, status, metadata)
select mc.licensor_id, mc.char_name, 'active',
  jsonb_build_object('source', 'peanuts', 'issue', 'popcre/shared-db#7232')
from missing_chars mc;

with pn as (select id from core.licensor where code = 'PN'),
pn_cap as (
  select id from plm.peanuts_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
)
insert into core.taxonomy_source_ref (
  entity_schema, entity_table, entity_id,
  source_system, source_table, source_id,
  source_licensor_id, first_seen_at, last_seen_at
)
select distinct on (pc.value_key)
  'core', 'character', cc.id,
  'peanuts', 'plm.peanuts_character', pc.value_key,
  pn.id, now(), now()
from pn_cap cap
cross join pn
join plm.peanuts_character pc on pc.capture_id = cap.id
join core.character cc
  on cc.licensor_id = pn.id and lower(btrim(cc.name)) = lower(btrim(pc.value_label))
 and coalesce(cc.status::text, '') not in ('archived', 'deleted')
where not exists (
  select 1 from core.taxonomy_source_ref r
  where r.source_system = 'peanuts' and r.source_table = 'plm.peanuts_character' and r.source_id = pc.value_key
)
on conflict (source_system, source_table, source_id) do nothing;

-- 4b. Peanuts style_guide provenance + property_style_guide + style_guide_character
with pn as (select id from core.licensor where code = 'PN'),
pn_cap as (
  select id from plm.peanuts_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
)
insert into core.taxonomy_source_ref (
  entity_schema, entity_table, entity_id,
  source_system, source_table, source_id,
  source_licensor_id, first_seen_at, last_seen_at
)
select distinct on (psg.value_key)
  'core', 'style_guide', sg.id,
  'peanuts', 'plm.peanuts_style_guide', psg.value_key,
  pn.id, now(), now()
from pn_cap cap
cross join pn
join plm.peanuts_style_guide psg on psg.capture_id = cap.id
join core.style_guide sg
  on sg.licensor_id = pn.id and lower(btrim(sg.name)) = lower(btrim(psg.value_label))
 and sg.status = 'active'
where not exists (
  select 1 from core.taxonomy_source_ref r
  where r.source_system = 'peanuts' and r.source_table = 'plm.peanuts_style_guide' and r.source_id = psg.value_key
)
on conflict (source_system, source_table, source_id) do nothing;

-- 4c. Peanuts asset-evidenced UT (no-anim assets -> 4a9b6b9b...) vs CBR (anim assets -> bb313a7c...)
with pn as (select id from core.licensor where code = 'PN'),
pn_cap as (
  select id from plm.peanuts_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
),
pn_asset_prop as (
  select distinct
    pa.capture_id, pa.source_object_id, pa.style_guide_key,
    case when exists (
      select 1 from plm.peanuts_asset_animation_title paat
      where paat.capture_id = pa.capture_id and paat.source_object_id = pa.source_object_id
    ) then 'bb313a7c-9cad-42fd-b6f5-5ce3b1f1f231'::uuid
    else '4a9b6b9b-7f12-45fa-b901-5cc274a6e4b0'::uuid end as property_id
  from pn_cap cap
  join plm.peanuts_asset pa on pa.capture_id = cap.id
),
pc_edges as (
  select distinct on (p.id, ch.id, p.licensor_id)
    p.id as property_id, ch.id as character_id, p.licensor_id,
    p.id::text || ':' || pac.character_key as source_id
  from pn_asset_prop ap
  join core.property p on p.id = ap.property_id
  join pn on pn.id = p.licensor_id
  join plm.peanuts_asset_character pac on pac.capture_id = ap.capture_id and pac.source_object_id = ap.source_object_id
  join core.taxonomy_source_ref rc
    on rc.entity_schema = 'core' and rc.entity_table = 'character'
   and rc.source_table = 'plm.peanuts_character' and rc.source_id = pac.character_key and rc.missing_since is null
  join core.character ch on ch.id = rc.entity_id and ch.licensor_id = p.licensor_id
  order by p.id, ch.id, p.licensor_id
)
insert into core.property_character_source_edge (
  property_id, character_id, licensor_id, source_system, source_id,
  source_evidence, evidence_kind,
  observation_count, confidence, is_current, created_by
)
select
  e.property_id, e.character_id, e.licensor_id, 'peanuts', e.source_id,
  'plm.peanuts_asset + peanuts_asset_character + peanuts_asset_animation_title split',
  'direct_source_assertion', 0, null, true, 'shared-db migration 20261225152203'
from pc_edges e
where not exists (
  select 1 from core.property_character_source_edge cur
  where cur.property_id = e.property_id and cur.character_id = e.character_id
    and cur.licensor_id = e.licensor_id and cur.source_system = 'peanuts'
    and cur.evidence_kind = 'direct_source_assertion' and cur.is_current
);

insert into core.property_character_associations (property_id, character_id, is_current)
select distinct e.property_id, e.character_id, true
from core.property_character_source_edge e
join core.licensor l on l.id = e.licensor_id and l.code = 'PN'
where e.source_system = 'peanuts' and e.evidence_kind = 'direct_source_assertion' and e.is_current
  and not exists (
    select 1 from core.property_character_associations a
    where a.property_id = e.property_id and a.character_id = e.character_id
  );

with pn as (select id from core.licensor where code = 'PN'),
pn_cap as (
  select id from plm.peanuts_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
),
pn_asset_prop as (
  select distinct
    pa.style_guide_key,
    case when exists (
      select 1 from plm.peanuts_asset_animation_title paat
      where paat.capture_id = pa.capture_id and paat.source_object_id = pa.source_object_id
    ) then 'bb313a7c-9cad-42fd-b6f5-5ce3b1f1f231'::uuid
    else '4a9b6b9b-7f12-45fa-b901-5cc274a6e4b0'::uuid end as property_id
  from pn_cap cap
  join plm.peanuts_asset pa on pa.capture_id = cap.id
  where btrim(coalesce(pa.style_guide_key, '')) <> ''
),
psg_edges as (
  select distinct on (p.id, sg.id, p.licensor_id)
    p.id as property_id, sg.id as style_guide_id, p.licensor_id,
    p.id::text || ':' || ap.style_guide_key as source_id
  from pn_asset_prop ap
  join core.property p on p.id = ap.property_id
  join pn on pn.id = p.licensor_id
  join core.taxonomy_source_ref rs
    on rs.entity_schema = 'core' and rs.entity_table = 'style_guide'
   and rs.source_table = 'plm.peanuts_style_guide' and rs.source_id = ap.style_guide_key and rs.missing_since is null
  join core.style_guide sg on sg.id = rs.entity_id and sg.licensor_id = p.licensor_id
  order by p.id, sg.id, p.licensor_id
)
insert into core.property_style_guide_source_edge (
  property_id, style_guide_id, licensor_id, source_system, source_id,
  source_evidence, evidence_kind,
  observation_count, confidence, is_current, created_by
)
select
  e.property_id, e.style_guide_id, e.licensor_id, 'peanuts', e.source_id,
  'plm.peanuts_asset + peanuts_asset_animation_title split',
  'direct_source_assertion', 0, null, true, 'shared-db migration 20261225152203'
from psg_edges e
where not exists (
  select 1 from core.property_style_guide_source_edge cur
  where cur.property_id = e.property_id and cur.style_guide_id = e.style_guide_id
    and cur.licensor_id = e.licensor_id and cur.source_system = 'peanuts'
    and cur.evidence_kind = 'direct_source_assertion' and cur.is_current
);

insert into core.property_style_guide (property_id, style_guide_id, is_current)
select distinct e.property_id, e.style_guide_id, true
from core.property_style_guide_source_edge e
join core.licensor l on l.id = e.licensor_id and l.code = 'PN'
where e.source_system = 'peanuts' and e.evidence_kind = 'direct_source_assertion' and e.is_current
  and not exists (
    select 1 from core.property_style_guide a
    where a.property_id = e.property_id and a.style_guide_id = e.style_guide_id
  );

-- 4d. Peanuts style_guide_character (1,046 asset-derived direct associations)
with pn as (select id from core.licensor where code = 'PN'),
pn_cap as (
  select id from plm.peanuts_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
),
sgc_edges as (
  select distinct on (sg.id, ch.id, sg.licensor_id)
    sg.id as style_guide_id, ch.id as character_id, sg.licensor_id,
    sgc.style_guide_key || ':' || sgc.character_key as source_id
  from pn_cap cap
  cross join pn
  join plm.peanuts_style_guide_character sgc on sgc.capture_id = cap.id
  join core.taxonomy_source_ref rs
    on rs.entity_schema = 'core' and rs.entity_table = 'style_guide'
   and rs.source_table = 'plm.peanuts_style_guide' and rs.source_id = sgc.style_guide_key and rs.missing_since is null
  join core.style_guide sg on sg.id = rs.entity_id and sg.licensor_id = pn.id
  join core.taxonomy_source_ref rc
    on rc.entity_schema = 'core' and rc.entity_table = 'character'
   and rc.source_table = 'plm.peanuts_character' and rc.source_id = sgc.character_key and rc.missing_since is null
  join core.character ch on ch.id = rc.entity_id and ch.licensor_id = pn.id
  order by sg.id, ch.id, sg.licensor_id
)
insert into core.style_guide_character_source_edge (
  style_guide_id, character_id, licensor_id, source_system, source_id,
  source_evidence, evidence_kind,
  observation_count, confidence, is_current, created_by
)
select
  e.style_guide_id, e.character_id, e.licensor_id, 'peanuts', e.source_id,
  'plm.peanuts_style_guide_character',
  'direct_source_assertion', 0, null, true, 'shared-db migration 20261225152203'
from sgc_edges e
where not exists (
  select 1 from core.style_guide_character_source_edge cur
  where cur.style_guide_id = e.style_guide_id and cur.character_id = e.character_id
    and cur.licensor_id = e.licensor_id and cur.source_system = 'peanuts'
    and cur.evidence_kind = 'direct_source_assertion' and cur.is_current
);

insert into core.style_guide_character (style_guide_id, character_id, is_current)
select distinct e.style_guide_id, e.character_id, true
from core.style_guide_character_source_edge e
join core.licensor l on l.id = e.licensor_id and l.code = 'PN'
where e.source_system = 'peanuts' and e.evidence_kind = 'direct_source_assertion' and e.is_current
  and not exists (
    select 1 from core.style_guide_character a
    where a.style_guide_id = e.style_guide_id and a.character_id = e.character_id
  );

-- ============================================================================
-- 5. SM (Sesame Workshop, active property 6467088e-535e-4356-af94-a5e942f8063e)
-- ============================================================================
with sm as (select id from core.licensor where code = 'SM'),
sm_cap as (
  select id from plm.sesame_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
),
missing_chars as (
  select distinct on (lower(btrim(sc.value_label)))
    sm.id as licensor_id, btrim(sc.value_label) as char_name
  from sm_cap cap
  cross join sm
  join plm.sesame_character sc on sc.capture_id = cap.id
  where btrim(coalesce(sc.value_label, '')) <> ''
    and not exists (
      select 1 from core.character cc
      where cc.licensor_id = sm.id and lower(btrim(cc.name)) = lower(btrim(sc.value_label))
        and coalesce(cc.status::text, '') not in ('archived', 'deleted')
    )
  order by lower(btrim(sc.value_label)), (sc.field_generation = 'current') desc, sc.asset_count desc nulls last
)
insert into core.character (licensor_id, name, status, metadata)
select mc.licensor_id, mc.char_name, 'active',
  jsonb_build_object('source', 'sesame_netx', 'issue', 'popcre/shared-db#7232')
from missing_chars mc;

with sm as (select id from core.licensor where code = 'SM'),
sm_cap as (
  select id from plm.sesame_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
),
dedup_sc as (
  select distinct on (sc.value_key)
    sc.value_key, sc.value_label, sc.field_generation
  from sm_cap cap
  join plm.sesame_character sc on sc.capture_id = cap.id
  order by sc.value_key, (sc.field_generation = 'current') desc
)
insert into core.taxonomy_source_ref (
  entity_schema, entity_table, entity_id,
  source_system, source_table, source_id,
  source_licensor_id, first_seen_at, last_seen_at
)
select
  'core', 'character', cc.id,
  'sesame_netx', 'plm.sesame_character', ds.value_key,
  sm.id, now(), now()
from dedup_sc ds
cross join sm
join core.character cc
  on cc.licensor_id = sm.id and lower(btrim(cc.name)) = lower(btrim(ds.value_label))
 and coalesce(cc.status::text, '') not in ('archived', 'deleted')
where not exists (
  select 1 from core.taxonomy_source_ref r
  where r.source_system = 'sesame_netx' and r.source_table = 'plm.sesame_character' and r.source_id = ds.value_key
)
on conflict (source_system, source_table, source_id) do nothing;

with sm as (select id from core.licensor where code = 'SM'),
sm_prop as (
  select p.id as property_id, p.licensor_id
  from core.property p join sm on sm.id = p.licensor_id
  where p.id = '6467088e-535e-4356-af94-a5e942f8063e'::uuid and p.status = 'active'
),
sm_cap as (
  select id from plm.sesame_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
),
sm_pc as (
  select distinct on (sp.property_id, cc.id, sp.licensor_id)
    sp.property_id, cc.id as character_id, sp.licensor_id,
    sp.property_id::text || ':' || sc.value_key as source_id
  from sm_cap cap
  cross join sm_prop sp
  join plm.sesame_character sc on sc.capture_id = cap.id
  join core.taxonomy_source_ref rc
    on rc.entity_schema = 'core' and rc.entity_table = 'character'
   and rc.source_system = 'sesame_netx' and rc.source_table = 'plm.sesame_character'
   and rc.source_id = sc.value_key and rc.missing_since is null
  join core.character cc on cc.id = rc.entity_id and cc.licensor_id = sp.licensor_id
  order by sp.property_id, cc.id, sp.licensor_id, (sc.field_generation = 'current') desc
)
insert into core.property_character_source_edge (
  property_id, character_id, licensor_id, source_system, source_id,
  source_evidence, evidence_kind,
  observation_count, confidence, is_current, created_by
)
select
  e.property_id, e.character_id, e.licensor_id, 'sesame_netx', e.source_id,
  'plm.sesame_character + sesame_submission_property_option (single active property)',
  'direct_source_assertion', 0, null, true, 'shared-db migration 20261225152203'
from sm_pc e
where not exists (
  select 1 from core.property_character_source_edge cur
  where cur.property_id = e.property_id and cur.character_id = e.character_id
    and cur.licensor_id = e.licensor_id and cur.source_system = 'sesame_netx'
    and cur.evidence_kind = 'direct_source_assertion' and cur.is_current
);

insert into core.property_character_associations (property_id, character_id, is_current)
select distinct e.property_id, e.character_id, true
from core.property_character_source_edge e
join core.licensor l on l.id = e.licensor_id and l.code = 'SM'
where e.source_system = 'sesame_netx' and e.evidence_kind = 'direct_source_assertion' and e.is_current
  and not exists (
    select 1 from core.property_character_associations a
    where a.property_id = e.property_id and a.character_id = e.character_id
  );

with sm as (select id from core.licensor where code = 'SM'),
sm_cap as (
  select id from plm.sesame_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
)
insert into core.taxonomy_source_ref (
  entity_schema, entity_table, entity_id,
  source_system, source_table, source_id,
  source_licensor_id, first_seen_at, last_seen_at
)
select distinct on (ss.value_key)
  'core', 'style_guide', sg.id,
  'sesame_netx', 'plm.sesame_style_guide', ss.value_key,
  sm.id, now(), now()
from sm_cap cap
cross join sm
join plm.sesame_style_guide ss on ss.capture_id = cap.id
join core.style_guide sg
  on sg.licensor_id = sm.id and lower(btrim(sg.name)) = lower(btrim(ss.value_label)) and sg.status = 'active'
where not exists (
  select 1 from core.taxonomy_source_ref r
  where r.source_system = 'sesame_netx' and r.source_table = 'plm.sesame_style_guide' and r.source_id = ss.value_key
)
on conflict (source_system, source_table, source_id) do nothing;

with sm as (select id from core.licensor where code = 'SM'),
sm_prop as (
  select p.id as property_id, p.licensor_id
  from core.property p join sm on sm.id = p.licensor_id
  where p.id = '6467088e-535e-4356-af94-a5e942f8063e'::uuid and p.status = 'active'
),
sm_cap as (
  select id from plm.sesame_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
),
sm_psg as (
  select distinct on (sp.property_id, sg.id, sp.licensor_id)
    sp.property_id, sg.id as style_guide_id, sp.licensor_id,
    sp.property_id::text || ':' || ss.value_key as source_id
  from sm_cap cap
  cross join sm_prop sp
  join plm.sesame_style_guide ss on ss.capture_id = cap.id
  join core.taxonomy_source_ref rs
    on rs.entity_schema = 'core' and rs.entity_table = 'style_guide'
   and rs.source_system = 'sesame_netx' and rs.source_table = 'plm.sesame_style_guide'
   and rs.source_id = ss.value_key and rs.missing_since is null
  join core.style_guide sg on sg.id = rs.entity_id and sg.licensor_id = sp.licensor_id
  order by sp.property_id, sg.id, sp.licensor_id
)
insert into core.property_style_guide_source_edge (
  property_id, style_guide_id, licensor_id, source_system, source_id,
  source_evidence, evidence_kind,
  observation_count, confidence, is_current, created_by
)
select
  e.property_id, e.style_guide_id, e.licensor_id, 'sesame_netx', e.source_id,
  'plm.sesame_style_guide (single active property)',
  'direct_source_assertion', 0, null, true, 'shared-db migration 20261225152203'
from sm_psg e
where not exists (
  select 1 from core.property_style_guide_source_edge cur
  where cur.property_id = e.property_id and cur.style_guide_id = e.style_guide_id
    and cur.licensor_id = e.licensor_id and cur.source_system = 'sesame_netx'
    and cur.evidence_kind = 'direct_source_assertion' and cur.is_current
);

insert into core.property_style_guide (property_id, style_guide_id, is_current)
select distinct e.property_id, e.style_guide_id, true
from core.property_style_guide_source_edge e
join core.licensor l on l.id = e.licensor_id and l.code = 'SM'
where e.source_system = 'sesame_netx' and e.evidence_kind = 'direct_source_assertion' and e.is_current
  and not exists (
    select 1 from core.property_style_guide a
    where a.property_id = e.property_id and a.style_guide_id = e.style_guide_id
  );

with sm as (select id from core.licensor where code = 'SM'),
sm_cap as (
  select id from plm.sesame_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
),
sm_sgc as (
  select distinct on (sg.id, ch.id, sg.licensor_id)
    sg.id as style_guide_id, ch.id as character_id, sg.licensor_id,
    sgc.guide_value_key || ':' || sgc.character_value_key as source_id
  from sm_cap cap
  cross join sm
  join plm.sesame_style_guide_character sgc on sgc.capture_id = cap.id
  join core.taxonomy_source_ref rs
    on rs.entity_schema = 'core' and rs.entity_table = 'style_guide'
   and rs.source_system = 'sesame_netx' and rs.source_table = 'plm.sesame_style_guide'
   and rs.source_id = sgc.guide_value_key and rs.missing_since is null
  join core.style_guide sg on sg.id = rs.entity_id and sg.licensor_id = sm.id
  join core.taxonomy_source_ref rc
    on rc.entity_schema = 'core' and rc.entity_table = 'character'
   and rc.source_system = 'sesame_netx' and rc.source_table = 'plm.sesame_character'
   and rc.source_id = sgc.character_value_key and rc.missing_since is null
  join core.character ch on ch.id = rc.entity_id and ch.licensor_id = sm.id
  order by sg.id, ch.id, sg.licensor_id
)
insert into core.style_guide_character_source_edge (
  style_guide_id, character_id, licensor_id, source_system, source_id,
  source_evidence, evidence_kind,
  observation_count, confidence, is_current, created_by
)
select
  e.style_guide_id, e.character_id, e.licensor_id, 'sesame_netx', e.source_id,
  'plm.sesame_style_guide_character',
  'direct_source_assertion', 0, null, true, 'shared-db migration 20261225152203'
from sm_sgc e
where not exists (
  select 1 from core.style_guide_character_source_edge cur
  where cur.style_guide_id = e.style_guide_id and cur.character_id = e.character_id
    and cur.licensor_id = e.licensor_id and cur.source_system = 'sesame_netx'
    and cur.evidence_kind = 'direct_source_assertion' and cur.is_current
);

insert into core.style_guide_character (style_guide_id, character_id, is_current)
select distinct e.style_guide_id, e.character_id, true
from core.style_guide_character_source_edge e
join core.licensor l on l.id = e.licensor_id and l.code = 'SM'
where e.source_system = 'sesame_netx' and e.evidence_kind = 'direct_source_assertion' and e.is_current
  and not exists (
    select 1 from core.style_guide_character a
    where a.style_guide_id = e.style_guide_id and a.character_id = e.character_id
  );

-- ============================================================================
-- 6. SS (WildBrain / Strawberry Shortcake, c3110bab-f308-43b5-bcd2-025fe978650a)
-- ============================================================================
with ss as (select id from core.licensor where code = 'SS'),
ss_cap as (
  select id from plm.wildbrain_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
),
missing_chars as (
  select distinct on (lower(btrim(wc.character_label)))
    ss.id as licensor_id, btrim(wc.character_label) as char_name
  from ss_cap cap
  cross join ss
  join plm.wildbrain_character wc on wc.capture_id = cap.id
  where btrim(coalesce(wc.character_label, '')) <> ''
    and not exists (
      select 1 from core.taxonomy_source_ref rc
      where rc.entity_schema = 'core' and rc.entity_table = 'character'
        and rc.source_table = 'plm.wildbrain_character' and rc.source_id = wc.character_source_id and rc.missing_since is null
    )
    and not exists (
      select 1 from core.character cc
      where cc.licensor_id = ss.id and lower(btrim(cc.name)) = lower(btrim(wc.character_label))
        and coalesce(cc.status::text, '') not in ('archived', 'deleted')
    )
  order by lower(btrim(wc.character_label)), wc.character_source_id
)
insert into core.character (licensor_id, name, status, metadata)
select mc.licensor_id, mc.char_name, 'active',
  jsonb_build_object('source', 'wildbrain_tenovos', 'issue', 'popcre/shared-db#7232')
from missing_chars mc;

with ss as (select id from core.licensor where code = 'SS'),
ss_cap as (
  select id from plm.wildbrain_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
)
insert into core.taxonomy_source_ref (
  entity_schema, entity_table, entity_id,
  source_system, source_table, source_id,
  source_licensor_id, first_seen_at, last_seen_at
)
select distinct on (wc.character_source_id)
  'core', 'character', cc.id,
  'wildbrain_tenovos', 'plm.wildbrain_character', wc.character_source_id,
  ss.id, now(), now()
from ss_cap cap
cross join ss
join plm.wildbrain_character wc on wc.capture_id = cap.id
join core.character cc
  on cc.licensor_id = ss.id and lower(btrim(cc.name)) = lower(btrim(wc.character_label))
 and coalesce(cc.status::text, '') not in ('archived', 'deleted')
where not exists (
  select 1 from core.taxonomy_source_ref r
  where r.source_system = 'wildbrain_tenovos' and r.source_table = 'plm.wildbrain_character' and r.source_id = wc.character_source_id
)
on conflict (source_system, source_table, source_id) do nothing;

with ss as (select id from core.licensor where code = 'SS'),
ss_prop as (
  select p.id as property_id, p.licensor_id
  from core.property p join ss on ss.id = p.licensor_id
  where p.id = 'c3110bab-f308-43b5-bcd2-025fe978650a'::uuid and p.status = 'active'
),
ss_cap as (
  select id from plm.wildbrain_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
),
ss_pc as (
  select distinct on (sp.property_id, cc.id, sp.licensor_id)
    sp.property_id, cc.id as character_id, sp.licensor_id,
    sp.property_id::text || ':' || wc.character_source_id as source_id
  from ss_cap cap
  cross join ss_prop sp
  join plm.wildbrain_character wc on wc.capture_id = cap.id
  join core.taxonomy_source_ref rc
    on rc.entity_schema = 'core' and rc.entity_table = 'character'
   and rc.source_table = 'plm.wildbrain_character' and rc.source_id = wc.character_source_id and rc.missing_since is null
  join core.character cc on cc.id = rc.entity_id and cc.licensor_id = sp.licensor_id
  order by sp.property_id, cc.id, sp.licensor_id
)
insert into core.property_character_source_edge (
  property_id, character_id, licensor_id, source_system, source_id,
  source_evidence, evidence_kind,
  observation_count, confidence, is_current, created_by
)
select
  e.property_id, e.character_id, e.licensor_id, 'wildbrain_tenovos', e.source_id,
  'plm.wildbrain_character (single active property)',
  'direct_source_assertion', 0, null, true, 'shared-db migration 20261225152203'
from ss_pc e
where not exists (
  select 1 from core.property_character_source_edge cur
  where cur.property_id = e.property_id and cur.character_id = e.character_id
    and cur.licensor_id = e.licensor_id and cur.source_system = 'wildbrain_tenovos'
    and cur.evidence_kind = 'direct_source_assertion' and cur.is_current
);

insert into core.property_character_associations (property_id, character_id, is_current)
select distinct e.property_id, e.character_id, true
from core.property_character_source_edge e
join core.licensor l on l.id = e.licensor_id and l.code = 'SS'
where e.source_system = 'wildbrain_tenovos' and e.evidence_kind = 'direct_source_assertion' and e.is_current
  and not exists (
    select 1 from core.property_character_associations a
    where a.property_id = e.property_id and a.character_id = e.character_id
  );

with ss as (select id from core.licensor where code = 'SS'),
ss_cap as (
  select id from plm.wildbrain_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
)
insert into core.taxonomy_source_ref (
  entity_schema, entity_table, entity_id,
  source_system, source_table, source_id,
  source_licensor_id, first_seen_at, last_seen_at
)
select distinct on (wg.guide_key)
  'core', 'style_guide', sg.id,
  'wildbrain_tenovos', 'plm.wildbrain_guide', wg.guide_key,
  ss.id, now(), now()
from ss_cap cap
cross join ss
join plm.wildbrain_guide wg on wg.capture_id = cap.id
join core.style_guide sg
  on sg.licensor_id = ss.id and lower(btrim(sg.name)) = lower(btrim(wg.guide_label)) and sg.status = 'active'
where not exists (
  select 1 from core.taxonomy_source_ref r
  where r.source_system = 'wildbrain_tenovos' and r.source_table = 'plm.wildbrain_guide' and r.source_id = wg.guide_key
)
on conflict (source_system, source_table, source_id) do nothing;

with ss as (select id from core.licensor where code = 'SS'),
ss_prop as (
  select p.id as property_id, p.licensor_id
  from core.property p join ss on ss.id = p.licensor_id
  where p.id = 'c3110bab-f308-43b5-bcd2-025fe978650a'::uuid and p.status = 'active'
),
ss_cap as (
  select id from plm.wildbrain_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
),
ss_psg as (
  select distinct on (sp.property_id, sg.id, sp.licensor_id)
    sp.property_id, sg.id as style_guide_id, sp.licensor_id,
    sp.property_id::text || ':' || wg.guide_key as source_id
  from ss_cap cap
  cross join ss_prop sp
  join plm.wildbrain_guide wg on wg.capture_id = cap.id
  join core.taxonomy_source_ref rs
    on rs.entity_schema = 'core' and rs.entity_table = 'style_guide'
   and rs.source_system = 'wildbrain_tenovos' and rs.source_table = 'plm.wildbrain_guide'
   and rs.source_id = wg.guide_key and rs.missing_since is null
  join core.style_guide sg on sg.id = rs.entity_id and sg.licensor_id = sp.licensor_id
  order by sp.property_id, sg.id, sp.licensor_id
)
insert into core.property_style_guide_source_edge (
  property_id, style_guide_id, licensor_id, source_system, source_id,
  source_evidence, evidence_kind,
  observation_count, confidence, is_current, created_by
)
select
  e.property_id, e.style_guide_id, e.licensor_id, 'wildbrain_tenovos', e.source_id,
  'plm.wildbrain_guide (single active property)',
  'direct_source_assertion', 0, null, true, 'shared-db migration 20261225152203'
from ss_psg e
where not exists (
  select 1 from core.property_style_guide_source_edge cur
  where cur.property_id = e.property_id and cur.style_guide_id = e.style_guide_id
    and cur.licensor_id = e.licensor_id and cur.source_system = 'wildbrain_tenovos'
    and cur.evidence_kind = 'direct_source_assertion' and cur.is_current
);

insert into core.property_style_guide (property_id, style_guide_id, is_current)
select distinct e.property_id, e.style_guide_id, true
from core.property_style_guide_source_edge e
join core.licensor l on l.id = e.licensor_id and l.code = 'SS'
where e.source_system = 'wildbrain_tenovos' and e.evidence_kind = 'direct_source_assertion' and e.is_current
  and not exists (
    select 1 from core.property_style_guide a
    where a.property_id = e.property_id and a.style_guide_id = e.style_guide_id
  );

with ss as (select id from core.licensor where code = 'SS'),
ss_cap as (
  select id from plm.wildbrain_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
),
ss_sgc as (
  select distinct on (sg.id, ch.id, sg.licensor_id)
    sg.id as style_guide_id, ch.id as character_id, sg.licensor_id,
    wag.guide_key || ':' || wac.character_source_id as source_id
  from ss_cap cap
  cross join ss
  join plm.wildbrain_asset_guide wag on wag.capture_id = cap.id
  join plm.wildbrain_asset_character wac on wac.capture_id = wag.capture_id and wac.asset_source_id = wag.asset_source_id
  join core.taxonomy_source_ref rs
    on rs.entity_schema = 'core' and rs.entity_table = 'style_guide'
   and rs.source_system = 'wildbrain_tenovos' and rs.source_table = 'plm.wildbrain_guide'
   and rs.source_id = wag.guide_key and rs.missing_since is null
  join core.style_guide sg on sg.id = rs.entity_id and sg.licensor_id = ss.id
  join core.taxonomy_source_ref rc
    on rc.entity_schema = 'core' and rc.entity_table = 'character'
   and rc.source_table = 'plm.wildbrain_character' and rc.source_id = wac.character_source_id and rc.missing_since is null
  join core.character ch on ch.id = rc.entity_id and ch.licensor_id = ss.id
  order by sg.id, ch.id, sg.licensor_id
)
insert into core.style_guide_character_source_edge (
  style_guide_id, character_id, licensor_id, source_system, source_id,
  source_evidence, evidence_kind,
  observation_count, confidence, is_current, created_by
)
select
  e.style_guide_id, e.character_id, e.licensor_id, 'wildbrain_tenovos', e.source_id,
  'plm.wildbrain_asset_guide + wildbrain_asset_character',
  'direct_source_assertion', 0, null, true, 'shared-db migration 20261225152203'
from ss_sgc e
where not exists (
  select 1 from core.style_guide_character_source_edge cur
  where cur.style_guide_id = e.style_guide_id and cur.character_id = e.character_id
    and cur.licensor_id = e.licensor_id and cur.source_system = 'wildbrain_tenovos'
    and cur.evidence_kind = 'direct_source_assertion' and cur.is_current
);

insert into core.style_guide_character (style_guide_id, character_id, is_current)
select distinct e.style_guide_id, e.character_id, true
from core.style_guide_character_source_edge e
join core.licensor l on l.id = e.licensor_id and l.code = 'SS'
where e.source_system = 'wildbrain_tenovos' and e.evidence_kind = 'direct_source_assertion' and e.is_current
  and not exists (
    select 1 from core.style_guide_character a
    where a.style_guide_id = e.style_guide_id and a.character_id = e.character_id
  );

-- ============================================================================
-- 7. DY / MV / SW DCP Vault tile index (single-studio dam_paths only)
-- ============================================================================
with dcp_cap as (
  select id from plm.dcp_tile_style_guide_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
),
clean_paths as (
  select
    l.dam_path,
    min(l.studio_bucket) as studio_bucket,
    min(btrim(l.guide_title)) as guide_title
  from dcp_cap cap
  join plm.dcp_tile_style_guide_link l on l.capture_id = cap.id
  where l.studio_bucket in ('disney', 'marvel', 'lucasfilm')
  group by l.dam_path
  having count(distinct l.studio_bucket) = 1
),
with_lic as (
  select cp.dam_path, cp.studio_bucket, cp.guide_title, lic.id as licensor_id
  from clean_paths cp
  join core.licensor lic
    on lic.code = case cp.studio_bucket when 'disney' then 'DY' when 'marvel' then 'MV' when 'lucasfilm' then 'SW' end
)
insert into core.style_guide (licensor_id, name, status, metadata)
select distinct on (wl.licensor_id, lower(wl.guide_title))
  wl.licensor_id, wl.guide_title, 'active',
  jsonb_build_object('source', wl.studio_bucket || '_dcpvault', 'issue', 'popcre/shared-db#7232')
from with_lic wl
where not exists (
  select 1 from core.style_guide ex
  where ex.licensor_id = wl.licensor_id and lower(btrim(ex.name)) = lower(wl.guide_title)
)
order by wl.licensor_id, lower(wl.guide_title), wl.dam_path
on conflict (licensor_id, name) do nothing;

with dcp_cap as (
  select id from plm.dcp_tile_style_guide_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
),
clean_paths as (
  select
    l.dam_path,
    min(l.studio_bucket) as studio_bucket,
    min(btrim(l.guide_title)) as guide_title
  from dcp_cap cap
  join plm.dcp_tile_style_guide_link l on l.capture_id = cap.id
  where l.studio_bucket in ('disney', 'marvel', 'lucasfilm')
  group by l.dam_path
  having count(distinct l.studio_bucket) = 1
)
insert into core.taxonomy_source_ref (
  entity_schema, entity_table, entity_id,
  source_system, source_table, source_id,
  source_licensor_id, first_seen_at, last_seen_at
)
select distinct on (cp.studio_bucket, cp.dam_path)
  'core', 'style_guide', sg.id,
  cp.studio_bucket || '_dcpvault', 'plm.dcp_tile_style_guide_link', cp.dam_path,
  lic.id, now(), now()
from clean_paths cp
join core.licensor lic
  on lic.code = case cp.studio_bucket when 'disney' then 'DY' when 'marvel' then 'MV' when 'lucasfilm' then 'SW' end
join core.style_guide sg
  on sg.licensor_id = lic.id and lower(btrim(sg.name)) = lower(cp.guide_title)
where not exists (
  select 1 from core.taxonomy_source_ref r
  where r.source_system = cp.studio_bucket || '_dcpvault'
    and r.source_table = 'plm.dcp_tile_style_guide_link'
    and r.source_id = cp.dam_path
)
on conflict (source_system, source_table, source_id) do nothing;

with dcp_cap as (
  select id from plm.dcp_tile_style_guide_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
),
tile_props (tile_slug_md5, lic_code, property_id) as (
  values
  ('72858d1af3c55029d5dc0bf1a77b6d9e', 'DY', 'b3486141-9ed4-40f5-9aec-878f48a1ff16'::uuid)
),
psg_edges as (
  select distinct on (tp.property_id, sg.id, lic.id)
    tp.property_id, sg.id as style_guide_id, lic.id as licensor_id,
    l.studio_bucket || ':' || l.dam_path as source_id
  from dcp_cap cap
  join plm.dcp_tile_style_guide_link l on l.capture_id = cap.id
  join tile_props tp on tp.tile_slug_md5 = md5(l.tile_slug)
  join core.licensor lic on lic.code = tp.lic_code
  join core.property p on p.id = tp.property_id and p.licensor_id = lic.id
  join core.style_guide sg on sg.licensor_id = lic.id and lower(btrim(sg.name)) = lower(btrim(l.guide_title))
  where l.dam_path in (
    select l2.dam_path from plm.dcp_tile_style_guide_link l2
    where l2.capture_id = cap.id
    group by l2.dam_path having count(distinct l2.studio_bucket) = 1
  )
  order by tp.property_id, sg.id, lic.id
)
insert into core.property_style_guide_source_edge (
  property_id, style_guide_id, licensor_id, source_system, source_id,
  source_evidence, evidence_kind,
  observation_count, confidence, is_current, created_by
)
select
  e.property_id, e.style_guide_id, e.licensor_id, 'disney_dcpvault', e.source_id,
  'plm.dcp_tile_style_guide_link (exact property tile)',
  'direct_source_assertion', 0, null, true, 'shared-db migration 20261225152203'
from psg_edges e
where not exists (
  select 1 from core.property_style_guide_source_edge cur
  where cur.property_id = e.property_id and cur.style_guide_id = e.style_guide_id
    and cur.licensor_id = e.licensor_id and cur.source_system = 'disney_dcpvault'
    and cur.evidence_kind = 'direct_source_assertion' and cur.is_current
);

insert into core.property_style_guide (property_id, style_guide_id, is_current)
select distinct e.property_id, e.style_guide_id, true
from core.property_style_guide_source_edge e
where e.source_system = 'disney_dcpvault' and e.evidence_kind = 'direct_source_assertion' and e.is_current
  and not exists (
    select 1 from core.property_style_guide a
    where a.property_id = e.property_id and a.style_guide_id = e.style_guide_id
  );

-- ============================================================================
-- 8. WB (Warner Bros. STARLABS 2.0): strictly active licensed property UUIDs
-- ============================================================================
with wb as (select id from core.licensor where code = 'WB'),
wb_cap as (
  select id from plm.wb_starlabs2_delta_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
),
wb_prop_map (property_id, property_uuid) as (
  values
  ('68d489ac-7568-4e17-b027-ffa0a71b6ce3'::uuid, 'e01f0a1f-0ca6-42ac-8e9d-8e5e50421631'),
  ('7536e022-4b0c-4975-9ceb-203e4ac428e6'::uuid, '75d12b11-29d8-4387-9342-f6276a4386d4'),
  ('b4f84a15-e844-4483-8852-dca8d9c8a04e'::uuid, '09f2c46b-964c-433b-a13f-c55fee770494'),
  ('95c1c2a5-da7b-4e69-b275-bc57e0298396'::uuid, '1f8bfaa9-24bc-4234-9340-df435aed6759'),
  ('81d51de1-6ad8-45f2-889f-6b27a10faece'::uuid, 'a81bbbdb-4c1d-407c-af82-0f8486196d0f'),
  ('f3633fcf-6356-481f-892c-7cbd71986c05'::uuid, 'a1874fa3-57f5-43be-8c50-ee099738c488'),
  ('3083bfc5-3c2c-463b-b91c-ee95e3fa415c'::uuid, '582035ee-5850-4df7-aa59-1f858212f025'),
  ('fe333f34-e6e9-4b13-af25-358a1d7f7d27'::uuid, '39b04e21-452f-4e5f-838a-7a9b2ce9935f'),
  ('73bb29f4-db28-4074-8d7f-3fd6e943ec6b'::uuid, '4b818702-bba6-4848-9bff-f49cd7071811'),
  ('7d398a00-0bb6-45ca-97f1-ea81c978bc4b'::uuid, 'b8807601-4ea7-4b8b-be33-d9e190ebb39d'),
  ('0c1fc67f-9e9c-4811-8d4c-5e5a0abda596'::uuid, 'e6ca2efa-4086-43c7-9885-fe092cdb8523'),
  ('4e41dcdf-a2cb-4ddd-ad03-f447ab73615a'::uuid, 'df1d2e6a-1d20-49e9-b6b9-26d7c0fd9a5d'),
  ('3559b3bc-6081-453a-b7de-abccd75e744e'::uuid, 'd34589c0-3a64-4f1a-9937-a79a1490e7d4'),
  ('01e61839-32ad-4eaf-b9e4-14b97cbd86b1'::uuid, 'd6b6656e-8f28-4431-a955-d74762ee1105'),
  ('a265ad05-0b9e-4cc7-8cb4-1b5e8f7c5ed1'::uuid, '65efa063-7947-422b-9d68-6cc8bd983bcc'),
  ('0d390b7e-9fdb-4386-8a1b-b5e68ca37ff7'::uuid, 'd9ce0e26-f9c8-4919-a190-876124d654c6'),
  ('09ea2689-40d5-4a5b-90ee-4b44c5453f69'::uuid, '47b51c4c-7932-49fb-9841-3688ec1c1750'),
  ('3577f4c0-e900-45e8-aecc-89d4eac0bd6f'::uuid, 'cd620d1a-57a0-43c5-961d-a267017b0e45'),
  ('c8d1dd59-7c9a-4a58-ac46-63789df04286'::uuid, 'da499469-a4d3-42a7-9916-77a9bb6f06bd'),
  ('05017d26-20b7-445b-b747-4233599479c8'::uuid, 'ac2ac2e8-f392-4d8e-a085-d58e6d8d415e'),
  ('cb0e8c79-3642-4c2a-8f3f-90514ef596b2'::uuid, '5727fc93-bdf9-4a99-a776-0a1b05129422'),
  ('6055985e-85fc-4417-af89-eeda96036e47'::uuid, '8f237a4f-1db7-45c1-9d66-269c3a5f5d70'),
  ('6894b647-b4b0-45b3-8f5f-8490044c9221'::uuid, '80c13597-3a4e-40c3-a3f0-6383c0e2103d'),
  ('be51fe30-87a9-409e-bf62-43d5c18e039f'::uuid, '90b93c4e-93c7-46ab-a127-99cf146f87ab'),
  ('11fbb138-f95b-4dfb-a219-7d8fde689c3a'::uuid, 'fec78022-d386-4129-b817-205c57e20fdf'),
  ('921fe41b-2550-46d4-8480-a80a109a6fdc'::uuid, 'eedf2e9e-3557-43a8-b7fd-7b9eade2f724'),
  ('5c3926e5-2287-4ee1-9c7e-37bcf4cdd4b1'::uuid, 'c9cd6357-afc8-4ae0-9046-75eccf5625a5'),
  ('af2690d5-9cbc-4fc0-9c14-3361c2ad35f6'::uuid, 'b27e1d9e-6c78-48f2-aaea-17db29521142'),
  ('789d452a-c928-4930-81fd-34806051de39'::uuid, '9aa62e28-ef77-4812-ae03-c3e07d9e502c'),
  ('88bbf618-68aa-4442-a0f1-ce04932a6dbd'::uuid, 'ff5dc36a-031f-48e6-ac57-9bcf06608b4c'),
  ('8ae9acd3-fdfb-4935-981f-90c91f13fb43'::uuid, '4b2fecfa-9a92-4b0b-83d4-99789d6bcdc9'),
  ('462b92c4-070f-4cd5-9f44-9cbd3e5fb27e'::uuid, '4f9ff209-95f6-494b-a646-ee75b8829d80'),
  ('41d6ce7c-f996-4d24-ba8c-a4b96d0ba010'::uuid, 'a062d1fb-3e76-499c-9c2a-4f32d1dbc4d0'),
  ('891c552f-0875-4a90-9b3b-7543331f6f7c'::uuid, 'acead133-c8da-4d20-8762-f7b0ee5a9b2f'),
  ('b2bf31a7-f69a-46c8-8819-eda0605dc07a'::uuid, '4e9997e0-0951-409d-81a8-24acf671d7d7'),
  ('c0873079-36a4-4ab1-9aa0-1e8bedc6b274'::uuid, 'e620b231-1d1c-4196-b0d1-47d51c013be4'),
  ('c0873079-36a4-4ab1-9aa0-1e8bedc6b274'::uuid, '09e9ade4-4f3f-4a87-a273-465c0bcdeaf0'),
  ('c0873079-36a4-4ab1-9aa0-1e8bedc6b274'::uuid, 'e85f27f8-6368-40dd-9601-28dc8582bb6b'),
  ('7bdd3e50-e0bb-470e-9479-28f2ace5fe88'::uuid, '5c56e057-3c94-4fdb-9bc4-8203eed27ce2'),
  ('789246d1-d721-40fb-97b6-ecfc73c3e2a3'::uuid, 'ff8802e7-88b4-4719-b1a7-255e87aa643f'),
  ('789246d1-d721-40fb-97b6-ecfc73c3e2a3'::uuid, '2fa6e1b9-b893-49d4-9173-9f76963b3221'),
  ('9e37d341-ecaf-42ae-b990-788d8c02e72e'::uuid, 'd28daf47-ff35-4d5a-84fe-232c9b141ba3'),
  ('72e026f2-e0ca-4fe8-b96d-4090519e47c6'::uuid, 'dea50cdb-27d0-4083-a51b-bd1cf906365c'),
  ('a2fd8bd6-2db3-4648-ba6d-03b26c951904'::uuid, '92aaa08b-377a-4ff0-853b-fe95e2f4ddde'),
  ('0e91fc60-b4a5-4d27-aed7-1c65aaa075f8'::uuid, '32abfd9e-09cc-4261-a96f-b905be158fd3'),
  ('8218937e-1417-4416-9e3f-8987f04f09b9'::uuid, '8bc77ac3-ffe7-4884-984e-7becf71a4775'),
  ('9981838d-f7b5-491a-bf4b-7b994ba3ef41'::uuid, 'a2770883-f58b-4735-a41e-b816ad17b914'),
  ('8e23f07e-2e09-4303-b451-8326654a3224'::uuid, '415c6fe7-e5a7-4505-a1e8-e2b91abb423c'),
  ('6d5c880c-7402-4fc8-8eee-581f368873db'::uuid, '570527c9-c093-4ef9-8dff-89a2bfd43d82'),
  ('f886b697-8e88-4a48-896a-261a5dac393e'::uuid, '11dac8ce-e6dd-4ed1-a8e4-672bb98f3517'),
  ('158e853d-81e3-4061-a72b-5f885e278163'::uuid, '7ad5ffb3-acb6-4cec-a8c2-e02b651c40b8'),
  ('6035073f-3993-45b1-baa9-594db3b634da'::uuid, 'e38f70b8-0226-4ae4-81d2-7ea11f5e74de'),
  ('7461672c-05ff-4291-8eed-2a06d8be38eb'::uuid, 'dfd25b62-95d4-48e8-bfe0-b9adcb74501a'),
  ('387bd16b-3cfe-4aec-b2d6-0550e7a3a54c'::uuid, '0d6d83de-3d34-4971-bd0e-2ad8f6b0052c'),
  ('5a4a88ac-5064-4b36-863f-666c56849ead'::uuid, '243bca35-e435-4a7d-b18f-7e54f9d56c6d')
),
missing_chars as (
  select distinct on (lower(btrim(pc.character_title)))
    wb.id as licensor_id, btrim(pc.character_title) as char_name
  from wb_cap cap
  cross join wb
  join plm.wb_starlabs2_property_character pc on pc.capture_id = cap.id
  join wb_prop_map pm on pm.property_uuid = pc.property_uuid
  where btrim(coalesce(pc.character_title, '')) <> ''
    and not exists (
      select 1 from core.character cc
      where cc.licensor_id = wb.id and lower(btrim(cc.name)) = lower(btrim(pc.character_title))
        and coalesce(cc.status::text, '') not in ('archived', 'deleted')
    )
  order by lower(btrim(pc.character_title)), pc.character_uuid
)
insert into core.character (licensor_id, name, status, metadata)
select mc.licensor_id, mc.char_name, 'active',
  jsonb_build_object('source', 'warner_starlabs2', 'issue', 'popcre/shared-db#7232')
from missing_chars mc;

with wb as (select id from core.licensor where code = 'WB'),
wb_cap as (
  select id from plm.wb_starlabs2_delta_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
),
wb_prop_map (property_id, property_uuid) as (
  values
  ('68d489ac-7568-4e17-b027-ffa0a71b6ce3'::uuid, 'e01f0a1f-0ca6-42ac-8e9d-8e5e50421631'),
  ('7536e022-4b0c-4975-9ceb-203e4ac428e6'::uuid, '75d12b11-29d8-4387-9342-f6276a4386d4'),
  ('b4f84a15-e844-4483-8852-dca8d9c8a04e'::uuid, '09f2c46b-964c-433b-a13f-c55fee770494'),
  ('95c1c2a5-da7b-4e69-b275-bc57e0298396'::uuid, '1f8bfaa9-24bc-4234-9340-df435aed6759'),
  ('81d51de1-6ad8-45f2-889f-6b27a10faece'::uuid, 'a81bbbdb-4c1d-407c-af82-0f8486196d0f'),
  ('f3633fcf-6356-481f-892c-7cbd71986c05'::uuid, 'a1874fa3-57f5-43be-8c50-ee099738c488'),
  ('3083bfc5-3c2c-463b-b91c-ee95e3fa415c'::uuid, '582035ee-5850-4df7-aa59-1f858212f025'),
  ('fe333f34-e6e9-4b13-af25-358a1d7f7d27'::uuid, '39b04e21-452f-4e5f-838a-7a9b2ce9935f'),
  ('73bb29f4-db28-4074-8d7f-3fd6e943ec6b'::uuid, '4b818702-bba6-4848-9bff-f49cd7071811'),
  ('7d398a00-0bb6-45ca-97f1-ea81c978bc4b'::uuid, 'b8807601-4ea7-4b8b-be33-d9e190ebb39d'),
  ('0c1fc67f-9e9c-4811-8d4c-5e5a0abda596'::uuid, 'e6ca2efa-4086-43c7-9885-fe092cdb8523'),
  ('4e41dcdf-a2cb-4ddd-ad03-f447ab73615a'::uuid, 'df1d2e6a-1d20-49e9-b6b9-26d7c0fd9a5d'),
  ('3559b3bc-6081-453a-b7de-abccd75e744e'::uuid, 'd34589c0-3a64-4f1a-9937-a79a1490e7d4'),
  ('01e61839-32ad-4eaf-b9e4-14b97cbd86b1'::uuid, 'd6b6656e-8f28-4431-a955-d74762ee1105'),
  ('a265ad05-0b9e-4cc7-8cb4-1b5e8f7c5ed1'::uuid, '65efa063-7947-422b-9d68-6cc8bd983bcc'),
  ('0d390b7e-9fdb-4386-8a1b-b5e68ca37ff7'::uuid, 'd9ce0e26-f9c8-4919-a190-876124d654c6'),
  ('09ea2689-40d5-4a5b-90ee-4b44c5453f69'::uuid, '47b51c4c-7932-49fb-9841-3688ec1c1750'),
  ('3577f4c0-e900-45e8-aecc-89d4eac0bd6f'::uuid, 'cd620d1a-57a0-43c5-961d-a267017b0e45'),
  ('c8d1dd59-7c9a-4a58-ac46-63789df04286'::uuid, 'da499469-a4d3-42a7-9916-77a9bb6f06bd'),
  ('05017d26-20b7-445b-b747-4233599479c8'::uuid, 'ac2ac2e8-f392-4d8e-a085-d58e6d8d415e'),
  ('cb0e8c79-3642-4c2a-8f3f-90514ef596b2'::uuid, '5727fc93-bdf9-4a99-a776-0a1b05129422'),
  ('6055985e-85fc-4417-af89-eeda96036e47'::uuid, '8f237a4f-1db7-45c1-9d66-269c3a5f5d70'),
  ('6894b647-b4b0-45b3-8f5f-8490044c9221'::uuid, '80c13597-3a4e-40c3-a3f0-6383c0e2103d'),
  ('be51fe30-87a9-409e-bf62-43d5c18e039f'::uuid, '90b93c4e-93c7-46ab-a127-99cf146f87ab'),
  ('11fbb138-f95b-4dfb-a219-7d8fde689c3a'::uuid, 'fec78022-d386-4129-b817-205c57e20fdf'),
  ('921fe41b-2550-46d4-8480-a80a109a6fdc'::uuid, 'eedf2e9e-3557-43a8-b7fd-7b9eade2f724'),
  ('5c3926e5-2287-4ee1-9c7e-37bcf4cdd4b1'::uuid, 'c9cd6357-afc8-4ae0-9046-75eccf5625a5'),
  ('af2690d5-9cbc-4fc0-9c14-3361c2ad35f6'::uuid, 'b27e1d9e-6c78-48f2-aaea-17db29521142'),
  ('789d452a-c928-4930-81fd-34806051de39'::uuid, '9aa62e28-ef77-4812-ae03-c3e07d9e502c'),
  ('88bbf618-68aa-4442-a0f1-ce04932a6dbd'::uuid, 'ff5dc36a-031f-48e6-ac57-9bcf06608b4c'),
  ('8ae9acd3-fdfb-4935-981f-90c91f13fb43'::uuid, '4b2fecfa-9a92-4b0b-83d4-99789d6bcdc9'),
  ('462b92c4-070f-4cd5-9f44-9cbd3e5fb27e'::uuid, '4f9ff209-95f6-494b-a646-ee75b8829d80'),
  ('41d6ce7c-f996-4d24-ba8c-a4b96d0ba010'::uuid, 'a062d1fb-3e76-499c-9c2a-4f32d1dbc4d0'),
  ('891c552f-0875-4a90-9b3b-7543331f6f7c'::uuid, 'acead133-c8da-4d20-8762-f7b0ee5a9b2f'),
  ('b2bf31a7-f69a-46c8-8819-eda0605dc07a'::uuid, '4e9997e0-0951-409d-81a8-24acf671d7d7'),
  ('c0873079-36a4-4ab1-9aa0-1e8bedc6b274'::uuid, 'e620b231-1d1c-4196-b0d1-47d51c013be4'),
  ('c0873079-36a4-4ab1-9aa0-1e8bedc6b274'::uuid, '09e9ade4-4f3f-4a87-a273-465c0bcdeaf0'),
  ('c0873079-36a4-4ab1-9aa0-1e8bedc6b274'::uuid, 'e85f27f8-6368-40dd-9601-28dc8582bb6b'),
  ('7bdd3e50-e0bb-470e-9479-28f2ace5fe88'::uuid, '5c56e057-3c94-4fdb-9bc4-8203eed27ce2'),
  ('789246d1-d721-40fb-97b6-ecfc73c3e2a3'::uuid, 'ff8802e7-88b4-4719-b1a7-255e87aa643f'),
  ('789246d1-d721-40fb-97b6-ecfc73c3e2a3'::uuid, '2fa6e1b9-b893-49d4-9173-9f76963b3221'),
  ('9e37d341-ecaf-42ae-b990-788d8c02e72e'::uuid, 'd28daf47-ff35-4d5a-84fe-232c9b141ba3'),
  ('72e026f2-e0ca-4fe8-b96d-4090519e47c6'::uuid, 'dea50cdb-27d0-4083-a51b-bd1cf906365c'),
  ('a2fd8bd6-2db3-4648-ba6d-03b26c951904'::uuid, '92aaa08b-377a-4ff0-853b-fe95e2f4ddde'),
  ('0e91fc60-b4a5-4d27-aed7-1c65aaa075f8'::uuid, '32abfd9e-09cc-4261-a96f-b905be158fd3'),
  ('8218937e-1417-4416-9e3f-8987f04f09b9'::uuid, '8bc77ac3-ffe7-4884-984e-7becf71a4775'),
  ('9981838d-f7b5-491a-bf4b-7b994ba3ef41'::uuid, 'a2770883-f58b-4735-a41e-b816ad17b914'),
  ('8e23f07e-2e09-4303-b451-8326654a3224'::uuid, '415c6fe7-e5a7-4505-a1e8-e2b91abb423c'),
  ('6d5c880c-7402-4fc8-8eee-581f368873db'::uuid, '570527c9-c093-4ef9-8dff-89a2bfd43d82'),
  ('f886b697-8e88-4a48-896a-261a5dac393e'::uuid, '11dac8ce-e6dd-4ed1-a8e4-672bb98f3517'),
  ('158e853d-81e3-4061-a72b-5f885e278163'::uuid, '7ad5ffb3-acb6-4cec-a8c2-e02b651c40b8'),
  ('6035073f-3993-45b1-baa9-594db3b634da'::uuid, 'e38f70b8-0226-4ae4-81d2-7ea11f5e74de'),
  ('7461672c-05ff-4291-8eed-2a06d8be38eb'::uuid, 'dfd25b62-95d4-48e8-bfe0-b9adcb74501a'),
  ('387bd16b-3cfe-4aec-b2d6-0550e7a3a54c'::uuid, '0d6d83de-3d34-4971-bd0e-2ad8f6b0052c'),
  ('5a4a88ac-5064-4b36-863f-666c56849ead'::uuid, '243bca35-e435-4a7d-b18f-7e54f9d56c6d')
)
insert into core.taxonomy_source_ref (
  entity_schema, entity_table, entity_id,
  source_system, source_table, source_id,
  source_licensor_id, first_seen_at, last_seen_at
)
select distinct on (pc.character_uuid)
  'core', 'character', cc.id,
  'warner_starlabs', 'plm.wb_starlabs2_property_character', pc.character_uuid,
  wb.id, now(), now()
from wb_cap cap
cross join wb
join plm.wb_starlabs2_property_character pc on pc.capture_id = cap.id
join wb_prop_map pm on pm.property_uuid = pc.property_uuid
join core.character cc
  on cc.licensor_id = wb.id and lower(btrim(cc.name)) = lower(btrim(pc.character_title))
 and coalesce(cc.status::text, '') not in ('archived', 'deleted')
where not exists (
  select 1 from core.taxonomy_source_ref r
  where r.source_system = 'warner_starlabs'
    and r.source_table = 'plm.wb_starlabs2_property_character'
    and r.source_id = pc.character_uuid
)
on conflict (source_system, source_table, source_id) do nothing;

with wb as (select id from core.licensor where code = 'WB'),
wb_cap as (
  select id from plm.wb_starlabs2_delta_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
),
wb_prop_map (property_id, property_uuid) as (
  values
  ('68d489ac-7568-4e17-b027-ffa0a71b6ce3'::uuid, 'e01f0a1f-0ca6-42ac-8e9d-8e5e50421631'),
  ('7536e022-4b0c-4975-9ceb-203e4ac428e6'::uuid, '75d12b11-29d8-4387-9342-f6276a4386d4'),
  ('b4f84a15-e844-4483-8852-dca8d9c8a04e'::uuid, '09f2c46b-964c-433b-a13f-c55fee770494'),
  ('95c1c2a5-da7b-4e69-b275-bc57e0298396'::uuid, '1f8bfaa9-24bc-4234-9340-df435aed6759'),
  ('81d51de1-6ad8-45f2-889f-6b27a10faece'::uuid, 'a81bbbdb-4c1d-407c-af82-0f8486196d0f'),
  ('f3633fcf-6356-481f-892c-7cbd71986c05'::uuid, 'a1874fa3-57f5-43be-8c50-ee099738c488'),
  ('3083bfc5-3c2c-463b-b91c-ee95e3fa415c'::uuid, '582035ee-5850-4df7-aa59-1f858212f025'),
  ('fe333f34-e6e9-4b13-af25-358a1d7f7d27'::uuid, '39b04e21-452f-4e5f-838a-7a9b2ce9935f'),
  ('73bb29f4-db28-4074-8d7f-3fd6e943ec6b'::uuid, '4b818702-bba6-4848-9bff-f49cd7071811'),
  ('7d398a00-0bb6-45ca-97f1-ea81c978bc4b'::uuid, 'b8807601-4ea7-4b8b-be33-d9e190ebb39d'),
  ('0c1fc67f-9e9c-4811-8d4c-5e5a0abda596'::uuid, 'e6ca2efa-4086-43c7-9885-fe092cdb8523'),
  ('4e41dcdf-a2cb-4ddd-ad03-f447ab73615a'::uuid, 'df1d2e6a-1d20-49e9-b6b9-26d7c0fd9a5d'),
  ('3559b3bc-6081-453a-b7de-abccd75e744e'::uuid, 'd34589c0-3a64-4f1a-9937-a79a1490e7d4'),
  ('01e61839-32ad-4eaf-b9e4-14b97cbd86b1'::uuid, 'd6b6656e-8f28-4431-a955-d74762ee1105'),
  ('a265ad05-0b9e-4cc7-8cb4-1b5e8f7c5ed1'::uuid, '65efa063-7947-422b-9d68-6cc8bd983bcc'),
  ('0d390b7e-9fdb-4386-8a1b-b5e68ca37ff7'::uuid, 'd9ce0e26-f9c8-4919-a190-876124d654c6'),
  ('09ea2689-40d5-4a5b-90ee-4b44c5453f69'::uuid, '47b51c4c-7932-49fb-9841-3688ec1c1750'),
  ('3577f4c0-e900-45e8-aecc-89d4eac0bd6f'::uuid, 'cd620d1a-57a0-43c5-961d-a267017b0e45'),
  ('c8d1dd59-7c9a-4a58-ac46-63789df04286'::uuid, 'da499469-a4d3-42a7-9916-77a9bb6f06bd'),
  ('05017d26-20b7-445b-b747-4233599479c8'::uuid, 'ac2ac2e8-f392-4d8e-a085-d58e6d8d415e'),
  ('cb0e8c79-3642-4c2a-8f3f-90514ef596b2'::uuid, '5727fc93-bdf9-4a99-a776-0a1b05129422'),
  ('6055985e-85fc-4417-af89-eeda96036e47'::uuid, '8f237a4f-1db7-45c1-9d66-269c3a5f5d70'),
  ('6894b647-b4b0-45b3-8f5f-8490044c9221'::uuid, '80c13597-3a4e-40c3-a3f0-6383c0e2103d'),
  ('be51fe30-87a9-409e-bf62-43d5c18e039f'::uuid, '90b93c4e-93c7-46ab-a127-99cf146f87ab'),
  ('11fbb138-f95b-4dfb-a219-7d8fde689c3a'::uuid, 'fec78022-d386-4129-b817-205c57e20fdf'),
  ('921fe41b-2550-46d4-8480-a80a109a6fdc'::uuid, 'eedf2e9e-3557-43a8-b7fd-7b9eade2f724'),
  ('5c3926e5-2287-4ee1-9c7e-37bcf4cdd4b1'::uuid, 'c9cd6357-afc8-4ae0-9046-75eccf5625a5'),
  ('af2690d5-9cbc-4fc0-9c14-3361c2ad35f6'::uuid, 'b27e1d9e-6c78-48f2-aaea-17db29521142'),
  ('789d452a-c928-4930-81fd-34806051de39'::uuid, '9aa62e28-ef77-4812-ae03-c3e07d9e502c'),
  ('88bbf618-68aa-4442-a0f1-ce04932a6dbd'::uuid, 'ff5dc36a-031f-48e6-ac57-9bcf06608b4c'),
  ('8ae9acd3-fdfb-4935-981f-90c91f13fb43'::uuid, '4b2fecfa-9a92-4b0b-83d4-99789d6bcdc9'),
  ('462b92c4-070f-4cd5-9f44-9cbd3e5fb27e'::uuid, '4f9ff209-95f6-494b-a646-ee75b8829d80'),
  ('41d6ce7c-f996-4d24-ba8c-a4b96d0ba010'::uuid, 'a062d1fb-3e76-499c-9c2a-4f32d1dbc4d0'),
  ('891c552f-0875-4a90-9b3b-7543331f6f7c'::uuid, 'acead133-c8da-4d20-8762-f7b0ee5a9b2f'),
  ('b2bf31a7-f69a-46c8-8819-eda0605dc07a'::uuid, '4e9997e0-0951-409d-81a8-24acf671d7d7'),
  ('c0873079-36a4-4ab1-9aa0-1e8bedc6b274'::uuid, 'e620b231-1d1c-4196-b0d1-47d51c013be4'),
  ('c0873079-36a4-4ab1-9aa0-1e8bedc6b274'::uuid, '09e9ade4-4f3f-4a87-a273-465c0bcdeaf0'),
  ('c0873079-36a4-4ab1-9aa0-1e8bedc6b274'::uuid, 'e85f27f8-6368-40dd-9601-28dc8582bb6b'),
  ('7bdd3e50-e0bb-470e-9479-28f2ace5fe88'::uuid, '5c56e057-3c94-4fdb-9bc4-8203eed27ce2'),
  ('789246d1-d721-40fb-97b6-ecfc73c3e2a3'::uuid, 'ff8802e7-88b4-4719-b1a7-255e87aa643f'),
  ('789246d1-d721-40fb-97b6-ecfc73c3e2a3'::uuid, '2fa6e1b9-b893-49d4-9173-9f76963b3221'),
  ('9e37d341-ecaf-42ae-b990-788d8c02e72e'::uuid, 'd28daf47-ff35-4d5a-84fe-232c9b141ba3'),
  ('72e026f2-e0ca-4fe8-b96d-4090519e47c6'::uuid, 'dea50cdb-27d0-4083-a51b-bd1cf906365c'),
  ('a2fd8bd6-2db3-4648-ba6d-03b26c951904'::uuid, '92aaa08b-377a-4ff0-853b-fe95e2f4ddde'),
  ('0e91fc60-b4a5-4d27-aed7-1c65aaa075f8'::uuid, '32abfd9e-09cc-4261-a96f-b905be158fd3'),
  ('8218937e-1417-4416-9e3f-8987f04f09b9'::uuid, '8bc77ac3-ffe7-4884-984e-7becf71a4775'),
  ('9981838d-f7b5-491a-bf4b-7b994ba3ef41'::uuid, 'a2770883-f58b-4735-a41e-b816ad17b914'),
  ('8e23f07e-2e09-4303-b451-8326654a3224'::uuid, '415c6fe7-e5a7-4505-a1e8-e2b91abb423c'),
  ('6d5c880c-7402-4fc8-8eee-581f368873db'::uuid, '570527c9-c093-4ef9-8dff-89a2bfd43d82'),
  ('f886b697-8e88-4a48-896a-261a5dac393e'::uuid, '11dac8ce-e6dd-4ed1-a8e4-672bb98f3517'),
  ('158e853d-81e3-4061-a72b-5f885e278163'::uuid, '7ad5ffb3-acb6-4cec-a8c2-e02b651c40b8'),
  ('6035073f-3993-45b1-baa9-594db3b634da'::uuid, 'e38f70b8-0226-4ae4-81d2-7ea11f5e74de'),
  ('7461672c-05ff-4291-8eed-2a06d8be38eb'::uuid, 'dfd25b62-95d4-48e8-bfe0-b9adcb74501a'),
  ('387bd16b-3cfe-4aec-b2d6-0550e7a3a54c'::uuid, '0d6d83de-3d34-4971-bd0e-2ad8f6b0052c'),
  ('5a4a88ac-5064-4b36-863f-666c56849ead'::uuid, '243bca35-e435-4a7d-b18f-7e54f9d56c6d')
),
wb_pc as (
  select distinct on (p.id, cc.id, p.licensor_id)
    p.id as property_id, cc.id as character_id, p.licensor_id,
    pc.property_uuid || ':' || pc.character_uuid as source_id
  from wb_cap cap
  cross join wb
  join plm.wb_starlabs2_property_character pc on pc.capture_id = cap.id
  join wb_prop_map pm on pm.property_uuid = pc.property_uuid
  join core.property p on p.id = pm.property_id and p.licensor_id = wb.id
  join core.character cc
    on cc.licensor_id = wb.id and lower(btrim(cc.name)) = lower(btrim(pc.character_title))
   and coalesce(cc.status::text, '') not in ('archived', 'deleted')
  order by p.id, cc.id, p.licensor_id, pc.property_uuid, pc.character_uuid
)
insert into core.property_character_source_edge (
  property_id, character_id, licensor_id, source_system, source_id,
  source_evidence, evidence_kind,
  observation_count, confidence, is_current, created_by
)
select
  e.property_id, e.character_id, e.licensor_id, 'warner_starlabs2', e.source_id,
  'plm.wb_starlabs2_property_character (licensed-only)',
  'direct_source_assertion', 0, null, true, 'shared-db migration 20261225152203'
from wb_pc e
where not exists (
  select 1 from core.property_character_source_edge cur
  where cur.property_id = e.property_id and cur.character_id = e.character_id
    and cur.licensor_id = e.licensor_id and cur.source_system = 'warner_starlabs2'
    and cur.evidence_kind = 'direct_source_assertion' and cur.is_current
);

insert into core.property_character_associations (property_id, character_id, is_current)
select distinct e.property_id, e.character_id, true
from core.property_character_source_edge e
join core.licensor l on l.id = e.licensor_id and l.code = 'WB'
where e.source_system = 'warner_starlabs2' and e.evidence_kind = 'direct_source_assertion' and e.is_current
  and not exists (
    select 1 from core.property_character_associations a
    where a.property_id = e.property_id and a.character_id = e.character_id
  );

with wb as (select id from core.licensor where code = 'WB'),
wb_cap as (
  select id from plm.wb_starlabs2_delta_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
),
wb_prop_map (property_id, property_uuid) as (
  values
  ('68d489ac-7568-4e17-b027-ffa0a71b6ce3'::uuid, 'e01f0a1f-0ca6-42ac-8e9d-8e5e50421631'),
  ('7536e022-4b0c-4975-9ceb-203e4ac428e6'::uuid, '75d12b11-29d8-4387-9342-f6276a4386d4'),
  ('b4f84a15-e844-4483-8852-dca8d9c8a04e'::uuid, '09f2c46b-964c-433b-a13f-c55fee770494'),
  ('95c1c2a5-da7b-4e69-b275-bc57e0298396'::uuid, '1f8bfaa9-24bc-4234-9340-df435aed6759'),
  ('81d51de1-6ad8-45f2-889f-6b27a10faece'::uuid, 'a81bbbdb-4c1d-407c-af82-0f8486196d0f'),
  ('f3633fcf-6356-481f-892c-7cbd71986c05'::uuid, 'a1874fa3-57f5-43be-8c50-ee099738c488'),
  ('3083bfc5-3c2c-463b-b91c-ee95e3fa415c'::uuid, '582035ee-5850-4df7-aa59-1f858212f025'),
  ('fe333f34-e6e9-4b13-af25-358a1d7f7d27'::uuid, '39b04e21-452f-4e5f-838a-7a9b2ce9935f'),
  ('73bb29f4-db28-4074-8d7f-3fd6e943ec6b'::uuid, '4b818702-bba6-4848-9bff-f49cd7071811'),
  ('7d398a00-0bb6-45ca-97f1-ea81c978bc4b'::uuid, 'b8807601-4ea7-4b8b-be33-d9e190ebb39d'),
  ('0c1fc67f-9e9c-4811-8d4c-5e5a0abda596'::uuid, 'e6ca2efa-4086-43c7-9885-fe092cdb8523'),
  ('4e41dcdf-a2cb-4ddd-ad03-f447ab73615a'::uuid, 'df1d2e6a-1d20-49e9-b6b9-26d7c0fd9a5d'),
  ('3559b3bc-6081-453a-b7de-abccd75e744e'::uuid, 'd34589c0-3a64-4f1a-9937-a79a1490e7d4'),
  ('01e61839-32ad-4eaf-b9e4-14b97cbd86b1'::uuid, 'd6b6656e-8f28-4431-a955-d74762ee1105'),
  ('a265ad05-0b9e-4cc7-8cb4-1b5e8f7c5ed1'::uuid, '65efa063-7947-422b-9d68-6cc8bd983bcc'),
  ('0d390b7e-9fdb-4386-8a1b-b5e68ca37ff7'::uuid, 'd9ce0e26-f9c8-4919-a190-876124d654c6'),
  ('09ea2689-40d5-4a5b-90ee-4b44c5453f69'::uuid, '47b51c4c-7932-49fb-9841-3688ec1c1750'),
  ('3577f4c0-e900-45e8-aecc-89d4eac0bd6f'::uuid, 'cd620d1a-57a0-43c5-961d-a267017b0e45'),
  ('c8d1dd59-7c9a-4a58-ac46-63789df04286'::uuid, 'da499469-a4d3-42a7-9916-77a9bb6f06bd'),
  ('05017d26-20b7-445b-b747-4233599479c8'::uuid, 'ac2ac2e8-f392-4d8e-a085-d58e6d8d415e'),
  ('cb0e8c79-3642-4c2a-8f3f-90514ef596b2'::uuid, '5727fc93-bdf9-4a99-a776-0a1b05129422'),
  ('6055985e-85fc-4417-af89-eeda96036e47'::uuid, '8f237a4f-1db7-45c1-9d66-269c3a5f5d70'),
  ('6894b647-b4b0-45b3-8f5f-8490044c9221'::uuid, '80c13597-3a4e-40c3-a3f0-6383c0e2103d'),
  ('be51fe30-87a9-409e-bf62-43d5c18e039f'::uuid, '90b93c4e-93c7-46ab-a127-99cf146f87ab'),
  ('11fbb138-f95b-4dfb-a219-7d8fde689c3a'::uuid, 'fec78022-d386-4129-b817-205c57e20fdf'),
  ('921fe41b-2550-46d4-8480-a80a109a6fdc'::uuid, 'eedf2e9e-3557-43a8-b7fd-7b9eade2f724'),
  ('5c3926e5-2287-4ee1-9c7e-37bcf4cdd4b1'::uuid, 'c9cd6357-afc8-4ae0-9046-75eccf5625a5'),
  ('af2690d5-9cbc-4fc0-9c14-3361c2ad35f6'::uuid, 'b27e1d9e-6c78-48f2-aaea-17db29521142'),
  ('789d452a-c928-4930-81fd-34806051de39'::uuid, '9aa62e28-ef77-4812-ae03-c3e07d9e502c'),
  ('88bbf618-68aa-4442-a0f1-ce04932a6dbd'::uuid, 'ff5dc36a-031f-48e6-ac57-9bcf06608b4c'),
  ('8ae9acd3-fdfb-4935-981f-90c91f13fb43'::uuid, '4b2fecfa-9a92-4b0b-83d4-99789d6bcdc9'),
  ('462b92c4-070f-4cd5-9f44-9cbd3e5fb27e'::uuid, '4f9ff209-95f6-494b-a646-ee75b8829d80'),
  ('41d6ce7c-f996-4d24-ba8c-a4b96d0ba010'::uuid, 'a062d1fb-3e76-499c-9c2a-4f32d1dbc4d0'),
  ('891c552f-0875-4a90-9b3b-7543331f6f7c'::uuid, 'acead133-c8da-4d20-8762-f7b0ee5a9b2f'),
  ('b2bf31a7-f69a-46c8-8819-eda0605dc07a'::uuid, '4e9997e0-0951-409d-81a8-24acf671d7d7'),
  ('c0873079-36a4-4ab1-9aa0-1e8bedc6b274'::uuid, 'e620b231-1d1c-4196-b0d1-47d51c013be4'),
  ('c0873079-36a4-4ab1-9aa0-1e8bedc6b274'::uuid, '09e9ade4-4f3f-4a87-a273-465c0bcdeaf0'),
  ('c0873079-36a4-4ab1-9aa0-1e8bedc6b274'::uuid, 'e85f27f8-6368-40dd-9601-28dc8582bb6b'),
  ('7bdd3e50-e0bb-470e-9479-28f2ace5fe88'::uuid, '5c56e057-3c94-4fdb-9bc4-8203eed27ce2'),
  ('789246d1-d721-40fb-97b6-ecfc73c3e2a3'::uuid, 'ff8802e7-88b4-4719-b1a7-255e87aa643f'),
  ('789246d1-d721-40fb-97b6-ecfc73c3e2a3'::uuid, '2fa6e1b9-b893-49d4-9173-9f76963b3221'),
  ('9e37d341-ecaf-42ae-b990-788d8c02e72e'::uuid, 'd28daf47-ff35-4d5a-84fe-232c9b141ba3'),
  ('72e026f2-e0ca-4fe8-b96d-4090519e47c6'::uuid, 'dea50cdb-27d0-4083-a51b-bd1cf906365c'),
  ('a2fd8bd6-2db3-4648-ba6d-03b26c951904'::uuid, '92aaa08b-377a-4ff0-853b-fe95e2f4ddde'),
  ('0e91fc60-b4a5-4d27-aed7-1c65aaa075f8'::uuid, '32abfd9e-09cc-4261-a96f-b905be158fd3'),
  ('8218937e-1417-4416-9e3f-8987f04f09b9'::uuid, '8bc77ac3-ffe7-4884-984e-7becf71a4775'),
  ('9981838d-f7b5-491a-bf4b-7b994ba3ef41'::uuid, 'a2770883-f58b-4735-a41e-b816ad17b914'),
  ('8e23f07e-2e09-4303-b451-8326654a3224'::uuid, '415c6fe7-e5a7-4505-a1e8-e2b91abb423c'),
  ('6d5c880c-7402-4fc8-8eee-581f368873db'::uuid, '570527c9-c093-4ef9-8dff-89a2bfd43d82'),
  ('f886b697-8e88-4a48-896a-261a5dac393e'::uuid, '11dac8ce-e6dd-4ed1-a8e4-672bb98f3517'),
  ('158e853d-81e3-4061-a72b-5f885e278163'::uuid, '7ad5ffb3-acb6-4cec-a8c2-e02b651c40b8'),
  ('6035073f-3993-45b1-baa9-594db3b634da'::uuid, 'e38f70b8-0226-4ae4-81d2-7ea11f5e74de'),
  ('7461672c-05ff-4291-8eed-2a06d8be38eb'::uuid, 'dfd25b62-95d4-48e8-bfe0-b9adcb74501a'),
  ('387bd16b-3cfe-4aec-b2d6-0550e7a3a54c'::uuid, '0d6d83de-3d34-4971-bd0e-2ad8f6b0052c'),
  ('5a4a88ac-5064-4b36-863f-666c56849ead'::uuid, '243bca35-e435-4a7d-b18f-7e54f9d56c6d')
)
insert into core.style_guide (licensor_id, name, status, metadata)
select distinct on (wb.id, lower(btrim(psg.style_guide_name)))
  wb.id, btrim(psg.style_guide_name), 'active',
  jsonb_build_object('source', 'warner_starlabs2', 'issue', 'popcre/shared-db#7232')
from wb_cap cap
cross join wb
join plm.wb_starlabs2_property_style_guide psg on psg.capture_id = cap.id
join wb_prop_map pm on pm.property_uuid = psg.property_uuid
where btrim(coalesce(psg.style_guide_name, '')) <> ''
  and not exists (
    select 1 from core.style_guide ex
    where ex.licensor_id = wb.id and lower(btrim(ex.name)) = lower(btrim(psg.style_guide_name))
  )
order by wb.id, lower(btrim(psg.style_guide_name))
on conflict (licensor_id, name) do nothing;

with wb as (select id from core.licensor where code = 'WB'),
wb_cap as (
  select id from plm.wb_starlabs2_delta_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
),
wb_prop_map (property_id, property_uuid) as (
  values
  ('68d489ac-7568-4e17-b027-ffa0a71b6ce3'::uuid, 'e01f0a1f-0ca6-42ac-8e9d-8e5e50421631'),
  ('7536e022-4b0c-4975-9ceb-203e4ac428e6'::uuid, '75d12b11-29d8-4387-9342-f6276a4386d4'),
  ('b4f84a15-e844-4483-8852-dca8d9c8a04e'::uuid, '09f2c46b-964c-433b-a13f-c55fee770494'),
  ('95c1c2a5-da7b-4e69-b275-bc57e0298396'::uuid, '1f8bfaa9-24bc-4234-9340-df435aed6759'),
  ('81d51de1-6ad8-45f2-889f-6b27a10faece'::uuid, 'a81bbbdb-4c1d-407c-af82-0f8486196d0f'),
  ('f3633fcf-6356-481f-892c-7cbd71986c05'::uuid, 'a1874fa3-57f5-43be-8c50-ee099738c488'),
  ('3083bfc5-3c2c-463b-b91c-ee95e3fa415c'::uuid, '582035ee-5850-4df7-aa59-1f858212f025'),
  ('fe333f34-e6e9-4b13-af25-358a1d7f7d27'::uuid, '39b04e21-452f-4e5f-838a-7a9b2ce9935f'),
  ('73bb29f4-db28-4074-8d7f-3fd6e943ec6b'::uuid, '4b818702-bba6-4848-9bff-f49cd7071811'),
  ('7d398a00-0bb6-45ca-97f1-ea81c978bc4b'::uuid, 'b8807601-4ea7-4b8b-be33-d9e190ebb39d'),
  ('0c1fc67f-9e9c-4811-8d4c-5e5a0abda596'::uuid, 'e6ca2efa-4086-43c7-9885-fe092cdb8523'),
  ('4e41dcdf-a2cb-4ddd-ad03-f447ab73615a'::uuid, 'df1d2e6a-1d20-49e9-b6b9-26d7c0fd9a5d'),
  ('3559b3bc-6081-453a-b7de-abccd75e744e'::uuid, 'd34589c0-3a64-4f1a-9937-a79a1490e7d4'),
  ('01e61839-32ad-4eaf-b9e4-14b97cbd86b1'::uuid, 'd6b6656e-8f28-4431-a955-d74762ee1105'),
  ('a265ad05-0b9e-4cc7-8cb4-1b5e8f7c5ed1'::uuid, '65efa063-7947-422b-9d68-6cc8bd983bcc'),
  ('0d390b7e-9fdb-4386-8a1b-b5e68ca37ff7'::uuid, 'd9ce0e26-f9c8-4919-a190-876124d654c6'),
  ('09ea2689-40d5-4a5b-90ee-4b44c5453f69'::uuid, '47b51c4c-7932-49fb-9841-3688ec1c1750'),
  ('3577f4c0-e900-45e8-aecc-89d4eac0bd6f'::uuid, 'cd620d1a-57a0-43c5-961d-a267017b0e45'),
  ('c8d1dd59-7c9a-4a58-ac46-63789df04286'::uuid, 'da499469-a4d3-42a7-9916-77a9bb6f06bd'),
  ('05017d26-20b7-445b-b747-4233599479c8'::uuid, 'ac2ac2e8-f392-4d8e-a085-d58e6d8d415e'),
  ('cb0e8c79-3642-4c2a-8f3f-90514ef596b2'::uuid, '5727fc93-bdf9-4a99-a776-0a1b05129422'),
  ('6055985e-85fc-4417-af89-eeda96036e47'::uuid, '8f237a4f-1db7-45c1-9d66-269c3a5f5d70'),
  ('6894b647-b4b0-45b3-8f5f-8490044c9221'::uuid, '80c13597-3a4e-40c3-a3f0-6383c0e2103d'),
  ('be51fe30-87a9-409e-bf62-43d5c18e039f'::uuid, '90b93c4e-93c7-46ab-a127-99cf146f87ab'),
  ('11fbb138-f95b-4dfb-a219-7d8fde689c3a'::uuid, 'fec78022-d386-4129-b817-205c57e20fdf'),
  ('921fe41b-2550-46d4-8480-a80a109a6fdc'::uuid, 'eedf2e9e-3557-43a8-b7fd-7b9eade2f724'),
  ('5c3926e5-2287-4ee1-9c7e-37bcf4cdd4b1'::uuid, 'c9cd6357-afc8-4ae0-9046-75eccf5625a5'),
  ('af2690d5-9cbc-4fc0-9c14-3361c2ad35f6'::uuid, 'b27e1d9e-6c78-48f2-aaea-17db29521142'),
  ('789d452a-c928-4930-81fd-34806051de39'::uuid, '9aa62e28-ef77-4812-ae03-c3e07d9e502c'),
  ('88bbf618-68aa-4442-a0f1-ce04932a6dbd'::uuid, 'ff5dc36a-031f-48e6-ac57-9bcf06608b4c'),
  ('8ae9acd3-fdfb-4935-981f-90c91f13fb43'::uuid, '4b2fecfa-9a92-4b0b-83d4-99789d6bcdc9'),
  ('462b92c4-070f-4cd5-9f44-9cbd3e5fb27e'::uuid, '4f9ff209-95f6-494b-a646-ee75b8829d80'),
  ('41d6ce7c-f996-4d24-ba8c-a4b96d0ba010'::uuid, 'a062d1fb-3e76-499c-9c2a-4f32d1dbc4d0'),
  ('891c552f-0875-4a90-9b3b-7543331f6f7c'::uuid, 'acead133-c8da-4d20-8762-f7b0ee5a9b2f'),
  ('b2bf31a7-f69a-46c8-8819-eda0605dc07a'::uuid, '4e9997e0-0951-409d-81a8-24acf671d7d7'),
  ('c0873079-36a4-4ab1-9aa0-1e8bedc6b274'::uuid, 'e620b231-1d1c-4196-b0d1-47d51c013be4'),
  ('c0873079-36a4-4ab1-9aa0-1e8bedc6b274'::uuid, '09e9ade4-4f3f-4a87-a273-465c0bcdeaf0'),
  ('c0873079-36a4-4ab1-9aa0-1e8bedc6b274'::uuid, 'e85f27f8-6368-40dd-9601-28dc8582bb6b'),
  ('7bdd3e50-e0bb-470e-9479-28f2ace5fe88'::uuid, '5c56e057-3c94-4fdb-9bc4-8203eed27ce2'),
  ('789246d1-d721-40fb-97b6-ecfc73c3e2a3'::uuid, 'ff8802e7-88b4-4719-b1a7-255e87aa643f'),
  ('789246d1-d721-40fb-97b6-ecfc73c3e2a3'::uuid, '2fa6e1b9-b893-49d4-9173-9f76963b3221'),
  ('9e37d341-ecaf-42ae-b990-788d8c02e72e'::uuid, 'd28daf47-ff35-4d5a-84fe-232c9b141ba3'),
  ('72e026f2-e0ca-4fe8-b96d-4090519e47c6'::uuid, 'dea50cdb-27d0-4083-a51b-bd1cf906365c'),
  ('a2fd8bd6-2db3-4648-ba6d-03b26c951904'::uuid, '92aaa08b-377a-4ff0-853b-fe95e2f4ddde'),
  ('0e91fc60-b4a5-4d27-aed7-1c65aaa075f8'::uuid, '32abfd9e-09cc-4261-a96f-b905be158fd3'),
  ('8218937e-1417-4416-9e3f-8987f04f09b9'::uuid, '8bc77ac3-ffe7-4884-984e-7becf71a4775'),
  ('9981838d-f7b5-491a-bf4b-7b994ba3ef41'::uuid, 'a2770883-f58b-4735-a41e-b816ad17b914'),
  ('8e23f07e-2e09-4303-b451-8326654a3224'::uuid, '415c6fe7-e5a7-4505-a1e8-e2b91abb423c'),
  ('6d5c880c-7402-4fc8-8eee-581f368873db'::uuid, '570527c9-c093-4ef9-8dff-89a2bfd43d82'),
  ('f886b697-8e88-4a48-896a-261a5dac393e'::uuid, '11dac8ce-e6dd-4ed1-a8e4-672bb98f3517'),
  ('158e853d-81e3-4061-a72b-5f885e278163'::uuid, '7ad5ffb3-acb6-4cec-a8c2-e02b651c40b8'),
  ('6035073f-3993-45b1-baa9-594db3b634da'::uuid, 'e38f70b8-0226-4ae4-81d2-7ea11f5e74de'),
  ('7461672c-05ff-4291-8eed-2a06d8be38eb'::uuid, 'dfd25b62-95d4-48e8-bfe0-b9adcb74501a'),
  ('387bd16b-3cfe-4aec-b2d6-0550e7a3a54c'::uuid, '0d6d83de-3d34-4971-bd0e-2ad8f6b0052c'),
  ('5a4a88ac-5064-4b36-863f-666c56849ead'::uuid, '243bca35-e435-4a7d-b18f-7e54f9d56c6d')
),
wb_psg as (
  select distinct on (p.id, sg.id, p.licensor_id)
    p.id as property_id, sg.id as style_guide_id, p.licensor_id,
    psg.property_uuid || ':' || md5(psg.style_guide_name) as source_id
  from wb_cap cap
  cross join wb
  join plm.wb_starlabs2_property_style_guide psg on psg.capture_id = cap.id
  join wb_prop_map pm on pm.property_uuid = psg.property_uuid
  join core.property p on p.id = pm.property_id and p.licensor_id = wb.id
  join core.style_guide sg on sg.licensor_id = wb.id and lower(btrim(sg.name)) = lower(btrim(psg.style_guide_name))
  order by p.id, sg.id, p.licensor_id
)
insert into core.property_style_guide_source_edge (
  property_id, style_guide_id, licensor_id, source_system, source_id,
  source_evidence, evidence_kind,
  observation_count, confidence, is_current, created_by
)
select
  e.property_id, e.style_guide_id, e.licensor_id, 'warner_starlabs2', e.source_id,
  'plm.wb_starlabs2_property_style_guide (licensed-only)',
  'direct_source_assertion', 0, null, true, 'shared-db migration 20261225152203'
from wb_psg e
where not exists (
  select 1 from core.property_style_guide_source_edge cur
  where cur.property_id = e.property_id and cur.style_guide_id = e.style_guide_id
    and cur.licensor_id = e.licensor_id and cur.source_system = 'warner_starlabs2'
    and cur.evidence_kind = 'direct_source_assertion' and cur.is_current
);

insert into core.property_style_guide (property_id, style_guide_id, is_current)
select distinct e.property_id, e.style_guide_id, true
from core.property_style_guide_source_edge e
join core.licensor l on l.id = e.licensor_id and l.code = 'WB'
where e.source_system = 'warner_starlabs2' and e.evidence_kind = 'direct_source_assertion' and e.is_current
  and not exists (
    select 1 from core.property_style_guide a
    where a.property_id = e.property_id and a.style_guide_id = e.style_guide_id
  );

-- ============================================================================
-- 9. NB (NBCU CAF character tags from plm.caf_tag)
-- ============================================================================
with nb as (select id from core.licensor where code = 'NB'),
caf_cap as (
  select id from plm.caf_taxonomy_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
),
missing_chars as (
  select distinct on (lower(btrim(t.tag_title)))
    nb.id as licensor_id, btrim(t.tag_title) as char_name
  from caf_cap cap
  cross join nb
  join plm.caf_tag t on t.capture_id = cap.id and t.tag_kind = 'character'
  where btrim(coalesce(t.tag_title, '')) <> ''
    and not exists (
      select 1 from core.character cc
      where cc.licensor_id = nb.id and lower(btrim(cc.name)) = lower(btrim(t.tag_title))
        and coalesce(cc.status::text, '') not in ('archived', 'deleted')
    )
  order by lower(btrim(t.tag_title)), t.tag_id
)
insert into core.character (licensor_id, name, status, metadata)
select mc.licensor_id, mc.char_name, 'active',
  jsonb_build_object('source', 'nbcu_creative_asset_factory', 'issue', 'popcre/shared-db#7232')
from missing_chars mc;

with nb as (select id from core.licensor where code = 'NB'),
caf_cap as (
  select id from plm.caf_taxonomy_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
)
insert into core.taxonomy_source_ref (
  entity_schema, entity_table, entity_id,
  source_system, source_table, source_id,
  source_licensor_id, first_seen_at, last_seen_at
)
select distinct on (t.tag_id)
  'core', 'character', cc.id,
  'nbcu_creative_asset_factory', 'plm.caf_tag', t.tag_id,
  nb.id, now(), now()
from caf_cap cap
cross join nb
join plm.caf_tag t on t.capture_id = cap.id and t.tag_kind = 'character'
join core.character cc
  on cc.licensor_id = nb.id and lower(btrim(cc.name)) = lower(btrim(t.tag_title))
 and coalesce(cc.status::text, '') not in ('archived', 'deleted')
where not exists (
  select 1 from core.taxonomy_source_ref r
  where r.source_system = 'nbcu_creative_asset_factory' and r.source_table = 'plm.caf_tag' and r.source_id = t.tag_id
)
on conflict (source_system, source_table, source_id) do nothing;

-- ============================================================================
-- 10. VM (Paramount facet & caret delta)
-- ============================================================================
with vm as (select id from core.licensor where code = 'VM'),
pmt_cap as (
  select id from plm.pmt_facet_delta_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
),
vm_prop_map (property_id, source_id) as (
  values
  ('b288be08-a859-4d92-b1ef-23b4e305ed26'::uuid, '1994'),
  ('336e0dac-2001-4a8b-be89-04b1620587ce'::uuid, '18272'),
  ('c1e2ba88-b5c3-4ed2-9ed3-7d4f75ec8230'::uuid, '8502'),
  ('6e0beeae-b784-4996-af8b-e06de3cfbfc9'::uuid, '638'),
  ('45d35297-022e-4f52-bd96-08ebad408927'::uuid, '1810'),
  ('515f068a-31ae-46ea-a316-4cad5eabbe9f'::uuid, '24755'),
  ('e26d6839-c6cd-4eee-ac76-f56e1479c4ed'::uuid, '843'),
  ('41ffb828-ede0-4295-aac9-fd31eaedc840'::uuid, '9456'),
  ('f21afc9f-8e64-46f6-875f-757f97664a8b'::uuid, '3795'),
  ('f54d7a24-06df-46e9-ab4d-f565cad5f6d4'::uuid, '22331'),
  ('9361d52b-c593-4e09-8e42-91a7c9d802bb'::uuid, '2375'),
  ('8a56229c-ea07-45c1-b6ac-bcfd61f0978a'::uuid, '2553'),
  ('91cc2a94-92c4-4944-a7d8-51284236ee11'::uuid, '2703'),
  ('c1f504a5-fb9e-4568-8ff5-b48e5525af14'::uuid, '2820'),
  ('89252689-fff8-4f8e-a55c-d36db33a12e9'::uuid, '18101'),
  ('2a0e5e7d-bea6-4587-9da6-41f2d2e3f3ed'::uuid, '3025'),
  ('c7ff22e1-9584-43d3-bb1c-b4b0dd1ac784'::uuid, '55645895'),
  ('408aebc1-9adf-44a1-bbc2-5a5d46385760'::uuid, '26160'),
  ('527c4701-afe3-425d-bdb7-34ea46f26202'::uuid, '18133'),
  ('916857d9-f294-404d-885c-c27dee6f1209'::uuid, '1140'),
  ('23315dd3-f6a7-41b7-bdbb-ac013dd54165'::uuid, '1650')
),
missing_chars as (
  select distinct on (lower(btrim(e.label)))
    vm.id as licensor_id, btrim(e.label) as char_name
  from pmt_cap cap
  cross join vm
  join plm.pmt_facet_delta_pair pr on pr.capture_id = cap.id and pr.pair_kind = 'property_character'
  join vm_prop_map pm on pm.source_id = pr.property_source_id
  join plm.pmt_facet_delta_entity e on e.capture_id = cap.id and e.entity_kind = 'character' and e.source_id = pr.target_source_id
  where btrim(coalesce(e.label, '')) <> ''
    and not exists (
      select 1 from core.character cc
      where cc.licensor_id = vm.id and lower(btrim(cc.name)) = lower(btrim(e.label))
        and coalesce(cc.status::text, '') not in ('archived', 'deleted')
    )
  order by lower(btrim(e.label)), e.source_id
)
insert into core.character (licensor_id, name, status, metadata)
select mc.licensor_id, mc.char_name, 'active',
  jsonb_build_object('source', 'paramount_creative_library', 'issue', 'popcre/shared-db#7232')
from missing_chars mc;

with vm as (select id from core.licensor where code = 'VM'),
pmt_cap as (
  select id from plm.pmt_facet_delta_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
),
vm_prop_map (property_id, source_id) as (
  values
  ('b288be08-a859-4d92-b1ef-23b4e305ed26'::uuid, '1994'),
  ('336e0dac-2001-4a8b-be89-04b1620587ce'::uuid, '18272'),
  ('c1e2ba88-b5c3-4ed2-9ed3-7d4f75ec8230'::uuid, '8502'),
  ('6e0beeae-b784-4996-af8b-e06de3cfbfc9'::uuid, '638'),
  ('45d35297-022e-4f52-bd96-08ebad408927'::uuid, '1810'),
  ('515f068a-31ae-46ea-a316-4cad5eabbe9f'::uuid, '24755'),
  ('e26d6839-c6cd-4eee-ac76-f56e1479c4ed'::uuid, '843'),
  ('41ffb828-ede0-4295-aac9-fd31eaedc840'::uuid, '9456'),
  ('f21afc9f-8e64-46f6-875f-757f97664a8b'::uuid, '3795'),
  ('f54d7a24-06df-46e9-ab4d-f565cad5f6d4'::uuid, '22331'),
  ('9361d52b-c593-4e09-8e42-91a7c9d802bb'::uuid, '2375'),
  ('8a56229c-ea07-45c1-b6ac-bcfd61f0978a'::uuid, '2553'),
  ('91cc2a94-92c4-4944-a7d8-51284236ee11'::uuid, '2703'),
  ('c1f504a5-fb9e-4568-8ff5-b48e5525af14'::uuid, '2820'),
  ('89252689-fff8-4f8e-a55c-d36db33a12e9'::uuid, '18101'),
  ('2a0e5e7d-bea6-4587-9da6-41f2d2e3f3ed'::uuid, '3025'),
  ('c7ff22e1-9584-43d3-bb1c-b4b0dd1ac784'::uuid, '55645895'),
  ('408aebc1-9adf-44a1-bbc2-5a5d46385760'::uuid, '26160'),
  ('527c4701-afe3-425d-bdb7-34ea46f26202'::uuid, '18133'),
  ('916857d9-f294-404d-885c-c27dee6f1209'::uuid, '1140'),
  ('23315dd3-f6a7-41b7-bdbb-ac013dd54165'::uuid, '1650')
),
missing_sgs as (
  select distinct on (lower(btrim(e.label)))
    vm.id as licensor_id, btrim(e.label) as sg_name
  from pmt_cap cap
  cross join vm
  join plm.pmt_facet_delta_pair pr on pr.capture_id = cap.id and pr.pair_kind = 'property_collection'
  join vm_prop_map pm on pm.source_id = pr.property_source_id
  join plm.pmt_facet_delta_entity e on e.capture_id = cap.id and e.entity_kind = 'collection' and e.source_id = pr.target_source_id
  where btrim(coalesce(e.label, '')) <> ''
    and not exists (
      select 1 from core.style_guide sg
      where sg.licensor_id = vm.id and lower(btrim(sg.name)) = lower(btrim(e.label))
    )
  order by lower(btrim(e.label)), e.source_id
)
insert into core.style_guide (licensor_id, name, status, metadata)
select ms.licensor_id, ms.sg_name, 'active',
  jsonb_build_object('source', 'paramount_creative_library', 'issue', 'popcre/shared-db#7232')
from missing_sgs ms
on conflict (licensor_id, name) do nothing;

with vm as (select id from core.licensor where code = 'VM'),
pmt_cap as (
  select id from plm.pmt_facet_delta_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
),
vm_prop_map (property_id, source_id) as (
  values
  ('b288be08-a859-4d92-b1ef-23b4e305ed26'::uuid, '1994'),
  ('336e0dac-2001-4a8b-be89-04b1620587ce'::uuid, '18272'),
  ('c1e2ba88-b5c3-4ed2-9ed3-7d4f75ec8230'::uuid, '8502'),
  ('6e0beeae-b784-4996-af8b-e06de3cfbfc9'::uuid, '638'),
  ('45d35297-022e-4f52-bd96-08ebad408927'::uuid, '1810'),
  ('515f068a-31ae-46ea-a316-4cad5eabbe9f'::uuid, '24755'),
  ('e26d6839-c6cd-4eee-ac76-f56e1479c4ed'::uuid, '843'),
  ('41ffb828-ede0-4295-aac9-fd31eaedc840'::uuid, '9456'),
  ('f21afc9f-8e64-46f6-875f-757f97664a8b'::uuid, '3795'),
  ('f54d7a24-06df-46e9-ab4d-f565cad5f6d4'::uuid, '22331'),
  ('9361d52b-c593-4e09-8e42-91a7c9d802bb'::uuid, '2375'),
  ('8a56229c-ea07-45c1-b6ac-bcfd61f0978a'::uuid, '2553'),
  ('91cc2a94-92c4-4944-a7d8-51284236ee11'::uuid, '2703'),
  ('c1f504a5-fb9e-4568-8ff5-b48e5525af14'::uuid, '2820'),
  ('89252689-fff8-4f8e-a55c-d36db33a12e9'::uuid, '18101'),
  ('2a0e5e7d-bea6-4587-9da6-41f2d2e3f3ed'::uuid, '3025'),
  ('c7ff22e1-9584-43d3-bb1c-b4b0dd1ac784'::uuid, '55645895'),
  ('408aebc1-9adf-44a1-bbc2-5a5d46385760'::uuid, '26160'),
  ('527c4701-afe3-425d-bdb7-34ea46f26202'::uuid, '18133'),
  ('916857d9-f294-404d-885c-c27dee6f1209'::uuid, '1140'),
  ('23315dd3-f6a7-41b7-bdbb-ac013dd54165'::uuid, '1650')
),
vm_pc as (
  select distinct on (p.id, cc.id, p.licensor_id)
    p.id as property_id, cc.id as character_id, p.licensor_id,
    pr.property_source_id || ':' || pr.target_source_id as source_id
  from pmt_cap cap
  cross join vm
  join plm.pmt_facet_delta_pair pr on pr.capture_id = cap.id and pr.pair_kind = 'property_character'
  join vm_prop_map pm on pm.source_id = pr.property_source_id
  join core.property p on p.id = pm.property_id and p.licensor_id = vm.id
  join plm.pmt_facet_delta_entity e on e.capture_id = cap.id and e.entity_kind = 'character' and e.source_id = pr.target_source_id
  join core.character cc
    on cc.licensor_id = vm.id and lower(btrim(cc.name)) = lower(btrim(e.label))
   and coalesce(cc.status::text, '') not in ('archived', 'deleted')
  order by p.id, cc.id, p.licensor_id
)
insert into core.property_character_source_edge (
  property_id, character_id, licensor_id, source_system, source_id,
  source_evidence, evidence_kind,
  observation_count, confidence, is_current, created_by
)
select
  e.property_id, e.character_id, e.licensor_id, 'paramount_creative_library', e.source_id,
  'plm.pmt_facet_delta_pair (property_character caret pairs)',
  'direct_source_assertion', 0, null, true, 'shared-db migration 20261225152203'
from vm_pc e
where not exists (
  select 1 from core.property_character_source_edge cur
  where cur.property_id = e.property_id and cur.character_id = e.character_id
    and cur.licensor_id = e.licensor_id and cur.source_system = 'paramount_creative_library'
    and cur.evidence_kind = 'direct_source_assertion' and cur.is_current
);

insert into core.property_character_associations (property_id, character_id, is_current)
select distinct e.property_id, e.character_id, true
from core.property_character_source_edge e
join core.licensor l on l.id = e.licensor_id and l.code = 'VM'
where e.source_system = 'paramount_creative_library' and e.evidence_kind = 'direct_source_assertion' and e.is_current
  and not exists (
    select 1 from core.property_character_associations a
    where a.property_id = e.property_id and a.character_id = e.character_id
  );

with vm as (select id from core.licensor where code = 'VM'),
pmt_cap as (
  select id from plm.pmt_facet_delta_capture where status = 'complete'
  order by source_captured_at desc, load_completed_at desc nulls last limit 1
),
vm_prop_map (property_id, source_id) as (
  values
  ('b288be08-a859-4d92-b1ef-23b4e305ed26'::uuid, '1994'),
  ('336e0dac-2001-4a8b-be89-04b1620587ce'::uuid, '18272'),
  ('c1e2ba88-b5c3-4ed2-9ed3-7d4f75ec8230'::uuid, '8502'),
  ('6e0beeae-b784-4996-af8b-e06de3cfbfc9'::uuid, '638'),
  ('45d35297-022e-4f52-bd96-08ebad408927'::uuid, '1810'),
  ('515f068a-31ae-46ea-a316-4cad5eabbe9f'::uuid, '24755'),
  ('e26d6839-c6cd-4eee-ac76-f56e1479c4ed'::uuid, '843'),
  ('41ffb828-ede0-4295-aac9-fd31eaedc840'::uuid, '9456'),
  ('f21afc9f-8e64-46f6-875f-757f97664a8b'::uuid, '3795'),
  ('f54d7a24-06df-46e9-ab4d-f565cad5f6d4'::uuid, '22331'),
  ('9361d52b-c593-4e09-8e42-91a7c9d802bb'::uuid, '2375'),
  ('8a56229c-ea07-45c1-b6ac-bcfd61f0978a'::uuid, '2553'),
  ('91cc2a94-92c4-4944-a7d8-51284236ee11'::uuid, '2703'),
  ('c1f504a5-fb9e-4568-8ff5-b48e5525af14'::uuid, '2820'),
  ('89252689-fff8-4f8e-a55c-d36db33a12e9'::uuid, '18101'),
  ('2a0e5e7d-bea6-4587-9da6-41f2d2e3f3ed'::uuid, '3025'),
  ('c7ff22e1-9584-43d3-bb1c-b4b0dd1ac784'::uuid, '55645895'),
  ('408aebc1-9adf-44a1-bbc2-5a5d46385760'::uuid, '26160'),
  ('527c4701-afe3-425d-bdb7-34ea46f26202'::uuid, '18133'),
  ('916857d9-f294-404d-885c-c27dee6f1209'::uuid, '1140'),
  ('23315dd3-f6a7-41b7-bdbb-ac013dd54165'::uuid, '1650')
),
vm_psg as (
  select distinct on (p.id, sg.id, p.licensor_id)
    p.id as property_id, sg.id as style_guide_id, p.licensor_id,
    pr.property_source_id || ':' || pr.target_source_id as source_id
  from pmt_cap cap
  cross join vm
  join plm.pmt_facet_delta_pair pr on pr.capture_id = cap.id and pr.pair_kind = 'property_collection'
  join vm_prop_map pm on pm.source_id = pr.property_source_id
  join core.property p on p.id = pm.property_id and p.licensor_id = vm.id
  join plm.pmt_facet_delta_entity e on e.capture_id = cap.id and e.entity_kind = 'collection' and e.source_id = pr.target_source_id
  join core.style_guide sg on sg.licensor_id = vm.id and lower(btrim(sg.name)) = lower(btrim(e.label))
  order by p.id, sg.id, p.licensor_id
)
insert into core.property_style_guide_source_edge (
  property_id, style_guide_id, licensor_id, source_system, source_id,
  source_evidence, evidence_kind,
  observation_count, confidence, is_current, created_by
)
select
  e.property_id, e.style_guide_id, e.licensor_id, 'paramount_creative_library', e.source_id,
  'plm.pmt_facet_delta_pair (property_collection caret pairs)',
  'direct_source_assertion', 0, null, true, 'shared-db migration 20261225152203'
from vm_psg e
where not exists (
  select 1 from core.property_style_guide_source_edge cur
  where cur.property_id = e.property_id and cur.style_guide_id = e.style_guide_id
    and cur.licensor_id = e.licensor_id and cur.source_system = 'paramount_creative_library'
    and cur.evidence_kind = 'direct_source_assertion' and cur.is_current
);

insert into core.property_style_guide (property_id, style_guide_id, is_current)
select distinct e.property_id, e.style_guide_id, true
from core.property_style_guide_source_edge e
join core.licensor l on l.id = e.licensor_id and l.code = 'VM'
where e.source_system = 'paramount_creative_library' and e.evidence_kind = 'direct_source_assertion' and e.is_current
  and not exists (
    select 1 from core.property_style_guide a
    where a.property_id = e.property_id and a.style_guide_id = e.style_guide_id
  );
