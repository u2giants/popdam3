-- =====================================================================================
-- #8684: a later PDF answer load respects replaced PDFs and outdated summaries.
-- Replaces closed PR #8716.
-- derived-from: 20261230170613
--
-- Two changes to public.load_pdf_answers, nothing else in its body:
--   1. PopSG: the extracted text must belong to the current file. The fingerprint is the
--      one public.complete_style_guide_pdf_text_v2 checks. A replaced PDF is skipped as
--      "file gone or changed" until its text is read again.
--   2. PopSG: only a summary written for the current text blocks a new one.
--
-- ROLLBACK (forward fix): a new migration with the function body from 20261230170613.
-- =====================================================================================

-- Wait for the original. Its plain "create function" fails if this one runs first, as it
-- did in the from-empty contract database.
do $guard$
begin
  if to_regprocedure('public.load_pdf_answers(text,jsonb)') is null then
    raise exception '#8684: public.load_pdf_answers is missing; apply 20261230170613 first';
  end if;
end;
$guard$;

create or replace function public.load_pdf_answers(p_run text, p_rows jsonb)
returns table (app text, file_id uuid, type_result text, summary_result text)
language plpgsql
security definer
set search_path to ''
as $function$
#variable_conflict use_column
declare
  r record;
  v_text text;
  v_content_identity text;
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
      -- Match complete_style_guide_pdf_text_v2 even before the next extraction claim.
      select md5(f.relative_path || '|' || coalesce(f.size_bytes::text, '') || '|' || coalesce(f.modified_at::text, ''))
        into v_content_identity
        from public.style_guide_files f where f.id = r.file_id and f.is_active for update;
      if found then
        select t.extracted_text into v_text from public.style_guide_pdf_text t
         where t.style_guide_file_id = r.file_id and t.status = 'extracted'
           and t.content_identity = v_content_identity;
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
         where l.file_id = r.file_id and l.app = 'popsg' and l.summary_filled and l.undone_at is null
           and l.text_md5 = r.text_md5);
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
