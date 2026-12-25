-- popcre/shared-db#8187 (u2giants/popdam3#680, u2giants/popdam3#1313)
-- derived-from: 20261031235206, 20261225010417, 20261225091406, 20261225120502
--
-- Retire the interim table public.asset_licensor_characters.
-- Character links were consolidated into public.asset_characters on 2026-12-24
-- (u2giants/popdam3#680: 73,563 links moved; 9 excluded rows and all model/date
-- provenance are preserved in private backup per #8187).
--
-- Order of work:
--   1. Re-create the 6 functions that read or wrote public.asset_licensor_characters
--      using only public.asset_characters, preserving exact bodies, attributes, and grants.
--   2. Drop triggers, RLS policies, and public.asset_licensor_characters.
--   3. Assert the table is gone, zero routines reference it in prosrc, and all 6
--      function privileges match live production.
--
-- Rollback (forward fix): restore table DDL and data from the private backup
-- referenced on #8187, then re-create the 6 functions with the interim union leg.

set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- 1. dam.search_text_embedding_input (derived from 20261225091406)
CREATE OR REPLACE FUNCTION dam.search_text_embedding_input(p_document_type text, p_entity_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_lines text[];
  v_path text;
  v_parts text[];
  v_n integer;
  v_out text;
begin
  if p_document_type = 'style_group' then
    select array[
        'Product type: ' || nullif(concat_ws(', ', variadic array(
          select distinct on (lower(btrim(x))) btrim(x)
            from unnest(array[sg.product_category, sg.mg01_name, sg.mg02_name, sg.mg03_name]) with ordinality u(x, o)
           where nullif(btrim(x), '') is not null
           order by lower(btrim(x)), o)), ''),
        'Item description: ' || nullif(btrim(sg.item_description), ''),
        'Cover description: ' || nullif(btrim(sg.cover_description), ''),
        'AI description: ' || nullif(btrim(sg.group_ai_description), ''),
        'Licensor: ' || nullif(btrim(sg.licensor_name), ''),
        'Property: ' || nullif(btrim(sg.property_name), ''),
        'Characters: ' || nullif(ch.names, ''),
        'Customer: ' || nullif(btrim(sg.customer), ''),
        'Program: ' || nullif(btrim(sg.program), '')],
      sg.folder_path
      into v_lines, v_path
      from public.style_groups sg
      left join lateral (
        select string_agg(n.name, ', ' order by n.k) names
          from (select distinct on (lower(btrim(c.name))) lower(btrim(c.name)) k, btrim(c.name) name
                  from (select pc.name from public.assets a
                          join public.asset_characters ac on ac.asset_id = a.id
                          join core.character pc on pc.id = ac.character_id
                         where a.style_group_id = sg.id and not a.is_deleted) c
                 where nullif(btrim(c.name), '') is not null
                 order by lower(btrim(c.name)), btrim(c.name)) n) ch on true
     where sg.id = p_entity_id;
    if not found then return null; end if;
  elsif p_document_type = 'asset' then
    -- Only fields that also feed the asset's search_text (enqueue invariant).
    select array[
        'Product type: ' || nullif(btrim(a.product_category), ''),
        'Item description: ' || nullif(btrim(sg.item_description), ''),
        'Cover description: ' || nullif(btrim(a.cover_description), ''),
        'AI description: ' || nullif(btrim(coalesce(nullif(btrim(a.ai_description), ''), sg.group_ai_description)), ''),
        'Licensor: ' || nullif(btrim(case when a.style_group_id is null then a.licensor_name else sg.licensor_name end), ''),
        'Property: ' || nullif(btrim(case when a.style_group_id is null then a.property_name else sg.property_name end), ''),
        'Characters: ' || nullif(ch.names, ''),
        'Customer: ' || nullif(btrim(a.customer), ''),
        'Program: ' || nullif(btrim(a.program), '')],
      -- Folders only: drop the file name when the path ends with it.
      case when a.filename is not null
                and right(regexp_replace(coalesce(a.relative_path, ''), '[/\\]+$', ''), length(a.filename)) = a.filename
           then left(regexp_replace(a.relative_path, '[/\\]+$', ''),
                     length(regexp_replace(a.relative_path, '[/\\]+$', '')) - length(a.filename))
           else a.relative_path end
      into v_lines, v_path
      from public.assets a
      left join public.style_groups sg on sg.id = a.style_group_id
      left join lateral (
        select string_agg(n.name, ', ' order by n.k) names
          from (select distinct on (lower(btrim(c.name))) lower(btrim(c.name)) k, btrim(c.name) name
                  from (select pc.name from public.asset_characters ac
                          join core.character pc on pc.id = ac.character_id
                         where ac.asset_id = a.id) c
                 where nullif(btrim(c.name), '') is not null
                 order by lower(btrim(c.name)), btrim(c.name)) n) ch on true
     where a.id = p_entity_id and not a.is_deleted;
    if not found then return null; end if;
  else
    return null;
  end if;

  -- Last four folders, separators turned into spaces.
  v_parts := array_remove(regexp_split_to_array(coalesce(v_path, ''), '[/\\]+'), '');
  v_n := coalesce(array_length(v_parts, 1), 0);
  if v_n > 0 then
    v_lines := v_lines || ('Folders: ' || array_to_string(v_parts[greatest(1, v_n - 3):v_n], ' '));
  end if;

  select string_agg(regexp_replace(btrim(l), '\s+', ' ', 'g'), E'\n' order by o)
    into v_out
    from unnest(v_lines) with ordinality u(l, o)
   where l is not null and btrim(l) <> '';
  -- Model input limit (Step 0): keep under about 2,000 characters.
  return nullif(btrim(left(v_out, 2000)), '');
end;
$function$;

revoke all on function dam.search_text_embedding_input(text, uuid) from public, anon, authenticated;
grant execute on function dam.search_text_embedding_input(text, uuid) to service_role;

-- 2. public.refresh_dam_search_asset_document (derived from 20261225091406)
CREATE OR REPLACE FUNCTION public.refresh_dam_search_asset_document(p_asset_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'dam', 'extensions'
AS $function$
declare v_text text; v_hash text; v_input jsonb; v_old_group uuid; v_new_group uuid;
begin
  select style_group_id into v_old_group from public.dam_search_documents
  where document_type='asset' and entity_id=p_asset_id;
  if not exists (select 1 from public.assets where id=p_asset_id and is_deleted=false) then
    delete from public.dam_search_documents where document_type='asset' and entity_id=p_asset_id;
    if v_old_group is not null then perform public.refresh_dam_search_style_group_document(v_old_group); end if;
    return;
  end if;
  select coalesce(concat_ws(' ', a.filename,a.relative_path,a.content_type,sg.item_description,
    sg.group_ai_description,a.cover_description,a.ai_description,a.scene_description,a.customer,a.program,
    case when a.style_group_id is null then a.licensor_name else sg.licensor_name end,
    case when a.style_group_id is null then a.property_name else sg.property_name end,
    a.product_category,array_to_string(a.product_material,' '),a.product_dimensions,
    dam.jsonb_leaf_text(sg.rich_metadata),pdf.txt,atg.tags,gtg.tags,chars.names), '')
  into v_text
  from public.assets a left join public.style_groups sg on sg.id=a.style_group_id
  left join lateral (select string_agg(p.extracted_text,' ' order by p.sampled_at desc) txt
    from public.pdf_text_samples p where p.asset_id=a.id and p.extracted_text is not null) pdf on true
  left join lateral (select string_agg(t.tag,' ' order by lower(t.tag),t.tag) tags
    from public.asset_tags t where t.asset_id=a.id and t.status='active') atg on true
  left join lateral (select string_agg(t.tag,' ' order by lower(t.tag),t.tag) tags
    from public.style_group_tags t where t.style_group_id=a.style_group_id and t.status='active') gtg on true
  left join lateral (select string_agg(c.name,' ' order by lower(c.name),c.id) names
    from (select c.id,c.name from public.asset_characters ac join core.character c on c.id=ac.character_id where ac.asset_id=a.id) c) chars on true
  where a.id=p_asset_id;
  v_hash := encode(digest(v_text,'sha256'),'hex');
  select dam.search_embedding_image_provenance(a.id,a.thumbnail_url,d.metadata->'_embedding_input') into v_input
  from public.assets a left join public.dam_search_documents d on d.document_type='asset' and d.entity_id=a.id where a.id=p_asset_id;
  insert into public.dam_search_documents(document_type,entity_id,asset_id,style_group_id,title,path,customer,program,
    search_text,content_sha256,metadata,source_updated_at,indexed_at)
  select 'asset',a.id,a.id,a.style_group_id,coalesce(a.filename,''),coalesce(a.relative_path,''),a.customer,a.program,
    v_text,v_hash,jsonb_strip_nulls(jsonb_build_object('file_type',a.file_type,'asset_type',a.asset_type,
      'content_type',a.content_type,'item_description',sg.item_description,'group_ai_description',sg.group_ai_description,
      'product_material',a.product_material,'product_dimensions',a.product_dimensions,'workflow_status',a.workflow_status,
      'is_licensed',a.is_licensed,'licensor_name',case when a.style_group_id is null then a.licensor_name else sg.licensor_name end,
      'property_name',case when a.style_group_id is null then a.property_name else sg.property_name end,
      'product_category',a.product_category,'thumbnail_url',a.thumbnail_url,'_embedding_input',v_input)),
    greatest(coalesce(a.updated_at,'-infinity'),coalesce(a.modified_at,'-infinity')),now()
  from public.assets a left join public.style_groups sg on sg.id=a.style_group_id where a.id=p_asset_id and not a.is_deleted
  on conflict(document_type,entity_id) do update set asset_id=excluded.asset_id,style_group_id=excluded.style_group_id,
    title=excluded.title,path=excluded.path,customer=excluded.customer,program=excluded.program,search_text=excluded.search_text,
    content_sha256=excluded.content_sha256,metadata=case when dam.search_embedding_inputs_match(dam_search_documents.metadata,excluded.metadata,dam_search_documents.content_sha256,excluded.content_sha256,dam_search_documents.embedding_model,dam_search_documents.embedding_updated_at,dam_search_documents.indexed_at) and dam_search_documents.embedding_lease_token is not null then excluded.metadata||jsonb_build_object('_embedding_lease_input_sha256',coalesce(dam_search_documents.metadata->>'_embedding_lease_input_sha256',dam_search_documents.content_sha256)) else excluded.metadata end,source_updated_at=excluded.source_updated_at,indexed_at=case when dam.search_embedding_inputs_match(dam_search_documents.metadata,excluded.metadata,dam_search_documents.content_sha256,excluded.content_sha256,dam_search_documents.embedding_model,dam_search_documents.embedding_updated_at,dam_search_documents.indexed_at) then dam_search_documents.indexed_at else now() end,
    embedding=case when dam.search_embedding_inputs_match(dam_search_documents.metadata,excluded.metadata,dam_search_documents.content_sha256,excluded.content_sha256,dam_search_documents.embedding_model,dam_search_documents.embedding_updated_at,dam_search_documents.indexed_at) then dam_search_documents.embedding end,
    embedding_model=case when dam.search_embedding_inputs_match(dam_search_documents.metadata,excluded.metadata,dam_search_documents.content_sha256,excluded.content_sha256,dam_search_documents.embedding_model,dam_search_documents.embedding_updated_at,dam_search_documents.indexed_at) then dam_search_documents.embedding_model end,
    embedding_updated_at=case when dam.search_embedding_inputs_match(dam_search_documents.metadata,excluded.metadata,dam_search_documents.content_sha256,excluded.content_sha256,dam_search_documents.embedding_model,dam_search_documents.embedding_updated_at,dam_search_documents.indexed_at) then dam_search_documents.embedding_updated_at end,
    embedding_error=case when dam.search_embedding_inputs_match(dam_search_documents.metadata,excluded.metadata,dam_search_documents.content_sha256,excluded.content_sha256,dam_search_documents.embedding_model,dam_search_documents.embedding_updated_at,dam_search_documents.indexed_at) then dam_search_documents.embedding_error end,
    embedding_error_category=case when dam.search_embedding_inputs_match(dam_search_documents.metadata,excluded.metadata,dam_search_documents.content_sha256,excluded.content_sha256,dam_search_documents.embedding_model,dam_search_documents.embedding_updated_at,dam_search_documents.indexed_at) then dam_search_documents.embedding_error_category end,
    embedding_attempts=case when dam.search_embedding_inputs_match(dam_search_documents.metadata,excluded.metadata,dam_search_documents.content_sha256,excluded.content_sha256,dam_search_documents.embedding_model,dam_search_documents.embedding_updated_at,dam_search_documents.indexed_at) then dam_search_documents.embedding_attempts else 0 end,
    embedding_lease_token=case when dam.search_embedding_inputs_match(dam_search_documents.metadata,excluded.metadata,dam_search_documents.content_sha256,excluded.content_sha256,dam_search_documents.embedding_model,dam_search_documents.embedding_updated_at,dam_search_documents.indexed_at) then dam_search_documents.embedding_lease_token end,embedding_lease_owner=case when dam.search_embedding_inputs_match(dam_search_documents.metadata,excluded.metadata,dam_search_documents.content_sha256,excluded.content_sha256,dam_search_documents.embedding_model,dam_search_documents.embedding_updated_at,dam_search_documents.indexed_at) then dam_search_documents.embedding_lease_owner end,embedding_lease_expires_at=case when dam.search_embedding_inputs_match(dam_search_documents.metadata,excluded.metadata,dam_search_documents.content_sha256,excluded.content_sha256,dam_search_documents.embedding_model,dam_search_documents.embedding_updated_at,dam_search_documents.indexed_at) then dam_search_documents.embedding_lease_expires_at end,embedding_next_retry_at=case when dam.search_embedding_inputs_match(dam_search_documents.metadata,excluded.metadata,dam_search_documents.content_sha256,excluded.content_sha256,dam_search_documents.embedding_model,dam_search_documents.embedding_updated_at,dam_search_documents.indexed_at) then dam_search_documents.embedding_next_retry_at end
  where row(dam_search_documents.asset_id,dam_search_documents.style_group_id,dam_search_documents.title,dam_search_documents.path,dam_search_documents.customer,dam_search_documents.program,dam_search_documents.search_text,dam_search_documents.content_sha256,dam_search_documents.metadata-'_embedding_lease_input_sha256')
    is distinct from row(excluded.asset_id,excluded.style_group_id,excluded.title,excluded.path,excluded.customer,excluded.program,excluded.search_text,excluded.content_sha256,excluded.metadata)
    or dam.search_embedding_inputs_match(dam_search_documents.metadata,excluded.metadata,dam_search_documents.content_sha256,excluded.content_sha256,dam_search_documents.embedding_model,dam_search_documents.embedding_updated_at,dam_search_documents.indexed_at) is not true;
  select style_group_id into v_new_group from public.assets where id=p_asset_id;
  if v_old_group is distinct from v_new_group then
    if v_old_group is not null then perform public.refresh_dam_search_style_group_document(v_old_group); end if;
    if v_new_group is not null then perform public.refresh_dam_search_style_group_document(v_new_group); end if;
  end if;
end $function$;

revoke execute on function public.refresh_dam_search_asset_document(uuid) from public, anon;
grant execute on function public.refresh_dam_search_asset_document(uuid) to authenticated, service_role;

-- 3. public.refresh_dam_search_style_group_document (derived from 20261225091406)
CREATE OR REPLACE FUNCTION public.refresh_dam_search_style_group_document(p_style_group_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'dam', 'extensions'
AS $function$
declare v_text text; v_hash text; v_input jsonb;
begin
  if not exists(select 1 from public.style_groups where id=p_style_group_id) then
    delete from public.dam_search_documents where document_type='style_group' and entity_id=p_style_group_id; return;
  end if;
  select coalesce(concat_ws(' ',sg.sku,sg.folder_path,sg.cover_description,sg.item_description,sg.group_ai_description,
    dam.jsonb_leaf_text(sg.rich_metadata),sg.customer,sg.program,sg.licensor_name,sg.property_name,sg.product_category,
    sg.division_name,sg.mg01_name,sg.mg02_name,sg.mg03_name,sg.size_name,gtg.tags,chars.names),'') into v_text
  from public.style_groups sg
  left join lateral(select string_agg(t.tag,' ' order by lower(t.tag),t.tag) tags from public.style_group_tags t
    where t.style_group_id=sg.id and t.status='active') gtg on true
  left join lateral(select string_agg(c.name,' ' order by lower(c.name),c.id) names from (select c.id,c.name from public.assets a
    join public.asset_characters ac on ac.asset_id=a.id join core.character c on c.id=ac.character_id
    where a.style_group_id=sg.id and not a.is_deleted) c) chars on true where sg.id=p_style_group_id;
  v_hash:=encode(digest(v_text,'sha256'),'hex');
  select dam.search_embedding_image_provenance(sg.primary_asset_id,sg.primary_thumbnail_url,d.metadata->'_embedding_input') into v_input
  from public.style_groups sg left join public.dam_search_documents d on d.document_type='style_group' and d.entity_id=sg.id where sg.id=p_style_group_id;
  insert into public.dam_search_documents(document_type,entity_id,style_group_id,title,path,customer,program,search_text,
    content_sha256,metadata,source_updated_at,indexed_at,embedding,embedding_model,embedding_updated_at)
  select 'style_group',sg.id,sg.id,coalesce(sg.sku,''),coalesce(sg.folder_path,''),sg.customer,sg.program,v_text,v_hash,
    jsonb_strip_nulls(jsonb_build_object('asset_count',sg.asset_count,'workflow_status',sg.workflow_status,
      'is_licensed',sg.is_licensed,'licensor_name',sg.licensor_name,'property_name',sg.property_name,
      'product_category',sg.product_category,'item_description_source',sg.item_description_source,
      'group_ai_description_source',sg.group_ai_description_source,'group_ai_description_model',sg.group_ai_description_model,
      'rich_metadata_source',sg.rich_metadata_source,'thumbnail_url',sg.primary_thumbnail_url,'_embedding_input',v_input)),
    greatest(coalesce(sg.updated_at,'-infinity'),coalesce(sg.latest_file_date,'-infinity')),now(),
    case when reuse.ok then ad.embedding end,case when reuse.ok then ad.embedding_model end,case when reuse.ok then ad.embedding_updated_at end
  from public.style_groups sg
  left join public.dam_search_documents ad on ad.document_type='asset' and ad.entity_id=sg.primary_asset_id
  left join lateral(select ad.embedding is not null and ad.embedding_model='google/siglip2-base-patch16-naflex' and v_input is not null
    and dam.search_embedding_inputs_match(ad.metadata,jsonb_build_object('thumbnail_url',sg.primary_thumbnail_url,'_embedding_input',v_input),
      ad.content_sha256,v_hash,ad.embedding_model,ad.embedding_updated_at,ad.indexed_at) ok) reuse on true
  where sg.id=p_style_group_id
  on conflict(document_type,entity_id) do update set style_group_id=excluded.style_group_id,title=excluded.title,path=excluded.path,
    customer=excluded.customer,program=excluded.program,search_text=excluded.search_text,content_sha256=excluded.content_sha256,
    metadata=case when dam.search_embedding_inputs_match(dam_search_documents.metadata,excluded.metadata,dam_search_documents.content_sha256,excluded.content_sha256,dam_search_documents.embedding_model,dam_search_documents.embedding_updated_at,dam_search_documents.indexed_at) and dam_search_documents.embedding_lease_token is not null then excluded.metadata||jsonb_build_object('_embedding_lease_input_sha256',coalesce(dam_search_documents.metadata->>'_embedding_lease_input_sha256',dam_search_documents.content_sha256)) else excluded.metadata end,source_updated_at=excluded.source_updated_at,indexed_at=case when dam.search_embedding_inputs_match(dam_search_documents.metadata,excluded.metadata,dam_search_documents.content_sha256,excluded.content_sha256,dam_search_documents.embedding_model,dam_search_documents.embedding_updated_at,dam_search_documents.indexed_at) then dam_search_documents.indexed_at else now() end,
    embedding=case when dam.search_embedding_inputs_match(dam_search_documents.metadata,excluded.metadata,dam_search_documents.content_sha256,excluded.content_sha256,dam_search_documents.embedding_model,dam_search_documents.embedding_updated_at,dam_search_documents.indexed_at) then dam_search_documents.embedding else excluded.embedding end,
    embedding_model=case when dam.search_embedding_inputs_match(dam_search_documents.metadata,excluded.metadata,dam_search_documents.content_sha256,excluded.content_sha256,dam_search_documents.embedding_model,dam_search_documents.embedding_updated_at,dam_search_documents.indexed_at) then dam_search_documents.embedding_model else excluded.embedding_model end,
    embedding_updated_at=case when dam.search_embedding_inputs_match(dam_search_documents.metadata,excluded.metadata,dam_search_documents.content_sha256,excluded.content_sha256,dam_search_documents.embedding_model,dam_search_documents.embedding_updated_at,dam_search_documents.indexed_at) then dam_search_documents.embedding_updated_at else excluded.embedding_updated_at end,
    embedding_error=case when dam.search_embedding_inputs_match(dam_search_documents.metadata,excluded.metadata,dam_search_documents.content_sha256,excluded.content_sha256,dam_search_documents.embedding_model,dam_search_documents.embedding_updated_at,dam_search_documents.indexed_at) then dam_search_documents.embedding_error end,
    embedding_error_category=case when dam.search_embedding_inputs_match(dam_search_documents.metadata,excluded.metadata,dam_search_documents.content_sha256,excluded.content_sha256,dam_search_documents.embedding_model,dam_search_documents.embedding_updated_at,dam_search_documents.indexed_at) then dam_search_documents.embedding_error_category end,
    embedding_attempts=case when dam.search_embedding_inputs_match(dam_search_documents.metadata,excluded.metadata,dam_search_documents.content_sha256,excluded.content_sha256,dam_search_documents.embedding_model,dam_search_documents.embedding_updated_at,dam_search_documents.indexed_at) then dam_search_documents.embedding_attempts else 0 end,
    embedding_lease_token=case when dam.search_embedding_inputs_match(dam_search_documents.metadata,excluded.metadata,dam_search_documents.content_sha256,excluded.content_sha256,dam_search_documents.embedding_model,dam_search_documents.embedding_updated_at,dam_search_documents.indexed_at) then dam_search_documents.embedding_lease_token end,embedding_lease_owner=case when dam.search_embedding_inputs_match(dam_search_documents.metadata,excluded.metadata,dam_search_documents.content_sha256,excluded.content_sha256,dam_search_documents.embedding_model,dam_search_documents.embedding_updated_at,dam_search_documents.indexed_at) then dam_search_documents.embedding_lease_owner end,embedding_lease_expires_at=case when dam.search_embedding_inputs_match(dam_search_documents.metadata,excluded.metadata,dam_search_documents.content_sha256,excluded.content_sha256,dam_search_documents.embedding_model,dam_search_documents.embedding_updated_at,dam_search_documents.indexed_at) then dam_search_documents.embedding_lease_expires_at end,embedding_next_retry_at=case when dam.search_embedding_inputs_match(dam_search_documents.metadata,excluded.metadata,dam_search_documents.content_sha256,excluded.content_sha256,dam_search_documents.embedding_model,dam_search_documents.embedding_updated_at,dam_search_documents.indexed_at) then dam_search_documents.embedding_next_retry_at end
  where row(dam_search_documents.style_group_id,dam_search_documents.title,dam_search_documents.path,dam_search_documents.customer,dam_search_documents.program,dam_search_documents.search_text,dam_search_documents.content_sha256,dam_search_documents.metadata-'_embedding_lease_input_sha256')
    is distinct from row(excluded.style_group_id,excluded.title,excluded.path,excluded.customer,excluded.program,excluded.search_text,excluded.content_sha256,excluded.metadata)
    or dam.search_embedding_inputs_match(dam_search_documents.metadata,excluded.metadata,dam_search_documents.content_sha256,excluded.content_sha256,dam_search_documents.embedding_model,dam_search_documents.embedding_updated_at,dam_search_documents.indexed_at) is not true;
end $function$;

revoke execute on function public.refresh_dam_search_style_group_document(uuid) from public, anon;
grant execute on function public.refresh_dam_search_style_group_document(uuid) to authenticated, service_role;

-- 4. public.dam_search_named_scope (derived from 20261225120502)
CREATE OR REPLACE FUNCTION public.dam_search_named_scope(p_filters jsonb, p_need_asset_sets boolean, OUT character_groups uuid[], OUT character_assets uuid[], OUT property_groups uuid[], OUT property_assets uuid[])
 RETURNS record
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
declare
  v_characters uuid[] := public.dam_search_uuid_list(p_filters->'requiredCharacterIds');
  v_names tsquery[] := public.dam_search_name_queries(p_filters->'requiredCharacterNames');
  v_properties uuid[] := public.dam_search_uuid_list(p_filters->'semanticPropertyIds');
  v_property_characters uuid[] := public.dam_search_uuid_list(p_filters->'semanticPropertyCharacterIds');
  v_tag_ids uuid[];
begin
  -- C4 (popcre/shared-db#6996): the legacy character list and its id map are
  -- retired. requiredLegacyCharacterIds is accepted and ignored; tags hold core ids.
  if v_characters is not null then
    v_tag_ids := v_characters;
  end if;
  if v_characters is not null or v_names is not null then
    -- style groups: a non-deleted member file is tagged, or the group's own text names it
    select coalesce(array_agg(distinct x.id), '{}') into character_groups from (
      select a.style_group_id id
      from public.asset_characters t
      join public.assets a on a.id = t.asset_id
      where t.character_id = any(v_tag_ids) and not a.is_deleted and a.style_group_id is not null
      union all
      select k.entity_id
      from unnest(v_names) q
      join public.dam_search_keys k on k.search_tsv @@ q
      where k.document_type = 'style_group'
    ) x where x.id is not null;
    -- ungrouped asset documents: the file itself is tagged. (Name matching runs on style-group
    -- text only: on 171k asset texts a common name reads ~10k rows, 13 s cold on production.)
    if p_need_asset_sets is distinct from false then
      select coalesce(array_agg(distinct x.id), '{}') into character_assets from (
        select a.id
        from public.asset_characters t
        join public.assets a on a.id = t.asset_id
        where t.character_id = any(v_tag_ids) and not a.is_deleted and a.style_group_id is null
      ) x where x.id is not null;
    end if;
  end if;
  if v_properties is not null or v_property_characters is not null then
    select coalesce(array_agg(distinct x.id), '{}') into property_groups from (
      select g.id from public.style_groups g where g.property_id = any(v_properties)
      union all
      select a.style_group_id
      from public.asset_characters t
      join public.assets a on a.id = t.asset_id
      where t.character_id = any(v_property_characters) and not a.is_deleted and a.style_group_id is not null
    ) x where x.id is not null;
    if p_need_asset_sets is distinct from false then
      select coalesce(array_agg(distinct x.id), '{}') into property_assets from (
        select a.id from public.assets a
        where a.property_id = any(v_properties) and a.style_group_id is null and not a.is_deleted
        union all
        select a.id
        from public.asset_characters t
        join public.assets a on a.id = t.asset_id
        where t.character_id = any(v_property_characters) and not a.is_deleted and a.style_group_id is null
      ) x where x.id is not null;
    end if;
  end if;
end;
$function$;

revoke all on function public.dam_search_named_scope(jsonb, boolean) from public, anon, authenticated;
grant execute on function public.dam_search_named_scope(jsonb, boolean) to service_role;

-- 4b. public.dam_search_named_scope(jsonb) delegator (derived from 20261225010417)
CREATE OR REPLACE FUNCTION public.dam_search_named_scope(p_filters jsonb, OUT character_groups uuid[], OUT character_assets uuid[], OUT property_groups uuid[], OUT property_assets uuid[])
 RETURNS record
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
begin
  select s.character_groups, s.character_assets, s.property_groups, s.property_assets
  into character_groups, character_assets, property_groups, property_assets
  from public.dam_search_named_scope(p_filters, true) s;
end;
$function$;

revoke all on function public.dam_search_named_scope(jsonb) from public, anon, authenticated;
grant execute on function public.dam_search_named_scope(jsonb) to service_role;

-- 5. public.propagate_group_tags_batch (derived from 20261031235206)
CREATE OR REPLACE FUNCTION public.propagate_group_tags_batch(p_cursor uuid DEFAULT NULL::uuid, p_batch_size integer DEFAULT 100)
 RETURNS TABLE(next_cursor uuid, propagated integer, skipped integer, done boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
 SET statement_timeout TO '120s'
 SET lock_timeout TO '0'
AS $function$
declare
  v_next_cursor uuid;
  v_total_propagated integer := 0;
  v_group_count integer := 0;
  v_batch_propagated integer;
  v_file_specific_tags text[] := array[
    'art_piece','art piece','product','product shot','product photo',
    'packaging','package','tech_pack','tech pack','technical pack',
    'photography','photo','mockup','mock up','mock-up',
    'front view','back view','side view','flat lay','flatlay',
    'render','3d render'
  ];
begin
  for v_next_cursor in
    select sg.id
    from public.style_groups sg
    where (p_cursor is null or sg.id > p_cursor)
    order by sg.id
    limit p_batch_size
  loop
    v_group_count := v_group_count + 1;

    with source_asset as (
      select a.id, a.licensor_id, a.property_id, a.is_licensed,
             a.big_theme, a.little_theme, a.design_style, a.cover_description
      from public.assets a
      where a.style_group_id = v_next_cursor
        and a.is_deleted = false
        and a.ai_tagged_at is not null
      order by a.primary_sort_tier asc, a.ai_tagged_at asc
      limit 1
    ),
    source_tags as (
      select at2.tag
      from public.asset_tags at2
      join source_asset sa on sa.id = at2.asset_id
      where at2.source = 'ai'
        and at2.category = 'legacy_unscoped'
        and at2.status = 'active'
        and lower(trim(at2.tag)) != all(v_file_specific_tags)
    ),
    source_chars as (
      select ac.character_id
      from public.asset_characters ac
      join source_asset sa on sa.id = ac.asset_id
    ),
    siblings as (
      select a.id, a.licensor_id, a.property_id, a.is_licensed,
             a.big_theme, a.little_theme, a.design_style, a.cover_description
      from public.assets a
      cross join source_asset sa
      where a.style_group_id = v_next_cursor
        and a.is_deleted = false
        and a.id != sa.id
    ),
    inserted_tags as (
      insert into public.asset_tags (asset_id, tag, source, category, status)
      select s.id, st.tag, 'ai', 'legacy_unscoped', 'active'
      from siblings s
      cross join source_tags st
      on conflict (asset_id, tag) do nothing
      returning 1
    ),
    inserted_chars as (
      insert into public.asset_characters (asset_id, character_id)
      select s.id, sc.character_id
      from siblings s
      cross join source_chars sc
      on conflict (asset_id, character_id) do nothing
      returning 1
    ),
    meta_updates as (
      update public.assets a
      set
        licensor_id = coalesce(a.licensor_id, sa.licensor_id),
        property_id = coalesce(a.property_id, sa.property_id),
        is_licensed = case when a.is_licensed = true then true else coalesce(sa.is_licensed, a.is_licensed) end,
        big_theme = coalesce(a.big_theme, sa.big_theme),
        little_theme = coalesce(a.little_theme, sa.little_theme),
        design_style = coalesce(a.design_style, sa.design_style),
        cover_description = coalesce(a.cover_description, sa.cover_description)
      from source_asset sa, siblings s
      where a.id = s.id
        and (
          (a.licensor_id is null and sa.licensor_id is not null) or
          (a.property_id is null and sa.property_id is not null) or
          (a.is_licensed is not true and sa.is_licensed = true) or
          (a.big_theme is null and sa.big_theme is not null) or
          (a.little_theme is null and sa.little_theme is not null) or
          (a.design_style is null and sa.design_style is not null) or
          (a.cover_description is null and sa.cover_description is not null)
        )
      returning 1
    )
    select
      (select count(*)::integer from inserted_tags)
      + (select count(*)::integer from inserted_chars)
    into v_batch_propagated;

    v_total_propagated := v_total_propagated + coalesce(v_batch_propagated, 0);
  end loop;

  return query select
    v_next_cursor,
    v_total_propagated,
    0::integer,
    (v_group_count < p_batch_size);
end;
$function$;

revoke execute on function public.propagate_group_tags_batch(uuid, integer) from public, anon;
grant execute on function public.propagate_group_tags_batch(uuid, integer) to authenticated, service_role;

-- 6. public.cleanup_mega_group_tags_batch (derived from 20261031235206)
CREATE OR REPLACE FUNCTION public.cleanup_mega_group_tags_batch(p_cursor uuid DEFAULT NULL::uuid, p_batch_size integer DEFAULT 5, p_min_group_size integer DEFAULT 50)
 RETURNS TABLE(next_cursor uuid, groups_processed integer, tags_deleted integer, characters_deleted integer, metadata_cleared integer, done boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
 SET statement_timeout TO '120s'
AS $function$
DECLARE
  v_group record;
  v_groups_processed int := 0;
  v_tags_deleted int := 0;
  v_chars_deleted int := 0;
  v_meta_cleared int := 0;
  v_last_id uuid;
  v_group_count int := 0;
  v_batch_tags int;
  v_batch_chars int;
  v_batch_meta int;
BEGIN
  FOR v_group IN
    SELECT sg.id
    FROM style_groups sg
    WHERE sg.asset_count >= p_min_group_size
      AND (p_cursor IS NULL OR sg.id > p_cursor)
    ORDER BY sg.id
    LIMIT p_batch_size
  LOOP
    v_group_count := v_group_count + 1;
    v_last_id := v_group.id;

    -- 1) Delete contaminated tags from NON-directly-tagged assets (ai_tagged_at IS NULL)
    --    These assets only have propagated tags — delete all AI tags.
    WITH non_tagged_assets AS (
      SELECT a.id FROM assets a
      WHERE a.style_group_id = v_group.id
        AND a.is_deleted = false
        AND a.ai_tagged_at IS NULL
    ),
    del_tags_null AS (
      DELETE FROM asset_tags at
      USING non_tagged_assets nta
      WHERE at.asset_id = nta.id
        AND at.source = 'ai'
      RETURNING 1
    ),
    -- 2) Delete contaminated tags from DIRECTLY-tagged assets
    --    Keep tags created within 5 min of ai_tagged_at; delete the rest.
    tagged_assets AS (
      SELECT a.id, a.ai_tagged_at FROM assets a
      WHERE a.style_group_id = v_group.id
        AND a.is_deleted = false
        AND a.ai_tagged_at IS NOT NULL
    ),
    del_tags_late AS (
      DELETE FROM asset_tags at
      USING tagged_assets ta
      WHERE at.asset_id = ta.id
        AND at.source = 'ai'
        AND at.created_at > ta.ai_tagged_at + interval '5 minutes'
      RETURNING 1
    )
    SELECT
      (SELECT count(*) FROM del_tags_null) + (SELECT count(*) FROM del_tags_late)
    INTO v_batch_tags;

    v_tags_deleted := v_tags_deleted + COALESCE(v_batch_tags, 0);

    -- 3) Delete contaminated asset_characters (same logic)
    WITH non_tagged_assets AS (
      SELECT a.id FROM assets a
      WHERE a.style_group_id = v_group.id
        AND a.is_deleted = false
        AND a.ai_tagged_at IS NULL
    ),
    del_chars_null AS (
      DELETE FROM asset_characters ac
      USING non_tagged_assets nta
      WHERE ac.asset_id = nta.id
      RETURNING 1
    ),
    tagged_assets AS (
      SELECT a.id, a.ai_tagged_at FROM assets a
      WHERE a.style_group_id = v_group.id
        AND a.is_deleted = false
        AND a.ai_tagged_at IS NOT NULL
    )
    SELECT (SELECT count(*) FROM del_chars_null)
    INTO v_batch_chars;

    v_chars_deleted := v_chars_deleted + COALESCE(v_batch_chars, 0);

    -- 4) Clear propagated metadata on non-tagged assets
    WITH cleared AS (
      UPDATE assets a
      SET
        big_theme = NULL,
        little_theme = NULL,
        design_style = NULL,
        cover_description = NULL
      WHERE a.style_group_id = v_group.id
        AND a.is_deleted = false
        AND a.ai_tagged_at IS NULL
        AND (a.big_theme IS NOT NULL OR a.little_theme IS NOT NULL
             OR a.design_style IS NOT NULL OR a.cover_description IS NOT NULL)
      RETURNING 1
    )
    SELECT count(*) INTO v_batch_meta FROM cleared;

    v_meta_cleared := v_meta_cleared + COALESCE(v_batch_meta, 0);
    v_groups_processed := v_groups_processed + 1;
  END LOOP;

  RETURN QUERY SELECT
    v_last_id,
    v_groups_processed,
    v_tags_deleted,
    v_chars_deleted,
    v_meta_cleared,
    (v_group_count < p_batch_size);
END;
$function$;

revoke execute on function public.cleanup_mega_group_tags_batch(uuid, integer, integer) from public, anon;
grant execute on function public.cleanup_mega_group_tags_batch(uuid, integer, integer) to authenticated, service_role;

-- 7. Guard against unmigrated links added after popdam3#680, then drop interim table
--    (DROP TABLE automatically drops attached triggers, RLS policies, indexes, and constraints).
do $pre_drop$
declare
  v_remaining integer;
begin
  lock table public.asset_licensor_characters in access exclusive mode;
  select count(*) into v_remaining from public.asset_licensor_characters;
  if v_remaining > 9 then
    raise exception '#8187: public.asset_licensor_characters holds % rows (> 9 privately backed-up exclusions); refusing drop', v_remaining;
  end if;
end $pre_drop$;

drop table public.asset_licensor_characters;

-- 8. Post-checks
do $post$
begin
  if to_regclass('public.asset_licensor_characters') is not null then
    raise exception '#8187: public.asset_licensor_characters still exists';
  end if;
  if exists (
    select 1 from pg_proc
    where oid in (
      'public.dam_search_named_scope(jsonb)'::regprocedure,
      'public.dam_search_named_scope(jsonb,boolean)'::regprocedure,
      'dam.search_text_embedding_input(text,uuid)'::regprocedure,
      'public.refresh_dam_search_asset_document(uuid)'::regprocedure,
      'public.refresh_dam_search_style_group_document(uuid)'::regprocedure,
      'public.propagate_group_tags_batch(uuid,integer)'::regprocedure,
      'public.cleanup_mega_group_tags_batch(uuid,integer,integer)'::regprocedure
    )
      and prosrc ilike '%asset_licensor_characters%'
  ) then
    raise exception '#8187: one of the rewritten functions still references asset_licensor_characters';
  end if;
  if (select prosecdef from pg_proc where oid = 'public.dam_search_named_scope(jsonb)'::regprocedure)
     or has_function_privilege('anon', 'public.dam_search_named_scope(jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.dam_search_named_scope(jsonb)', 'execute')
     or not has_function_privilege('service_role', 'public.dam_search_named_scope(jsonb)', 'execute') then
    raise exception '#8187: public.dam_search_named_scope(jsonb) security/grants changed';
  end if;
  if (select prosecdef from pg_proc where oid = 'public.dam_search_named_scope(jsonb,boolean)'::regprocedure)
     or has_function_privilege('anon', 'public.dam_search_named_scope(jsonb,boolean)', 'execute')
     or has_function_privilege('authenticated', 'public.dam_search_named_scope(jsonb,boolean)', 'execute')
     or not has_function_privilege('service_role', 'public.dam_search_named_scope(jsonb,boolean)', 'execute') then
    raise exception '#8187: public.dam_search_named_scope security/grants changed';
  end if;
  if not (select prosecdef from pg_proc where oid = 'dam.search_text_embedding_input(text,uuid)'::regprocedure)
     or has_function_privilege('anon', 'dam.search_text_embedding_input(text,uuid)', 'execute')
     or has_function_privilege('authenticated', 'dam.search_text_embedding_input(text,uuid)', 'execute')
     or not has_function_privilege('service_role', 'dam.search_text_embedding_input(text,uuid)', 'execute') then
    raise exception '#8187: dam.search_text_embedding_input security/grants changed';
  end if;
  if not (select prosecdef from pg_proc where oid = 'public.refresh_dam_search_asset_document(uuid)'::regprocedure)
     or has_function_privilege('anon', 'public.refresh_dam_search_asset_document(uuid)', 'execute')
     or not has_function_privilege('authenticated', 'public.refresh_dam_search_asset_document(uuid)', 'execute')
     or not has_function_privilege('service_role', 'public.refresh_dam_search_asset_document(uuid)', 'execute') then
    raise exception '#8187: public.refresh_dam_search_asset_document security/grants changed';
  end if;
  if not (select prosecdef from pg_proc where oid = 'public.refresh_dam_search_style_group_document(uuid)'::regprocedure)
     or has_function_privilege('anon', 'public.refresh_dam_search_style_group_document(uuid)', 'execute')
     or not has_function_privilege('authenticated', 'public.refresh_dam_search_style_group_document(uuid)', 'execute')
     or not has_function_privilege('service_role', 'public.refresh_dam_search_style_group_document(uuid)', 'execute') then
    raise exception '#8187: public.refresh_dam_search_style_group_document security/grants changed';
  end if;
  if not (select prosecdef from pg_proc where oid = 'public.propagate_group_tags_batch(uuid,integer)'::regprocedure)
     or has_function_privilege('anon', 'public.propagate_group_tags_batch(uuid,integer)', 'execute')
     or not has_function_privilege('authenticated', 'public.propagate_group_tags_batch(uuid,integer)', 'execute')
     or not has_function_privilege('service_role', 'public.propagate_group_tags_batch(uuid,integer)', 'execute') then
    raise exception '#8187: public.propagate_group_tags_batch security/grants changed';
  end if;
  if not (select prosecdef from pg_proc where oid = 'public.cleanup_mega_group_tags_batch(uuid,integer,integer)'::regprocedure)
     or has_function_privilege('anon', 'public.cleanup_mega_group_tags_batch(uuid,integer,integer)', 'execute')
     or not has_function_privilege('authenticated', 'public.cleanup_mega_group_tags_batch(uuid,integer,integer)', 'execute')
     or not has_function_privilege('service_role', 'public.cleanup_mega_group_tags_batch(uuid,integer,integer)', 'execute') then
    raise exception '#8187: public.cleanup_mega_group_tags_batch security/grants changed';
  end if;
end $post$;
