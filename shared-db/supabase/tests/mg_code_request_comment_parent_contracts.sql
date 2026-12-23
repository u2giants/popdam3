-- #7749: only a comment on the same MG code request can be a parent.
begin;

do $test$
declare
  first_request integer;
  second_request integer;
  parent_id integer;
  reply_id integer;
begin
  insert into core."mgCodeRequest" (created_by) values (1) returning id into first_request;
  insert into core."mgCodeRequest" (created_by) values (1) returning id into second_request;

  insert into core."mgCodeRequestComment" (request_id, body, action, created_by)
    values (first_request, 'Parent', 'comment', 1) returning id into parent_id;

  insert into core."mgCodeRequestComment" (request_id, parent_comment_id, body, action, created_by)
    values (first_request, parent_id, 'Same request', 'respond', 1) returning id into reply_id;

  begin
    insert into core."mgCodeRequestComment" (request_id, parent_comment_id, body, action, created_by)
      values (second_request, parent_id, 'Different request', 'respond', 1);
    raise exception 'accepted a reply to a comment on another request';
  exception when foreign_key_violation then
    null;
  end;

  begin
    update core."mgCodeRequestComment" set request_id = second_request where id = reply_id;
    raise exception 'moved a reply away from its parent''s request';
  exception when foreign_key_violation then
    null;
  end;

  -- Deleting the request still removes its whole thread.
  delete from core."mgCodeRequest" where id = first_request;
  if exists (select 1 from core."mgCodeRequestComment" where request_id = first_request) then
    raise exception 'request delete left comments behind';
  end if;
end
$test$;

rollback;
