-- POP CRM email: recognise an Outlook message by its permanent id (popcre/shared-db#8784,
-- step 2 of u2giants/popcrm-web#143).
-- derived-from: none
--
-- The CRM knew a message only by its Outlook id, and Outlook gives a message a new id when it
-- changes folder, so a moved message was stored again. The permanent internet message id does
-- not change. Two emails are the same only when mailbox and permanent id are both equal.
--
-- Same id, same mailbox: refused. Same id in another mailbox: kept, one record per mailbox.
-- Different ids with identical content: kept, they are separate messages. No permanent id: kept.
--
-- Stored emails are not changed or removed. Both columns start empty, and a unique index
-- treats empty values as different from each other, so copies already stored cannot conflict.
-- The index is a full one, not partial, so that ON CONFLICT can name it.
--
-- The migration runner is transactional, so CONCURRENTLY is not available. The table is small
-- (about 28,000 emails), so the build is brief, and lock_timeout refuses to queue behind writers.
--
-- Rollback: a forward migration that drops the index and the two columns.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '2min';

alter table crm.email_message add column if not exists internet_message_id text;
alter table crm.email_message add column if not exists source_mailbox text;

create unique index if not exists crm_email_message_mailbox_internet_id_uidx
  on crm.email_message (source_mailbox, internet_message_id);

comment on column crm.email_message.internet_message_id is
  'Permanent internet message id. Unlike external_id and outlook_message_id it survives a move between folders. Null when unknown, never an empty text (#8784).';
comment on column crm.email_message.source_mailbox is
  'Mailbox the message was captured from, in lower case. Null when unknown (#8784).';

commit;
