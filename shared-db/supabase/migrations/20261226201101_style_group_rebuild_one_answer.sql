-- derived-from: 20261226164410
-- popcre/shared-db#8411. The nightly rebuild wrote each group once per batch that held one
-- of its files, with that batch's file details, so groups whose files disagree were
-- rewritten about 4.5 times a night and marked themselves changed for the next night.
--   1. A group's details now come from all of its live files. Where files disagree,
--      ColdLion decides Licensor with Property, and division. A division it confirms is
--      never replaced. Every other detail, and a division it does not decide, stays what
--      the group shows now while a file still has it, else comes from the first file;
--      Licensor and Property come from the last file. ColdLion does not decide a Property
--      while the latest submissions name another (held for licensing, ruling 6.50), nor merchandise
--      groups, because its codes were rebuilt and older items keep their old meaning, nor
--      size, where its code is a placeholder. A merchandise group name never gives way to
--      a bare code. Files named for another style are excluded as before.
--   2. The no-change guard ignores names and codes that the shared-name trigger owns.
--   3. The two-argument version calls the three-argument one, so both follow one rule.
-- Signatures, returned columns, settings and grants are unchanged.
-- Rollback: a forward migration restoring the two bodies of 20261226164410.

CREATE OR REPLACE FUNCTION public.rebuild_style_groups_batch(
  p_last_asset_id uuid,
  p_batch_size int,
  p_changed_since timestamptz
)
RETURNS TABLE(
  next_cursor uuid,
  groups_created int,
  assets_assigned int,
  assets_ungrouped int,
  done boolean,
  rows_examined int
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
SET statement_timeout = '120s'
SET lock_timeout = '0'
AS $$
DECLARE
  v_last_id uuid;
  v_groups_created int := 0;
  v_assets_assigned int := 0;
  v_ungrouped int := 0;
  v_done boolean;
  v_examined int := 0;
BEGIN
  IF p_batch_size IS NULL OR p_batch_size <= 0 THEN
    RAISE EXCEPTION 'a positive bounded batch size is required' USING ERRCODE = '22023';
  END IF;
  WITH changed_groups AS MATERIALIZED (
    SELECT id FROM public.style_groups
    WHERE p_changed_since IS NOT NULL AND style_group_changed_at > p_changed_since
  ), candidate_ids AS (
    -- The full arm uses the existing UUID primary key with an active filter.
    -- The changed-clock index filters changed rows; UUID ordering may sort that
    -- changed set. Changed-group cardinality is not capped by the output limit:
    -- mass edits can require many lateral probes and hit statement_timeout.
    -- The weekly full arm remains the convergence path after such a failed run.
    -- Each indexed arm contributes at most a batch; the global union deduplicates
    -- overlap before selecting the first batch in UUID order. No arm skips a
    -- candidate below the global cursor, even when membership overlaps clocks.
    SELECT id FROM (
      (SELECT a.id FROM public.assets a
       WHERE p_changed_since IS NULL AND a.is_deleted = false
         AND (p_last_asset_id IS NULL OR a.id > p_last_asset_id)
       ORDER BY a.id LIMIT p_batch_size)
      UNION
      (SELECT a.id FROM public.assets a
       WHERE p_changed_since IS NOT NULL AND a.is_deleted = false
         AND a.style_group_id IS NULL
         AND (p_last_asset_id IS NULL OR a.id > p_last_asset_id)
       ORDER BY a.id LIMIT p_batch_size)
      UNION
      (SELECT a.id FROM public.assets a
       WHERE p_changed_since IS NOT NULL AND a.is_deleted = false
         AND a.style_group_changed_at > p_changed_since
         AND (p_last_asset_id IS NULL OR a.id > p_last_asset_id)
       ORDER BY a.id LIMIT p_batch_size)
      UNION
      (SELECT member.id FROM changed_groups sg
       CROSS JOIN LATERAL (
         SELECT a.id FROM public.assets a
         WHERE a.style_group_id = sg.id AND a.is_deleted = false
           AND (p_last_asset_id IS NULL OR a.id > p_last_asset_id)
         ORDER BY a.id LIMIT p_batch_size
       ) member
       ORDER BY member.id LIMIT p_batch_size)
    ) candidates ORDER BY id LIMIT p_batch_size
  ),
  asset_batch AS (
    SELECT a.id, a.relative_path, a.filename, a.file_type, nullif(a.sku, '') AS file_sku,
           a.is_licensed, a.licensor_id, a.licensor_code, a.licensor_name,
           a.property_id, a.property_code, a.property_name,
           a.product_category, a.division_code, a.division_name,
           a.mg01_code, a.mg01_name, a.mg02_code, a.mg02_name,
           a.mg03_code, a.mg03_name, a.size_code, a.size_name
    FROM candidate_ids selected
    CROSS JOIN LATERAL (SELECT a.* FROM public.assets a WHERE a.id = selected.id LIMIT 1) a
  ),
  asset_skus AS (
    SELECT ab.*, k.sku,
      coalesce(NOT starts_with(upper(ab.file_sku), upper(k.sku))
           AND NOT starts_with(upper(k.sku), upper(ab.file_sku)), false) AS is_stray
    FROM asset_batch ab
    CROSS JOIN LATERAL (SELECT public.style_group_key_for_sku(ab.relative_path) AS sku) k
  ),
  batch_stats AS (
    SELECT count(*)::int AS total_fetched,
           (SELECT s.id FROM asset_skus s ORDER BY s.id DESC LIMIT 1) AS last_id
    FROM asset_skus
  ),
  grouped_assets AS (
    SELECT * FROM asset_skus WHERE sku IS NOT NULL
  ),
  -- Issue #2408 change 2: the complementary half of the batch. These are the assets
  -- whose path no longer yields a SKU; if one still carries a style group, that group
  -- is stale and is resolving the wrong licensor for it in the DAM libraries.
  ungroupable_assets AS (
    SELECT id FROM asset_skus WHERE sku IS NULL
  ),
  -- #8411: a group is judged from all of its live files, never from the batch alone.
  -- The batch's own files are added because they may not hold the group yet.
  group_file_ids AS (
    SELECT ga.sku, ga.id FROM grouped_assets ga
    UNION
    SELECT sg.sku, a.id
    FROM (SELECT DISTINCT sku FROM grouped_assets) t
    JOIN public.style_groups sg ON sg.sku = t.sku
    JOIN public.assets a ON a.style_group_id = sg.id AND a.is_deleted = false
    WHERE public.style_group_key_for_sku(a.relative_path) = sg.sku
  ),
  group_files AS (
    SELECT gf.sku, gf.id, a.relative_path,
           a.is_licensed, a.licensor_id, a.licensor_code, a.licensor_name,
           a.property_id, a.property_code, a.property_name,
           a.product_category, a.division_code, a.division_name,
           a.mg01_code, a.mg01_name, a.mg02_code, a.mg02_name,
           a.mg03_code, a.mg03_name, a.size_code, a.size_name,
      coalesce(NOT starts_with(upper(nullif(a.sku, '')), upper(gf.sku))
           AND NOT starts_with(upper(gf.sku), upper(nullif(a.sku, ''))), false) AS is_stray
    FROM group_file_ids gf
    JOIN public.assets a ON a.id = gf.id
  ),
  -- A stray file counts only for a new group that has no file of its own.
  deciding_files AS (
    SELECT gf.* FROM group_files gf
    WHERE NOT gf.is_stray
       OR (NOT EXISTS (SELECT 1 FROM public.style_groups sg WHERE sg.sku = gf.sku)
           AND NOT EXISTS (SELECT 1 FROM group_files own WHERE own.sku = gf.sku AND NOT own.is_stray))
  ),
  -- Division, merchandise group and size codes are judged one by one: a file can be
  -- right about one and wrong about another. A code always brings its own name.
  file_details AS (
    SELECT df.sku, df.id, d.kind, d.code, d.name
    FROM deciding_files df
    CROSS JOIN LATERAL (VALUES
      ('division', df.division_code, df.division_name),
      ('mg01', df.mg01_code, df.mg01_name),
      ('mg02', df.mg02_code, df.mg02_name),
      ('mg03', df.mg03_code, df.mg03_name),
      ('size', df.size_code, df.size_name)
    ) d(kind, code, name)
    WHERE d.code IS NOT NULL
  ),
  group_details AS (
    SELECT sg.sku, d.kind, d.code, d.name
    FROM public.style_groups sg
    CROSS JOIN LATERAL (VALUES
      ('division', sg.division_code, sg.division_name),
      ('mg01', sg.mg01_code, sg.mg01_name),
      ('mg02', sg.mg02_code, sg.mg02_name),
      ('mg03', sg.mg03_code, sg.mg03_name),
      ('size', sg.size_code, sg.size_name)
    ) d(kind, code, name)
    WHERE sg.sku IN (SELECT df.sku FROM deciding_files df) AND d.code IS NOT NULL
  ),
  -- ColdLion decides item facts, so it is asked only where the files disagree
  -- with each other or with the group. Its merchandise group codes are left out: they
  -- were rebuilt in May 2025 and mean something else on older items. So is its size
  -- code, the placeholder NS (docs/coldlion-issue3-verification-20260828.md).
  -- PopDAM's leave-alone list (setting FILES_FOLLOW_COLDLION, item number to
  -- {division, licensing}) names the parts of an item that ColdLion does not decide.
  coldlion_items AS MATERIALIZED (
    SELECT i.style_number, i.licensor_code, i.property_code, i.mg05_code,
           i.division_code,
           coalesce((SELECT a.value -> 'leave_alone' -> i.style_number FROM public.admin_config a
                     WHERE a.key = 'FILES_FOLLOW_COLDLION'), '{}'::jsonb) AS held
    FROM api.plm_item_list i
    WHERE i.style_number = ANY (ARRAY(
        SELECT df.sku FROM deciding_files df GROUP BY df.sku
        HAVING count(DISTINCT df.licensor_id) > 1 OR count(DISTINCT df.property_id) > 1
        UNION
        SELECT v.sku FROM (
          SELECT fd.sku, fd.code FROM file_details fd WHERE fd.kind = 'division'
          UNION
          SELECT gd.sku, gd.code FROM group_details gd WHERE gd.kind = 'division'
        ) v GROUP BY v.sku HAVING count(*) > 1))
  ),
  -- Items whose own Licensor and Property codes contradict each other are left out:
  -- either code can be the wrong one (u2giants/popdam3#2175). So are items whose latest
  -- submissions all name one other Property that ColdLion has a code for: licensing decides
  -- those first; the submission does not prove ColdLion wrong (owner ruling 6.50).
  coldlion_answers AS (
    SELECT DISTINCT i.style_number AS sku, l.id AS licensor_id, p.id AS property_id
    FROM coldlion_items i
    JOIN core.licensor l ON l.code = i.licensor_code
    JOIN core.property p ON p.licensor_id = l.id AND p.code = i.property_code
    WHERE (i.mg05_code IS NULL OR i.mg05_code = i.licensor_code)
      AND NOT i.held ? 'licensing'
      AND NOT EXISTS (
        SELECT 1
        FROM (
          SELECT min(latest.properties[1]) AS property_name
          FROM (
            SELECT s.properties, rank() OVER (ORDER BY s.submission_year DESC) AS age
            FROM plm.licensor_submission_pdf s
            JOIN plm.licensor_submission_pdf_capture c ON c.id = s.capture_id AND c.status = 'complete'
            WHERE s.style_code = i.style_number AND s.submission_year IS NOT NULL AND cardinality(s.properties) > 0
          ) latest
          WHERE latest.age = 1
          HAVING count(DISTINCT lower(latest.properties[1])) = 1 AND max(cardinality(latest.properties)) = 1
        ) submitted
        JOIN core.property sp ON sp.licensor_id = l.id AND lower(sp.name) = lower(submitted.property_name)
        WHERE sp.code IS NOT NULL AND sp.status <> 'inactive' AND lower(sp.name) <> lower(p.name))
  ),
  coldlion_details AS (
    SELECT i.style_number AS sku, 'division'::text AS kind, array_agg(DISTINCT i.division_code) AS codes
    FROM coldlion_items i
    WHERE i.division_code IS NOT NULL AND NOT i.held ? 'division'
    GROUP BY i.style_number
  ),
  -- 1. The division ColdLion has, when it has exactly one. 2. The code the group shows
  -- now. 3. The first file with a code; batches walk upwards by id, so a new group
  -- gets the same answer however its files are split. A group's own code counts only
  -- while a file has it or ColdLion confirms it.
  detail_codes AS (
    SELECT DISTINCT ON (c.sku, c.kind) c.sku, c.kind, c.code
    FROM (
      SELECT fd.sku, fd.kind, fd.code, fd.id FROM file_details fd
      UNION ALL
      SELECT gd.sku, gd.kind, gd.code, NULL::uuid
      FROM group_details gd
      JOIN coldlion_details cd ON cd.sku = gd.sku AND cd.kind = gd.kind AND gd.code = ANY (cd.codes)
    ) c
    LEFT JOIN coldlion_details cd ON cd.sku = c.sku AND cd.kind = c.kind
    LEFT JOIN group_details gd ON gd.sku = c.sku AND gd.kind = c.kind
    ORDER BY c.sku, c.kind,
      COALESCE(cardinality(cd.codes) = 1 AND c.code = cd.codes[1], false) DESC,
      COALESCE(c.code = gd.code, false) DESC,
      c.id
  ),
  -- The name comes from a file with the chosen code: the one the group shows now, else
  -- the first. For a merchandise group a name that is only a code ("F", or "DD" for DD)
  -- comes last, and never replaces the name the group shows for the same code.
  detail_pairs AS (
    SELECT DISTINCT ON (dc.sku, dc.kind) dc.sku, dc.kind, dc.code,
      CASE WHEN gd.code = dc.code AND gd.name IS NOT NULL AND (fd.name IS NULL OR b.is_bare)
           THEN gd.name ELSE fd.name END AS name
    FROM detail_codes dc
    LEFT JOIN file_details fd
      ON fd.sku = dc.sku AND fd.kind = dc.kind AND fd.code = dc.code AND fd.name IS NOT NULL
    LEFT JOIN group_details gd ON gd.sku = dc.sku AND gd.kind = dc.kind
    CROSS JOIN LATERAL (SELECT COALESCE(starts_with(dc.kind, 'mg')
      AND (length(btrim(fd.name)) <= 1 OR (length(fd.name) = 2 AND fd.name = dc.code)), false) AS is_bare) b
    ORDER BY dc.sku, dc.kind, COALESCE(gd.code = dc.code AND fd.name = gd.name, false) DESC, b.is_bare, fd.id
  ),
  sku_details AS (
    SELECT sku,
      max(code) FILTER (WHERE kind = 'division') AS division_code, max(name) FILTER (WHERE kind = 'division') AS division_name,
      max(code) FILTER (WHERE kind = 'mg01') AS mg01_code, max(name) FILTER (WHERE kind = 'mg01') AS mg01_name,
      max(code) FILTER (WHERE kind = 'mg02') AS mg02_code, max(name) FILTER (WHERE kind = 'mg02') AS mg02_name,
      max(code) FILTER (WHERE kind = 'mg03') AS mg03_code, max(name) FILTER (WHERE kind = 'mg03') AS mg03_name,
      max(code) FILTER (WHERE kind = 'size') AS size_code, max(name) FILTER (WHERE kind = 'size') AS size_name
    FROM detail_pairs
    GROUP BY sku
  ),
  ranked_files AS (
    SELECT df.*, sg.folder_path AS group_folder_path, sg.product_category AS group_product_category,
      ca.sku IS NOT NULL AS agrees_with_coldlion,
      array_to_string((string_to_array(df.relative_path, '/'))[
        1:array_position(string_to_array(df.relative_path, '/'), df.sku)], '/') AS file_folder_path
    FROM deciding_files df
    LEFT JOIN public.style_groups sg ON sg.sku = df.sku
    LEFT JOIN coldlion_answers ca
      ON ca.sku = df.sku AND ca.licensor_id = df.licensor_id AND ca.property_id = df.property_id
  ),
  -- Licensor and Property: the file that agrees with ColdLion, else the last file.
  -- Folder and product category: what the group shows now while a file still has it,
  -- else the first file. No answer depends on how the batches fall.
  sku_representatives AS (
    SELECT sku,
      (array_agg(file_folder_path ORDER BY COALESCE(file_folder_path = group_folder_path, false) DESC, id)
        FILTER (WHERE file_folder_path IS NOT NULL))[1] AS folder_path,
      (array_agg(is_licensed ORDER BY agrees_with_coldlion DESC, id DESC) FILTER (WHERE is_licensed IS NOT NULL))[1] AS is_licensed,
      (array_agg(licensor_id ORDER BY agrees_with_coldlion DESC, id DESC) FILTER (WHERE licensor_id IS NOT NULL))[1] AS licensor_id,
      (array_agg(licensor_code ORDER BY agrees_with_coldlion DESC, id DESC) FILTER (WHERE licensor_code IS NOT NULL))[1] AS licensor_code,
      (array_agg(licensor_name ORDER BY agrees_with_coldlion DESC, id DESC) FILTER (WHERE licensor_name IS NOT NULL))[1] AS licensor_name,
      (array_agg(property_id ORDER BY agrees_with_coldlion DESC, id DESC) FILTER (WHERE property_id IS NOT NULL))[1] AS property_id,
      (array_agg(property_code ORDER BY agrees_with_coldlion DESC, id DESC) FILTER (WHERE property_code IS NOT NULL))[1] AS property_code,
      (array_agg(property_name ORDER BY agrees_with_coldlion DESC, id DESC) FILTER (WHERE property_name IS NOT NULL))[1] AS property_name,
      (array_agg(product_category ORDER BY COALESCE(product_category = group_product_category, false) DESC, id)
        FILTER (WHERE product_category IS NOT NULL))[1] AS product_category
    FROM ranked_files
    GROUP BY sku
  ),
  sku_with_folder AS (
    SELECT sr.*,
      sd.division_code, sd.division_name,
      sd.mg01_code, sd.mg01_name,
      sd.mg02_code, sd.mg02_name,
      sd.mg03_code, sd.mg03_name,
      sd.size_code, sd.size_name
    FROM sku_representatives sr
    LEFT JOIN sku_details sd ON sd.sku = sr.sku
  ),
  upserted_groups AS (
    INSERT INTO public.style_groups (
      sku, folder_path, is_licensed, licensor_id, licensor_code, licensor_name,
      property_id, property_code, property_name, product_category,
      division_code, division_name, mg01_code, mg01_name,
      mg02_code, mg02_name, mg03_code, mg03_name, size_code, size_name
    )
    SELECT
      sku, COALESCE(folder_path, sku), COALESCE(is_licensed, false), licensor_id, licensor_code, licensor_name,
      property_id, property_code, property_name, product_category,
      division_code, division_name, mg01_code, mg01_name,
      mg02_code, mg02_name, mg03_code, mg03_name, size_code, size_name
    FROM sku_with_folder
    ON CONFLICT (sku) DO UPDATE SET
      folder_path = COALESCE(EXCLUDED.folder_path, style_groups.folder_path),
      is_licensed = COALESCE(EXCLUDED.is_licensed, style_groups.is_licensed),
      licensor_id = COALESCE(EXCLUDED.licensor_id, style_groups.licensor_id),
      licensor_code = COALESCE(EXCLUDED.licensor_code, style_groups.licensor_code),
      licensor_name = COALESCE(EXCLUDED.licensor_name, style_groups.licensor_name),
      property_id = COALESCE(EXCLUDED.property_id, style_groups.property_id),
      property_code = COALESCE(EXCLUDED.property_code, style_groups.property_code),
      property_name = COALESCE(EXCLUDED.property_name, style_groups.property_name),
      product_category = COALESCE(EXCLUDED.product_category, style_groups.product_category),
      division_code = COALESCE(EXCLUDED.division_code, style_groups.division_code),
      division_name = CASE WHEN EXCLUDED.division_code IS NULL THEN style_groups.division_name ELSE EXCLUDED.division_name END,
      mg01_code = COALESCE(EXCLUDED.mg01_code, style_groups.mg01_code),
      mg01_name = CASE WHEN EXCLUDED.mg01_code IS NULL THEN style_groups.mg01_name ELSE EXCLUDED.mg01_name END,
      mg02_code = COALESCE(EXCLUDED.mg02_code, style_groups.mg02_code),
      mg02_name = CASE WHEN EXCLUDED.mg02_code IS NULL THEN style_groups.mg02_name ELSE EXCLUDED.mg02_name END,
      mg03_code = COALESCE(EXCLUDED.mg03_code, style_groups.mg03_code),
      mg03_name = CASE WHEN EXCLUDED.mg03_code IS NULL THEN style_groups.mg03_name ELSE EXCLUDED.mg03_name END,
      size_code = COALESCE(EXCLUDED.size_code, style_groups.size_code),
      size_name = CASE WHEN EXCLUDED.size_code IS NULL THEN style_groups.size_name ELSE EXCLUDED.size_name END,
      updated_at = now()
    -- Issue #2408 change 3: write the group only when the SET list would actually
    -- change one of its values. Derived mechanically from the SET list above, one
    -- clause per assigned column, in the same order. `updated_at` is intentionally
    -- absent - see the header.
    -- #8411: names and codes count only while no shared record is linked. With one,
    -- style_groups_derive_shared_names replaces them on save, so a file that spells
    -- the name differently would make the group look changed every time.
    WHERE (
         style_groups.folder_path      IS DISTINCT FROM COALESCE(EXCLUDED.folder_path, style_groups.folder_path)
      OR style_groups.is_licensed      IS DISTINCT FROM COALESCE(EXCLUDED.is_licensed, style_groups.is_licensed)
      OR style_groups.licensor_id      IS DISTINCT FROM COALESCE(EXCLUDED.licensor_id, style_groups.licensor_id)
      OR (COALESCE(EXCLUDED.licensor_id, style_groups.licensor_id) IS NULL AND (
               style_groups.licensor_code IS DISTINCT FROM COALESCE(EXCLUDED.licensor_code, style_groups.licensor_code)
            OR style_groups.licensor_name IS DISTINCT FROM COALESCE(EXCLUDED.licensor_name, style_groups.licensor_name)))
      OR style_groups.property_id      IS DISTINCT FROM COALESCE(EXCLUDED.property_id, style_groups.property_id)
      OR (COALESCE(EXCLUDED.property_id, style_groups.property_id) IS NULL AND (
               style_groups.property_code IS DISTINCT FROM COALESCE(EXCLUDED.property_code, style_groups.property_code)
            OR style_groups.property_name IS DISTINCT FROM COALESCE(EXCLUDED.property_name, style_groups.property_name)))
      OR style_groups.product_category IS DISTINCT FROM COALESCE(EXCLUDED.product_category, style_groups.product_category)
      OR style_groups.division_code    IS DISTINCT FROM COALESCE(EXCLUDED.division_code, style_groups.division_code)
      OR style_groups.division_name    IS DISTINCT FROM CASE WHEN EXCLUDED.division_code IS NULL THEN style_groups.division_name ELSE EXCLUDED.division_name END
      OR style_groups.mg01_code        IS DISTINCT FROM COALESCE(EXCLUDED.mg01_code, style_groups.mg01_code)
      OR style_groups.mg01_name        IS DISTINCT FROM CASE WHEN EXCLUDED.mg01_code IS NULL THEN style_groups.mg01_name ELSE EXCLUDED.mg01_name END
      OR style_groups.mg02_code        IS DISTINCT FROM COALESCE(EXCLUDED.mg02_code, style_groups.mg02_code)
      OR style_groups.mg02_name        IS DISTINCT FROM CASE WHEN EXCLUDED.mg02_code IS NULL THEN style_groups.mg02_name ELSE EXCLUDED.mg02_name END
      OR style_groups.mg03_code        IS DISTINCT FROM COALESCE(EXCLUDED.mg03_code, style_groups.mg03_code)
      OR style_groups.mg03_name        IS DISTINCT FROM CASE WHEN EXCLUDED.mg03_code IS NULL THEN style_groups.mg03_name ELSE EXCLUDED.mg03_name END
      OR style_groups.size_code        IS DISTINCT FROM COALESCE(EXCLUDED.size_code, style_groups.size_code)
      OR style_groups.size_name        IS DISTINCT FROM CASE WHEN EXCLUDED.size_code IS NULL THEN style_groups.size_name ELSE EXCLUDED.size_name END
    )
    RETURNING id, sku
  ),
  -- Issue #2408: the assignment target set. `upserted_groups` alone is NO LONGER a
  -- complete list of this batch's groups, because the WHERE guard above suppresses the
  -- RETURNING row for every group that did not need writing. Reading style_groups alone
  -- is not complete either: this statement's own INSERTs are invisible to a sibling
  -- CTE's snapshot. The UNION of the two is complete and duplicate-free - see header.
  batch_groups AS (
    SELECT ug.id, ug.sku FROM upserted_groups ug
    UNION
    SELECT sg.id, sg.sku
    FROM public.style_groups sg
    JOIN grouped_assets ga ON ga.sku = sg.sku
  ),
  assigned AS (
    UPDATE public.assets a
    SET style_group_id = bg.id
    FROM grouped_assets ga
    JOIN batch_groups bg ON bg.sku = ga.sku
    WHERE a.id = ga.id
      -- Issue #2408 change 1: never re-stamp an asset that already holds this group.
      -- IS DISTINCT FROM, not `<>`: style_group_id is nullable and `<>` would return
      -- NULL for the NULL-to-value transition, silently skipping every new assignment.
      AND a.style_group_id IS DISTINCT FROM bg.id
    RETURNING 1
  ),
  -- Issue #2408 change 2: the ungroup arm. Disjoint from `assigned` by construction
  -- (sku IS NULL vs sku IS NOT NULL over the same asset_skus rows). The
  -- `style_group_id IS NOT NULL` guard keeps the ~37,593 legitimately ungrouped assets
  -- from being rewritten every night.
  ungrouped_assets AS (
    UPDATE public.assets a
    SET style_group_id = NULL
    FROM ungroupable_assets ua
    WHERE a.id = ua.id
      AND a.style_group_id IS NOT NULL
    RETURNING 1
  )
  SELECT
    (SELECT bs.last_id FROM batch_stats bs),
    (SELECT count(*)::int FROM upserted_groups),
    (SELECT count(*)::int FROM assigned),
    (SELECT count(*)::int FROM ungrouped_assets),
    (SELECT bs.total_fetched FROM batch_stats bs) < p_batch_size,
    (SELECT bs.total_fetched FROM batch_stats bs)
  INTO v_last_id, v_groups_created, v_assets_assigned, v_ungrouped, v_done, v_examined;

  -- rows_examined is selected candidate cardinality, summed across batches by
  -- the worker. It is not physical index/heap I/O; measure that with EXPLAIN.
  RETURN QUERY SELECT v_last_id, v_groups_created, v_assets_assigned, v_ungrouped, COALESCE(v_done, true), v_examined;
END;
$$;

CREATE OR REPLACE FUNCTION public.rebuild_style_groups_batch(
  p_last_asset_id uuid DEFAULT NULL,
  p_batch_size int DEFAULT 500
)
RETURNS TABLE(
  next_cursor uuid,
  groups_created int,
  assets_assigned int,
  assets_ungrouped int,
  done boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
SET statement_timeout = '120s'
SET lock_timeout = '0'
AS $$
BEGIN
  -- A full walk: no lower bound for changes.
  RETURN QUERY
  SELECT r.next_cursor, r.groups_created, r.assets_assigned, r.assets_ungrouped, r.done
  FROM public.rebuild_style_groups_batch(p_last_asset_id, p_batch_size, NULL::timestamptz) r;
END;
$$;
