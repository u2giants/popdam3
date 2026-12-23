-- #7835 A2: ColdLion dropped factory code CNMHA; the same factory is CNTMWA there.

set lock_timeout = '5s';
set statement_timeout = '60s';

do $rename$
declare
  c_factory constant uuid := '946b6b03-37cf-4780-96d4-6da465f6b244';
begin
  if exists (select 1 from core.factory where code = 'CNTMWA' and id <> c_factory) then
    raise warning '#7835 A2: NOT renamed: code CNTMWA is already used by another factory';
    return;
  end if;
  update core.factory set code = 'CNTMWA' where id = c_factory and code = 'CNMHA';
end
$rename$;
