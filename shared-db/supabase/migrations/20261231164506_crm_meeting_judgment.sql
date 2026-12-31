-- crm.meeting_judgment: whether a Fireflies meeting belongs in the CRM.
-- Need: u2giants/popcrm-web#178. Rule: docs/business-rules/
-- email-capture-and-program-linkage.md, "Whose meetings go into the CRM".
--
-- One row per judged meeting, so a meeting is judged once, a refused one is not
-- reported as missing again, and a doubtful one stays visible to a person.
-- It holds no meeting content: no title, no participants, no summary.
-- The CRM worker (service_role) is the only writer. Staff who can read
-- crm.meeting_note can read this table.
-- derived-from: none

create table crm.meeting_judgment (
  meeting_id text primary key,
  verdict text not null
    constraint meeting_judgment_verdict_check check (verdict in ('keep', 'leave_out', 'unsure')),
  reason text not null
    constraint meeting_judgment_reason_check check (char_length(reason) between 1 and 200),
  decided_by text not null,
  decided_at timestamptz not null default now()
);

comment on table crm.meeting_judgment is
'Whether a Fireflies meeting belongs in the CRM, one row per judged meeting. Written only by the popcrm-web worker (service_role); readable by staff who can read crm.meeting_note. Holds no meeting content.';
comment on column crm.meeting_judgment.meeting_id is
'Fireflies meeting id, the same value as crm.meeting_note.fireflies_transcript_id.';
comment on column crm.meeting_judgment.verdict is
'keep: goes into the CRM. leave_out: stays out. unsure: stays out until a person decides.';
comment on column crm.meeting_judgment.reason is
'Short category of the reason. Never meeting content.';
comment on column crm.meeting_judgment.decided_by is
'What decided: word_count, the AI model, or the person.';

revoke all on crm.meeting_judgment from public;
revoke all on crm.meeting_judgment from anon;
revoke all on crm.meeting_judgment from authenticated;
revoke all on crm.meeting_judgment from service_role;
grant select on crm.meeting_judgment to authenticated;
grant select, insert, update, delete on crm.meeting_judgment to service_role;

alter table crm.meeting_judgment enable row level security;

create policy crm_read on crm.meeting_judgment
  for select to authenticated
  using (
    (select app.has_app_access('crm'::app.app_name))
    or (select app.has_role('administrator'::app.app_role))
  );
