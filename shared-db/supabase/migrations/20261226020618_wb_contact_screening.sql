-- #7506: the Warner style-guide loader screens contact addresses out of what it
-- stores, so replaying an old capture cannot put a redacted value back.
-- Screening changes a row's fallback identity, so it ships with the redaction
-- in 20261226020822 and never alone.
-- derived-from: 20260830191719

set lock_timeout = '5s';

create or replace function plm.wb_screen_contact(p_text text)
returns text
language sql
immutable
set search_path = pg_catalog
as $$
  select regexp_replace(p_text, '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '[contact removed]', 'g')
$$;

revoke all on function plm.wb_screen_contact(text) from public, anon, authenticated;
grant execute on function plm.wb_screen_contact(text) to service_role;

-- JSON is screened as parsed values (keys and strings at any depth), never as
-- serialized text: there an address after a newline would eat half the escape.
create or replace function plm.wb_screen_contact_json(p_value jsonb)
returns jsonb
language plpgsql
immutable
set search_path = pg_catalog
as $$
begin
  case jsonb_typeof(p_value)
    when 'string' then
      return to_jsonb(plm.wb_screen_contact(p_value #>> '{}'));
    when 'array' then
      return coalesce((select jsonb_agg(plm.wb_screen_contact_json(e.value) order by e.ord)
                         from jsonb_array_elements(p_value) with ordinality as e(value, ord)), '[]'::jsonb);
    when 'object' then
      if (select count(distinct plm.wb_screen_contact(o.key)) <> count(*) from jsonb_each(p_value) as o) then
        raise exception 'contact screening refused: two keys would become one' using errcode = 'P0001';
      end if;
      return coalesce((select jsonb_object_agg(plm.wb_screen_contact(o.key), plm.wb_screen_contact_json(o.value))
                         from jsonb_each(p_value) as o), '{}'::jsonb);
    else
      return p_value;
  end case;
end
$$;

revoke all on function plm.wb_screen_contact_json(jsonb) from public, anon, authenticated;
grant execute on function plm.wb_screen_contact_json(jsonb) to service_role;

-- Is p_key the name the stored, screened style guide was imported under? The
-- stored source_hash is of the original row, so put the incoming name back into
-- the stored row (its label either held no address or the same one) and compare
-- hashes. No address is kept anywhere. Other fields may have changed since.
create or replace function plm.wb_contact_same_original(p_stored_raw jsonb, p_stored_hash text, p_key text)
returns boolean
language sql
immutable
set search_path = pg_catalog
as $$
  select coalesce(p_stored_hash in (
    encode(sha256(convert_to((p_stored_raw || jsonb_build_object('fallback_key', p_key))::text, 'UTF8')), 'hex'),
    encode(sha256(convert_to((p_stored_raw || jsonb_build_object('fallback_key', p_key, 'label',
      replace(p_stored_raw ->> 'label', '[contact removed]',
              substring(p_key from '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}'))))::text, 'UTF8')), 'hex')), false)
$$;

revoke all on function plm.wb_contact_same_original(jsonb, text, text) from public, anon, authenticated;
grant execute on function plm.wb_contact_same_original(jsonb, text, text) to service_role;

-- Patch the installed loader. source_hash stays the hash of the incoming row,
-- so a replay of the same capture reports nothing inserted or updated.
do $patch$
declare
  v_def text := pg_get_functiondef('plm.sync_wb_normalized_target(uuid,text,jsonb,text,numeric)'::regprocedure);
  v_from integer;
  v_len integer;
  v_seg text;
  v_new text;
  r record;
begin
  -- Duplicate preflight: two identities that screen to the same key are refused, never collapsed.
  v_new := $s$when p_target='wb_style_guide_normalized' then concat_ws('|',value->>'source_namespace',coalesce(nullif(value->>'source_id',''),'fallback:'||plm.wb_screen_contact(value->>'fallback_key')))
   when p_target in('wb_franchise',$s$;
  if position($s$when p_target in('wb_franchise',$s$ in v_def) = 0
     or position($s$'fallback:'||(value->>'style_guide_fallback_key')$s$ in v_def) = 0 then
    raise exception '#7506: installed loader body was not recognized (preflight)';
  end if;
  v_def := replace(v_def, $s$when p_target in('wb_franchise',$s$, v_new);
  v_def := replace(v_def, $s$'fallback:'||(value->>'style_guide_fallback_key')$s$,
                          $s$'fallback:'||plm.wb_screen_contact(value->>'style_guide_fallback_key')$s$);

  -- Each later edit is confined to one branch: from its anchor to the next "elsif" or the end of the block.
  for r in
    select * from (values
      ($a$join plm.wb_style_guide_normalized t on$a$,
       array[$s$j.value->>'fallback_key'$s$],
       array[$s$plm.wb_screen_contact(j.value->>'fallback_key')$s$]),
      ($a$join plm.wb_style_guide_normalized b on$a$,
       array[$s$j.value->>'style_guide_fallback_key'$s$],
       array[$s$plm.wb_screen_contact(j.value->>'style_guide_fallback_key')$s$]),
      ($a$insert into plm.wb_style_guide_normalized($a$,
       array[$s$x->>'fallback_key'$s$, $s$x->>'label'$s$, $s$,x,encode$s$, $s$raw=x,$s$],
       array[$s$plm.wb_screen_contact(x->>'fallback_key')$s$, $s$plm.wb_screen_contact(x->>'label')$s$,
             $s$,plm.wb_screen_contact_json(x),encode$s$, $s$raw=plm.wb_screen_contact_json(x),$s$]),
      ($a$select id into b from plm.wb_style_guide_normalized$a$,
       array[$s$x->>'style_guide_fallback_key'$s$, $s$,x,encode$s$],
       array[$s$plm.wb_screen_contact(x->>'style_guide_fallback_key')$s$, $s$,plm.wb_screen_contact_json(x),encode$s$]),
      ($a$update plm.wb_style_guide_normalized t set status='withdrawn'$a$,
       array[$s$j.value->>'fallback_key'$s$],
       array[$s$plm.wb_screen_contact(j.value->>'fallback_key')$s$])
    ) as e(anchor, old, new)
  loop
    v_from := position(r.anchor in v_def);
    if v_from = 0 then
      raise exception '#7506: installed loader body was not recognized (%)', r.anchor;
    end if;
    v_len := position('elsif' in substr(v_def, v_from));
    if v_len = 0 then
      v_len := position('end if;' || E'\n return query' in substr(v_def, v_from));
    end if;
    if v_len = 0 then
      raise exception '#7506: end of branch not found (%)', r.anchor;
    end if;
    v_seg := substr(v_def, v_from, v_len - 1);
    v_new := v_seg;
    for i in 1 .. cardinality(r.old) loop
      if position(r.old[i] in v_new) = 0 then
        raise exception '#7506: expected text missing in branch (%)', r.anchor;
      end if;
      v_new := replace(v_new, r.old[i], r.new[i]);
    end loop;
    v_def := replace(v_def, v_seg, v_new);
  end loop;

  -- Successive imports: a screened name already stored must be the same original,
  -- or two different addresses would become one identity (#7506).
  v_new := $s$if p_target='wb_style_guide_normalized' and exists(
     select 1 from jsonb_array_elements(p_snapshot->'rows') j
     join plm.wb_style_guide_normalized t on t.source_namespace=j.value->>'source_namespace' and t.source_id is null
      and t.fallback_key=plm.wb_screen_contact(j.value->>'fallback_key')
     where coalesce(j.value->>'source_id','')='' and position('[contact removed]' in t.fallback_key)>0
      and t.source_hash<>encode(sha256(convert_to(j.value::text,'UTF8')),'hex')
      and not plm.wb_contact_same_original(t.raw,t.source_hash,j.value->>'fallback_key'))
  or p_target='wb_asset_style_guide_normalized' and exists(
     select 1 from jsonb_array_elements(p_snapshot->'rows') j
     join plm.wb_style_guide_normalized t on t.source_namespace=j.value->>'style_guide_namespace' and t.source_id is null
      and t.fallback_key=plm.wb_screen_contact(j.value->>'style_guide_fallback_key')
     where coalesce(j.value->>'style_guide_source_id','')='' and position('[contact removed]' in t.fallback_key)>0
      and not plm.wb_contact_same_original(t.raw,t.source_hash,j.value->>'style_guide_fallback_key')
      and not exists(select 1 from plm.wb_asset_style_guide_normalized l join plm.wb_asset_normalized n on n.id=l.asset_id
                      where l.style_guide_id=t.id and n.source_namespace=j.value->>'asset_namespace'
                        and n.source_id=j.value->>'asset_source_id'
                        and l.source_hash=encode(sha256(convert_to(j.value::text,'UTF8')),'hex')))
 then raise exception 'Warner normalized import refused: a screened style guide name stands for a different original.' using errcode='P0001'; end if;
 n:=jsonb_array_length(p_snapshot->'rows');$s$;
  if position($s$n:=jsonb_array_length(p_snapshot->'rows');$s$ in v_def) = 0 then
    raise exception '#7506: installed loader body was not recognized (row count)';
  end if;
  v_def := replace(v_def, $s$n:=jsonb_array_length(p_snapshot->'rows');$s$, v_new);

  execute v_def;
end
$patch$;
