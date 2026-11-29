-- Issue #2506: focused contracts for authorized file/guide search and launch filters.
begin;

set local session_replication_role = replica;
insert into auth.users (id, email) values
  ('25060000-0000-4000-8000-000000000001', 'zz2506-authorized@example.invalid'),
  ('25060000-0000-4000-8000-000000000002', 'zz2506-denied@example.invalid');
set local session_replication_role = origin;

insert into public.profiles (user_id, email) values
  ('25060000-0000-4000-8000-000000000001', 'zz2506-authorized@example.invalid'),
  ('25060000-0000-4000-8000-000000000002', 'zz2506-denied@example.invalid');

insert into public.app_access (user_id, app)
values ('25060000-0000-4000-8000-000000000001', 'styleguides');

do $contracts$
declare
  v_result jsonb;
  v_mode text;
begin
  if to_regprocedure('public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real,text,boolean)') is null then
    raise exception 'contract 1: v2 search RPC is missing';
  end if;
  if md5((select p.prosrc from pg_proc p where p.oid = to_regprocedure('public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real,text,boolean)'))) <> '4778313b48637d93841e4c0a9f48b21a' then
    raise exception 'contract 1: v2 search body is not the reviewed semantic stage-2 body';
  end if;
  if to_regprocedure('public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer)') is not null then
    raise exception 'contract 1: the 15-argument overload must be dropped';
  end if;
  if to_regprocedure('public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real)') is not null then
    raise exception 'contract 1: the 17-argument overload must be dropped';
  end if;
  if to_regprocedure('public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real,text)') is not null then
    raise exception 'contract 1: the 18-argument overload must be dropped';
  end if;
  if has_function_privilege('anon', 'public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real,text,boolean)', 'execute') then
    raise exception 'contract 1: anon can execute v2 search';
  end if;
  if not has_function_privilege('authenticated', 'public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real,text,boolean)', 'execute') then
    raise exception 'contract 1: authenticated lost execute on v2 search';
  end if;

  insert into public.style_guide_files
    (id, root_label, relative_path, directory_path, filename, basename_no_ext,
     file_extension, normalized_name, property_folder, style_guide_folder,
     size_bytes, modified_at, is_active, thumbnail_url, thumbnail_error)
  values
    ('25060000-0000-4000-8000-000000000011', 'ZZ2506', 'TestLicensor/GuideA/alpha.pdf', 'GuideA', 'alpha.pdf', 'alpha', 'pdf', 'alpha', 'TestProperty', 'GuideA', 100, '2026-09-01', true, null, 'retryable'),
    ('25060000-0000-4000-8000-000000000012', 'ZZ2506', 'TestLicensor/GuideA/other.ai', 'GuideA', 'other.ai', 'other', 'ai', 'other', 'TestProperty', 'GuideA', 200, '2026-09-01', true, null, null),
    ('25060000-0000-4000-8000-000000000013', 'ZZ2506', 'TestLicensor/GuideB/alpha.jpg', 'GuideB', 'alpha.jpg', 'alpha', 'jpg', 'alpha', 'TestProperty', 'GuideB', 300, '2026-09-01', true, 'https://example.invalid/preview.jpg', null),
    ('25060000-0000-4000-8000-000000000014', 'ZZ2506', 'TestLicensor/GuideC/alpha.pdf', 'GuideC', 'alpha.pdf', 'alpha', 'pdf', 'alpha', 'TestProperty', 'GuideC', 400, '2026-09-01', true, null, 'terminal'),
    ('25060000-0000-4000-8000-000000000015', 'ZZ2506', 'TestLicensor/Inactive/alpha.pdf', 'Inactive', 'alpha.pdf', 'alpha', 'pdf', 'alpha', 'TestProperty', 'Inactive', 500, '2026-09-01', false, null, null);

  insert into public.style_guide_search_documents
    (style_guide_file_id, root_label, licensor_name, property_folder, style_guide_folder,
     style_guide_name, directory_path, relative_path, filename, file_extension,
     tag_names, size_bytes, modified_at, thumbnail_url, is_active,
     pdf_text_status, pdf_text_length, source_identity, search_vector)
  select f.id, f.root_label, f.licensor_name, f.property_folder, f.style_guide_folder,
         f.style_guide_folder, f.directory_path, f.relative_path, f.filename,
         f.file_extension, array['alpha-tag'], f.size_bytes, f.modified_at,
         f.thumbnail_url, f.is_active,
         case when f.id = '25060000-0000-4000-8000-000000000011' then 'extracted' else null end,
         case when f.id = '25060000-0000-4000-8000-000000000011' then 25 else 0 end,
         md5(f.id::text),
         to_tsvector('simple', case when f.filename = 'other.ai' then 'other' else 'alpha uniquechildtoken' end)
    from public.style_guide_files f where f.root_label = 'ZZ2506';

  insert into public.style_guide_render_queue
    (style_guide_file_id, status, attempts, error_message)
  values
    ('25060000-0000-4000-8000-000000000011', 'failed', 1, 'retryable'),
    ('25060000-0000-4000-8000-000000000012', 'pending', 0, null),
    ('25060000-0000-4000-8000-000000000014', 'failed', 3, 'terminal');

  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);

  v_result := public.search_style_guide_library_v2(
    p_result_mode => 'guides', p_query => 'uniquechildtoken',
    p_sort => 'modified_desc', p_limit => 1, p_offset => 0
  );
  if (v_result->>'total')::integer <> 3 then
    raise exception 'contract 2: guide child-match total expected 3, got %', v_result->>'total';
  end if;
  if jsonb_array_length(v_result->'results') <> 1
     or v_result->'results'->0->>'result_mode' <> 'guides' then
    raise exception 'contract 2: guide paging did not return one guide result';
  end if;

  -- Same timestamps force the final guide identity tiebreak. Pages must be
  -- stable, distinct, and retain one exact guide total.
  if public.search_style_guide_library_v2('guides', 'uniquechildtoken', p_limit => 1, p_offset => 0)
       ->'results'->0->>'guide_key'
     = public.search_style_guide_library_v2('guides', 'uniquechildtoken', p_limit => 1, p_offset => 1)
       ->'results'->0->>'guide_key' then
    raise exception 'contract 3: guide pages repeated a guide';
  end if;
  if public.search_style_guide_library_v2('guides', 'uniquechildtoken', p_limit => 1, p_offset => 1)
       ->'results'->0->>'guide_key'
     is distinct from public.search_style_guide_library_v2('guides', 'uniquechildtoken', p_limit => 1, p_offset => 1)
       ->'results'->0->>'guide_key' then
    raise exception 'contract 3: repeated guide page is unstable';
  end if;

  v_result := public.search_style_guide_library_v2(
    p_result_mode => 'guides', p_query => 'uniquechildtoken',
    p_preview_states => array['missing'],
    p_render_exception_states => array['recoverable_error'],
    p_pdf_content_states => array['available']
  );
  if (v_result->>'total')::integer <> 1
     or v_result->'results'->0->>'style_guide_name' <> 'GuideA'
     or (v_result->'results'->0->>'matched_file_count')::integer <> 1 then
    raise exception 'contract 4: combined child filters did not yield GuideA once: %', v_result;
  end if;
  if not exists (
    select 1 from jsonb_array_elements(v_result->'facets'->'render_exception_states') facet
     where facet->>'value' = 'recoverable_error' and (facet->>'count')::integer = 1
  ) then
    raise exception 'contract 4: facets do not describe the same filtered guide set';
  end if;

  v_result := public.search_style_guide_library_v2(
    p_result_mode => 'files', p_query => 'uniquechildtoken', p_limit => 200
  );
  if (v_result->>'total')::integer <> 3
     or exists (select 1 from jsonb_array_elements(v_result->'results') item
                 where item->>'style_guide_name' = 'Inactive') then
    raise exception 'contract 5: file mode returned inactive content or a wrong total';
  end if;

  -- Inclusive source-date boundaries must agree with the same filtered child set.
  v_result := public.search_style_guide_library_v2(
    p_result_mode => 'files', p_query => 'uniquechildtoken',
    p_modified_after => '2026-09-01'::timestamptz,
    p_modified_before => '2026-09-01'::timestamptz);
  if (v_result->>'total')::integer <> 3 then
    raise exception 'contract 6: equal inclusive date boundary lost matching files';
  end if;
  if (public.search_style_guide_library_v2('files', 'uniquechildtoken',
       p_modified_before => '2026-08-31'::timestamptz)->>'total')::integer <> 0
     or (public.search_style_guide_library_v2('guides', 'uniquechildtoken',
       p_modified_after => '2026-09-02'::timestamptz)->>'total')::integer <> 0 then
    raise exception 'contract 6: source-date exclusion leaked a file or guide';
  end if;

  -- A repeated child tag contributes once to a guide facet, even with combined filters.
  update public.style_guide_search_documents
     set tag_names = array['alpha-tag', 'alpha-tag', null]
   where style_guide_file_id = '25060000-0000-4000-8000-000000000011';
  v_result := public.search_style_guide_library_v2(
    p_result_mode => 'guides', p_query => 'uniquechildtoken',
    p_preview_states => array['missing'],
    p_render_exception_states => array['recoverable_error'],
    p_pdf_content_states => array['available'],
    p_modified_after => '2026-09-01'::timestamptz,
    p_modified_before => '2026-09-01'::timestamptz);
  if (v_result->>'total')::integer <> 1 or not exists (
    select 1 from jsonb_array_elements(v_result->'facets'->'tags') facet
     where facet->>'value' = 'alpha-tag' and (facet->>'count')::integer = 1
  ) then
    raise exception 'contract 7: combined date/filter guide facets double-count child tags';
  end if;

  -- A guide whose identity carries SQL NULL folders must survive the guide-mode
  -- re-join for results and for the child-derived facets, and must stay a
  -- separate identity from the same guide with empty-string folders.
  insert into public.style_guide_files
    (id, root_label, relative_path, directory_path, filename, basename_no_ext,
     file_extension, normalized_name, property_folder, style_guide_folder,
     size_bytes, modified_at, is_active, thumbnail_url, thumbnail_error)
  values
    ('25060000-0000-4000-8000-000000000021', 'ZZ2506N', 'NullLic/GuideNull/n1.pdf', 'GuideNull', 'n1.pdf', 'n1', 'pdf', 'n1', null, null, 100, '2026-09-01', true, null, null),
    ('25060000-0000-4000-8000-000000000022', 'ZZ2506N', 'NullLic/GuideEmpty/n2.pdf', 'GuideEmpty', 'n2.pdf', 'n2', 'pdf', 'n2', '', '', 100, '2026-09-01', true, null, null);

  insert into public.style_guide_search_documents
    (style_guide_file_id, root_label, licensor_name, property_folder, style_guide_folder,
     style_guide_name, directory_path, relative_path, filename, file_extension,
     tag_names, size_bytes, modified_at, thumbnail_url, is_active,
     pdf_text_status, pdf_text_length, source_identity, search_vector)
  values
    ('25060000-0000-4000-8000-000000000021', 'ZZ2506N', 'NullLic', null, null,
     'GuideNull', 'GuideNull', 'NullLic/GuideNull/n1.pdf', 'n1.pdf', 'pdf',
     array['null-tag'], 100, '2026-09-01', null, true, null, 0,
     md5('25060000-0000-4000-8000-000000000021'), to_tsvector('simple', 'nullidentitytoken')),
    ('25060000-0000-4000-8000-000000000022', 'ZZ2506N', 'NullLic', '', '',
     'GuideNull', 'GuideEmpty', 'NullLic/GuideEmpty/n2.pdf', 'n2.pdf', 'pdf',
     array['null-tag'], 100, '2026-09-01', null, true, null, 0,
     md5('25060000-0000-4000-8000-000000000022'), to_tsvector('simple', 'nullidentitytoken'));

  v_result := public.search_style_guide_library_v2(
    p_result_mode => 'guides', p_query => 'nullidentitytoken');
  if (v_result->>'total')::integer <> 2 then
    raise exception 'contract 8: NULL-folder guide identity lost from the guide total';
  end if;
  if jsonb_array_length(v_result->'results') <> 2 then
    raise exception 'contract 8: guide re-join dropped a page row for a NULL identity';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(v_result->'results') item
     where item->>'style_guide_name' = 'GuideNull'
       and item->'property_folder' = 'null'::jsonb
       and item->'style_guide_folder' = 'null'::jsonb
       and (item->>'matched_file_count')::integer = 1
       and item->'file_extensions' = '["pdf"]'::jsonb
       and item->'tag_names' = '["null-tag"]'::jsonb
  ) then
    raise exception 'contract 8: NULL-folder guide row lost its re-joined child aggregates';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(v_result->'results') item
     where item->>'style_guide_name' = 'GuideNull'
       and item->>'property_folder' = ''
       and item->>'style_guide_folder' = ''
  ) then
    raise exception 'contract 8: empty-string folder guide collapsed into the NULL identity';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(v_result->'facets'->'extensions') facet
     where facet->>'value' = 'pdf' and (facet->>'count')::integer = 2
  ) or not exists (
    select 1 from jsonb_array_elements(v_result->'facets'->'tags') facet
     where facet->>'value' = 'null-tag' and (facet->>'count')::integer = 2
  ) then
    raise exception 'contract 8: child-derived guide facets undercount NULL identities';
  end if;

  v_result := public.search_style_guide_library_v2(
    p_result_mode => 'files', p_query => 'nullidentitytoken');
  if (v_result->>'total')::integer <> 2
     or jsonb_array_length(v_result->'results') <> 2 then
    raise exception 'contract 8: file mode lost a child under a NULL guide identity';
  end if;

  -- Issue #2860: the faster default body must keep file-mode facet semantics.
  -- Per-file tag facets count every array element (duplicates included), the
  -- licensor facet counts files, and name_asc orders by filename.
  update public.style_guide_search_documents
     set licensor_name = null
   where style_guide_file_id = '25060000-0000-4000-8000-000000000014';
  v_result := public.search_style_guide_library_v2(
    p_result_mode => 'files', p_query => 'uniquechildtoken', p_sort => 'name_asc', p_limit => 200);
  if (v_result->>'total')::integer <> 3
     or not exists (select 1 from jsonb_array_elements(v_result->'facets'->'tags') facet
                     where facet->>'value' = 'alpha-tag' and (facet->>'count')::integer = 4)
     or exists (select 1 from jsonb_array_elements(v_result->'facets'->'licensors') facet
                 where facet->'value' = 'null'::jsonb)
     or not exists (select 1 from jsonb_array_elements(v_result->'facets'->'pdf_content_states') facet
                     where facet->>'value' = 'not_applicable' and (facet->>'count')::integer = 1)
     or v_result->'results'->0->>'filename' <> 'alpha.jpg' then
    raise exception 'contract 10: file-mode facets or name order changed: %', v_result->'facets';
  end if;
  -- Issue #3009: the unfiltered default browse reads a snapshot refreshed every
  -- 5 minutes. Refresh it so the fixtures above are visible, then require the
  -- snapshot total to be exact.
  refresh materialized view public.style_guide_library_default_summary;
  refresh materialized view public.style_guide_library_default_guides;
  if (public.search_style_guide_library_v2('files', null, p_sort => 'modified_desc', p_limit => 1)->>'total')::integer
       <> (select count(*) from public.style_guide_search_documents d
             join public.style_guide_files f on f.id = d.style_guide_file_id
            where d.is_active and f.is_active) then
    raise exception 'contract 10: default files total is not exact';
  end if;
  if not exists (select 1 from pg_proc p
                  where p.oid = 'public.search_style_guide_library_v2(text,text,text[],text[],text[],text[],text[],text[],text[],text[],timestamptz,timestamptz,text,integer,integer,extensions.vector(768),real,text,boolean)'::regprocedure
                    and (select array_agg(setting order by setting) from unnest(p.proconfig) setting)
                        = array['search_path=pg_catalog, auth', 'statement_timeout=30s', 'work_mem=64MB']::text[]) then
    raise exception 'contract 10: function settings changed beyond search_path, statement_timeout and work_mem';
  end if;

  -- Contract 11 (#4437 stage 2): a null query embedding reproduces the exact
  -- keyword contract (semantic_candidates is empty, blended rank degenerates).
  if (public.search_style_guide_library_v2('files', 'uniquechildtoken', p_limit => 200)
        ->>'total')::integer
     is distinct from (public.search_style_guide_library_v2('files', 'uniquechildtoken',
        p_query_embedding => null, p_min_semantic_score => null, p_limit => 200)
        ->>'total')::integer then
    raise exception 'contract 11: explicit null semantic parameters changed the keyword result';
  end if;

  -- Contract 12 (#4437 stage 2): a query embedding surfaces semantic-only
  -- documents that no keyword matches, with the blended rank shape
  -- (keyword + coalesce(semantic,0)*0.35), and the floor excludes only
  -- semantic candidates (keyword hits below the floor survive).
  -- File 13 becomes SEMANTIC-ONLY: its keyword vector no longer matches the
  -- query, its stored embedding is near-orthogonal to the query embedding
  -- (cosine similarity well below 1), so an unreachable floor (clamped to 1.0
  -- in the body) excludes it from the semantic arm while keyword hits survive.
  update public.style_guide_search_documents
     set embedding = (select ('[' || string_agg(case when g = 1 then '1' else '0' end, ',') || ']')::extensions.vector
                        from generate_series(1, 768) g),
         embedding_model = 'google/siglip2-base-patch16-naflex',
         search_vector = to_tsvector('simple', 'zzzsemanticonlytoken')
   where style_guide_file_id = '25060000-0000-4000-8000-000000000013';
  v_result := public.search_style_guide_library_v2(
    p_result_mode => 'files', p_query => 'uniquechildtoken',
    p_query_embedding => (select ('[' || string_agg('0.001', ',') || ']')::extensions.vector
                            from generate_series(1, 768)),
    p_limit => 200
  );
  if not exists (select 1 from jsonb_array_elements(v_result->'results') item
                  where item->>'filename' = 'alpha.jpg') then
    raise exception 'contract 12: a semantic-only document was not surfaced by the query embedding';
  end if;
  -- File 11 (alpha.pdf) is a pure keyword hit with no stored embedding;
  -- enabling semantic search must not lose it.
  if not exists (select 1 from jsonb_array_elements(v_result->'results') item
                  where item->>'style_guide_file_id' = '25060000-0000-4000-8000-000000000011') then
    raise exception 'contract 12: a keyword hit was lost when semantic search was enabled';
  end if;
  -- Floor 1.0 is unreachable for cosine similarity: semantic candidates drop,
  -- keyword hits survive.
  v_result := public.search_style_guide_library_v2(
    p_result_mode => 'files', p_query => 'uniquechildtoken',
    p_query_embedding => (select ('[' || string_agg('0.001', ',') || ']')::extensions.vector
                            from generate_series(1, 768)),
    p_min_semantic_score => 1.0,
    p_limit => 200
  );
  if exists (select 1 from jsonb_array_elements(v_result->'results') item
              where item->>'filename' = 'alpha.jpg') then
    raise exception 'contract 12: an unreachable semantic floor did not exclude the semantic-only document';
  end if;
  if not exists (select 1 from jsonb_array_elements(v_result->'results') item
                  where item->>'style_guide_file_id' = '25060000-0000-4000-8000-000000000011') then
    raise exception 'contract 12: the semantic floor wrongly removed a keyword hit';
  end if;

  -- #5613: one filename (A) mention must beat repeated PDF-body (D)
  -- mentions in BOTH ranking call sites. Twenty body mentions would win with
  -- the old D=0.1 weight, so reverting either call site breaks this test.
  update public.style_guide_search_documents
     set filename = case when style_guide_file_id = '25060000-0000-4000-8000-000000000011'
                         then 'zz5613ariel.pdf' else 'unrelated.pdf' end,
         search_vector = case
           when style_guide_file_id = '25060000-0000-4000-8000-000000000011'
             then setweight(to_tsvector('simple', 'zz5613ariel'), 'A')
           else setweight(to_tsvector('simple', repeat('zz5613ariel ', 20)), 'D')
         end,
         pdf_text_status = 'extracted',
         pdf_text_length = 260,
         embedding = null
   where style_guide_file_id in (
     '25060000-0000-4000-8000-000000000011',
     '25060000-0000-4000-8000-000000000014');

  foreach v_mode in array array['files', 'guides']
  loop
    v_result := public.search_style_guide_library_v2(
      p_result_mode => v_mode, p_query => 'zz5613ariel',
      p_sort => 'relevance', p_limit => 200);
    if (v_result->>'total')::integer is distinct from 2
       or jsonb_array_length(v_result->'results') is distinct from 2
       or (v_mode = 'files' and
           (v_result->'results'->0->>'style_guide_file_id') is distinct from
             '25060000-0000-4000-8000-000000000011')
       or (v_mode = 'guides' and
           (v_result->'results'->0->>'style_guide_name') is distinct from 'GuideA') then
      raise exception 'contract 13: % filename match must outrank repeated PDF body: %',
        v_mode, v_result;
    end if;
  end loop;

  -- popdam3#887: rows matching only p_fallback_query come AFTER every row matching
  -- all words in names, folders or tags, even when their own keyword rank is far
  -- higher, and are counted. An all-word match found only in PDF body text (D)
  -- gets no such precedence.
  update public.style_guide_search_documents
     set search_vector = case
           when style_guide_file_id = '25060000-0000-4000-8000-000000000011'
             then setweight(to_tsvector('simple', 'zz887name zz887extra'), 'C')
           else setweight(to_tsvector('simple', repeat('zz887name ', 5)), 'A')
         end
   where style_guide_file_id in (
     '25060000-0000-4000-8000-000000000011',
     '25060000-0000-4000-8000-000000000014');

  foreach v_mode in array array['files', 'guides']
  loop
    v_result := public.search_style_guide_library_v2(
      p_result_mode => v_mode, p_query => 'zz887name zz887extra',
      p_sort => 'relevance', p_limit => 200);
    if (v_result->>'total')::integer is distinct from 1 then
      raise exception 'contract 14: % without a fallback must keep all-word matching: %', v_mode, v_result;
    end if;
    if v_result is distinct from public.search_style_guide_library_v2(
         p_result_mode => v_mode, p_query => 'zz887name zz887extra',
         p_sort => 'relevance', p_limit => 200, p_fallback_query => '  ') then
      raise exception 'contract 14: % blank fallback changed the result', v_mode;
    end if;
    v_result := public.search_style_guide_library_v2(
      p_result_mode => v_mode, p_query => 'zz887name zz887extra',
      p_sort => 'relevance', p_limit => 200, p_fallback_query => 'zz887name');
    if (v_result->>'total')::integer is distinct from 2
       or jsonb_array_length(v_result->'results') is distinct from 2
       or (v_mode = 'files' and
           (v_result->'results'->0->>'style_guide_file_id') is distinct from
             '25060000-0000-4000-8000-000000000011')
       or (v_mode = 'guides' and
           (v_result->'results'->0->>'style_guide_name') is distinct from 'GuideA') then
      raise exception 'contract 14: % all-word match must precede fallback-only rows: %', v_mode, v_result;
    end if;
    -- paging continues from all-word rows into fallback-only rows
    v_result := public.search_style_guide_library_v2(
      p_result_mode => v_mode, p_query => 'zz887name zz887extra',
      p_sort => 'relevance', p_limit => 1, p_offset => 1, p_fallback_query => 'zz887name');
    if (v_result->>'total')::integer is distinct from 2
       or jsonb_array_length(v_result->'results') is distinct from 1
       or (v_mode = 'files' and
           (v_result->'results'->0->>'style_guide_file_id') is distinct from
             '25060000-0000-4000-8000-000000000014')
       or (v_mode = 'guides' and
           (v_result->'results'->0->>'style_guide_name') is not distinct from 'GuideA') then
      raise exception 'contract 14: % second page must hold the fallback-only row: %', v_mode, v_result;
    end if;
    -- an all-word match found only in PDF body text does not precede the name match
    update public.style_guide_search_documents
       set search_vector = setweight(to_tsvector('simple', 'zz887name zz887extra'), 'D')
     where style_guide_file_id = '25060000-0000-4000-8000-000000000011';
    v_result := public.search_style_guide_library_v2(
      p_result_mode => v_mode, p_query => 'zz887name zz887extra',
      p_sort => 'relevance', p_limit => 200, p_fallback_query => 'zz887name');
    if (v_result->>'total')::integer is distinct from 2
       or (v_mode = 'files' and
           (v_result->'results'->0->>'style_guide_file_id') is distinct from
             '25060000-0000-4000-8000-000000000014')
       or (v_mode = 'guides' and
           (v_result->'results'->0->>'style_guide_name') is not distinct from 'GuideA') then
      raise exception 'contract 14: % body-only all-word match must not precede the name match: %', v_mode, v_result;
    end if;
    update public.style_guide_search_documents
       set search_vector = setweight(to_tsvector('simple', 'zz887name zz887extra'), 'C')
     where style_guide_file_id = '25060000-0000-4000-8000-000000000011';
    -- a fallback without a query never widens a browse
    if public.search_style_guide_library_v2(p_result_mode => v_mode, p_fallback_query => 'zz887name')
       is distinct from public.search_style_guide_library_v2(p_result_mode => v_mode) then
      raise exception 'contract 14: % fallback without a query changed the browse', v_mode;
    end if;
    -- contract 15 (popdam3#804): p_include_facets => false drops only the facets
    if (public.search_style_guide_library_v2(p_result_mode => v_mode, p_query => 'zz887name',
          p_sort => 'relevance', p_limit => 200, p_include_facets => false) - 'facets')
       is distinct from (public.search_style_guide_library_v2(p_result_mode => v_mode, p_query => 'zz887name',
          p_sort => 'relevance', p_limit => 200) - 'facets')
       or public.search_style_guide_library_v2(p_result_mode => v_mode, p_query => 'zz887name',
          p_include_facets => false)->'facets' is distinct from '{}'::jsonb
       or public.search_style_guide_library_v2(p_result_mode => v_mode, p_query => 'zz887name')->'facets'
          = '{}'::jsonb then
      raise exception 'contract 15: % p_include_facets must drop only the facets', v_mode;
    end if;
    -- the unfiltered default browse (snapshot fast path) honors it too (#6039)
    if (public.search_style_guide_library_v2(p_result_mode => v_mode, p_include_facets => false) - 'facets')
       is distinct from (public.search_style_guide_library_v2(p_result_mode => v_mode) - 'facets')
       or public.search_style_guide_library_v2(p_result_mode => v_mode, p_include_facets => false)->'facets'
          is distinct from '{}'::jsonb then
      raise exception 'contract 15: % default browse must honor p_include_facets', v_mode;
    end if;
  end loop;

  -- Contract 16 (popdam3#1430): keyword matches (even weight D) always rank
  -- above semantic-only matches (even cosine 1.0) in both files and guides
  -- modes, while semantic-only matches stay in results below them.
  update public.style_guide_search_documents
     set search_vector = case
           when style_guide_file_id = '25060000-0000-4000-8000-000000000011'
             then setweight(to_tsvector('simple', 'zzwordoverpic'), 'D')
           else to_tsvector('simple', 'zzsemanticpic')
         end,
         embedding = case
           when style_guide_file_id = '25060000-0000-4000-8000-000000000013'
             then (select ('[' || string_agg('0.001', ',') || ']')::extensions.vector
                     from generate_series(1, 768))
           else null
         end,
         embedding_model = case
           when style_guide_file_id = '25060000-0000-4000-8000-000000000013'
             then 'google/siglip2-base-patch16-naflex'
           else null
         end
   where style_guide_file_id in (
     '25060000-0000-4000-8000-000000000011',
     '25060000-0000-4000-8000-000000000013');

  foreach v_mode in array array['files', 'guides']
  loop
    v_result := public.search_style_guide_library_v2(
      p_result_mode => v_mode, p_query => 'zzwordoverpic',
      p_query_embedding => (select ('[' || string_agg('0.001', ',') || ']')::extensions.vector
                              from generate_series(1, 768)),
      p_sort => 'relevance', p_limit => 200);
    if (v_result->>'total')::integer is distinct from 2
       or jsonb_array_length(v_result->'results') is distinct from 2
       or (v_mode = 'files' and (
             (v_result->'results'->0->>'style_guide_file_id') is distinct from '25060000-0000-4000-8000-000000000011'
             or (v_result->'results'->1->>'style_guide_file_id') is distinct from '25060000-0000-4000-8000-000000000013'))
       or (v_mode = 'guides' and (
             (v_result->'results'->0->>'style_guide_name') is distinct from 'GuideA'
             or (v_result->'results'->1->>'style_guide_name') is distinct from 'GuideB')) then
      raise exception 'contract 16: % keyword match must precede semantic-only row: %',
        v_mode, v_result;
    end if;
  end loop;

  -- #7224: with p_fallback_query + p_query_embedding, a fallback-only text
  -- match (rank < 0.35) must outrank a cosine-1.0 semantic-only row (0.35),
  -- and a semantic-only child in GuideA must not inflate GuideA above GuideC.
  update public.style_guide_search_documents
     set search_vector = case
           when style_guide_file_id = '25060000-0000-4000-8000-000000000011'
             then setweight(to_tsvector('simple', 'zz7224fb'), 'D')
           when style_guide_file_id = '25060000-0000-4000-8000-000000000014'
             then setweight(to_tsvector('simple', 'zz7224fb'), 'C')
           else to_tsvector('simple', 'zzsemanticpic')
         end,
         embedding = case
           when style_guide_file_id in ('25060000-0000-4000-8000-000000000012', '25060000-0000-4000-8000-000000000013')
             then (select ('[' || string_agg('0.001', ',') || ']')::extensions.vector
                     from generate_series(1, 768))
           else null
         end,
         embedding_model = case
           when style_guide_file_id in ('25060000-0000-4000-8000-000000000012', '25060000-0000-4000-8000-000000000013')
             then 'google/siglip2-base-patch16-naflex'
           else null
         end
   where style_guide_file_id in (
     '25060000-0000-4000-8000-000000000011',
     '25060000-0000-4000-8000-000000000012',
     '25060000-0000-4000-8000-000000000013',
     '25060000-0000-4000-8000-000000000014');

  foreach v_mode in array array['files', 'guides']
  loop
    v_result := public.search_style_guide_library_v2(
      p_result_mode => v_mode, p_query => 'zz7224main',
      p_fallback_query => 'zz7224fb',
      p_query_embedding => (select ('[' || string_agg('0.001', ',') || ']')::extensions.vector
                              from generate_series(1, 768)),
      p_sort => 'relevance', p_limit => 200);
    if (v_mode = 'files' and (
          (v_result->>'total')::integer is distinct from 4
          or (v_result->'results'->0->>'style_guide_file_id') is distinct from '25060000-0000-4000-8000-000000000014'
          or (v_result->'results'->1->>'style_guide_file_id') is distinct from '25060000-0000-4000-8000-000000000011'))
       or (v_mode = 'guides' and (
             (v_result->>'total')::integer is distinct from 3
             or (v_result->'results'->0->>'style_guide_name') is distinct from 'GuideC'
             or (v_result->'results'->1->>'style_guide_name') is distinct from 'GuideA'
             or (v_result->'results'->2->>'style_guide_name') is distinct from 'GuideB')) then
      raise exception 'contract 16 (#7224): % fallback text tier and guide rank aggregation failed: %',
        v_mode, v_result;
    end if;
  end loop;

  execute 'set local role authenticated';
  perform set_config('request.jwt.claims',
    '{"sub":"25060000-0000-4000-8000-000000000001","role":"authenticated"}', true);
  perform public.search_style_guide_library_v2(p_result_mode => 'files', p_limit => 1);

  perform set_config('request.jwt.claims',
    '{"sub":"25060000-0000-4000-8000-000000000002","role":"authenticated"}', true);
  begin
    perform public.search_style_guide_library_v2(p_result_mode => 'files', p_limit => 1);
    raise exception 'contract 9: user without PopSG access reached search';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', null, true);

  raise notice 'issue #2506 PopSG v2 search contracts: all 9 checks passed';
end
$contracts$;

rollback;
