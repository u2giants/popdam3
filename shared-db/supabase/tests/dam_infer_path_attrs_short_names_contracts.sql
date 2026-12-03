begin;

-- u2giants/popdam3#963 Phase 3.1: infer_path_attrs table-driven contract.
do $$
declare
  b constant text := 'Decor/Character Licensed/____New Structure/';
  c record;
  got jsonb;
begin
  for c in select * from (values
    -- unchanged long-name behaviour
    (b||'In Development/Customer Adopted/Ross/Ross Wall 2026/PQE8QMVAV01/f.psd', 'In Development', 'Ross', 'Ross Wall 2026'),
    (b||'In Development/Customer Adopted/_FINISHED/Ross_finished/Wall/SKU1/f.psd', 'In Development', 'Ross', 'Wall'),
    (b||'In Development/Customer Adopted/_NOT APPROVED/Ross/Wall/f.psd', 'In Development', null, null),
    (b||'In Development/Customer Adopted/Ross/PQE8QMVAV01/f.psd', 'In Development', 'Ross', null),
    (b||'In Development/Customer Adopted/Ross/f.psd', 'In Development', 'Ross', null),
    (b||'Concept Approved Designs/Ross/Wall/f.psd', 'Concept Approved Designs', null, null),
    ('Other/Ross/Wall/f.psd', null, null, null),
    -- short names
    (b||'In Dev/Cust Adopted/Ross/Wall/SKU/f.psd', 'In Development', 'Ross', 'Wall'),
    (b||'In Dev/Cust Adopted/Ross/2026/Wall/SKU/f.psd', 'In Development', 'Ross', 'Wall 2026'),
    (b||'In Dev/Customer Adopted/Ross/Wall/f.psd', 'In Development', 'Ross', 'Wall'),
    (b||'In Development/Cust Adopted/Ross/Wall/f.psd', 'In Development', 'Ross', 'Wall'),
    (b||'In Dev/Cust Adopted/_FINISHED/Ross_finished/Wall/SKU/f.psd', 'In Development', 'Ross', 'Wall'),
    (b||'Concept Approved/Ross/Wall/f.psd', 'Concept Approved Designs', null, null),
    (b||'Concept_Approved/Ross/Wall/f.psd', 'Concept Approved Designs', null, null),
    (b||'In Dev/Cust Adopted/_FINISHED/Ross/Wall/SKU/f.psd', 'In Development', 'Ross', 'Wall'),
    -- year folders
    (b||'In Development/Customer Adopted/Ross/2026/Ross Wall 2026/PQE8QMVAV01/f.psd', 'In Development', 'Ross', 'Ross Wall 2026'),
    (b||'In Development/Customer Adopted/Ross/2026/PQE8QMVAV01/f.psd', 'In Development', 'Ross', null),
    (b||'In Development/Customer Adopted/Ross/2026/f.psd', 'In Development', 'Ross', null),
    (b||'In Development/Customer Adopted/Ross/2026', 'In Development', 'Ross', null),
    (b||'In Development/Customer Adopted/_FINISHED/Ross_finished/2025/Wall/f.psd', 'In Development', 'Ross', 'Wall 2025'),
    (b||'In Development/Customer Adopted/Dollar General/2027/Dollar General Harvest Coir/SKU/f.psd', 'In Development', 'Dollar General', 'Dollar General Harvest Coir 2027'),
    -- short customer folder names keep the stored customer (Phase 5, dam.customer_folder_alias)
    (b||'In Dev/Cust Adopted/Desperate/SS24/SKU/f.psd', 'In Development', 'Desperate Signs', 'SS24'),
    (b||'In Development/Customer Adopted/Desperate Signs/SS24/f.psd', 'In Development', 'Desperate Signs', 'SS24'),
    (b||'In Development/Customer Adopted/_FINISHED/Desperate/SS23/f.psd', 'In Development', 'Desperate Signs', 'SS23'),
    (b||'In Development/Customer Adopted/VW/2026/Wall/f.psd', 'In Development', 'Variety Wholesalers', 'Wall 2026'),
    (b||'In Development/Customer Adopted/Variety Wholesalers/2026/Wall/f.psd', 'In Development', 'Variety Wholesalers', 'Wall 2026'),
    (b||'In Development/Customer Adopted/_FINISHED/Sobel/Wall/f.psd', 'In Development', 'Sobel Westex', 'Wall'),
    (b||'In Development/Customer Adopted/_FINISHED/Sobel Westex_finished/Wall/f.psd', 'In Development', 'Sobel Westex', 'Wall'),
    (b||'In Development/Customer Adopted/Aldi/Wall/f.psd', 'In Development', 'Aldi''s', 'Wall'),
    (b||'In Development/Customer Adopted/Amazon/Wall/f.psd', 'In Development', 'Amazon', 'Wall')
  ) v(p, st, cu, pr) loop
    got := public.infer_path_attrs(c.p);
    if got->>'stage' is distinct from c.st or got->>'customer' is distinct from c.cu
       or got->>'program' is distinct from c.pr then
      raise exception 'infer_path_attrs(%) = %, expected % / % / %', c.p, got, c.st, c.cu, c.pr;
    end if;
  end loop;
end $$;

-- The asset and style-group path triggers require the alias table when a path
-- contains a customer. Install the table before replacing infer_path_attrs.
-- The rollback below restores the name after simulating a missing table.
alter table dam.customer_folder_alias rename to customer_folder_alias_missing_test;

do $$
begin
  perform public.infer_path_attrs('Decor/Character Licensed/____New Structure/In Dev/Cust Adopted/VW/Wall/f.psd');
  raise exception 'expected infer_path_attrs to reject a missing customer alias table';
exception when undefined_table then
  if position('dam.customer_folder_alias' in sqlerrm) = 0 then
    raise;
  end if;
end $$;

rollback;
