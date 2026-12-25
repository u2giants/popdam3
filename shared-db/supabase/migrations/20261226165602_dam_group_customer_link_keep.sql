-- derived-from: 20261226165502
-- popcre/shared-db#8334: keep a style group's customer link when its folder is
-- rewritten inside the same customer folder and the name no longer matches, for
-- example after the shared customer was renamed.
--
-- Replaces the body from 20261226165502; only the update branch changes.
-- Rollback: restore that body.

begin;
set local lock_timeout = '5s';

create or replace function public.trg_set_sg_path_attrs()
returns trigger
language plpgsql
as $function$
declare j jsonb;
begin
  j := public.infer_path_attrs(new.folder_path);
  new.stage    := j ->> 'stage';
  new.customer := j ->> 'customer';
  new.program  := j ->> 'program';

  if tg_op = 'INSERT' then
    new.customer_id := coalesce(public.dam_resolve_customer(new.customer), new.customer_id);
  else
    new.customer_id := public.dam_resolve_customer(new.customer);
    if new.customer_id is null and new.customer is not null
       and new.customer = public.infer_path_attrs(old.folder_path) ->> 'customer' then
      new.customer_id := old.customer_id;
    end if;
  end if;

  if new.customer_id is not null then
    new.customer := coalesce(
      (select coalesce(c.display_name, c.name) from core.customer c where c.id = new.customer_id),
      new.customer);
  end if;
  return new;
end;
$function$;

commit;
