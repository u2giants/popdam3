-- Sandbox catch-up (#7555): DesignFlow sandbox (xupnyeifmpsacrqahwwm) ONLY. Never apply to shared preview or production.
-- Same executable SQL as 20261225171238; its base 20261225171137 is the sandbox's 20261225171138.
-- derived-from: 20261225171138
-- Issue #7555 (#7578 finding 2): undo the read-time exporter-withdrawal rule added in
-- 20261225171137. Every factory is seeded not approved per program, so that rule hid approved
-- sites entered directly on the screen. Sites are withdrawn on their own rows. View body =
-- 20261225163800.

create or replace view core.factory_approval_renewal_due with (security_invoker = true) as
select s.factory_id, fa.name as factory_name, s.program,
       case s.program when 'disney' then 'FAMA' else 'LMS' end as form_name,
       s.approved_name, s.facility_number, s.expires_on,
       s.expires_on - current_date as days_left
  from core.factory_approval_site s
  join core.factory fa on fa.id = s.factory_id
 where s.is_approved and s.expires_on is not null
   and s.expires_on <= current_date + 42
union all
select a.factory_id, fa.name, a.program,
       case a.program when 'disney' then 'FAMA' else 'LMS' end,
       a.approved_name, a.facility_number, a.expires_on,
       a.expires_on - current_date
  from core.factory_approval a
  join core.factory fa on fa.id = a.factory_id
 where a.is_approved and a.program in ('disney','nbcu')
   and a.expires_on is not null
   and a.expires_on <= current_date + 42
   and not exists (select 1 from core.factory_approval_site s
                    where s.factory_id = a.factory_id and s.program = a.program);
