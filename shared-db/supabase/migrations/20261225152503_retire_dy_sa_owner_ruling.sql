-- Issue popcre/shared-db#2541: retire misfiled legacy MG06 code SA under DY per owner ruling.
-- derived-from: 20261117020100
--
-- Owner ruling, Albert Hazan, 2026-11-29 10:24 PM EST (verbatim: "retire it").
-- ColdLion landing rows in CW001/SP001 still carry SA as active, so this migration both
-- sets core.property row 99bbe795-2528-4260-9ec2-ceaa31ce0c80 (DY/SA) to 'inactive' with
-- metadata.owner_ruling.status = 'inactive' AND guards plm.sync_core_property_from_coldlion
-- against reactivating any property marked inactive by owner_ruling.
-- NO LICENSED NAMES ARE IN THIS FILE. Idempotent and CI-safe (no-op when row absent).

set check_function_bodies = off;

create or replace function plm.sync_core_property_from_coldlion(p_apply boolean default false)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'extensions'
as $fn$
declare
  v_actor constant text := 'plm.sync_core_property_from_coldlion (#6194, #6463)';
  r record;
  v_id uuid; v_n integer;
  v_created integer := 0; v_coded integer := 0; v_renamed integer := 0; v_status integer := 0; v_seen integer := 0;
  v_skipped jsonb := '[]'::jsonb;
  v_has_app boolean := to_regclass('dflow_prod."merchGroup"') is not null;
  v_counts jsonb;
  v_cur record;
begin
  if to_regclass('coldlion.merch_group_detail') is null then
    return jsonb_build_object('note','coldlion landing absent; nothing to do');
  end if;
  if (select count(*) from coldlion.merch_group_detail where mg_type_code = '06') = 0 then
    return jsonb_build_object('note','no ColdLion MG06 rows landed; nothing to do');
  end if;
  if (select count(*) from coldlion.merch_group_detail where mg_type_code = '06'
        and last_seen_at > now() - interval '3 days') = 0 then
    raise exception '#6194: ColdLion MG06 landing is older than 3 days; refusing to sync from a stale copy';
  end if;

  create temp table if not exists _cl_prop (
    code text primary key, name text, active boolean, licensor_id uuid, how text
  ) on commit drop;
  truncate _cl_prop;

  insert into _cl_prop(code, name, active)
  select mg_code, (array_agg(mg_desc order by (active = 'Y') desc, mod_time desc nulls last))[1], bool_or(active = 'Y')
    from coldlion.merch_group_detail
   where mg_type_code = '06' and division_code in ('CW001', 'SP001')
     and nullif(btrim(mg_code), '') is not null and nullif(btrim(mg_desc), '') is not null
   group by mg_code;

  -- Licensor 1: the one licensor that already owns this code in core.property.
  update _cl_prop c set licensor_id = x.lid, how = 'existing_code'
    from (select code, min(licensor_id::text)::uuid lid from core.property where code is not null
           group by code having count(distinct licensor_id) = 1) x
   where x.code = c.code;

  -- Licensor 2: the MG05 parent the app list gives this MG06 code (production only).
  if v_has_app and exists (select 1 from pg_attribute where attrelid = to_regclass('dflow_prod."merchGroup"')
                            and attname = 'divisionCode_fk' and not attisdropped) then
    -- MG groups are division-specific: the parent is read within the child's own licensed division.
      update _cl_prop c set licensor_id = l.id, how = 'app_parent'
        from (select m.mg_code c, min(p.mg_code) lic
                from dflow_prod."merchGroup" m join dflow_prod."merchGroup" p on p.mg_id = m.parent_id
               where m."mgTypeCode" = '06' and p."mgTypeCode" = '05'
                 and coalesce(m."divisionCode_fk", 'CW001') in ('CW001', 'SP001')
                 and p."divisionCode_fk" is not distinct from m."divisionCode_fk"
               group by m.mg_code having count(distinct p.mg_code) = 1) a
        join core.licensor l on l.code = a.lic
       where a.c = c.code and c.licensor_id is null;
  elsif v_has_app then
    -- static SQL: plpgsql plans it only when this branch runs, so it is safe where dflow_prod is absent.
      update _cl_prop c set licensor_id = l.id, how = 'app_parent'
        from (select m.mg_code c, min(p.mg_code) lic
                from dflow_prod."merchGroup" m join dflow_prod."merchGroup" p on p.mg_id = m.parent_id
               where m."mgTypeCode" = '06' group by m.mg_code having count(distinct p.mg_code) = 1) a
        join core.licensor l on l.code = a.lic
       where a.c = c.code and c.licensor_id is null;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('code', code, 'name', name, 'active', active) order by code), '[]'::jsonb)
    into v_skipped from _cl_prop where licensor_id is null;

  for r in select * from _cl_prop where licensor_id is not null order by code loop
    v_seen := v_seen + 1;
    v_id := null;
    select id into v_id from core.property where licensor_id = r.licensor_id and code = r.code;
    if v_id is null then
      select count(*), min(id::text)::uuid into v_n, v_id from core.property
       where licensor_id = r.licensor_id and code is null and lower(name) = lower(r.name);
      if v_n <> 1 then v_id := null; end if;
      if v_id is not null then
        v_coded := v_coded + 1;
        if p_apply then
          insert into plm.licensing_write_authorization(backend_pid,transaction_id,target_table,write_kind,plan_id,plan_hash,actor,protected_columns,expires_at)
          values (pg_backend_pid(), txid_current(), 'core.property', 'scrape_consolidation', gen_random_uuid(),
            encode(extensions.digest('6194/code/'||r.code,'sha256'),'hex'), v_actor,
            case when (select name from core.property where id = v_id) = r.name then array['code'] else array['name','code'] end,
            clock_timestamp() + interval '1 minute');
          update core.property
             set code = r.code, name = r.name, updated_at = now(),
                 metadata = coalesce(metadata,'{}'::jsonb) || jsonb_build_object('coldlion_sync', jsonb_build_object(
                   'issue', 6194, 'coded_at', now(), 'previous_name', name))
           where id = v_id;
        end if;
      end if;
    end if;

    if v_id is null then
      v_created := v_created + 1;
      if p_apply then
        insert into plm.licensing_write_authorization(backend_pid,transaction_id,target_table,write_kind,plan_id,plan_hash,actor,protected_columns,expires_at)
        values (pg_backend_pid(), txid_current(), 'core.property', 'licensing_review_create', gen_random_uuid(),
          encode(extensions.digest('6194/create/'||r.code,'sha256'),'hex'), v_actor,
          array['licensor_id','name','code','status'], clock_timestamp() + interval '1 minute');
        insert into core.property(licensor_id, name, code, status, metadata)
        values (r.licensor_id, r.name, r.code, 'potential',
                jsonb_build_object('coldlion_sync', jsonb_build_object('issue', 6194, 'created_at', now(), 'licensor_from', r.how)))
        returning id into v_id;
      end if;
    end if;

    if not p_apply and v_id is null then continue; end if;

    select name, status::text st into v_cur from core.property where id = v_id;
    if v_cur.name is distinct from r.name and not (not p_apply and v_coded > 0 and (select code from core.property where id = v_id) is null) then
      v_renamed := v_renamed + 1;
      if p_apply then
        insert into plm.licensing_write_authorization(backend_pid,transaction_id,target_table,write_kind,plan_id,plan_hash,actor,protected_columns,expires_at)
        values (pg_backend_pid(), txid_current(), 'core.property', 'scrape_consolidation', gen_random_uuid(),
          encode(extensions.digest('6194/name/'||r.code,'sha256'),'hex'), v_actor, array['name'], clock_timestamp() + interval '1 minute');
        update core.property
           set name = r.name, updated_at = now(),
               metadata = coalesce(metadata,'{}'::jsonb) || jsonb_build_object('coldlion_sync',
                 coalesce(metadata->'coldlion_sync','{}'::jsonb) || jsonb_build_object('issue', 6194, 'renamed_at', now(), 'previous_name', name))
         where id = v_id;
      end if;
    end if;
    if v_cur.st is distinct from (case when r.active then 'active' else 'inactive' end)
       and not (
         r.active
         and v_cur.st = 'inactive'
         and coalesce((select p.metadata->'owner_ruling'->>'status' from core.property p where p.id = v_id), '') = 'inactive'
       ) then
      v_status := v_status + 1;
      if p_apply then
        insert into plm.licensing_write_authorization(backend_pid,transaction_id,target_table,write_kind,plan_id,plan_hash,actor,protected_columns,expires_at)
        values (pg_backend_pid(), txid_current(), 'core.property', 'coldlion_status', gen_random_uuid(),
          encode(extensions.digest('6194/status/'||r.code,'sha256'),'hex'), v_actor, array['status'], clock_timestamp() + interval '1 minute');
        update core.property set status = case when r.active then 'active' else 'inactive' end::app.entity_status, updated_at = now()
         where id = v_id;
      end if;
    end if;
  end loop;

  v_counts := jsonb_build_object('coldlion_values', (select count(*) from _cl_prop), 'placed', v_seen,
    'created', v_created, 'coded', v_coded, 'renamed', v_renamed, 'status_changed', v_status,
    'skipped_no_licensor', jsonb_array_length(v_skipped));
  insert into plm.coldlion_property_sync_run(applied, counts, skipped) values (p_apply, v_counts, v_skipped);
  return v_counts || jsonb_build_object('applied', p_apply);
end;
$fn$;
revoke all on function plm.sync_core_property_from_coldlion(boolean) from public, anon, authenticated;

do $retire_dy_sa$
declare
  v_prop_id constant uuid := '99bbe795-2528-4260-9ec2-ceaa31ce0c80'::uuid;
  v_ruled_at constant timestamptz := timestamptz '2026-11-30 03:24:42+00';
  v_actor constant text := 'shared-db migration 20261225152503';
  v_prop_name text;
  v_status text;
  v_owner_status text;
begin
  select p.name, p.status::text, coalesce(p.metadata->'owner_ruling'->>'status', '')
    into v_prop_name, v_status, v_owner_status
    from core.property p
    join core.licensor l on l.id = p.licensor_id
   where p.id = v_prop_id
     and l.code = 'DY'
     and p.code = 'SA';

  if not found then
    raise notice '#2541: DY/SA row % absent in this database; skipping', v_prop_id;
    return;
  end if;

  if not exists (
    select 1
      from core.taxonomy_owner_ruling
     where entity_table = 'property'
       and entity_id = v_prop_id
       and ruled_at = v_ruled_at
  ) then
    insert into core.taxonomy_owner_ruling (
      entity_schema, entity_table, entity_id, entity_code, entity_name,
      ruling, ruled_by, ruled_at, ruling_evidence, action_taken
    )
    values (
      'core', 'property', v_prop_id, 'SA', v_prop_name,
      'Owner decision 2026-11-29 (Albert Hazan chat, verbatim: "retire it"): retire misfiled legacy MG06 code SA under DY.',
      'Albert Hazan', v_ruled_at,
      'Direct owner instruction in chat 2026-11-29 10:24 PM EST (popcre/shared-db#2541)',
      'core.property.status set to inactive with metadata.owner_ruling.status=inactive; plm.sync_core_property_from_coldlion guarded against reactivating owner-retired properties.'
    );
  end if;

  if v_status <> 'inactive' then
    insert into plm.licensing_write_authorization (
      backend_pid, transaction_id, target_table, write_kind, plan_id, plan_hash,
      actor, protected_columns, expires_at
    )
    values (
      pg_backend_pid(), txid_current(), 'core.property', 'coldlion_status', gen_random_uuid(),
      encode(extensions.digest('2541/retire-dy-sa/' || v_prop_id::text, 'sha256'), 'hex'),
      v_actor, array['status'], clock_timestamp() + interval '1 minute'
    );

    update core.property
       set status = 'inactive'::app.entity_status,
           metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
             'owner_ruling', jsonb_build_object(
               'status', 'inactive',
               'ruled_by', 'Albert Hazan',
               'ruled_on', '2026-11-29',
               'migration', '20261225152503',
               'issue', 2541
             )
           ),
           updated_at = now()
     where id = v_prop_id;
  elsif v_owner_status <> 'inactive' then
    update core.property
       set metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
             'owner_ruling', jsonb_build_object(
               'status', 'inactive',
               'ruled_by', 'Albert Hazan',
               'ruled_on', '2026-11-29',
               'migration', '20261225152503',
               'issue', 2541
             )
           ),
           updated_at = now()
     where id = v_prop_id;
  end if;

  if exists (
    select 1
      from core.property
     where id = v_prop_id
       and (status::text <> 'inactive' or coalesce(metadata->'owner_ruling'->>'status', '') <> 'inactive')
  ) then
    raise exception '#2541 post-condition: DY/SA row % is not inactive with owner_ruling metadata', v_prop_id;
  end if;
end
$retire_dy_sa$;
