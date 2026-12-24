-- =====================================================================================
-- PopDAM: the "read-only" database query is read-only in the database.
-- Work issue popcre/shared-db#8224. App issue u2giants/popdam3#2032.
-- derived-from: none
--
-- 1. role popdam_inspector: no login, SELECT on the PopDAM tables below and nothing else.
--    BYPASSRLS so a listed table never answers zero rows by accident (same choice as
--    ai_readonly_reader, #7132); the boundary is the table list, not row rules.
--    Left out on purpose: tables holding sign-in material (agent_registrations,
--    agent_pairings, helper_tokens, helper_devices) and tables about people or shared
--    with other applications.
-- 2. public.popdam_inspector_query(text): what an administrator types in the PopDAM
--    Database Inspector. Runs as popdam_inspector, in a read-only transaction.
-- 3. public.execute_readonly_query(text): the ERP readers' query. Same signature, owner,
--    grants, results and time limit; the transaction is now read-only. Its keyword guard is
--    REMOVED, not repaired: it never matched ("\b" is not a word boundary in PostgreSQL),
--    and the ERP search box text is inside the query, so a working guard would refuse a
--    search for an ordinary word such as "drop".
--
-- Read-only lasts until the transaction ends. No caller writes after calling either one.
--
-- statement_timeout: PostgREST applies a function's own statement_timeout to the request.
-- A direct SQL call is bounded by the caller's own statement_timeout instead.
--
-- PLAIN CREATE ROLE on purpose: a pre-existing role must fail the apply, not be adopted.
-- ROLLBACK (forward fix): point the app back at execute_readonly_query, then
--   drop function public.popdam_inspector_query(text);
--   drop owned by popdam_inspector; drop role popdam_inspector;
-- =====================================================================================

create role popdam_inspector nologin noinherit nosuperuser nocreatedb nocreaterole noreplication bypassrls;
comment on role popdam_inspector is
  'Owner of public.popdam_inspector_query. SELECT on listed PopDAM tables only. shared-db#8224, u2giants/popdam3#2032.';

grant select on table
  public.admin_config,
  public.asset_checkouts,
  public.asset_effective_tags,
  public.asset_path_history,
  public.asset_tags,
  public.assets,
  public.bulk_operation_runs,
  public.erp_enrichment_log,
  public.erp_sync_runs,
  public.pdf_text_samples,
  public.popdam_item_state,
  public.processing_queue,
  public.product_category_predictions,
  public.render_queue,
  public.sku_files_used,
  public.sku_style_guide_links,
  public.style_group_tags,
  public.style_groups,
  public.style_guide_crawl_runs,
  public.style_guide_file_tags,
  public.style_guide_files,
  public.style_guide_render_queue,
  public.style_guide_tags,
  public.style_tracker_rows,
  public.tiff_optimization_queue
to popdam_inspector;

create function public.popdam_inspector_query(query_text text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
set statement_timeout = '15s'
as $function$
declare
  v_rows refcursor;
  v_result jsonb;
begin
  perform set_config('transaction_read_only', 'on', true);
  -- PostgREST keeps the server's own request headers in these settings.
  perform set_config('request.headers', '', true),
          set_config('request.cookies', '', true),
          set_config('request.jwt.claims', '', true);

  -- The platform lets every role read the "net" request queue, which all applications
  -- share, and that grant cannot be removed (docs/security/pg-net-direct-login-rule.md).
  -- Nothing uses it today. While it holds rows, refuse before running the text: the text
  -- reads the same snapshot as this check, so it can never see one.
  if to_regclass('net.http_request_queue') is not null then
    if exists (select 1 from net.http_request_queue) or exists (select 1 from net._http_response) then
      raise object_not_in_prerequisite_state using
        message = 'The database inspector is unavailable while the shared request queue holds rows.';
    end if;
  end if;

  -- The block always rolls back, so a session setting changed by the text does not
  -- stay behind on the pooled connection. v_result keeps its value.
  begin
    -- A cursor accepts exactly one statement.
    open v_rows for execute
      'select coalesce(jsonb_agg(row_to_json(t)), ''[]''::jsonb) from (' || query_text || E'\n) t';
    fetch v_rows into v_result;
    close v_rows;

    raise exception using errcode = 'PI001', message = 'rollback';
  exception
    when query_canceled or others then
      -- Session locks survive a rollback.
      perform pg_catalog.pg_advisory_unlock_all();
      if sqlstate like '22%' then
        -- The original message can quote a stored value.
        raise exception using
          errcode = sqlstate,
          message = 'The query met a value it could not convert or calculate.';
      elsif sqlstate <> 'PI001' then
        raise;
      end if;
  end;

  return v_result;
end;
$function$;

comment on function public.popdam_inspector_query(text) is
  'Runs one read-only SELECT typed by a PopDAM administrator, limited to the tables granted to role popdam_inspector. Service-role only. shared-db#8224, u2giants/popdam3#2032.';

revoke all on function public.popdam_inspector_query(text) from public, anon, authenticated;
grant execute on function public.popdam_inspector_query(text) to service_role;

-- postgres is not a superuser on the hosted project: to hand over ownership it must be able
-- to act as the role, and the role needs CREATE on the schema for that moment only.
grant popdam_inspector to postgres with inherit false, set true;
grant create on schema public to popdam_inspector;
alter function public.popdam_inspector_query(text) owner to popdam_inspector;
revoke create on schema public from popdam_inspector;
revoke popdam_inspector from postgres;

create or replace function public.execute_readonly_query(query_text text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
set statement_timeout = '15s'
as $function$
declare
  result jsonb;
begin
  perform set_config('transaction_read_only', 'on', true);

  -- Allow SELECT and WITH ... SELECT. A friendlier message only; the line above is the guard.
  if lower(trim(query_text)) !~ '^(select|with)\s' then
    raise exception 'Only SELECT queries are allowed';
  end if;

  execute format('SELECT jsonb_agg(row_to_json(t)) FROM (%s) t', query_text) into result;

  return coalesce(result, '[]'::jsonb);
end;
$function$;

comment on function public.execute_readonly_query(text) is
  'Runs a SELECT built by PopDAM server code, in a read-only transaction, with the owner''s read access. Never pass text a person typed: use popdam_inspector_query. Service-role only. shared-db#8224.';

revoke all on function public.execute_readonly_query(text) from public, anon, authenticated;
grant execute on function public.execute_readonly_query(text) to service_role;
