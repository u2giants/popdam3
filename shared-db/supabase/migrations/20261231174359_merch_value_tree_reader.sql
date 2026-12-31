-- Issue #8788. The merchandise value list for the Teams request checker
-- (popcre/ai-devops#3869): one read-only function and one role that may only run it.
-- derived-from: none
--
-- Owner approval, Albert Hazan, 2026-12-31 (Questions for Albert Q244, choice A):
-- "build the automatic checker.", with a DesignFlow login that can only read the
-- merchandise code list.
--
-- api.merch_value_tree() returns MG02 and MG03 values with their parent path and,
-- for an MG03, how many items carry it. No item, person or price is returned.
-- SECURITY DEFINER, so the role needs no table grant. LANGUAGE plpgsql, so the
-- body is not resolved at creation (as api.oracle_user_directory, 20261106010627).
--
-- LOGIN: NOLOGIN here. Sign-in is enabled afterwards outside git; the password
-- lives only in 1Password vibe_coding (same pattern as oracle_directory_reader).
-- PLAIN CREATE ROLE on purpose: a role that already exists must fail the apply.
-- ROLLBACK (forward fix): drop function api.merch_value_tree(); drop role merch_value_reader;

begin;
set lock_timeout = '5s';
set statement_timeout = '5min';

create role merch_value_reader nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls connection limit 3;
comment on role merch_value_reader is
  'Issue #8788. Login of the Teams request checker. EXECUTE on api.merch_value_tree() only; no table grants.';
alter role merch_value_reader set statement_timeout = '30s';
alter role merch_value_reader set idle_in_transaction_session_timeout = '60s';
alter role merch_value_reader set default_transaction_read_only = on;
grant usage on schema api to merch_value_reader;

create function api.merch_value_tree()
returns table (division text, mg_type text, category text, code text, name text, parent text, items bigint)
language plpgsql
stable
security definer
set search_path = ''
as $fn$
begin
  return query
  select m."divisionCode_fk"::text, m."mgTypeCode"::text, m."mgCategory"::text, m.mg_code::text, m.mg_desc::text,
         concat(g.mg_code || ' ' || g.mg_desc || ' > ', p.mg_code || ' ' || p.mg_desc),
         coalesce(h.item_count, 0)
  from dflow_prod."merchGroup" m
  join dflow_prod."merchGroup" p on p.mg_id = m.parent_id
  left join dflow_prod."merchGroup" g on g.mg_id = p.parent_id
  left join (
    select i.udf_merchgroup03_id as mg_id, count(*) as item_count
    from dflow_prod."itemHeader" i
    where i.udf_merchgroup03_id is not null
    group by i.udf_merchgroup03_id
  ) h on h.mg_id = m.mg_id
  where m."mgTypeCode" in ('02', '03');
end
$fn$;
comment on function api.merch_value_tree() is
  'Issue #8788. Read-only MG02 and MG03 values with their DesignFlow parent path and item count, for the Teams request checker.';

revoke all on function api.merch_value_tree() from public, anon, authenticated, service_role;
grant execute on function api.merch_value_tree() to merch_value_reader;

commit;
