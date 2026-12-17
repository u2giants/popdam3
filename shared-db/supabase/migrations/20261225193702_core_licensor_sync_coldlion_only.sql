-- Issue popcre/shared-db#7801 (claim #7808, version 20261225193702).
-- derived-from: 20261117020100
-- Owner ruling (Albert Hazan, 2026-12-17 12:57 PM EST, exact words):
-- "everything inactive in Coldlion API should be inactive in our system."
--
-- Remove the dflow_prod."merchGroup" merge/OR-override block from
-- plm.sync_core_licensor_from_coldlion(boolean), so inactive ColdLion MG05
-- codes such as DC, HP, NA, and ZZ are not resurrected by stale DesignFlow rows.
-- Rollback: re-apply the function body from 20261117020100.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '2min';

create or replace function plm.sync_core_licensor_from_coldlion(p_apply boolean default false)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'extensions'
as $fn$
declare
  v_actor constant text := 'plm.sync_core_licensor_from_coldlion (#6440, #6463, #7801)';
  r record; v_id uuid; v_n integer; v_cur record; v_want text;
  v_created integer := 0; v_coded integer := 0; v_renamed integer := 0; v_status integer := 0; v_retired integer := 0;
  v_counts jsonb;
begin
  if to_regclass('coldlion.merch_group_detail') is null
     or not exists (select 1 from coldlion.merch_group_detail where mg_type_code = '05' and division_code in ('CW001', 'SP001')
                     and last_seen_at > now() - interval '3 days') then
    return jsonb_build_object('note', 'no fresh ColdLion MG05 landing; nothing to do');
  end if;

  perform set_config('app.core_licensor_writer', 'mg05_feed', true);

  create temp table if not exists _mg05 (c text primary key, n text, act boolean) on commit drop;
  truncate _mg05;
  insert into _mg05(c, n, act)
  select mg_code, (array_agg(mg_desc order by (active = 'Y') desc, mod_time desc nulls last))[1], bool_or(active = 'Y')
    from coldlion.merch_group_detail
   where mg_type_code = '05' and division_code in ('CW001', 'SP001')
     and nullif(btrim(mg_code), '') is not null and nullif(btrim(mg_desc), '') is not null
   group by mg_code;

  for r in select * from _mg05 order by c loop
    v_want := case when r.act then 'active' else 'inactive' end;
    v_id := null;
    select id into v_id from core.licensor where code = r.c;

    if v_id is null then
      -- A row outside MG05 (no code, or a code MG05 does not have) whose name is this MG05 name
      -- takes the code, so everything already pointing at it keeps working.
      select count(*), min(id::text)::uuid into v_n, v_id from core.licensor l
       where (l.code is null or not exists (select 1 from _mg05 m where m.c = l.code))
         and upper(regexp_replace(l.name, '[^A-Za-z0-9]', '', 'g')) = upper(regexp_replace(r.n, '[^A-Za-z0-9]', '', 'g'));
      if v_n <> 1 then v_id := null; end if;
      if v_id is not null then
        v_coded := v_coded + 1;
        if p_apply then
          insert into plm.licensing_write_authorization(backend_pid,transaction_id,target_table,write_kind,plan_id,plan_hash,actor,protected_columns,expires_at)
          values (pg_backend_pid(), txid_current(), 'core.licensor', 'scrape_consolidation', gen_random_uuid(),
            encode(extensions.digest('6440/licensor/code/'||r.c,'sha256'),'hex'), v_actor,
            case when (select name from core.licensor where id = v_id) = r.n then array['code'] else array['name','code'] end,
            clock_timestamp() + interval '1 minute');
          update core.licensor
             set code = r.c, name = r.n,
                 metadata = coalesce(metadata,'{}'::jsonb) || jsonb_build_object('coldlion_sync',
                   jsonb_build_object('issue', 6440, 'coded_at', now(), 'previous_name', name, 'previous_code', code))
           where id = v_id;
        end if;
      end if;
    end if;

    if v_id is null then
      v_created := v_created + 1;
      if p_apply then
        insert into plm.licensing_write_authorization(backend_pid,transaction_id,target_table,write_kind,plan_id,plan_hash,actor,protected_columns,expires_at)
        values (pg_backend_pid(), txid_current(), 'core.licensor', 'scrape_consolidation', gen_random_uuid(),
          encode(extensions.digest('6440/licensor/create/'||r.c,'sha256'),'hex'), v_actor,
          array['name','code','status'], clock_timestamp() + interval '1 minute');
        insert into core.licensor(name, code, status, metadata)
        values (r.n, r.c, v_want::app.entity_status,
                jsonb_build_object('coldlion_sync', jsonb_build_object('issue', 6440, 'created_at', now())));
      end if;
      continue;
    end if;
    if not p_apply and (select code from core.licensor where id = v_id) is distinct from r.c then continue; end if;

    select name, status::text st into v_cur from core.licensor where id = v_id;
    if v_cur.name is distinct from r.n then
      v_renamed := v_renamed + 1;
      if p_apply then
        insert into plm.licensing_write_authorization(backend_pid,transaction_id,target_table,write_kind,plan_id,plan_hash,actor,protected_columns,expires_at)
        values (pg_backend_pid(), txid_current(), 'core.licensor', 'scrape_consolidation', gen_random_uuid(),
          encode(extensions.digest('6440/licensor/name/'||r.c,'sha256'),'hex'), v_actor, array['name'], clock_timestamp() + interval '1 minute');
        update core.licensor
           set name = r.n,
               metadata = coalesce(metadata,'{}'::jsonb) || jsonb_build_object('coldlion_sync',
                 coalesce(metadata->'coldlion_sync','{}'::jsonb) || jsonb_build_object('issue', 6440, 'renamed_at', now(), 'previous_name', name))
         where id = v_id;
      end if;
    end if;
    if v_cur.st is distinct from v_want then
      v_status := v_status + 1;
      if p_apply then
        insert into plm.licensing_write_authorization(backend_pid,transaction_id,target_table,write_kind,plan_id,plan_hash,actor,protected_columns,expires_at)
        values (pg_backend_pid(), txid_current(), 'core.licensor', 'coldlion_status', gen_random_uuid(),
          encode(extensions.digest('6440/licensor/status/'||r.c,'sha256'),'hex'), v_actor, array['status'], clock_timestamp() + interval '1 minute');
        update core.licensor set status = v_want::app.entity_status where id = v_id;
      end if;
    end if;
  end loop;

  -- Retire, recoverably, every row MG05 does not have. Never deleted; references keep working.
  for r in
    select id, code, status::text st from core.licensor l
     where l.status::text <> 'inactive'
       and (l.code is null or not exists (select 1 from _mg05 m where m.c = l.code))
  loop
    v_retired := v_retired + 1;
    if p_apply then
      insert into plm.licensing_write_authorization(backend_pid,transaction_id,target_table,write_kind,plan_id,plan_hash,actor,protected_columns,expires_at)
      values (pg_backend_pid(), txid_current(), 'core.licensor', 'coldlion_status', gen_random_uuid(),
        encode(extensions.digest('6440/licensor/retire/'||r.id::text,'sha256'),'hex'), v_actor, array['status'], clock_timestamp() + interval '1 minute');
      update core.licensor
         set status = 'inactive',
             metadata = coalesce(metadata,'{}'::jsonb) || jsonb_build_object('mg05_retired',
               jsonb_build_object('issue', 6440, 'retired_at', now(), 'previous_status', r.st, 'code', r.code))
       where id = r.id;
    end if;
  end loop;

  v_counts := jsonb_build_object('entity', 'licensor', 'mg05_codes', (select count(*) from _mg05),
    'created', v_created, 'coded', v_coded, 'renamed', v_renamed, 'status_changed', v_status, 'retired', v_retired);
  insert into plm.coldlion_property_sync_run(applied, counts) values (p_apply, v_counts);
  return v_counts || jsonb_build_object('applied', p_apply);
end;
$fn$;

comment on function plm.sync_core_licensor_from_coldlion(boolean) is 'Sync core.licensor nightly from ColdLion CW001/SP001 MG05 landing only (#6440, #6463, #7801). Inactive ColdLion codes become inactive; stale DesignFlow merchGroup rows never override ColdLion.';
revoke all on function plm.sync_core_licensor_from_coldlion(boolean) from public, anon, authenticated, service_role;

do $first$
begin
  if exists (select 1 from coldlion.merch_group_detail where mg_type_code = '05' and division_code in ('CW001','SP001')
              and last_seen_at > now() - interval '3 days') then
    raise notice '#7801 licensors: %', plm.sync_core_licensor_from_coldlion(true);
  else
    raise notice '#7801: no fresh ColdLion landing here (preview/CI)';
  end if;
end;
$first$;

commit;
