-- Read-only post-promotion proof on production. Supply known_quote_id as a
-- psql variable using the ID of a confirmed DesignFlow production quote.
\set ON_ERROR_STOP on
begin read only;
select set_config('proof.known_quote_id', :'known_quote_id', true) as known_quote_id \gset
set local role oracle_directory_reader;

do $$
begin
  if not exists (
    select 1
      from dflow_prod."RFQVendor"
     where "RFQVendor_id" = current_setting('proof.known_quote_id')::integer
  ) then
    raise exception 'Oracle could not read the known production vendor quote';
  end if;
end $$;

rollback;
