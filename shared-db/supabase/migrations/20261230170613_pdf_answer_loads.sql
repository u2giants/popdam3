-- =====================================================================================
-- PopDAM and PopSG: load PDF document types and search summaries, and be able to undo it.
-- Work issue popcre/shared-db#8680; app issue u2giants/popdam3#2747.
-- derived-from: none
--
-- ScaleDown read the text of the PDFs in both apps. This adds:
--   1. dam.pdf_answer_loads: one row per run and file, saying which values that run filled.
--   2. public.load_pdf_answers: fills BLANK values only. Never overwrites a value.
--        PopDAM: assets.content_type and assets.ai_description.
--        PopSG:  an asset_type tag with source 'document_text'; the summary stays in the
--                ledger and is added to the file's search text.
--   3. public.undo_pdf_answers: removes only values that are still exactly what the run wrote.
--   4. A trigger so every rebuild of a style-guide file's search text keeps its summary.
-- A file whose text changed since it was read is skipped, and its summary drops out of search.
--
-- Additive: no existing table, column or function changes. Service role only.
--
-- ROLLBACK (forward fix): undo the runs, then drop trigger zz_add_pdf_summary, the four
-- functions, and the table.
-- =====================================================================================
create table dam.pdf_answer_loads (
  run text not null check (btrim(run) <> ''),
  app text not null check (app in ('popdam', 'popsg')),
  file_id uuid not null,
  document_type text,
  document_type_confidence numeric,
  summary text,
  summary_confidence numeric,
  first_part_only boolean not null default false,
  text_md5 text not null,
  type_filled boolean not null default false,
  summary_filled boolean not null default false,
  tagged_at_before timestamptz,
  loaded_at timestamptz not null default now(),
  undone_at timestamptz,
  primary key (run, app, file_id)
);
create index pdf_answer_loads_file_idx on dam.pdf_answer_loads (file_id) where undone_at is null;
alter table dam.pdf_answer_loads enable row level security;
revoke all on table dam.pdf_answer_loads from public, anon, authenticated;

comment on table dam.pdf_answer_loads is
  'Which PDF document types and search summaries each load run filled in PopDAM and PopSG, so a run can be found and undone. Written only by public.load_pdf_answers and public.undo_pdf_answers.';

create function dam.add_pdf_summary_to_style_guide_search()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_summary text;
begin
  select l.summary into v_summary
    from dam.pdf_answer_loads l
    join public.style_guide_pdf_text t on t.style_guide_file_id = l.file_id
   where l.file_id = new.style_guide_file_id
     and l.app = 'popsg' and l.summary_filled and l.undone_at is null
     and l.text_md5 = md5(t.extracted_text)
   order by l.loaded_at desc
   limit 1;
  if v_summary is not null then
    new.search_vector := coalesce(new.search_vector, ''::tsvector)
      || setweight(to_tsvector('simple'::regconfig, v_summary), 'D');
  end if;
  return new;
end;
$function$;

create trigger zz_add_pdf_summary
  before insert or update of search_vector on public.style_guide_search_documents
  for each row when (lower(new.file_extension) in ('pdf', '.pdf'))
  execute function dam.add_pdf_summary_to_style_guide_search();

-- Same expression as public.complete_style_guide_pdf_text_v2; the trigger above adds the summary.
create function dam.rebuild_style_guide_search_text(p_file_id uuid)
returns void
language sql
security definer
set search_path to ''
as $function$
  update public.style_guide_search_documents d
     set search_vector =
           setweight(to_tsvector('simple'::regconfig, coalesce(d.filename, '')), 'A')
           || setweight(to_tsvector('simple'::regconfig, coalesce(d.style_guide_name, '') || ' ' ||
                coalesce(d.property_folder, '') || ' ' || coalesce(d.licensor_name, '')), 'B')
           || setweight(to_tsvector('simple'::regconfig, coalesce(d.relative_path, '') || ' ' ||
                coalesce(array_to_string(d.tag_names, ' '), '')), 'C')
           || setweight(to_tsvector('simple'::regconfig, left(coalesce(t.extracted_text, ''), 200000)), 'D'),
         document_updated_at = now()
    from public.style_guide_pdf_text t
   where d.style_guide_file_id = p_file_id
     and t.style_guide_file_id = d.style_guide_file_id;
$function$;

create function public.load_pdf_answers(p_run text, p_rows jsonb)
returns table (app text, file_id uuid, type_result text, summary_result text)
language plpgsql
security definer
set search_path to ''
as $function$
#variable_conflict use_column
declare
  r record;
  v_text text;
  v_current_type text;
  v_current_summary text;
  v_tagged_at timestamptz;
  v_tag uuid;
  v_type_filled boolean;
  v_summary_filled boolean;
begin
  if nullif(btrim(p_run), '') is null or jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'load_pdf_answers needs a run name and an array of rows' using errcode = '22023';
  end if;

  for r in
    select x.app, x.file_id, nullif(btrim(x.document_type), '') as document_type, x.type_confidence,
           nullif(btrim(x.summary), '') as summary, x.summary_confidence,
           coalesce(x.first_part_only, false) as first_part_only, x.text_md5
      from jsonb_to_recordset(p_rows) as x(app text, file_id uuid, document_type text, type_confidence numeric,
             summary text, summary_confidence numeric, first_part_only boolean, text_md5 text)
     order by x.app, x.file_id
  loop
    app := r.app;
    file_id := r.file_id;
    type_result := case when r.document_type is null then 'none given' end;
    summary_result := case when r.summary is null then 'none given' end;
    v_text := null;
    v_tagged_at := null;
    v_type_filled := false;
    v_summary_filled := false;

    if exists (select 1 from dam.pdf_answer_loads l
                where l.run = p_run and l.app = r.app and l.file_id = r.file_id and l.undone_at is null) then
      type_result := coalesce(type_result, 'already loaded');
      summary_result := coalesce(summary_result, 'already loaded');
      return next;
      continue;
    end if;

    if r.app = 'popdam' then
      select s.content_type, s.ai_description, s.ai_tagged_at
        into v_current_type, v_current_summary, v_tagged_at
        from public.assets s where s.id = r.file_id and not s.is_deleted for update;
      if found then
        select t.extracted_text into v_text from public.pdf_text_samples t where t.asset_id = r.file_id;
      end if;
    elsif r.app = 'popsg' then
      perform 1 from public.style_guide_files f where f.id = r.file_id and f.is_active for update;
      if found then
        select t.extracted_text into v_text from public.style_guide_pdf_text t
         where t.style_guide_file_id = r.file_id and t.status = 'extracted';
      end if;
    else
      raise exception 'load_pdf_answers: unknown app %', r.app using errcode = '22023';
    end if;

    if v_text is null or md5(v_text) is distinct from r.text_md5 then
      type_result := coalesce(type_result, 'file gone or changed');
      summary_result := coalesce(summary_result, 'file gone or changed');
      return next;
      continue;
    end if;

    if r.app = 'popdam' then
      v_type_filled := r.document_type is not null and nullif(btrim(v_current_type), '') is null;
      v_summary_filled := r.summary is not null and nullif(btrim(v_current_summary), '') is null;
      if v_type_filled or v_summary_filled then
        update public.assets s
           set content_type = case when v_type_filled then r.document_type else s.content_type end,
               ai_description = case when v_summary_filled then r.summary else s.ai_description end
         where s.id = r.file_id;
      end if;
    else
      if r.document_type is not null then
        select t.id into v_tag from public.style_guide_tags t
         where t.normalized_tag = r.document_type and t.facet = 'asset_type' and t.is_active;
        if v_tag is null then
          type_result := 'no such type tag';
        -- A type is blank when no document type is set. "pdf" only names the file format.
        -- Any earlier row for this same tag, including one staff removed, also blocks it.
        elsif not exists (
          select 1 from public.style_guide_file_tags ft join public.style_guide_tags t on t.id = ft.tag_id
           where ft.style_guide_file_id = r.file_id
             and (ft.tag_id = v_tag
                  or (ft.facet = 'asset_type' and ft.status = 'accepted' and t.normalized_tag <> 'pdf'))
        ) then
          insert into public.style_guide_file_tags
            (style_guide_file_id, tag_id, source, facet, confidence, status, evidence, inherited, rule_version)
          values (r.file_id, v_tag, 'document_text', 'asset_type', r.type_confidence, 'accepted',
                  jsonb_build_object('run', p_run, 'first_part_only', r.first_part_only), false, p_run);
          v_type_filled := true;
        end if;
      end if;
      v_summary_filled := r.summary is not null and not exists (
        select 1 from dam.pdf_answer_loads l
         where l.file_id = r.file_id and l.app = 'popsg' and l.summary_filled and l.undone_at is null);
    end if;

    type_result := coalesce(type_result, case when v_type_filled then 'filled' else 'already has a value' end);
    summary_result := coalesce(summary_result, case when v_summary_filled then 'filled' else 'already has a value' end);

    if v_type_filled or v_summary_filled then
      insert into dam.pdf_answer_loads as l
        (run, app, file_id, document_type, document_type_confidence, summary, summary_confidence,
         first_part_only, text_md5, type_filled, summary_filled, tagged_at_before)
      values (p_run, r.app, r.file_id, r.document_type, r.type_confidence, r.summary, r.summary_confidence,
              r.first_part_only, r.text_md5, v_type_filled, v_summary_filled, v_tagged_at)
      on conflict on constraint pdf_answer_loads_pkey do update
        set document_type = excluded.document_type,
            document_type_confidence = excluded.document_type_confidence,
            summary = excluded.summary,
            summary_confidence = excluded.summary_confidence,
            first_part_only = excluded.first_part_only,
            text_md5 = excluded.text_md5,
            type_filled = excluded.type_filled,
            summary_filled = excluded.summary_filled,
            tagged_at_before = excluded.tagged_at_before,
            loaded_at = now(),
            undone_at = null;
      if r.app = 'popsg' and v_summary_filled then
        perform dam.rebuild_style_guide_search_text(r.file_id);
      end if;
    end if;
    return next;
  end loop;
end;
$function$;

create function public.undo_pdf_answers(p_run text, p_file_ids uuid[] default null, p_limit integer default 100)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  l record;
  v_count integer := 0;
begin
  for l in
    select * from dam.pdf_answer_loads x
     where x.run = p_run and x.undone_at is null
       and (p_file_ids is null or x.file_id = any (p_file_ids))
     order by x.app, x.file_id
     limit greatest(1, least(coalesce(p_limit, 100), 1000))
     for update
  loop
    update dam.pdf_answer_loads x set undone_at = now()
     where x.run = l.run and x.app = l.app and x.file_id = l.file_id;
    if l.app = 'popdam' then
      -- Only while nothing else has tagged the file since, and the value is still the run's own.
      update public.assets s
         set content_type = case when l.type_filled and s.content_type = l.document_type then null else s.content_type end,
             ai_description = case when l.summary_filled and s.ai_description = l.summary then null else s.ai_description end
       where s.id = l.file_id
         and s.ai_tagged_at is not distinct from l.tagged_at_before;
    else
      delete from public.style_guide_file_tags ft
       where ft.style_guide_file_id = l.file_id and ft.source = 'document_text'
         and ft.rule_version = l.run and ft.confirmed_at is null and ft.status = 'accepted';
      if l.summary_filled then
        perform dam.rebuild_style_guide_search_text(l.file_id);
      end if;
    end if;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$;

comment on function public.load_pdf_answers(text, jsonb) is
  'Fills blank PDF document types and search summaries in PopDAM and PopSG, and records each filled value under the run name. Never overwrites a value. Service role only.';
comment on function public.undo_pdf_answers(text, uuid[], integer) is
  'Removes values a load_pdf_answers run filled, where they are still unchanged. Returns how many files it handled; call again until 0. Service role only.';

revoke all on function dam.add_pdf_summary_to_style_guide_search() from public, anon, authenticated;
revoke all on function dam.rebuild_style_guide_search_text(uuid) from public, anon, authenticated;
revoke all on function public.load_pdf_answers(text, jsonb) from public, anon, authenticated;
revoke all on function public.undo_pdf_answers(text, uuid[], integer) from public, anon, authenticated;
grant execute on function public.load_pdf_answers(text, jsonb) to service_role;
grant execute on function public.undo_pdf_answers(text, uuid[], integer) to service_role;
