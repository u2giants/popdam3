-- derived-from: none
-- Claim popcre/shared-db#7747. Work issue popcre/shared-db#7682.
-- DesignFlow Request MG Code.
-- App contract: popcre/designflow-backend feature/mg-code-request and
-- popcre/designflow-frontend feature/mg-code-request (both pull request 850).
--
-- Four new core tables. The app inserts quoted camelCase names. No change to
-- merchGroup or email_logs.
--
-- merch_group_id holds the DesignFlow merchGroup mg_id with no foreign key:
-- a core table must not depend on the retiring dflow/dflow_prod schemas, and
-- core.merch_group uses uuid keys. The app validates the id.
-- email_log_id references app.email_logs, which shared-db creates everywhere.
--
-- Sandbox services connect as the table owner, so they need no grant.
-- Where designflow_prod_backend_grants exists it receives select, insert,
-- and update, plus identity-sequence usage. No delete. No anon or
-- authenticated grant. Row security stays off: that runtime role does not
-- bypass it, and a policy-less enable would block the save.
--
-- Rollback: drop the four tables (children first).

begin;
set local lock_timeout = '5s';
set local statement_timeout = '2min';

create table core."mgCodeRequest" (
  id integer generated always as identity primary key,
  mg_category varchar(50),
  note text,
  status smallint not null default 2,
  created_by integer not null,
  created_time timestamptz not null default now(),
  updated_by integer,
  updated_time timestamptz,
  email_log_id integer,
  constraint "mgCodeRequest_status_check" check (status in (1, 2, 3))
);

comment on table core."mgCodeRequest" is
  'One Request MG Code submission. Status 1 Completed, 2 In-Review, 3 Rejected. Category is empty when the request is only MG04-MG10 (#7682).';

create table core."mgCodeRequestDivision" (
  id integer generated always as identity primary key,
  request_id integer not null,
  division_id integer not null,
  constraint "mgCodeRequestDivision_request_id_fkey"
    foreign key (request_id) references core."mgCodeRequest" (id) on delete cascade,
  constraint "mgCodeRequestDivision_request_division_key"
    unique (request_id, division_id)
);

comment on table core."mgCodeRequestDivision" is
  'Divisions covered by one MG code request. One code set is stored once and repeated per division in the Excel file (#7682).';

create table core."mgCodeRequestCode" (
  id integer generated always as identity primary key,
  request_id integer not null,
  mg_type char(2) not null,
  merch_group_id integer,
  mg_code varchar(20),
  requested_text varchar(200),
  is_new boolean not null default false,
  constraint "mgCodeRequestCode_request_id_fkey"
    foreign key (request_id) references core."mgCodeRequest" (id) on delete cascade,
  constraint "mgCodeRequestCode_mg_type_check"
    check (mg_type in ('01', '02', '03', '04', '05', '06', '07', '08', '09', '10')),
  constraint "mgCodeRequestCode_request_type_key"
    unique (request_id, mg_type),
  constraint "mgCodeRequestCode_value_check"
    check (merch_group_id is not null or requested_text is not null or mg_code is not null)
);

comment on table core."mgCodeRequestCode" is
  'One filled MG01-MG10 slot. requested_text is the name. is_new is true for a typed value. merch_group_id is set only for a single-division list pick (#7682).';

create table core."mgCodeRequestComment" (
  id integer generated always as identity primary key,
  request_id integer not null,
  parent_comment_id integer,
  body text not null,
  action varchar(20) not null,
  created_by integer not null,
  created_time timestamptz not null default now(),
  email_log_id integer,
  constraint "mgCodeRequestComment_request_id_fkey"
    foreign key (request_id) references core."mgCodeRequest" (id) on delete cascade,
  constraint "mgCodeRequestComment_parent_comment_id_fkey"
    foreign key (parent_comment_id) references core."mgCodeRequestComment" (id),
  constraint "mgCodeRequestComment_action_check"
    check (action in ('submit', 'comment', 'respond', 'reject', 'in_review', 'approve'))
);

comment on table core."mgCodeRequestComment" is
  'Reply thread on an MG code request (#7682).';

create index "mgCodeRequestCode_merch_group_id_idx"
  on core."mgCodeRequestCode" (merch_group_id);
create index "mgCodeRequestComment_request_id_idx"
  on core."mgCodeRequestComment" (request_id);
create index "mgCodeRequestComment_parent_comment_id_idx"
  on core."mgCodeRequestComment" (parent_comment_id);
create index "mgCodeRequest_email_log_id_idx"
  on core."mgCodeRequest" (email_log_id);
create index "mgCodeRequestComment_email_log_id_idx"
  on core."mgCodeRequestComment" (email_log_id);

alter table core."mgCodeRequest"
  add constraint "mgCodeRequest_email_log_id_fkey"
  foreign key (email_log_id) references app.email_logs (id);
alter table core."mgCodeRequestComment"
  add constraint "mgCodeRequestComment_email_log_id_fkey"
  foreign key (email_log_id) references app.email_logs (id);

revoke all on table core."mgCodeRequest" from public, anon, authenticated;
revoke all on table core."mgCodeRequestDivision" from public, anon, authenticated;
revoke all on table core."mgCodeRequestCode" from public, anon, authenticated;
revoke all on table core."mgCodeRequestComment" from public, anon, authenticated;

do $grant$
begin
  if exists (select 1 from pg_roles where rolname = 'designflow_prod_backend_grants') then
    grant select, insert, update on table core."mgCodeRequest" to designflow_prod_backend_grants;
    grant select, insert, update on table core."mgCodeRequestDivision" to designflow_prod_backend_grants;
    grant select, insert, update on table core."mgCodeRequestCode" to designflow_prod_backend_grants;
    grant select, insert, update on table core."mgCodeRequestComment" to designflow_prod_backend_grants;
    grant usage, select on sequence core."mgCodeRequest_id_seq" to designflow_prod_backend_grants;
    grant usage, select on sequence core."mgCodeRequestDivision_id_seq" to designflow_prod_backend_grants;
    grant usage, select on sequence core."mgCodeRequestCode_id_seq" to designflow_prod_backend_grants;
    grant usage, select on sequence core."mgCodeRequestComment_id_seq" to designflow_prod_backend_grants;
  end if;
end
$grant$;

commit;
