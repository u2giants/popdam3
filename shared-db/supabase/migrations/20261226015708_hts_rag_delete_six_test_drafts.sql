-- Work issue popcre/shared-db#7958 (version 20261226015708). DATA ONLY, no structure, permission, policy or trigger change.
-- popcre/designflow-frontend#939: delete six test customs (HTS) drafts made by the sandbox test login
-- (owner_key user:74, source_environment alsand) and their dependent rows: 15 jobs, 15 stored AI
-- answers, 10 determinations.
-- Owner approval: Albert Hazan, 2026-12-22, about 11:49 AM EST, "4. delete them", answering a question that
-- said deleting is permanent, a tested copy is saved, and it needs one small database change because the
-- website's own logins cannot delete there. Hence this route and not an application session (0.0-B).
-- The application logins still cannot delete here afterwards.
-- Guards, all before the first delete: the rows of the six drafts must be exactly the 40 pinned ids, with
-- contents matching the saved copy, unapplied, linked to no quote, and referenced by nothing else.
-- The four audit lines about the drafts are outside the approval. They are kept, and they also tell a
-- database that holds the drafts from one that never did: with neither, skip with a NOTICE; with the
-- lines but not the rows, refuse.
-- Rollback: Dropbox ai/backups-corrections939-20261221 (drafts-before.json, restore in drafts_copy.py).

set lock_timeout = '5s';
set statement_timeout = '60s';

do $drafts$
declare
  v_sessions constant uuid[] := array[
    '26b162ba-3079-4ccb-a0b3-56171b97e18a',
    '4d20f65f-ffc0-427e-be96-cde37d64a1c9',
    '678d279f-b5ef-4f1e-9b67-71c30ffee126',
    '90be402e-ae24-4994-9c4b-705d81cf2b7f',
    'fa1c937b-24b3-4318-8aeb-5a573ddfe944',
    'fcaa9eb5-2ca1-4589-a7c8-6957fc4ef4ee'
  ]::uuid[];
  v_determinations constant uuid[] := array[
    '0c0d8b0a-948f-43e1-a32b-1110e54a342e',
    '290781a2-54cc-4010-8d81-9746d715465b',
    '2e6d4330-6197-40d0-ba8b-9450d310880f',
    '41db9ab6-0ec3-409d-842b-d29e21bc39bd',
    '5bf826f2-ec51-4c7b-8c11-c662794d756f',
    '720eb084-0bd6-4c16-9101-2f539f186527',
    '83a50591-b5ce-4ca4-b3a2-91fced0b9edd',
    '8f3ad4fb-073c-401b-8d41-e14f9778b51e',
    '9fc2f546-91a7-469b-9afa-99911d466e1e',
    'd5f47991-2a73-496d-be02-66f2130ef3ec'
  ]::uuid[];
  v_jobs constant uuid[] := array[
    '1accf62f-da04-4b60-911a-9331bf4c7f79',
    '3e851053-ee09-4630-befc-688866e3200b',
    '40f257f3-5862-45f1-881d-cfc2eb8736b5',
    '63ca4209-3030-4975-b898-d35fe051295e',
    '6d2e8ed4-816b-42e0-9457-dcbfd025e59a',
    '804beea5-b8b6-44e0-abbe-385572705a46',
    '866fbbbb-ca6d-4fac-a5a5-d34eee709dfe',
    '8bab4738-bf8e-43af-9d6a-0c9ec2917541',
    '99b4314a-8189-46c0-aec7-ac16df006729',
    'a150a9f0-2615-488e-8280-6fc7eb0d77b4',
    'b0109a40-807c-443a-a90b-79220baf4c1e',
    'bcbcb21e-1e6e-4394-bf0a-8b9382b14a80',
    'bf86019a-daac-440a-8ba1-eb2a1e8f2b5d',
    'cca25c07-2d0c-48d3-9809-ed0ad6a97a59',
    'eedc3767-b43c-4fbc-86ba-b318d4956533'
  ]::uuid[];
  v_responses constant uuid[] := array[
    '095b9948-6a1b-46df-a6fe-29bf367e685a',
    '1dc57154-63e7-4e7f-9815-c7e2f3286f54',
    '35f05f72-9e3c-4207-9f77-6ac3b75a8d61',
    '3a46c2ab-9ba9-4859-a108-2fbe0cb0fd41',
    '4dfbfe43-3fda-4cd3-b6fd-3d10a85070b9',
    '87956b09-b497-4eb2-895a-47327c369e6f',
    '955fb479-bb41-44d4-a3e7-fc9a61f00954',
    '98a86263-38a1-4ad3-8764-fec90fe6997e',
    'c4bdc32b-09da-422d-9459-d7b4aa2ed277',
    'da51444d-47c5-4eb5-be42-629028264360',
    'ded6f723-850d-4a09-b67c-e1fa640c79e8',
    'e4d9d81b-8c5c-4922-bc95-5de3c5d2bbe8',
    'e521a5be-2cb5-41ac-a12f-b4579af9368b',
    'e9d22217-223a-48c9-8bd9-2c14dd6d5f08',
    'fe585fe2-006e-42b0-b79e-e34b7be1cdec'
  ]::uuid[];
  v_lines int;
  v_rows int;
  v_ids uuid[];
  v_print text;
  v_n int;
begin
  -- The fingerprints cover timestamps as text.
  perform set_config('TimeZone', 'UTC', true);

  if to_regclass('hts_rag.hts_rag_determinations') is null
     or to_regclass('hts_rag.hts_rag_classification_jobs') is null
     or to_regclass('hts_rag.hts_rag_provider_responses') is null
     or to_regclass('hts_rag.hts_rag_ruling_ingest_jobs') is null
     or to_regclass('hts_rag.hts_rag_review_events') is null then
    raise notice '#939 customs drafts: tables absent; nothing to do';
    return;
  end if;

  select count(*) into v_lines from hts_rag.hts_rag_review_events where subject_id = any (v_determinations);
  select (select count(*) from hts_rag.hts_rag_determinations
           where id = any (v_determinations) or session_id = any (v_sessions))
       + (select count(*) from hts_rag.hts_rag_classification_jobs
           where id = any (v_jobs) or session_id = any (v_sessions) or determination_id = any (v_determinations))
       + (select count(*) from hts_rag.hts_rag_provider_responses
           where id = any (v_responses) or session_id = any (v_sessions) or determination_id = any (v_determinations))
    into v_rows;
  if v_rows = 0 and v_lines = 0 then
    raise notice '#939 customs drafts: this database never held them; skipped';
    return;
  end if;
  if v_rows <> 40 or v_lines <> 4 then
    raise exception '#939 customs drafts: found % rows and % audit lines, expected 40 and 4; refusing', v_rows, v_lines;
  end if;

  perform 1 from hts_rag.hts_rag_determinations where id = any (v_determinations) for update;
  perform 1 from hts_rag.hts_rag_classification_jobs where id = any (v_jobs) for update;
  perform 1 from hts_rag.hts_rag_provider_responses where id = any (v_responses) for update;

  select array_agg(id order by id), md5(string_agg(md5(to_jsonb(t)::text), '' order by id)) into v_ids, v_print
    from hts_rag.hts_rag_determinations t where session_id = any (v_sessions);
  if v_ids is distinct from v_determinations or v_print is distinct from '74962e26cd12bb851755ff9cd3cf8ff7' then
    raise exception '#939 customs drafts: determinations differ from the saved copy; refusing';
  end if;
  select array_agg(id order by id), md5(string_agg(md5(to_jsonb(t)::text), '' order by id)) into v_ids, v_print
    from hts_rag.hts_rag_classification_jobs t where session_id = any (v_sessions);
  if v_ids is distinct from v_jobs or v_print is distinct from '9a8e2ce3c1c51bc4419646d73f2ea0b5' then
    raise exception '#939 customs drafts: jobs differ from the saved copy; refusing';
  end if;
  select array_agg(id order by id), md5(string_agg(md5(to_jsonb(t)::text), '' order by id)) into v_ids, v_print
    from hts_rag.hts_rag_provider_responses t where session_id = any (v_sessions);
  if v_ids is distinct from v_responses or v_print is distinct from '0d5743752e8a04d4ac5a2eea1a724ceb' then
    raise exception '#939 customs drafts: stored answers differ from the saved copy; refusing';
  end if;

  if exists (select 1 from hts_rag.hts_rag_classification_jobs where id = any (v_jobs)
              and (owner_key <> 'user:74' or source_environment <> 'alsand' or applied_at is not null
                   or rfq_id is not null or rfq_item_id is not null)) then
    raise exception '#939 customs drafts: a job is not an unlinked test draft; refusing';
  end if;
  -- This link would be blanked silently (ON DELETE SET NULL); every other foreign key refuses by itself.
  if exists (select 1 from hts_rag.hts_rag_ruling_ingest_jobs where source_determination_id = any (v_determinations)) then
    raise exception '#939 customs drafts: a ruling import points at a draft; refusing';
  end if;

  delete from hts_rag.hts_rag_provider_responses where id = any (v_responses);
  get diagnostics v_n = row_count;
  if v_n <> 15 then raise exception '#939 customs drafts: % stored answers deleted, expected 15', v_n; end if;
  delete from hts_rag.hts_rag_classification_jobs where id = any (v_jobs);
  get diagnostics v_n = row_count;
  if v_n <> 15 then raise exception '#939 customs drafts: % jobs deleted, expected 15', v_n; end if;
  delete from hts_rag.hts_rag_determinations where id = any (v_determinations);
  get diagnostics v_n = row_count;
  if v_n <> 10 then raise exception '#939 customs drafts: % determinations deleted, expected 10', v_n; end if;

  select count(*) into v_lines from hts_rag.hts_rag_review_events where subject_id = any (v_determinations);
  if v_lines <> 4 then raise exception '#939 customs drafts: audit lines changed'; end if;
  raise notice '#939 customs drafts: 15 answers, 15 jobs and 10 determinations deleted';
end $drafts$;
