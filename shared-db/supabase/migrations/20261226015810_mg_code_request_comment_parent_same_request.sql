-- derived-from: none
-- Claim: version 20261226015810. Work issue popcre/shared-db#7749.
-- A reply must name a parent comment from its own MG code request. The old
-- single-column key let a reply join another request's thread, which also
-- blocked deleting the parent's request.
--
-- A null parent_comment_id is not checked (top-level comment). Deleting a
-- request still cascades to the whole thread. Production held no comments when
-- this was written; the constraint validates the existing rows either way.
--
-- Rollback: drop both new constraints and re-add the foreign key on
-- (parent_comment_id) referencing (id).

begin;
set local lock_timeout = '5s';
set local statement_timeout = '2min';

alter table core."mgCodeRequestComment"
  add constraint "mgCodeRequestComment_request_id_id_key" unique (request_id, id);

alter table core."mgCodeRequestComment"
  drop constraint "mgCodeRequestComment_parent_comment_id_fkey",
  add constraint "mgCodeRequestComment_parent_comment_id_fkey"
    foreign key (request_id, parent_comment_id)
    references core."mgCodeRequestComment" (request_id, id);

commit;
