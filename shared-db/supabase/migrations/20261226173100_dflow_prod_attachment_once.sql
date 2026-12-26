-- One item, one file, one row: DesignFlow attachments (popcre/shared-db#8170).
-- derived-from: none
--
-- DesignFlow saves with "find, then create" and nothing in the database backs it, so two saves at
-- once can both insert. Production, December 25, 2026, counts only: 141 groups repeat the audit's
-- key (item, division, company, display name, resource), but 135 are different files, so that key
-- is wrong. The rule is: one item holds one file once under one display name, for one company code
-- and one comment. The company code stays in because 208 files are stored once with a code and once
-- without. Neither a missing company code nor a missing comment escapes the rule (NULLS NOT
-- DISTINCT). The resource id is not in the key.
--
-- Six older files are stored twice. The two saves are days or years apart and have no audit
-- history, so nothing shows they were accidents, and no row is removed. The last of them is id
-- 17012, so the rule covers every row after it: 4,930 rows today and every later save. The
-- services look for a stored file before they insert, which covers the older rows.
--
-- RFQVendor gets no rule: a factory may quote one item more than once
-- (docs/business-rules/rfq-pricing.md, "Duplicate factory rule").
--
-- Rollback: drop the index.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '2min';

-- The table is 6 MB, so the build is brief; the migration runner is transactional, so
-- CONCURRENTLY is not available.
create unique index "itemAttachment_one_file_once_uidx"
  on dflow_prod."itemAttachment"
     (item_num_id_fk, attachment_display_name, attachment_link, "companyCode_name", comment_id)
  nulls not distinct
  where item_attachment_id > 17012;

comment on index dflow_prod."itemAttachment_one_file_once_uidx" is
  'One item holds one file once under one display name, per company code and comment; missing values count as equal. Rows up to id 17012 predate the rule (#8170).';

commit;
