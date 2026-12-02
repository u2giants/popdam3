-- Issue #7135 (claim #7400). Review finding on #7134: ai_readonly_reader has
-- BYPASSRLS, and 20261225141301 left it able to read bearer tokens.
-- derived-from: 20261225141301
--
-- WHAT THIS CHANGES (forward fix; 20261225141301 is merged and not edited).
--   * public.helper_tokens: its id IS the single-use action token, normally
--     hidden per user by RLS. The reader loses all access to the table.
--   * Any column named *_token_hash, *lease_token or *lease_token_hash (claim
--     and lease secrets, e.g. pim.ai_activity_triage_eligibility.
--     reservation_token_hash, pim.ai_activity_triage_runs.lease_token_hash,
--     public.dam_search_documents.embedding_lease_token) is withheld: the table
--     grant becomes a column grant on every other column.
--   * Self-check uses effective privileges (has_*_privilege, so PUBLIC grants
--     count), covers materialized views, and filters to real relations.
--   * The reader holds no default privileges (finding 2): a later table needs
--     its own explicit grant. Asserted below.
-- No-op when the role does not exist (non-shared layouts).
--
-- ROLLBACK (forward fix): re-grant the withheld table/columns explicitly.

begin;
set lock_timeout = '5s';
set statement_timeout = '5min';

do $withhold$
declare
  t record;
  cols text;
  readable_schemas constant text[] := array[
    'plm','dflow_prod','core','api','public','dam','hts_rag','coldlion',
    'pim','app','crm','ingest','archive','dflow_archive','supabase_migrations'];
  secret_col constant text :=
    '^(passw|.*_passw|token|replaced_token|initiated_token|agent_key_hash|.*_token_hash|.*lease_token|.*lease_token_hash)$';
  secret_table constant text := '^(auth_token|quote_auth_token|helper_tokens)$';
begin
  if not exists (select 1 from pg_roles where rolname = 'ai_readonly_reader') then
    raise notice '#7135: ai_readonly_reader absent; nothing to do';
    return;
  end if;

  for t in
    select n.nspname, c.relname, c.oid
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = any(readable_schemas)
      and c.relkind in ('r','p','v','m','f')
      and (c.relname ~ secret_table
           or exists (select 1 from pg_attribute a
                      where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
                        and a.attname ~ secret_col))
  loop
    if t.relname ~ secret_table then
      execute format('revoke all on table %I.%I from ai_readonly_reader', t.nspname, t.relname);
      continue;
    end if;
    -- Table-level SELECT covers every column: swap it for a column list.
    if has_table_privilege('ai_readonly_reader', t.oid, 'SELECT') then
      execute format('revoke select on table %I.%I from ai_readonly_reader', t.nspname, t.relname);
      select string_agg(format('%I', a.attname), ', ' order by a.attnum) into cols
      from pg_attribute a
      where a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped and a.attname !~ secret_col;
      if cols is not null then
        execute format('grant select (%s) on table %I.%I to ai_readonly_reader', cols, t.nspname, t.relname);
      end if;
    end if;
    -- Drop any direct column grant on a secret column.
    select string_agg(format('%I', a.attname), ', ' order by a.attnum) into cols
    from pg_attribute a
    where a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped and a.attname ~ secret_col;
    if cols is not null then
      execute format('revoke select (%s) on table %I.%I from ai_readonly_reader', cols, t.nspname, t.relname);
    end if;
  end loop;
end
$withhold$;

-- Self-check on effective privileges.
do $check$
declare
  secret_col constant text :=
    '^(passw|.*_passw|token|replaced_token|initiated_token|agent_key_hash|.*_token_hash|.*lease_token|.*lease_token_hash)$';
  v record;
begin
  if not exists (select 1 from pg_roles where rolname = 'ai_readonly_reader') then
    return;
  end if;
  select c.oid::regclass as rel, p.priv into v
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  cross join unnest(array['INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) as p(priv)
  where n.nspname not in ('pg_catalog','information_schema') and n.nspname !~ '^pg_toast'
      and n.nspname = any(array['plm','dflow_prod','core','api','public','dam','hts_rag','coldlion','pim','app','crm','ingest','archive','dflow_archive','supabase_migrations'])
    and c.relkind in ('r','p','v','m','f')
    and has_table_privilege('ai_readonly_reader', c.oid, p.priv)
  limit 1;
  if found then
    raise exception 'ABORT #7135: ai_readonly_reader holds % on %', v.priv, v.rel;
  end if;
  select c.oid::regclass as rel, a.attname as priv into v
  from pg_attribute a join pg_class c on c.oid = a.attrelid
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname not in ('pg_catalog','information_schema')
    and c.relkind in ('r','p','v','m','f')
    and a.attnum > 0 and not a.attisdropped and a.attname ~ secret_col
    and has_column_privilege('ai_readonly_reader', c.oid, a.attnum, 'SELECT')
  limit 1;
  if found then
    raise exception 'ABORT #7135: ai_readonly_reader can read secret column %.%', v.rel, v.priv;
  end if;
  select c.oid::regclass as rel into v
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r','p','v','m','f')
    and c.relname ~ '^(auth_token|quote_auth_token|helper_tokens)$'
    and has_any_column_privilege('ai_readonly_reader', c.oid, 'SELECT')
  limit 1;
  if found then
    raise exception 'ABORT #7135: ai_readonly_reader can read token table %', v.rel;
  end if;
  if exists (select 1 from pg_default_acl d, aclexplode(d.defaclacl) x
             where x.grantee = 'ai_readonly_reader'::regrole) then
    raise exception 'ABORT #7135: ai_readonly_reader holds default privileges';
  end if;
end
$check$;

commit;
