-- u2giants/popdam3#2299: link the customer when PopDAM sets it from a folder.
--
-- These two BEFORE triggers copied stage, customer and program from the folder
-- but never customer_id, which the Library Customer filter reads. Links came
-- only from the one-time fill in 20260723183000, so new rows had none.
--
-- Files keep an existing link while the folder customer stays the same, so a
-- bulk folder rename does not look the customer up again for every file.
-- Style groups also take the shared name here, because
-- style_groups_derive_shared_names sorts, and so fires, before trg_set_path_attrs.
-- Rollback: restore the bodies without the customer_id statements.

begin;
set local lock_timeout = '5s';

create or replace function public.trg_set_asset_path_attrs()
returns trigger
language plpgsql
as $function$
declare j jsonb;
begin
  j := public.infer_path_attrs(new.relative_path);
  new.stage    := j ->> 'stage';
  new.customer := j ->> 'customer';
  new.program  := j ->> 'program';

  if tg_op = 'INSERT' then
    new.customer_id := coalesce(public.dam_resolve_customer(new.customer), new.customer_id);
  elsif old.customer_id is null or new.customer is distinct from old.customer then
    new.customer_id := public.dam_resolve_customer(new.customer);
  end if;
  return new;
end;
$function$;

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
