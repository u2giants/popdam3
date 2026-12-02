-- Behavioural contract for migration 20261225141301 (#7132): read-only role
-- ai_readonly_reader for AI helper tools. Catalog and privilege contract only.
-- Runs inside a transaction that rolls back.

do $contract$
declare
  v_rel text;
  v_priv text;
  v_oid oid;
begin
  if not exists (select 1 from pg_roles where rolname = 'ai_readonly_reader') then
    raise exception 'ai_readonly_reader is missing';
  end if;
  -- NOLOGIN in git; login is provisioned outside git after promotion.
  if exists (select 1 from pg_roles where rolname = 'ai_readonly_reader'
             and (rolcanlogin or rolsuper or rolcreatedb or rolcreaterole or rolreplication)) then
    raise exception 'ai_readonly_reader has an unexpected role attribute';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'ai_readonly_reader' and rolbypassrls) then
    raise exception 'ai_readonly_reader must bypass row rules to read business tables';
  end if;
  if not exists (select 1 from pg_db_role_setting s join pg_roles r on r.oid = s.setrole
                 where r.rolname = 'ai_readonly_reader'
                   and 'default_transaction_read_only=on' = any(s.setconfig)) then
    raise exception 'ai_readonly_reader lacks default_transaction_read_only=on';
  end if;
  if pg_has_role('ai_readonly_reader', 'authenticated', 'MEMBER')
     or pg_has_role('ai_readonly_reader', 'service_role', 'MEMBER') then
    raise exception 'ai_readonly_reader must not be a member of an API role';
  end if;

  -- Role limits (#7135 finding 6).
  if not exists (select 1 from pg_roles where rolname = 'ai_readonly_reader' and rolconnlimit = 5) then
    raise exception 'ai_readonly_reader connection limit is not 5';
  end if;
  foreach v_priv in array array['statement_timeout=30s', 'idle_in_transaction_session_timeout=60s'] loop
    if not exists (select 1 from pg_db_role_setting s join pg_roles r on r.oid = s.setrole
                   where r.rolname = 'ai_readonly_reader' and v_priv = any(s.setconfig)) then
      raise exception 'ai_readonly_reader lacks %', v_priv;
    end if;
  end loop;

  -- No effective write privilege on any relation, PUBLIC grants and
  -- materialized views included (#7135 finding 3).
  for v_oid in
    select c.oid from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname not in ('pg_catalog', 'information_schema') and n.nspname !~ '^pg_toast'
      and n.nspname = any(array['plm','dflow_prod','core','api','public','dam','hts_rag','coldlion','pim','app','crm','ingest','archive','dflow_archive','supabase_migrations'])
      and c.relkind in ('r', 'p', 'v', 'm', 'f')
  loop
    foreach v_priv in array array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] loop
      if has_table_privilege('ai_readonly_reader', v_oid, v_priv) then
        raise exception 'ai_readonly_reader holds % on %', v_priv, v_oid::regclass;
      end if;
    end loop;
  end loop;
  -- No CREATE in any schema, public included (#7135 finding 4).
  if exists (select 1 from pg_namespace n
             where has_schema_privilege('ai_readonly_reader', n.oid, 'CREATE')) then
    raise exception 'ai_readonly_reader can CREATE in a schema';
  end if;
  -- No default privileges, so future tables are never auto-granted (#7135 finding 2).
  if exists (select 1 from pg_default_acl d, aclexplode(d.defaclacl) x
             where x.grantee = 'ai_readonly_reader'::regrole) then
    raise exception 'ai_readonly_reader holds default privileges';
  end if;

  -- Supabase system schemas stay closed.
  foreach v_rel in array array['auth', 'storage', 'vault'] loop
    if to_regnamespace(v_rel) is not null
       and has_schema_privilege('ai_readonly_reader', v_rel, 'USAGE') then
      raise exception 'ai_readonly_reader has USAGE on %', v_rel;
    end if;
  end loop;

  -- Secret columns and token tables are withheld (existence-guarded).
  foreach v_rel in array array['app.users', 'dflow_prod.users'] loop
    if to_regclass(v_rel) is not null
       and has_column_privilege('ai_readonly_reader', v_rel, 'passw', 'SELECT') then
      raise exception 'ai_readonly_reader can read %.passw', v_rel;
    end if;
  end loop;
  -- Non-secret columns on filtered tables stay readable (#7135 finding 6).
  foreach v_rel in array array['app.users', 'dflow_prod.users'] loop
    -- Skip when the schema arrived after the grant migration (from-empty replay
    -- order); the role takes no default privileges by design.
    if to_regclass(v_rel) is not null
       and has_schema_privilege('ai_readonly_reader', split_part(v_rel, '.', 1), 'USAGE')
       and not has_any_column_privilege('ai_readonly_reader', v_rel, 'SELECT') then
      raise exception 'ai_readonly_reader lost every column of %', v_rel;
    end if;
  end loop;
  if to_regclass('public.agent_registrations') is not null
     and has_column_privilege('ai_readonly_reader', 'public.agent_registrations', 'agent_key_hash', 'SELECT') then
    raise exception 'ai_readonly_reader can read agent_key_hash';
  end if;
  -- Bearer, claim and lease tokens are withheld (#7135 finding 1).
  if exists (
    select 1 from pg_attribute a join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and c.relkind in ('r', 'p', 'v', 'm', 'f')
      and a.attnum > 0 and not a.attisdropped
      and a.attname ~ '^(passw|.*_passw|token|replaced_token|initiated_token|agent_key_hash|.*_token_hash|.*lease_token|.*lease_token_hash)$'
      and has_column_privilege('ai_readonly_reader', c.oid, a.attnum, 'SELECT')) then
    raise exception 'ai_readonly_reader can read a secret column';
  end if;
  foreach v_rel in array array['public.helper_tokens', 'app.auth_token', 'app.quote_auth_token',
                               'dflow_prod.auth_token', 'dflow_prod.quote_auth_token'] loop
    if to_regclass(v_rel) is not null
       and has_any_column_privilege('ai_readonly_reader', v_rel, 'SELECT') then
      raise exception 'ai_readonly_reader can read %', v_rel;
    end if;
  end loop;

  -- It can read ordinary business tables created by migrations (existence-guarded).
  foreach v_rel in array array['core.licensor'] loop
    if to_regclass(v_rel) is not null
       and not has_table_privilege('ai_readonly_reader', v_rel, 'SELECT') then
      raise exception 'ai_readonly_reader cannot read %', v_rel;
    end if;
  end loop;
end
$contract$;

-- Live check as the role: writes fail even with read-only turned off (#7135 finding 6).
grant ai_readonly_reader to postgres;
set local role ai_readonly_reader;
set local default_transaction_read_only = off;

select count(*) from core.licensor;

do $deny$
begin
  begin
    update core.licensor set id = id where false;
    raise exception 'ai_readonly_reader was able to UPDATE core.licensor';
  exception when insufficient_privilege then null;
  end;
  if to_regclass('public.helper_tokens') is not null then
    begin
      perform 1 from public.helper_tokens limit 1;
      raise exception 'ai_readonly_reader was able to read public.helper_tokens';
    exception when insufficient_privilege then null;
    end;
  end if;
  begin
    create table public.ai_readonly_reader_probe (id int);
    raise exception 'ai_readonly_reader was able to CREATE in public';
  exception when insufficient_privilege then null;
  end;
end
$deny$;

reset role;
