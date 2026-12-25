-- derived-from: none
-- Issue #8428: DesignFlow Customs Product Types. PRODUCTION HALF (schema dflow_prod).
-- The sandbox half is 20261226170300.
-- Work issue popcre/designflow-item-master#564, plan_customs-and-licensor-names.md step 3.
-- Approved by Albert Hazan, 2026-12-25 (question 142, answer A): GATEKEEPER rule 1.
--
-- Additive only, no data written:
--   dflow_prod.customs_product_type (+ _history): the reusable list of Customs names.
--   dflow_prod.product_type_customs_map (+ _history): which Core Product Type, or
--     which one item, uses which name. No row means "Not decided".
--   dflow_prod.mg_combination_description.product_type_id (+ the same column on its
--     history table, which the existing audit trigger fills by column name).
-- History reuses the existing dflow_prod.product_description_row_audit().
--
-- Rollback (forward fix):
--   drop table dflow_prod.product_type_customs_map, dflow_prod.product_type_customs_map_history;
--   drop table dflow_prod.customs_product_type, dflow_prod.customs_product_type_history;
--   alter table dflow_prod.mg_combination_description drop column product_type_id;
--   alter table dflow_prod.mg_combination_description_history drop column product_type_id;

set lock_timeout = '5s';
set statement_timeout = '2min';

do $$
begin
  if to_regnamespace('dflow_prod') is null then
    raise exception '#8428/20261226175500 self-check: schema dflow_prod is missing. The sandbox half is 20261226170300.'
      using errcode = 'feature_not_supported';
  end if;
end $$;

do $$
begin
  if to_regclass('dflow_prod.product_type') is null
     or to_regclass('dflow_prod.mg_combination_description') is null
     or to_regclass('dflow_prod.mg_combination_description_history') is null
     or to_regprocedure('dflow_prod.product_description_row_audit()') is null then
    raise exception '#8428/20261226175500 self-check: a prerequisite in dflow_prod is missing'
      using errcode = 'feature_not_supported';
  end if;
end $$;

-- The reusable list. Several Core Product Types can share one name.
create table if not exists dflow_prod.customs_product_type (
  id bigint generated always as identity primary key,
  name text not null
    constraint customs_product_type_name_length
    check (btrim(name) <> '' and length(name) <= 200),
  status text not null default 'awaiting_approval'
    constraint customs_product_type_status
    check (status in ('awaiting_approval', 'approved', 'retired')),
  created_during text not null
    constraint customs_product_type_created_during
    check (created_during in ('sourcing_list', 'hts_lookup')),
  created_by integer not null,
  created_at timestamptz not null default now(),
  approved_by integer,
  approved_at timestamptz,
  updated_by integer,
  updated_at timestamptz not null default now(),
  constraint customs_product_type_approval_pair
    check ((approved_by is null) = (approved_at is null)),
  constraint customs_product_type_approval_status
    check (status = 'retired' or (status = 'approved') = (approved_by is not null))
);

-- The same name with other capitals or spacing is the same name.
create unique index if not exists customs_product_type_name_uidx
  on dflow_prod.customs_product_type (lower(regexp_replace(btrim(name), '\s+', ' ', 'g')));

comment on table dflow_prod.customs_product_type is
  'Customs Product Types: the reusable list of names used for customs. Sourcing approves each one; a name made during an HTS lookup waits for that approval. designflow-item-master#564.';

create table if not exists dflow_prod.product_type_customs_map (
  id bigint generated always as identity primary key,
  product_type_id bigint
    constraint product_type_customs_map_product_type_id_fkey
    references dflow_prod.product_type (id) on delete cascade,
  item_ref text
    constraint product_type_customs_map_item_ref
    check (item_ref ~ '^(item|rfqItem):[1-9][0-9]*$'),
  need text not null
    constraint product_type_customs_map_need
    check (need in ('needed', 'not_needed')),
  customs_product_type_id bigint
    constraint product_type_customs_map_customs_product_type_id_fkey
    references dflow_prod.customs_product_type (id),
  basis jsonb not null default '[]'::jsonb
    constraint product_type_customs_map_basis_list
    check (jsonb_typeof(basis) = 'array'),
  decided_by integer,
  decided_at timestamptz,
  approved_by integer,
  approved_at timestamptz,
  updated_by integer not null,
  updated_at timestamptz not null default now(),
  constraint product_type_customs_map_scope
    check (num_nonnulls(product_type_id, item_ref) = 1),
  constraint product_type_customs_map_decision_pair
    check ((decided_by is null) = (decided_at is null)),
  constraint product_type_customs_map_not_needed
    check (need = 'needed' or (customs_product_type_id is null and decided_by is not null)),
  constraint product_type_customs_map_approval_pair
    check ((approved_by is null) = (approved_at is null)),
  constraint product_type_customs_map_approval_complete
    check (approved_by is null
      or (customs_product_type_id is not null and basis <> '[]'::jsonb))
);

create unique index if not exists product_type_customs_map_product_type_uidx
  on dflow_prod.product_type_customs_map (product_type_id);
create unique index if not exists product_type_customs_map_item_ref_uidx
  on dflow_prod.product_type_customs_map (item_ref);
create index if not exists product_type_customs_map_customs_product_type_idx
  on dflow_prod.product_type_customs_map (customs_product_type_id);

comment on table dflow_prod.product_type_customs_map is
  'Which Customs Product Type a Core Product Type (product_type_id) or one item (item_ref) uses. An item row beats its type row. No row means not decided. Usable only when both this row and the name are approved. designflow-item-master#564.';
comment on column dflow_prod.product_type_customs_map.basis is
  'Each fact the name states, its source (tech_pack, factory or real_sample) and where it can be seen.';

-- One product type for each wording, so a name can be found from an item.
alter table dflow_prod.mg_combination_description
  add column if not exists product_type_id bigint
  constraint mg_combination_description_product_type_id_fkey
  references dflow_prod.product_type (id) on delete set null;
alter table dflow_prod.mg_combination_description_history
  add column if not exists product_type_id bigint;
create index if not exists mg_combination_description_product_type_idx
  on dflow_prod.mg_combination_description (product_type_id);

comment on column dflow_prod.mg_combination_description.product_type_id is
  'The Core Product Type this wording means; empty until confirmed. designflow-item-master#564.';

-- History: every update or delete keeps the old row.
create table if not exists dflow_prod.customs_product_type_history (
  history_id bigint generated always as identity primary key,
  history_at timestamptz not null default now(),
  like dflow_prod.customs_product_type
);
create table if not exists dflow_prod.product_type_customs_map_history (
  history_id bigint generated always as identity primary key,
  history_at timestamptz not null default now(),
  like dflow_prod.product_type_customs_map
);

create or replace trigger product_description_audit
  after update or delete on dflow_prod.customs_product_type
  for each row execute function dflow_prod.product_description_row_audit();
create or replace trigger product_description_audit
  after update or delete on dflow_prod.product_type_customs_map
  for each row execute function dflow_prod.product_description_row_audit();

-- The item service writes; the backend's HTS lookup only reads. A name on the
-- list is retired, never deleted. History can be added to, never changed.
grant select, insert, update on dflow_prod.customs_product_type
  to designflow_prod_item_master_grants;
grant select, insert, update, delete on dflow_prod.product_type_customs_map
  to designflow_prod_item_master_grants;
grant select, insert on dflow_prod.customs_product_type_history,
  dflow_prod.product_type_customs_map_history
  to designflow_prod_item_master_grants;
grant usage on sequence dflow_prod.customs_product_type_id_seq,
  dflow_prod.product_type_customs_map_id_seq,
  dflow_prod.customs_product_type_history_history_id_seq,
  dflow_prod.product_type_customs_map_history_history_id_seq
  to designflow_prod_item_master_grants;
grant select on dflow_prod.customs_product_type, dflow_prod.product_type_customs_map
  to designflow_prod_backend_grants;
-- To know which product type an item has, the lookup reads these two as well.
grant select on dflow_prod.product_type, dflow_prod.item_description_parts
  to designflow_prod_backend_grants;
