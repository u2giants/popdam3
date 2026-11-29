-- Issue #7245, review finding #7250. Fix forward for 20261225152102.
-- derived-from: 20261225152102
--
-- The slug-shape check from 20261225152102 required `family/endpoint`, which
-- rejects OpenRouter providers listed by a single tag (e.g. `wafer`). It now
-- accepts `family`, `family/endpoint` or `family/*`.
--
-- ROLLBACK (forward fix): re-create the constraint with the old pattern.

begin;
set lock_timeout = '5s';
set statement_timeout = '2min';

alter table core.ai_provider_registry drop constraint ai_provider_registry_slug_shape;
alter table core.ai_provider_registry
  add constraint ai_provider_registry_slug_shape
  check (provider_slug ~ '^[a-z0-9._-]+(/([a-z0-9._-]+|\*))?$');

commit;
