-- derived-from: none
-- #8557: replaces 20261226201002, which allowed writes after the empty checks.
-- #4253, popcre/designflow-data-syncing#356 Phase 4 Group C: drop 7 empty
-- verified zero-reader, zero-app-grant dead same-name sample tables in schema
-- plm (all asserted zero rows; no empty archive copies created).
--
-- Drop order (children before parents):
--   plm.sample_attachment, plm.sample_comments, plm.sample_event,
--   plm.sample_shipment_item, plm.sample, plm.sample_box,
--   plm.sample_factory_group.
--
-- Sandbox safety: fails closed when schema dflow_prod is absent, because the
-- DesignFlow sandbox uses schema core/plm differently.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '2min';

do $pre$
declare
  v_targets text[] := array[
    'plm.sample_attachment',
    'plm.sample_comments',
    'plm.sample_event',
    'plm.sample_shipment_item',
    'plm.sample',
    'plm.sample_box',
    'plm.sample_factory_group'
  ];
  v_oids oid[] := array[]::oid[];
  v_t text;
  v_oid oid;
  v_kind char;
  v_bad text;
begin
  if to_regnamespace('dflow_prod') is null then
    raise exception '#4253/phase4-C: refusing outside dflow_prod shape (sandbox protection)';
  end if;

  -- The original may already have removed all seven tables on this target.
  if not exists (select 1 from unnest(v_targets) as t(name) where to_regclass(t.name) is not null) then
    return;
  end if;

  -- Take the drop locks in child-first order and hold them through commit.
  lock table plm.sample_attachment, plm.sample_comments, plm.sample_event,
    plm.sample_shipment_item, plm.sample, plm.sample_box, plm.sample_factory_group
    in access exclusive mode;

  foreach v_t in array v_targets loop
    v_oid := to_regclass(v_t);
    if v_oid is null then
      raise exception '#4253/phase4-C preflight: % does not exist', v_t;
    end if;
    select c.relkind into v_kind from pg_catalog.pg_class c where c.oid = v_oid;
    if v_kind <> 'r' then
      raise exception '#4253/phase4-C preflight: % is relkind %, expected r', v_t, v_kind;
    end if;
    select string_agg(distinct coalesce(r.rolname, 'PUBLIC') || ':' || a.privilege_type, ', ')
      into v_bad
    from pg_catalog.pg_class c,
         pg_catalog.aclexplode(coalesce(c.relacl, array[]::aclitem[])) a
    left join pg_catalog.pg_roles r on r.oid = a.grantee
    where c.oid = v_oid
      and coalesce(r.rolname, 'PUBLIC') not in ('postgres', 'ai_readonly_reader', 'supabase_admin', 'service_role');
    if v_bad is not null then
      raise exception '#4253/phase4-C preflight: % has non-admin grants: %', v_t, v_bad;
    end if;
    v_oids := array_append(v_oids, v_oid);
  end loop;

  if exists (select 1 from plm.sample_attachment) then
    raise exception '#4253/phase4-C preflight: expected 0 rows in plm.sample_attachment';
  end if;
  if exists (select 1 from plm.sample_comments) then
    raise exception '#4253/phase4-C preflight: expected 0 rows in plm.sample_comments';
  end if;
  if exists (select 1 from plm.sample_event) then
    raise exception '#4253/phase4-C preflight: expected 0 rows in plm.sample_event';
  end if;
  if exists (select 1 from plm.sample_shipment_item) then
    raise exception '#4253/phase4-C preflight: expected 0 rows in plm.sample_shipment_item';
  end if;
  if exists (select 1 from plm.sample) then
    raise exception '#4253/phase4-C preflight: expected 0 rows in plm.sample';
  end if;
  if exists (select 1 from plm.sample_box) then
    raise exception '#4253/phase4-C preflight: expected 0 rows in plm.sample_box';
  end if;
  if exists (select 1 from plm.sample_factory_group) then
    raise exception '#4253/phase4-C preflight: expected 0 rows in plm.sample_factory_group';
  end if;

  select string_agg(distinct con.conrelid::regclass::text, ', ') into v_bad
  from pg_catalog.pg_constraint con
  where con.contype = 'f'
    and con.confrelid = any(v_oids)
    and con.conrelid <> all(v_oids);
  if v_bad is not null then
    raise exception '#4253/phase4-C preflight: external FKs reference targets: %', v_bad;
  end if;

  select string_agg(distinct rw.ev_class::regclass::text, ', ') into v_bad
  from pg_catalog.pg_depend d
  join pg_catalog.pg_rewrite rw on d.classid = 'pg_rewrite'::regclass and rw.oid = d.objid
  where d.refobjid = any(v_oids)
    and rw.ev_class <> all(v_oids);
  if v_bad is not null then
    raise exception '#4253/phase4-C preflight: dependent views reference targets: %', v_bad;
  end if;

  drop table plm.sample_attachment;
  drop table plm.sample_comments;
  drop table plm.sample_event;
  drop table plm.sample_shipment_item;
  drop table plm.sample;
  drop table plm.sample_box;
  drop table plm.sample_factory_group;
end $pre$;

do $post$
declare
  v_targets text[] := array[
    'plm.sample_attachment',
    'plm.sample_comments',
    'plm.sample_event',
    'plm.sample_shipment_item',
    'plm.sample',
    'plm.sample_box',
    'plm.sample_factory_group'
  ];
  v_t text;
begin
  foreach v_t in array v_targets loop
    if to_regclass(v_t) is not null then
      raise exception '#4253/phase4-C post: % still exists', v_t;
    end if;
  end loop;
end $post$;

notify pgrst, 'reload schema';

commit;
