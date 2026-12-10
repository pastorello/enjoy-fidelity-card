-- sales: the till's daily reports, their import without duplicates and the dashboard's reads
-- (SPEC-sales.md). Administrators only. Fake data only.
begin;
create extension if not exists pgtap with schema extensions;
select plan(32);

insert into auth.users (id, email) values
  ('00000000-0000-4000-c800-000000000001', 'sales.operator@example.com'),
  ('00000000-0000-4000-c800-000000000002', 'sales.nobody@example.com'),
  ('00000000-0000-4000-c800-000000000003', 'sales.admin@example.com');
select private.add_operator('sales.operator@example.com', 'Operatore Vendite', 'operator');
select private.add_operator('sales.admin@example.com', 'Admin Vendite', 'admin');

-- Start from no report (the seed's 1970 day is put back by the rollback).
delete from app.sales_uploads;
delete from app.sales_products;
delete from app.sales_channels;
delete from app.sales_payments;
delete from app.sales_departments;
delete from app.sales_days;

create temporary table report_fixture (name text primary key, report jsonb) on commit drop;
grant select on report_fixture to authenticated;
insert into report_fixture values
  ('first', jsonb_build_object(
    'day', (now() at time zone 'Europe/Rome')::date - 2,
    'total_cents', 30972, 'orders', 87,
    'departments', jsonb_build_array(
      jsonb_build_object('level', 'department', 'name', 'CAFFETTERIA', 'revenue_cents', 13770,
        'items', 103, 'orders', 65),
      jsonb_build_object('level', 'department', 'name', 'DOLCI', 'revenue_cents', 5850,
        'items', 37, 'orders', 31),
      jsonb_build_object('level', 'group', 'name', 'CAFFETTERIA', 'revenue_cents', 13770,
        'items', 103, 'orders', 65)),
    'payments', jsonb_build_array(
      jsonb_build_object('method', 'ELETTRONICO', 'transactions', 10, 'total_cents', 3310),
      jsonb_build_object('method', 'TOTALE CONTANTI', 'transactions', 77, 'total_cents', 27662)),
    'channels', jsonb_build_array(
      jsonb_build_object('name', 'Banco', 'orders', 87, 'revenue_cents', 30972)),
    'products', jsonb_build_array(
      jsonb_build_object('position', 1, 'name', E'PRODOTTO\nPROVA', 'quantity', 75,
        'revenue_cents', 9310),
      jsonb_build_object('position', 2, 'name', 'CORNETTO PROVA', 'quantity', 30,
        'revenue_cents', 4500)))),
  ('second', jsonb_build_object(
    'day', (now() at time zone 'Europe/Rome')::date - 1,
    'total_cents', 10000, 'orders', 20,
    'departments', '[]'::jsonb, 'payments', '[]'::jsonb, 'channels', '[]'::jsonb,
    'products', jsonb_build_array(
      jsonb_build_object('position', 1, 'name', 'CORNETTO PROVA', 'quantity', 10,
        'revenue_cents', 1500))));

-- Structure and privileges ---------------------------------------------------------------
select is(
  (select count(*)::int from pg_class
   where oid in ('app.sales_days'::regclass, 'app.sales_departments'::regclass,
     'app.sales_payments'::regclass, 'app.sales_channels'::regclass,
     'app.sales_products'::regclass, 'app.sales_uploads'::regclass)
     and relrowsecurity),
  6,
  'RLS is enabled on every sales table'
);
select is(
  array(
    select t || ':' || p
    from unnest(array['app.sales_days', 'app.sales_departments', 'app.sales_payments',
      'app.sales_channels', 'app.sales_products', 'app.sales_uploads']) t
    cross join unnest(array['select', 'insert', 'update', 'delete', 'truncate']) p
    where has_table_privilege('authenticated', t, p) or has_table_privilege('anon', t, p)
  ),
  array[]::text[],
  'no API role reads or writes a sales table directly'
);
select is(
  array(
    select f from unnest(array[
      'app.get_sales_bounds()', 'app.get_sales_range(date, date)',
      'app.import_sales_day(jsonb, text, boolean)']) f
    where not has_function_privilege('authenticated', f, 'execute')
      or has_function_privilege('anon', f, 'execute')
  ),
  array[]::text[],
  'every sales RPC is executable by authenticated and not by anon'
);

-- Not an operator ----------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-c800-000000000002","role":"authenticated"}', true);
select throws_ok($$select app.get_sales_bounds()$$, '42501', null,
  'a user without an operator profile cannot read the bounds');
select throws_ok(
  $$select app.get_sales_range(current_date - 7, current_date)$$, '42501', null,
  'a user without an operator profile cannot read a range');
select throws_ok(
  $$select app.import_sales_day((select report from report_fixture where name = 'first'), 'a.xls', false)$$,
  '42501', null,
  'a user without an operator profile cannot import');

-- An operator who is not an admin ------------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-c800-000000000001","role":"authenticated"}', true);
select throws_ok($$select app.get_sales_bounds()$$, '42501', 'Only an admin can use the sales reports',
  'an operator cannot read the bounds');
select throws_ok(
  $$select app.get_sales_range(current_date - 7, current_date)$$, '42501', null,
  'an operator cannot read a range');
select throws_ok(
  $$select app.import_sales_day((select report from report_fixture where name = 'first'), 'a.xls', false)$$,
  '42501', null,
  'an operator cannot import');

-- Import -------------------------------------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-c800-000000000003","role":"authenticated"}', true);
select is(app.get_sales_bounds(), null, 'no report yet: the bounds are null');
select is(
  app.import_sales_day((select report from report_fixture where name = 'first'), 'a.xls', false)
    ->> 'status',
  'created',
  'an admin imports a new day'
);
select is(
  app.import_sales_day((select report from report_fixture where name = 'first'), 'b.xls', false)
    ->> 'status',
  'unchanged',
  'the same report again changes nothing'
);
select is(
  app.import_sales_day(
    (select jsonb_set(report, '{total_cents}', '31000') from report_fixture where name = 'first'),
    'c.xls', false) ->> 'status',
  'exists',
  'a different report for a stored day is not written without replace'
);
select is(
  (app.get_sales_range((now() at time zone 'Europe/Rome')::date - 2,
    (now() at time zone 'Europe/Rome')::date - 2) -> 'days' -> 0 ->> 'total_cents')::int,
  30972,
  'the stored day keeps its report'
);
select is(
  app.import_sales_day(
    (select jsonb_set(report, '{products}',
      '[{"position":1,"name":"ALTRO PROVA","quantity":1,"revenue_cents":100}]')
     from report_fixture where name = 'first'),
    'd.xls', true) ->> 'status',
  'replaced',
  'with replace, a different report replaces the day'
);
reset role;
select is(
  (select array_agg(name order by position) from app.sales_products
   where day = (now() at time zone 'Europe/Rome')::date - 2),
  array['ALTRO PROVA'],
  'a replaced day keeps only the new products'
);
select is(
  (select array_agg(status order by id) from app.sales_uploads),
  array['created', 'unchanged', 'replaced'],
  'every upload that was stored or recognised is recorded'
);
set local role authenticated;
select is(
  app.import_sales_day((select report from report_fixture where name = 'second'), null, false)
    ->> 'status',
  'created',
  'a second day is imported'
);
select is(
  app.import_sales_day((select report from report_fixture where name = 'first'), 'a.xls', true)
    ->> 'status',
  'replaced',
  'the first report is put back'
);

-- Refusals -----------------------------------------------------------------------------------
select throws_ok(
  $$select app.import_sales_day(
    (select jsonb_set(report, '{day}', to_jsonb((now() at time zone 'Europe/Rome')::date + 1))
     from report_fixture where name = 'first'), 'f.xls', false)$$,
  'ES001', null,
  'a report for a future day is refused');
select throws_ok(
  $$select app.import_sales_day('{"day":"x"}'::jsonb, 'f.xls', false)$$, '22023', null,
  'a day that is not a date is refused');
select throws_ok(
  $$select app.import_sales_day(
    (select report - 'products' from report_fixture where name = 'first'), 'f.xls', false)$$,
  '22023', null,
  'a report without products is refused');
select throws_ok(
  $$select app.import_sales_day(
    (select jsonb_set(jsonb_set(report, '{day}', '"2020-01-01"'), '{products,0,name}', '"  "')
     from report_fixture where name = 'first'), 'f.xls', false)$$,
  '23514', null,
  'an empty product name is refused');
select throws_ok(
  $$select app.import_sales_day(
    (select jsonb_set(jsonb_set(report, '{day}', '"2020-01-01"'), '{departments,1,name}',
      '"CAFFETTERIA"') from report_fixture where name = 'first'), 'f.xls', false)$$,
  '23514', null,
  'a department listed twice is refused');
reset role;
select is(
  (select count(*)::int from app.sales_days where day = '2020-01-01'),
  0,
  'a refused report leaves nothing behind'
);
set local role authenticated;
select throws_ok(
  $$select app.get_sales_range(current_date, current_date - 1)$$, '22023', null,
  'a range that ends before it starts is refused');
select throws_ok(
  $$select app.get_sales_range(current_date - 401, current_date)$$, '22023', null,
  'a range over 400 days is refused');

-- Reads --------------------------------------------------------------------------------------
select is(
  (app.get_sales_bounds() ->> 'count')::int,
  2,
  'the bounds count the stored days'
);
select is(
  app.get_sales_bounds() ->> 'last',
  ((now() at time zone 'Europe/Rome')::date - 1)::text,
  'the last day is the latest report'
);
select is(
  jsonb_array_length(app.get_sales_range((now() at time zone 'Europe/Rome')::date - 7,
    (now() at time zone 'Europe/Rome')::date) -> 'days'),
  2,
  'a range lists its stored days'
);
select is(
  (select p from jsonb_array_elements(app.get_sales_range((now() at time zone 'Europe/Rome')::date - 7,
    (now() at time zone 'Europe/Rome')::date) -> 'products') p where p ->> 'name' = 'CORNETTO PROVA'),
  '{"name":"CORNETTO PROVA","quantity":40,"revenue_cents":6000,"days":2}'::jsonb,
  'products are summed over the range by name'
);
select is(
  app.get_sales_range((now() at time zone 'Europe/Rome')::date - 2,
    (now() at time zone 'Europe/Rome')::date - 2) -> 'days' -> 0 ->> 'uploaded_by',
  'Admin Vendite',
  'a day says who uploaded it'
);

select * from finish();
rollback;
