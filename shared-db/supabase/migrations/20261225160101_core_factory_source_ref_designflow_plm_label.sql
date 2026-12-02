-- Issue #7128 (review finding on PR #7127): 20261225141300 wrote DesignFlow
-- Factory links as source_system 'designflow'. The only reader,
-- dflow.factory_canonical_identity, joins on 'designflow_plm' / 'Factory'
-- (20260825123952, 20261115181438) and its contract test pins that label.
-- The shipped view is the contract, so relabel the rows to match it.
--
-- If a 'designflow_plm' ref already exists for the same DesignFlow id, it is
-- the established link and wins; the duplicate 'designflow' row is removed.

delete from core.factory_source_ref d
where d.source_system = 'designflow' and d.source_table = 'Factory'
  and exists (
    select 1 from core.factory_source_ref p
    where p.source_system = 'designflow_plm' and p.source_table = 'Factory'
      and p.source_id = d.source_id
  );

update core.factory_source_ref
set source_system = 'designflow_plm'
where source_system = 'designflow' and source_table = 'Factory';

do $check$
begin
  if exists (
    select 1 from core.factory_source_ref
    where source_system = 'designflow' and source_table = 'Factory'
  ) then
    raise exception 'designflow/Factory refs remain after relabel';
  end if;
end
$check$;
