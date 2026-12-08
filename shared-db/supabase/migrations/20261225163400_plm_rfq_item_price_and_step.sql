-- shared-db#4709 (parent #4248): canonical RFQ price grid rows and RFQ steps.
-- Claim: #7533. Crosswalk: docs/verification/cloudsql-piecemeal-cutover-20261002/
-- designflow-legacy-column-crosswalk.md ("RFQItem -> plm.rfq_item plus plm.rfq_item_price
-- (new)"; "RFQStep (new plm.rfq_step)").
--
-- plm.rfq_step: one row per legacy dflow_prod."RFQStep" row (8 live rows read 2026-12-07).
-- plm.rfq_item_price: the legacy RFQItem pricing columns become rows, one per
--   (RFQ item, scenario gen|lic, basis fob|whse|poe|mddp|ldp). Each row carries the nine
--   price measures; `ldp` exists only as gen_ldp_margin in the source. Legacy text values
--   are parsed to numeric; anything that does not parse (blank, NaN) is stored as null and
--   the original text of every measure is kept in source_values, so nothing is lost.
--   A row is written only when at least one of its measures is non-null in the source.
--
-- The price rows are a SNAPSHOT keyed to the legacy RFQ item id (source_rfq_item_id).
-- plm.rfq_item is still empty in production, so rfq_item_id stays null; linking it,
-- keeping the copy current, and runtime-role grants come with the DesignFlow RFQ
-- repoint (Phase 3, #4251). Until then no application reads these tables.
--
-- Access: server services only, like every plm table since 20260710135975:
-- service_role only; anon/authenticated get nothing; RLS enabled with no policies.
--
-- Load is fail-closed: skipped when dflow_prod."RFQItem"/"RFQStep" is absent (CI shadow);
-- otherwise aborts unless every source step and every parseable source price value is
-- accounted for. Purely additive. Rollback: drop table plm.rfq_item_price, plm.rfq_step.

create table if not exists plm.rfq_step (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  status text null,
  access_level text null,
  notified_user_level text null,
  source_system text not null default 'designflow',
  source_id text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rfq_step_source_key unique (source_system, source_id)
);

comment on table plm.rfq_step is
  'RFQ workflow steps (legacy DesignFlow RFQStep). access_level is the role that works the step; notified_user_level is the role notified when an RFQ reaches it (shared-db#4709).';

create table if not exists plm.rfq_item_price (
  id uuid primary key default gen_random_uuid(),
  rfq_item_id uuid null references plm.rfq_item (id) on delete cascade,
  scenario text not null check (scenario in ('gen', 'lic')),
  basis text not null check (basis in ('fob', 'whse', 'poe', 'mddp', 'ldp')),
  price_sale numeric null,
  sell_price numeric null,
  royalty numeric null,
  net_sell numeric null,
  margin numeric null,
  entered_sell_price numeric null,
  entered_margin numeric null,
  buyer_target numeric null,
  buyer_margin numeric null,
  source_values jsonb not null default '{}'::jsonb,
  source_system text not null default 'designflow',
  source_rfq_item_id text not null,
  source_snapshot_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rfq_item_price_source_key unique (source_system, source_rfq_item_id, scenario, basis)
);

comment on table plm.rfq_item_price is
  'RFQ price grid as rows: one per RFQ item, scenario (gen = generic, lic = licensed) and price basis (fob, whse, poe, mddp, ldp). source_values keeps the original legacy text of each measure (shared-db#4709).';
comment on column plm.rfq_item_price.source_rfq_item_id is
  'Legacy DesignFlow RFQItem id. rfq_item_id is linked when plm.rfq_item is loaded (#4251).';
comment on column plm.rfq_item_price.source_snapshot_at is
  'When this row was copied from DesignFlow; the copy is a snapshot until the RFQ repoint.';

create index if not exists rfq_item_price_rfq_item_id_idx on plm.rfq_item_price (rfq_item_id);

do $trg$
begin
  if not exists (select 1 from pg_trigger where tgrelid = 'plm.rfq_step'::regclass
                 and tgname = 'set_updated_at' and not tgisinternal) then
    create trigger set_updated_at before update on plm.rfq_step
      for each row execute function app.set_updated_at();
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'plm.rfq_item_price'::regclass
                 and tgname = 'set_updated_at' and not tgisinternal) then
    create trigger set_updated_at before update on plm.rfq_item_price
      for each row execute function app.set_updated_at();
  end if;
end
$trg$;

alter table plm.rfq_step enable row level security;
alter table plm.rfq_item_price enable row level security;
revoke all on table plm.rfq_step, plm.rfq_item_price from anon, authenticated;
grant select, insert, update, delete on table plm.rfq_step, plm.rfq_item_price to service_role;

do $load$
declare
  v_source integer;
  v_loaded integer;
  v_expected integer;
begin
  -- Steps
  if to_regclass('dflow_prod."RFQStep"') is null then
    raise notice '#4709: dflow_prod."RFQStep" absent; step load skipped';
  else
    insert into plm.rfq_step (title, status, access_level, notified_user_level, source_system, source_id)
    select s."RFQStep_title", s."RFQStep_status", s."RFQStep_access_level",
           s."RFQStep_notified_user_level", 'designflow', s."RFQStep_id"::text
    from dflow_prod."RFQStep" s
    on conflict (source_system, source_id) do nothing;

    select count(*) into v_source from dflow_prod."RFQStep";
    select count(*) into v_loaded from plm.rfq_step s
      join dflow_prod."RFQStep" l on s.source_system = 'designflow' and s.source_id = l."RFQStep_id"::text;
    if v_loaded <> v_source then
      raise exception '#4709: expected % rfq_step rows, found %', v_source, v_loaded;
    end if;
  end if;

  -- Price grid
  if to_regclass('dflow_prod."RFQItem"') is null then
    raise notice '#4709: dflow_prod."RFQItem" absent; price load skipped';
    return;
  end if;

  create temp table _rfq_price_src on commit drop as
  with combos (scenario, basis) as (
    values ('gen','fob'),('gen','whse'),('gen','poe'),('gen','mddp'),('gen','ldp'),
           ('lic','fob'),('lic','whse'),('lic','poe'),('lic','mddp')
  ),
  measures (measure) as (
    values ('pricesale'),('sellprice'),('royalty'),('netsell'),('margin'),
           ('entered_sell_price'),('entered_margin'),('buyer_target'),('buyer_margin')
  ),
  src as (
    select r."rfqItem_id"::text as item_id, to_jsonb(r) as j from dflow_prod."RFQItem" r
  )
  select s.item_id, c.scenario, c.basis, m.measure,
         s.j ->> ('rfqItem_' || c.scenario || '_' || c.basis || '_' || m.measure) as raw
  from src s cross join combos c cross join measures m
  where s.j ->> ('rfqItem_' || c.scenario || '_' || c.basis || '_' || m.measure) is not null;

  create temp table _rfq_price_num on commit drop as
  select item_id, scenario, basis, measure, raw,
         case when raw ~ '^\s*-?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][-+]?[0-9]+)?\s*$'
              then btrim(raw)::numeric end as val
  from _rfq_price_src;

  insert into plm.rfq_item_price
    (scenario, basis, price_sale, sell_price, royalty, net_sell, margin, entered_sell_price,
     entered_margin, buyer_target, buyer_margin, source_values, source_system, source_rfq_item_id)
  select scenario, basis,
         max(val) filter (where measure = 'pricesale'),
         max(val) filter (where measure = 'sellprice'),
         max(val) filter (where measure = 'royalty'),
         max(val) filter (where measure = 'netsell'),
         max(val) filter (where measure = 'margin'),
         max(val) filter (where measure = 'entered_sell_price'),
         max(val) filter (where measure = 'entered_margin'),
         max(val) filter (where measure = 'buyer_target'),
         max(val) filter (where measure = 'buyer_margin'),
         jsonb_object_agg(measure, raw),
         'designflow', item_id
  from _rfq_price_num
  group by item_id, scenario, basis
  on conflict (source_system, source_rfq_item_id, scenario, basis) do nothing;

  select count(*) into v_expected from (select distinct item_id, scenario, basis from _rfq_price_num) x;
  select count(*) into v_loaded from plm.rfq_item_price p
    join (select distinct item_id, scenario, basis from _rfq_price_num) x
      on p.source_system = 'designflow' and p.source_rfq_item_id = x.item_id
     and p.scenario = x.scenario and p.basis = x.basis;
  if v_loaded <> v_expected then
    raise exception '#4709: expected % rfq_item_price rows, found %', v_expected, v_loaded;
  end if;

  select count(*) into v_expected from _rfq_price_num where val is not null;
  select count(*) into v_loaded
  from plm.rfq_item_price p
  cross join lateral (values (p.price_sale),(p.sell_price),(p.royalty),(p.net_sell),(p.margin),
                             (p.entered_sell_price),(p.entered_margin),(p.buyer_target),(p.buyer_margin)) v(x)
  where p.source_system = 'designflow' and v.x is not null;
  if v_loaded <> v_expected then
    raise exception '#4709: expected % parsed price values, found %', v_expected, v_loaded;
  end if;
end
$load$;
