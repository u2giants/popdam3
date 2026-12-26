-- derived-from: none
-- #4253, popcre/designflow-data-syncing#356 Phase 4 Group D: archive and drop
-- 20 verified zero-reader, zero-app-grant dead same-name small lookup tables in
-- schema plm (13 non-empty tables with 501 total rows archived to archive.*_356
-- with ai_readonly_reader SELECT only; 7 empty tables asserted zero rows via
-- static IF EXISTS checks and dropped without empty archive copies).
-- plm."UDFQuery" is intentionally excluded and kept (pinned by #4251 contracts).
--
-- Archived (501 rows): plm."DesignTeamTimes" (4), plm."FOBCountry" (11),
-- plm."FactoryTimes" (3), plm."LicensingTime" (14), plm."LicensingTimes" (3),
-- plm."ProductNickname" (7), plm."RFQContainer" (25), plm."RFQGroup" (398),
-- plm."RFQItemStatus" (3), plm."RFQWhse" (1), plm."SeasonCode" (8),
-- plm."deliveryLocation" (19), plm."externalApi" (5).
-- Zero-row dropped: plm."ContainerHeader", plm."DesignTeamTime",
-- plm."OrderLeadTime", plm."ProdPaymentTerms", plm."ProdShipmentTransitTime",
-- plm."RFQItemDivision", plm."ShippingPort".
--
-- Sandbox safety: fails closed when schema dflow_prod is absent, because the
-- DesignFlow sandbox uses schema core/plm differently.
-- Rollback (forward fix): recreate any archived table from its archive.*_356 copy.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '2min';

do $pre$
declare
  v_targets text[] := array[
    'plm."DesignTeamTimes"',
    'plm."FOBCountry"',
    'plm."FactoryTimes"',
    'plm."LicensingTime"',
    'plm."LicensingTimes"',
    'plm."ProductNickname"',
    'plm."RFQContainer"',
    'plm."RFQGroup"',
    'plm."RFQItemStatus"',
    'plm."RFQWhse"',
    'plm."SeasonCode"',
    'plm."deliveryLocation"',
    'plm."externalApi"',
    'plm."ContainerHeader"',
    'plm."DesignTeamTime"',
    'plm."OrderLeadTime"',
    'plm."ProdPaymentTerms"',
    'plm."ProdShipmentTransitTime"',
    'plm."RFQItemDivision"',
    'plm."ShippingPort"'
  ];
  v_archives text[] := array[
    'archive.plm_design_team_times_356',
    'archive.plm_fob_country_356',
    'archive.plm_factory_times_356',
    'archive.plm_licensing_time_356',
    'archive.plm_licensing_times_356',
    'archive.plm_product_nickname_356',
    'archive.plm_rfq_container_356',
    'archive.plm_rfq_group_356',
    'archive.plm_rfq_item_status_356',
    'archive.plm_rfq_whse_356',
    'archive.plm_season_code_356',
    'archive.plm_delivery_location_356',
    'archive.plm_external_api_356'
  ];
  v_oids oid[] := array[]::oid[];
  v_t text;
  v_oid oid;
  v_kind char;
  v_bad text;
begin
  if to_regnamespace('dflow_prod') is null then
    raise exception '#4253/phase4-D: refusing outside dflow_prod shape (sandbox protection)';
  end if;

  foreach v_t in array v_targets loop
    v_oid := to_regclass(v_t);
    if v_oid is null then
      raise exception '#4253/phase4-D preflight: % does not exist', v_t;
    end if;
    select c.relkind into v_kind from pg_catalog.pg_class c where c.oid = v_oid;
    if v_kind <> 'r' then
      raise exception '#4253/phase4-D preflight: % is relkind %, expected r', v_t, v_kind;
    end if;
    select string_agg(distinct coalesce(r.rolname, 'PUBLIC') || ':' || a.privilege_type, ', ')
      into v_bad
    from pg_catalog.pg_class c,
         pg_catalog.aclexplode(coalesce(c.relacl, array[]::aclitem[])) a
    left join pg_catalog.pg_roles r on r.oid = a.grantee
    where c.oid = v_oid
      and coalesce(r.rolname, 'PUBLIC') not in ('postgres', 'ai_readonly_reader', 'supabase_admin', 'service_role');
    if v_bad is not null then
      raise exception '#4253/phase4-D preflight: % has non-admin grants: %', v_t, v_bad;
    end if;
    v_oids := array_append(v_oids, v_oid);
  end loop;

  if exists (select 1 from plm."ContainerHeader") then
    raise exception '#4253/phase4-D preflight: expected 0 rows in plm."ContainerHeader"';
  end if;
  if exists (select 1 from plm."DesignTeamTime") then
    raise exception '#4253/phase4-D preflight: expected 0 rows in plm."DesignTeamTime"';
  end if;
  if exists (select 1 from plm."OrderLeadTime") then
    raise exception '#4253/phase4-D preflight: expected 0 rows in plm."OrderLeadTime"';
  end if;
  if exists (select 1 from plm."ProdPaymentTerms") then
    raise exception '#4253/phase4-D preflight: expected 0 rows in plm."ProdPaymentTerms"';
  end if;
  if exists (select 1 from plm."ProdShipmentTransitTime") then
    raise exception '#4253/phase4-D preflight: expected 0 rows in plm."ProdShipmentTransitTime"';
  end if;
  if exists (select 1 from plm."RFQItemDivision") then
    raise exception '#4253/phase4-D preflight: expected 0 rows in plm."RFQItemDivision"';
  end if;
  if exists (select 1 from plm."ShippingPort") then
    raise exception '#4253/phase4-D preflight: expected 0 rows in plm."ShippingPort"';
  end if;

  foreach v_t in array v_archives loop
    if to_regclass(v_t) is not null then
      raise exception '#4253/phase4-D preflight: archive target % already exists', v_t;
    end if;
  end loop;

  select string_agg(distinct con.conrelid::regclass::text, ', ') into v_bad
  from pg_catalog.pg_constraint con
  join pg_catalog.pg_class cc on cc.oid = con.conrelid
  join pg_catalog.pg_namespace cn on cn.oid = cc.relnamespace
  where con.contype = 'f'
    and con.confrelid = any(v_oids)
    and con.conrelid <> all(v_oids)
    -- Replayed DBs keep the pre-cutover dflow schema; its FK is dropped below.
    and not (cn.nspname = 'dflow' and cc.relname = 'art_piece' and con.conname = 'art_piece_season_code_id_fkey');
  if v_bad is not null then
    raise exception '#4253/phase4-D preflight: external FKs reference targets: %', v_bad;
  end if;

  select string_agg(distinct rw.ev_class::regclass::text, ', ') into v_bad
  from pg_catalog.pg_depend d
  join pg_catalog.pg_rewrite rw on d.classid = 'pg_rewrite'::regclass and rw.oid = d.objid
  where d.refobjid = any(v_oids)
    and rw.ev_class <> all(v_oids);
  if v_bad is not null then
    raise exception '#4253/phase4-D preflight: dependent views reference targets: %', v_bad;
  end if;
end $pre$;

create schema if not exists archive;

create table archive.plm_design_team_times_356 as table plm."DesignTeamTimes";
revoke all on archive.plm_design_team_times_356 from public, anon, authenticated, service_role;
grant select on archive.plm_design_team_times_356 to ai_readonly_reader;
comment on table archive.plm_design_team_times_356 is 'Recoverable copy of plm."DesignTeamTimes", dead same-name copy retired in Phase 4 group D (#4253 / #356).';

create table archive.plm_fob_country_356 as table plm."FOBCountry";
revoke all on archive.plm_fob_country_356 from public, anon, authenticated, service_role;
grant select on archive.plm_fob_country_356 to ai_readonly_reader;
comment on table archive.plm_fob_country_356 is 'Recoverable copy of plm."FOBCountry", dead same-name copy retired in Phase 4 group D (#4253 / #356).';

create table archive.plm_factory_times_356 as table plm."FactoryTimes";
revoke all on archive.plm_factory_times_356 from public, anon, authenticated, service_role;
grant select on archive.plm_factory_times_356 to ai_readonly_reader;
comment on table archive.plm_factory_times_356 is 'Recoverable copy of plm."FactoryTimes", dead same-name copy retired in Phase 4 group D (#4253 / #356).';

create table archive.plm_licensing_time_356 as table plm."LicensingTime";
revoke all on archive.plm_licensing_time_356 from public, anon, authenticated, service_role;
grant select on archive.plm_licensing_time_356 to ai_readonly_reader;
comment on table archive.plm_licensing_time_356 is 'Recoverable copy of plm."LicensingTime", dead same-name copy retired in Phase 4 group D (#4253 / #356).';

create table archive.plm_licensing_times_356 as table plm."LicensingTimes";
revoke all on archive.plm_licensing_times_356 from public, anon, authenticated, service_role;
grant select on archive.plm_licensing_times_356 to ai_readonly_reader;
comment on table archive.plm_licensing_times_356 is 'Recoverable copy of plm."LicensingTimes", dead same-name copy retired in Phase 4 group D (#4253 / #356).';

create table archive.plm_product_nickname_356 as table plm."ProductNickname";
revoke all on archive.plm_product_nickname_356 from public, anon, authenticated, service_role;
grant select on archive.plm_product_nickname_356 to ai_readonly_reader;
comment on table archive.plm_product_nickname_356 is 'Recoverable copy of plm."ProductNickname", dead same-name copy retired in Phase 4 group D (#4253 / #356).';

create table archive.plm_rfq_container_356 as table plm."RFQContainer";
revoke all on archive.plm_rfq_container_356 from public, anon, authenticated, service_role;
grant select on archive.plm_rfq_container_356 to ai_readonly_reader;
comment on table archive.plm_rfq_container_356 is 'Recoverable copy of plm."RFQContainer", dead same-name copy retired in Phase 4 group D (#4253 / #356).';

create table archive.plm_rfq_group_356 as table plm."RFQGroup";
revoke all on archive.plm_rfq_group_356 from public, anon, authenticated, service_role;
grant select on archive.plm_rfq_group_356 to ai_readonly_reader;
comment on table archive.plm_rfq_group_356 is 'Recoverable copy of plm."RFQGroup", dead same-name copy retired in Phase 4 group D (#4253 / #356).';

create table archive.plm_rfq_item_status_356 as table plm."RFQItemStatus";
revoke all on archive.plm_rfq_item_status_356 from public, anon, authenticated, service_role;
grant select on archive.plm_rfq_item_status_356 to ai_readonly_reader;
comment on table archive.plm_rfq_item_status_356 is 'Recoverable copy of plm."RFQItemStatus", dead same-name copy retired in Phase 4 group D (#4253 / #356).';

create table archive.plm_rfq_whse_356 as table plm."RFQWhse";
revoke all on archive.plm_rfq_whse_356 from public, anon, authenticated, service_role;
grant select on archive.plm_rfq_whse_356 to ai_readonly_reader;
comment on table archive.plm_rfq_whse_356 is 'Recoverable copy of plm."RFQWhse", dead same-name copy retired in Phase 4 group D (#4253 / #356).';

create table archive.plm_season_code_356 as table plm."SeasonCode";
revoke all on archive.plm_season_code_356 from public, anon, authenticated, service_role;
grant select on archive.plm_season_code_356 to ai_readonly_reader;
comment on table archive.plm_season_code_356 is 'Recoverable copy of plm."SeasonCode", dead same-name copy retired in Phase 4 group D (#4253 / #356).';

create table archive.plm_delivery_location_356 as table plm."deliveryLocation";
revoke all on archive.plm_delivery_location_356 from public, anon, authenticated, service_role;
grant select on archive.plm_delivery_location_356 to ai_readonly_reader;
comment on table archive.plm_delivery_location_356 is 'Recoverable copy of plm."deliveryLocation", dead same-name copy retired in Phase 4 group D (#4253 / #356).';

create table archive.plm_external_api_356 as table plm."externalApi";
revoke all on archive.plm_external_api_356 from public, anon, authenticated, service_role;
grant select on archive.plm_external_api_356 to ai_readonly_reader;
comment on table archive.plm_external_api_356 is 'Recoverable copy of plm."externalApi", dead same-name copy retired in Phase 4 group D (#4253 / #356).';

-- A replayed database still has the pre-cutover dflow schema, whose table points here.
alter table if exists dflow.art_piece
  drop constraint if exists art_piece_season_code_id_fkey;

drop table plm."DesignTeamTimes";
drop table plm."FOBCountry";
drop table plm."FactoryTimes";
drop table plm."LicensingTime";
drop table plm."LicensingTimes";
drop table plm."ProductNickname";
drop table plm."RFQContainer";
drop table plm."RFQGroup";
drop table plm."RFQItemStatus";
drop table plm."RFQWhse";
drop table plm."SeasonCode";
drop table plm."deliveryLocation";
drop table plm."externalApi";
drop table plm."ContainerHeader";
drop table plm."DesignTeamTime";
drop table plm."OrderLeadTime";
drop table plm."ProdPaymentTerms";
drop table plm."ProdShipmentTransitTime";
drop table plm."RFQItemDivision";
drop table plm."ShippingPort";

do $post$
declare
  v_targets text[] := array[
    'plm."DesignTeamTimes"',
    'plm."FOBCountry"',
    'plm."FactoryTimes"',
    'plm."LicensingTime"',
    'plm."LicensingTimes"',
    'plm."ProductNickname"',
    'plm."RFQContainer"',
    'plm."RFQGroup"',
    'plm."RFQItemStatus"',
    'plm."RFQWhse"',
    'plm."SeasonCode"',
    'plm."deliveryLocation"',
    'plm."externalApi"',
    'plm."ContainerHeader"',
    'plm."DesignTeamTime"',
    'plm."OrderLeadTime"',
    'plm."ProdPaymentTerms"',
    'plm."ProdShipmentTransitTime"',
    'plm."RFQItemDivision"',
    'plm."ShippingPort"'
  ];
  v_archives text[] := array[
    'archive.plm_design_team_times_356',
    'archive.plm_fob_country_356',
    'archive.plm_factory_times_356',
    'archive.plm_licensing_time_356',
    'archive.plm_licensing_times_356',
    'archive.plm_product_nickname_356',
    'archive.plm_rfq_container_356',
    'archive.plm_rfq_group_356',
    'archive.plm_rfq_item_status_356',
    'archive.plm_rfq_whse_356',
    'archive.plm_season_code_356',
    'archive.plm_delivery_location_356',
    'archive.plm_external_api_356'
  ];
  v_t text;
  v_role text;
  v_priv text;
begin
  foreach v_t in array v_targets loop
    if to_regclass(v_t) is not null then
      raise exception '#4253/phase4-D post: % still exists', v_t;
    end if;
  end loop;
  foreach v_t in array v_archives loop
    if to_regclass(v_t) is null then
      raise exception '#4253/phase4-D post: archive % missing', v_t;
    end if;
    foreach v_role in array array['anon', 'authenticated', 'service_role'] loop
      foreach v_priv in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] loop
        if has_table_privilege(v_role, v_t, v_priv) then
          raise exception '#4253/phase4-D post: % still holds % on %', v_role, v_priv, v_t;
        end if;
      end loop;
    end loop;
    if exists (
      select 1 from pg_catalog.aclexplode(coalesce((select relacl from pg_catalog.pg_class where oid = to_regclass(v_t)), array[]::aclitem[])) a
      where a.grantee = 0
    ) then
      raise exception '#4253/phase4-D post: PUBLIC still holds privileges on %', v_t;
    end if;
    if not has_table_privilege('ai_readonly_reader', v_t, 'SELECT') then
      raise exception '#4253/phase4-D post: ai_readonly_reader lacks SELECT on %', v_t;
    end if;
  end loop;
end $post$;

notify pgrst, 'reload schema';

commit;
