-- PopPIM Licensed lists: each list has its own ordered steps, a SKU can be on two
-- boards at once, and moves follow Jessica's order.
-- Need: popcre/shared-db#7214. Rule: docs/business-rules/product-development-workflow.md,
-- "PopPIM Licensed lists - step order" (settled 2026-12-24 and 2026-12-28).
--
-- New objects only. No card is on a list yet and pim.stage is not touched, so the
-- board staff see today does not change. Today's cards move in a later migration.
-- Staff write only through the api functions, which check the pim.product writer roles.
-- derived-from: none

create table pim.workflow_list (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  board_kind text not null
    constraint workflow_list_board_kind_check
    check (board_kind in ('project', 'sku_concept', 'sku_sampling', 'admin')),
  sort_order integer not null
);

create table pim.workflow_step (
  id uuid primary key default gen_random_uuid(),
  flow_list_id uuid not null references pim.workflow_list (id),
  track text not null
    constraint workflow_step_track_check
    check (track in ('project', 'sku', 'concept', 'sampling', 'joined', 'admin')),
  position integer not null,
  name text not null,
  skippable boolean not null default false,
  either_or text,
  return_point boolean not null default false,
  column_key text not null generated always as (track || ':' || position::text) stored,
  unique (flow_list_id, column_key)
);

create table pim.workflow_item (
  product_id uuid primary key references pim.product (id) on delete cascade,
  flow_list_id uuid not null references pim.workflow_list (id),
  project_product_id uuid references pim.workflow_item (product_id),
  plm_item_id uuid references plm.item (id) on delete set null,
  sku_state text not null default 'active'
    constraint workflow_item_sku_state_check
    check (sku_state in ('active', 'discontinued', 'dropped')),
  sku_state_reason text,
  sku_state_changed_at timestamptz,
  sku_state_changed_by uuid references app.profile (id) on delete set null
);
create index workflow_item_flow_list_idx on pim.workflow_item (flow_list_id);
create index workflow_item_project_idx on pim.workflow_item (project_product_id)
  where project_product_id is not null;
create index workflow_item_changed_by_idx on pim.workflow_item (sku_state_changed_by)
  where sku_state_changed_by is not null;
create index workflow_item_plm_item_idx on pim.workflow_item (plm_item_id)
  where plm_item_id is not null;
create unique index workflow_item_one_active_project_uidx on pim.workflow_item (plm_item_id)
  where plm_item_id is not null and project_product_id is not null and sku_state = 'active';

create table pim.workflow_card (
  product_id uuid not null references pim.workflow_item (product_id) on delete cascade,
  list_id uuid not null references pim.workflow_list (id),
  step_id uuid not null references pim.workflow_step (id),
  previous_step_id uuid references pim.workflow_step (id),
  before_join_step_id uuid references pim.workflow_step (id),
  last_moved_by uuid references app.profile (id) on delete set null,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (product_id, list_id)
);
create index workflow_card_board_idx on pim.workflow_card (list_id, updated_at desc, product_id desc);
create index workflow_card_step_idx on pim.workflow_card (step_id);
create index workflow_card_previous_step_idx on pim.workflow_card (previous_step_id)
  where previous_step_id is not null;
create index workflow_card_before_join_step_idx on pim.workflow_card (before_join_step_id)
  where before_join_step_id is not null;
create index workflow_card_last_moved_by_idx on pim.workflow_card (last_moved_by)
  where last_moved_by is not null;

create table pim.workflow_move (
  id bigint generated always as identity primary key,
  product_id uuid not null references pim.product (id) on delete cascade,
  list_id uuid not null references pim.workflow_list (id),
  from_step_id uuid references pim.workflow_step (id),
  to_step_id uuid not null references pim.workflow_step (id),
  is_correction boolean not null default false,
  moved_by uuid references app.profile (id) on delete set null,
  moved_at timestamptz not null default clock_timestamp()
);
create index workflow_move_product_idx on pim.workflow_move (product_id, moved_at desc);
create index workflow_move_list_idx on pim.workflow_move (list_id);
create index workflow_move_from_step_idx on pim.workflow_move (from_step_id);
create index workflow_move_to_step_idx on pim.workflow_move (to_step_id);
create index workflow_move_moved_by_idx on pim.workflow_move (moved_by);

comment on table pim.workflow_list is
'The PopPIM Licensed lists (boards). project: one card per project. sku_concept: Licensing Management. sku_sampling: Sourcing/Sampling Projects. admin: internal tasks.';
comment on table pim.workflow_step is
'The ordered steps of each list''s flow. Business rule: product-development-workflow.md, PopPIM Licensed lists - step order.';
comment on column pim.workflow_step.either_or is
'Steps of one flow with the same value are alternatives: a SKU needs one of them, so the other may be passed over.';
comment on column pim.workflow_step.return_point is
'A SKU may go straight back to this step from any later step of the same board (step 11, Ready to Submit).';
comment on column pim.workflow_step.column_key is
'The board column this step appears in. The SKU boards merge the steps of every flow by this key.';
comment on table pim.workflow_item is
'A pim.product that is on the Licensed lists: whose steps it follows, its project if it is a SKU, and whether the SKU is active, discontinued (Licensor) or dropped (buyer).';
comment on table pim.workflow_card is
'One row per product and board, with the step it is on. A SKU can be on Licensing Management and Sourcing/Sampling Projects at once.';
comment on column pim.workflow_card.last_moved_by is
'Who made the last change here. Only that person may put the card back on previous_step_id outside the normal order.';
comment on column pim.workflow_card.before_join_step_id is
'The step this card had before both boards joined at PPS Submitted; restored if the SKU leaves the joined steps.';
comment on table pim.workflow_move is 'Every move made on the Licensed lists.';

revoke all on pim.workflow_list, pim.workflow_step, pim.workflow_item, pim.workflow_card, pim.workflow_move
  from public, anon, authenticated, service_role;
grant select on pim.workflow_list, pim.workflow_step, pim.workflow_item, pim.workflow_card, pim.workflow_move
  to authenticated, service_role;

alter table pim.workflow_list enable row level security;
alter table pim.workflow_step enable row level security;
alter table pim.workflow_item enable row level security;
alter table pim.workflow_card enable row level security;
alter table pim.workflow_move enable row level security;

create policy pm_read on pim.workflow_list for select to authenticated using (
  (select app.has_app_access('pm'::app.app_name)) or (select app.has_role('administrator'::app.app_role)));
create policy pm_read on pim.workflow_step for select to authenticated using (
  (select app.has_app_access('pm'::app.app_name)) or (select app.has_role('administrator'::app.app_role)));
create policy pm_read on pim.workflow_item for select to authenticated using (
  (select app.has_app_access('pm'::app.app_name)) or (select app.has_role('administrator'::app.app_role)));
create policy pm_read on pim.workflow_card for select to authenticated using (
  (select app.has_app_access('pm'::app.app_name)) or (select app.has_role('administrator'::app.app_role)));
create policy pm_read on pim.workflow_move for select to authenticated using (
  (select app.has_app_access('pm'::app.app_name)) or (select app.has_role('administrator'::app.app_role)));

-- ---------------------------------------------------------------------------
-- Lists and steps
-- ---------------------------------------------------------------------------
insert into pim.workflow_list (name, board_kind, sort_order) values
  ('Customer Refresh', 'project', 10),
  ('New Prod Development', 'project', 20),
  ('Customer Category Expansion', 'project', 30),
  ('Licensor''s projects', 'project', 40),
  ('Freelancers Licensed', 'project', 50),
  ('Licensing Management', 'sku_concept', 60),
  ('Sourcing/Sampling Projects', 'sku_sampling', 70),
  ('Licensing Administration Tasks', 'admin', 80);

-- Every project flow has the 23 shared steps. Licensing Management has the per-SKU
-- ones too, for SKUs that have no project; those start at Buyer Picks.
insert into pim.workflow_step (flow_list_id, track, position, name, skippable, either_or, return_point)
select l.id, s.track, s.position,
  case when l.name = 'Licensor''s projects' and s.position = 100 then 'Licensor Insight' else s.name end,
  s.skippable, s.either_or, s.return_point
from (values
  ('project', 100, 'Sales/Buyers Insight', false, null, false),
  ('project', 200, 'Design Brief', false, null, false),
  ('project', 300, 'Design In Progress', false, null, false),
  ('project', 400, 'Design Complete', false, null, false),
  ('project', 500, 'Fwd Sales/Buyer', false, null, false),
  ('project', 600, 'Buyer Picks', false, null, false),
  ('sku', 700, 'Licensing Sheet Creation', false, null, false),
  ('sku', 800, 'Packaging Creation', true, null, false),
  ('sku', 900, 'Licensing Sheet Revisions', true, null, false),
  ('sku', 1000, 'Licensing Sheet Approval', false, null, false),
  ('concept', 1100, 'Ready to Submit', false, null, true),
  ('concept', 1200, 'Concept Submitted', false, null, false),
  ('concept', 1300, 'Concept Needs Revisions', true, null, false),
  ('concept', 1400, 'Concept Approved w Comments', false, 'concept_approval', false),
  ('concept', 1500, 'Concept Approved', false, 'concept_approval', false),
  ('sampling', 1100, 'Ready to Submit', false, null, true),
  ('sampling', 1200, 'Factory Choice', false, null, false),
  ('sampling', 1300, 'Techpack for Factory Creation', false, null, false),
  ('sampling', 1400, 'Sample Requested', false, null, false),
  ('sampling', 1500, 'PPS Received', false, null, false),
  ('joined', 1600, 'PPS Submitted', false, null, false),
  ('joined', 1700, 'PPS Needs Revisions', true, null, false),
  ('joined', 1800, 'PPS Approved w Comments', true, 'pps_approval', false),
  ('joined', 1900, 'PPS Approved by Licensor', false, 'pps_approval', false),
  ('joined', 2000, 'PPS Ship to USA', true, null, false),
  ('joined', 2100, 'PPS Approved by Buyer', true, null, false),
  ('joined', 2200, 'Pre-production Approved', true, null, false),
  ('joined', 2300, 'Production Approved', false, null, false)
) as s (track, position, name, skippable, either_or, return_point)
join pim.workflow_list l
  on l.board_kind = 'project'
  or (l.board_kind = 'sku_concept' and s.track <> 'project');

insert into pim.workflow_step (flow_list_id, track, position, name)
select l.id, s.track, s.position, s.name
from (values
  ('New Prod Development', 'project', 110, 'Idea Notes'),
  ('New Prod Development', 'project', 120, 'Sourcing Getting Details'),
  ('New Prod Development', 'project', 130, 'Costing Sheet Creation'),
  ('New Prod Development', 'project', 140, 'Costing Sheet Needs Revisions'),
  ('New Prod Development', 'project', 145, 'Costing Sheet Approval'),
  ('New Prod Development', 'project', 150, 'RFQ Lines Creation'),
  ('New Prod Development', 'project', 160, 'RFQ Costing Sheet Upload'),
  ('New Prod Development', 'project', 170, 'Sent to Sourcing'),
  ('New Prod Development', 'project', 180, 'Buyer Approved Price'),
  ('Customer Category Expansion', 'sku', 650, 'RFQ Lines Creation'),
  ('Customer Category Expansion', 'sampling', 1150, 'RFQ Costing Sheet Upload'),
  ('Freelancers Licensed', 'project', 210, 'Reference Assets Compilation'),
  ('Freelancers Licensed', 'project', 220, 'Design Request'),
  ('Freelancers Licensed', 'project', 410, 'Offline Submitted'),
  ('Freelancers Licensed', 'project', 420, 'Offline Revisions'),
  ('Freelancers Licensed', 'project', 430, 'Offline Approval'),
  ('Freelancers Licensed', 'sku', 660, 'High Resolution Art'),
  ('Licensing Management', 'sku', 600, 'Buyer Picks'),
  ('Licensing Administration Tasks', 'admin', 100, 'Upcoming Tasks'),
  ('Licensing Administration Tasks', 'admin', 200, 'In Progress'),
  ('Licensing Administration Tasks', 'admin', 300, 'Complete')
) as s (list_name, track, position, name)
join pim.workflow_list l on l.name = s.list_name;

-- ---------------------------------------------------------------------------
-- Writer check: PopPIM access plus the roles of the pim.product pm_write policy
-- ---------------------------------------------------------------------------
create function pim.workflow_require_writer()
returns uuid
language plpgsql
stable
security definer
set search_path = pg_catalog
as $$
declare
  v_profile uuid := app.current_profile_id();
begin
  if v_profile is null or not (
    app.has_role('administrator'::app.app_role)
    or (app.has_app_access('pm'::app.app_name)
      and app.has_any_role(array['licensing', 'designer', 'sales']::app.app_role[]))
  ) then
    raise exception using errcode = '42501', message = 'PM_WRITE_NOT_ALLOWED';
  end if;
  return v_profile;
end;
$$;
revoke all on function pim.workflow_require_writer() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Board reads (caller's own access: row security applies)
-- ---------------------------------------------------------------------------
create function api.pm_list_boards()
returns table (list_id uuid, name text, board_kind text, sort_order integer)
language sql
stable
security invoker
set search_path = pg_catalog
as $$
  select l.id, l.name, l.board_kind, l.sort_order
  from pim.workflow_list l
  order by l.sort_order
$$;

-- A project board shows its whole flow, because a project card follows its SKUs.
-- The SKU boards merge the steps of every flow.
create function api.pm_list_board_columns(p_list_id uuid)
returns table (column_key text, name text, sort_position integer)
language sql
stable
security invoker
set search_path = pg_catalog
as $$
  select s.column_key, min(s.name), s.position
  from pim.workflow_list l
  join pim.workflow_step s on
    case l.board_kind
      when 'project' then s.flow_list_id = l.id and s.track <> 'sampling'
      when 'admin' then s.flow_list_id = l.id
      when 'sku_concept' then s.track in ('sku', 'concept', 'joined')
      else s.track in ('sampling', 'joined')
    end
  where l.id = p_list_id
  group by s.column_key, s.position
  order by s.position
$$;

create function api.pm_list_board_page(
  p_list_id uuid,
  p_search text default null,
  p_limit integer default 50,
  p_after_updated_at timestamptz default null,
  p_after_id uuid default null
)
returns table (
  product_id uuid, name text, code text, cover_url text,
  column_key text, step_name text,
  flow_list_id uuid, project_product_id uuid, project_name text,
  active_sku_count bigint,
  company_name text, licensor_name text, property_name text,
  plm_item_id uuid, item_number text,
  can_undo boolean, updated_at timestamptz
)
language plpgsql
stable
security invoker
set search_path = pg_catalog
as $$
declare
  v_me uuid := app.current_profile_id();
  v_search text := nullif(btrim(p_search), '');
begin
  if (p_after_updated_at is null) <> (p_after_id is null) then
    raise exception using errcode = '22023', message = 'PM_LIST_CURSOR_INCOMPLETE';
  end if;
  return query
  select p.id, p.name, p.code, p.cover_url,
    coalesce(slowest.column_key, own.column_key),
    coalesce(slowest.name, own.name),
    w.flow_list_id, w.project_product_id, parent.name,
    coalesce(slowest.sku_count, 0),
    cust.name, lic.name, prop.name,
    w.plm_item_id, i.item_number,
    coalesce(c.last_moved_by = v_me and c.previous_step_id is not null and slowest.sku_count is null, false),
    c.updated_at
  from pim.workflow_card c
  join pim.workflow_item w on w.product_id = c.product_id and w.sku_state = 'active'
  join pim.workflow_step own on own.id = c.step_id
  join pim.product p on p.id = c.product_id
  left join lateral (
    -- The project card shows the earliest step among its active SKUs.
    select s.column_key, s.name, count(*) over () as sku_count
    from pim.workflow_item sku
    join pim.workflow_card sc on sc.product_id = sku.product_id
    join pim.workflow_list sl on sl.id = sc.list_id and sl.board_kind = 'sku_concept'
    join pim.workflow_step s on s.id = sc.step_id
    where sku.project_product_id = c.product_id and sku.sku_state = 'active'
    order by s.position
    limit 1
  ) slowest on true
  left join pim.product parent on parent.id = w.project_product_id
  left join core.customer cust on cust.id = p.company_id
  left join core.licensor lic on lic.id = p.licensor_id
  left join core.property prop on prop.id = p.property_id
  left join plm.item i on i.id = w.plm_item_id
  where c.list_id = p_list_id
    and (v_search is null
      or concat_ws(' ', p.name, p.code, i.item_number, parent.name, cust.name, lic.name)
         ilike '%' || v_search || '%')
    and (p_after_updated_at is null or (c.updated_at, c.product_id) < (p_after_updated_at, p_after_id))
  order by c.updated_at desc, c.product_id desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

-- ---------------------------------------------------------------------------
-- Move a card on one board
-- ---------------------------------------------------------------------------
create function api.pm_set_list_stage(p_product_id uuid, p_list_id uuid, p_column_key text)
returns table (product_id uuid, list_id uuid, column_key text, step_name text, updated_at timestamptz)
language plpgsql
volatile
security definer
set search_path = pg_catalog
as $$
#variable_conflict use_column
declare
  v_me uuid := pim.workflow_require_writer();
  v_item pim.workflow_item%rowtype;
  v_kind text;
  v_tracks text[];
  v_card pim.workflow_card%rowtype;
  v_other pim.workflow_card%rowtype;
  v_other_step pim.workflow_step%rowtype;
  v_from pim.workflow_step%rowtype;
  v_to pim.workflow_step%rowtype;
  v_correction boolean := false;
  v_skipped boolean;
begin
  -- This lock makes moves of one SKU on both boards take turns.
  select * into v_item from pim.workflow_item w where w.product_id = p_product_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'PM_CARD_NOT_FOUND';
  end if;
  if v_item.sku_state <> 'active' then
    raise exception using errcode = '22023', message = 'PM_SKU_NOT_ACTIVE';
  end if;
  select l.board_kind into v_kind from pim.workflow_list l where l.id = p_list_id;
  select * into v_card from pim.workflow_card c
  where c.product_id = p_product_id and c.list_id = p_list_id;
  if not found then
    raise exception using errcode = '22023', message = 'PM_CARD_NOT_ON_LIST';
  end if;

  v_tracks := case v_kind
    when 'project' then array['project']
    when 'sku_concept' then array['sku', 'concept', 'joined']
    when 'sku_sampling' then array['sampling', 'joined']
    else array['admin'] end;
  select * into v_from from pim.workflow_step s where s.id = v_card.step_id;
  select * into v_to from pim.workflow_step s
  where s.flow_list_id = v_item.flow_list_id and s.column_key = p_column_key and s.track = any (v_tracks);
  if not found then
    raise exception using errcode = '22023', message = 'PM_STEP_NOT_ON_LIST';
  end if;

  if v_to.id = v_from.id then
    return query select p_product_id, p_list_id, v_from.column_key, v_from.name, v_card.updated_at;
    return;
  end if;

  if v_kind = 'project' and exists (
    select 1 from pim.workflow_item sku
    where sku.project_product_id = p_product_id and sku.sku_state = 'active'
  ) then
    raise exception using errcode = '22023', message = 'PM_PROJECT_FOLLOWS_SKUS';
  end if;

  -- Order: one step forward or back, passing over only steps that can be skipped or
  -- the alternative of either end; or straight back to Ready to Submit; or the person
  -- who made the last change putting it back. Internal tasks have no order.
  v_skipped := v_kind <> 'admin' and exists (
    select 1 from pim.workflow_step s
    where s.flow_list_id = v_item.flow_list_id and s.track = any (v_tracks)
      and s.position > least(v_from.position, v_to.position)
      and s.position < greatest(v_from.position, v_to.position)
      and not s.skippable
      and (s.either_or is null
        or (s.either_or is distinct from v_from.either_or and s.either_or is distinct from v_to.either_or))
  );
  if v_skipped and not (v_to.return_point and v_to.position < v_from.position) then
    v_correction := coalesce(v_card.last_moved_by = v_me and v_card.previous_step_id = v_to.id, false);
    if not v_correction then
      raise exception using errcode = '22023',
        message = case when v_to.position > v_from.position
          then 'PM_STEP_SKIPPED' else 'PM_BACK_ONE_STEP_ONLY' end;
    end if;
  end if;

  if v_kind in ('sku_concept', 'sku_sampling') then
    select c.* into v_other
    from pim.workflow_card c
    join pim.workflow_list l on l.id = c.list_id
    where c.product_id = p_product_id and c.list_id <> p_list_id
      and l.board_kind in ('sku_concept', 'sku_sampling');
    select * into v_other_step from pim.workflow_step s where s.id = v_other.step_id;
  end if;

  if v_to.track = 'joined' and v_from.track <> 'joined' then
    -- PPS Submitted needs the concept approval and PPS Received. This board's side is
    -- covered by the order above; the other board's side is checked here.
    if v_other_step.id is null
       or (v_kind = 'sku_concept' and v_other_step.name <> 'PPS Received')
       or (v_kind = 'sku_sampling' and v_other_step.either_or is distinct from 'concept_approval') then
      raise exception using errcode = '22023', message = 'PM_JOIN_NOT_READY';
    end if;
    update pim.workflow_card c
    set before_join_step_id = c.step_id, step_id = v_to.id, previous_step_id = null,
        last_moved_by = null, updated_at = clock_timestamp()
    where c.product_id = p_product_id and c.list_id = v_other.list_id;
  elsif v_to.track = 'joined' then
    update pim.workflow_card c
    set step_id = v_to.id, previous_step_id = v_from.id, last_moved_by = v_me,
        updated_at = clock_timestamp()
    where c.product_id = p_product_id and c.list_id = v_other.list_id;
  elsif v_from.track = 'joined' then
    -- Leaving the joined steps: the other board returns to where it was.
    update pim.workflow_card c
    set step_id = coalesce(c.before_join_step_id, pim_last.id), before_join_step_id = null,
        previous_step_id = null, last_moved_by = null, updated_at = clock_timestamp()
    from (
      select s.id, s.name from pim.workflow_step s
      where s.flow_list_id = v_item.flow_list_id
        and s.track = case v_kind when 'sku_concept' then 'sampling' else 'concept' end
      order by s.position desc limit 1
    ) pim_last
    where c.product_id = p_product_id and c.list_id = v_other.list_id
    returning c.* into v_other;
  end if;

  update pim.workflow_card c
  set step_id = v_to.id, previous_step_id = v_from.id, last_moved_by = v_me,
      before_join_step_id = case
        -- Kept after a jump back, so undoing the jump still knows the original approval.
        when v_to.track = 'joined' and v_from.track <> 'joined' and not v_correction then v_from.id
        else c.before_join_step_id end,
      updated_at = clock_timestamp()
  where c.product_id = p_product_id and c.list_id = p_list_id
  returning * into v_card;

  -- Sampling starts when the concept is Ready to Submit.
  if v_kind = 'sku_concept' and v_to.track = 'concept' then
    insert into pim.workflow_card (product_id, list_id, step_id)
    select p_product_id, l.id, s.id
    from pim.workflow_list l
    join pim.workflow_step s on s.flow_list_id = v_item.flow_list_id
      and s.track = 'sampling' and s.return_point
    where l.board_kind = 'sku_sampling'
    on conflict do nothing;
  end if;

  insert into pim.workflow_move (product_id, list_id, from_step_id, to_step_id, is_correction, moved_by)
  values (p_product_id, p_list_id, v_from.id, v_to.id, v_correction, v_me);

  -- Older PopPIM pages read pim.product.stage. It follows the concept side.
  if v_kind <> 'sku_sampling' or v_to.track = 'joined' then
    update pim.product p set stage = v_to.name where p.id = p_product_id;
  elsif v_from.track = 'joined' then
    update pim.product p set stage = s.name
    from pim.workflow_step s where p.id = p_product_id and s.id = v_other.step_id;
  end if;

  return query select p_product_id, p_list_id, v_to.column_key, v_to.name, v_card.updated_at;
end;
$$;

-- ---------------------------------------------------------------------------
-- Add SKUs from the Item Library to a project at Buyer Picks
-- ---------------------------------------------------------------------------
create function api.pm_add_project_skus(p_project_product_id uuid, p_item_ids uuid[])
returns table (product_id uuid, plm_item_id uuid)
language plpgsql
volatile
security definer
set search_path = pg_catalog
as $$
#variable_conflict use_column
declare
  v_me uuid := pim.workflow_require_writer();
  v_project pim.workflow_item%rowtype;
  v_product pim.product%rowtype;
  v_first pim.workflow_step%rowtype;
  v_board uuid;
  v_item record;
  v_new uuid;
  v_holder uuid;
begin
  if coalesce(cardinality(p_item_ids), 0) not between 1 and 200 then
    raise exception using errcode = '22023', message = 'PM_ITEMS_1_TO_200';
  end if;

  select * into v_project from pim.workflow_item w where w.product_id = p_project_product_id for update;
  if not found or not exists (
    select 1 from pim.workflow_card c
    join pim.workflow_list l on l.id = c.list_id and l.board_kind = 'project'
    where c.product_id = p_project_product_id
  ) then
    raise exception using errcode = '22023', message = 'PM_NOT_A_PROJECT';
  end if;
  if not exists (
    select 1 from pim.workflow_card c
    join pim.workflow_step s on s.id = c.step_id
    where c.product_id = p_project_product_id and s.track = 'project' and s.name = 'Buyer Picks'
  ) then
    raise exception using errcode = '22023', message = 'PM_PROJECT_NOT_AT_BUYER_PICKS';
  end if;

  -- Retired, deleted and test items are not current in the Item Library.
  if exists (
    select 1 from unnest(p_item_ids) as wanted (id)
    where not exists (
      select 1 from api.pim_item_picker k where k.item_id = wanted.id and k.is_current)
  ) then
    raise exception using errcode = '22023', message = 'PM_ITEM_NOT_CURRENT';
  end if;

  select * into v_product from pim.product p where p.id = p_project_product_id;
  select l.id into v_board from pim.workflow_list l where l.board_kind = 'sku_concept';
  select * into v_first from pim.workflow_step s
  where s.flow_list_id = v_project.flow_list_id and s.track = 'sku'
  order by s.position limit 1;

  for v_item in
    select i.id, i.item_number, i.description
    from plm.item i where i.id = any (p_item_ids) order by i.id
  loop
    select w.project_product_id into v_holder from pim.workflow_item w
    where w.plm_item_id = v_item.id and w.project_product_id is not null and w.sku_state = 'active';
    if found then
      if v_holder = p_project_product_id then
        continue;
      end if;
      raise exception using errcode = '23505', message = 'PM_SKU_ON_ANOTHER_PROJECT',
        detail = coalesce(v_item.item_number, v_item.id::text);
    end if;

    v_new := gen_random_uuid();
    insert into pim.product (
      id, external_source, external_id, name, code, plm_item_id, project_id,
      company_id, buyer_contact_id, licensor_id, property_id, stage, lifecycle_status, metadata
    ) values (
      v_new, 'poppim_sku', v_new::text,
      coalesce(nullif(concat_ws(' ', v_item.item_number, v_item.description), ''), v_item.id::text),
      v_item.item_number, v_item.id, v_product.project_id,
      v_product.company_id, v_product.buyer_contact_id, v_product.licensor_id, v_product.property_id,
      v_first.name, 'active', jsonb_build_object('business_unit', 'Licensed')
    );
    insert into pim.workflow_item (product_id, flow_list_id, project_product_id, plm_item_id)
    values (v_new, v_project.flow_list_id, p_project_product_id, v_item.id);
    insert into pim.workflow_card (product_id, list_id, step_id) values (v_new, v_board, v_first.id);
    insert into pim.workflow_move (product_id, list_id, to_step_id, moved_by)
    values (v_new, v_board, v_first.id, v_me);
    return query select v_new, v_item.id;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Discontinued (Licensor) / dropped (buyer) / active again
-- The cards stay stored but leave the boards, so a SKU can return where it was.
-- ---------------------------------------------------------------------------
create function api.pm_set_sku_state(p_product_id uuid, p_state text, p_reason text default null)
returns void
language plpgsql
volatile
security definer
set search_path = pg_catalog
as $$
declare
  v_me uuid := pim.workflow_require_writer();
begin
  if p_state is null or p_state not in ('active', 'discontinued', 'dropped') then
    raise exception using errcode = '22023', message = 'PM_SKU_STATE_INVALID';
  end if;
  update pim.workflow_item w
  set sku_state = p_state, sku_state_reason = nullif(btrim(p_reason), ''),
      sku_state_changed_at = clock_timestamp(), sku_state_changed_by = v_me
  where w.product_id = p_product_id
    and exists (
      select 1 from pim.workflow_card c
      join pim.workflow_list l on l.id = c.list_id and l.board_kind in ('sku_concept', 'sku_sampling')
      where c.product_id = p_product_id);
  if not found then
    raise exception using errcode = '22023', message = 'PM_NOT_A_SKU';
  end if;
exception when unique_violation then
  raise exception using errcode = '23505', message = 'PM_SKU_ON_ANOTHER_PROJECT';
end;
$$;

revoke all on function api.pm_list_boards() from public, anon, service_role;
revoke all on function api.pm_list_board_columns(uuid) from public, anon, service_role;
revoke all on function api.pm_list_board_page(uuid, text, integer, timestamptz, uuid) from public, anon, service_role;
revoke all on function api.pm_set_list_stage(uuid, uuid, text) from public, anon, service_role;
revoke all on function api.pm_add_project_skus(uuid, uuid[]) from public, anon, service_role;
revoke all on function api.pm_set_sku_state(uuid, text, text) from public, anon, service_role;
grant execute on function api.pm_list_boards() to authenticated;
grant execute on function api.pm_list_board_columns(uuid) to authenticated;
grant execute on function api.pm_list_board_page(uuid, text, integer, timestamptz, uuid) to authenticated;
grant execute on function api.pm_set_list_stage(uuid, uuid, text) to authenticated;
grant execute on function api.pm_add_project_skus(uuid, uuid[]) to authenticated;
grant execute on function api.pm_set_sku_state(uuid, text, text) to authenticated;
