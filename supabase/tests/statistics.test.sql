-- statistics: the cash closing over a range of days for the "Statistiche" page
-- (SPEC-statistics.md). Administrators only. Fake data only.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users (id, email) values
  ('00000000-0000-4000-c900-000000000001', 'stats.operator@example.com'),
  ('00000000-0000-4000-c900-000000000002', 'stats.nobody@example.com'),
  ('00000000-0000-4000-c900-000000000003', 'stats.admin@example.com');
select private.add_operator('stats.operator@example.com', 'Operatore Statistiche', 'operator');
select private.add_operator('stats.admin@example.com', 'Admin Statistiche', 'admin');

-- Fake closings: 1999-12-31 (the day before the range), 2000-01-01 and 2000-01-03, one removed
-- expense that must not show.
insert into app.cash_days (day, fund_cents, corrispettivi_cents, card_cents, created_by, updated_by)
select fake.day, fake.fund, fake.corr, fake.card, admin.id, admin.id
from (values
  (date '1999-12-31', 10000, 50000, 20000),
  (date '2000-01-01', 30000, 60000, 25000),
  (date '2000-01-03', 31000, 40000, 10000),
  (date '2000-02-01', 1000, 1000, 0)
) as fake (day, fund, corr, card)
cross join (select id from app.operators where name = 'Admin Statistiche') as admin;
insert into app.cash_expenses (id, day, entity_id, description, amount_cents, created_by, updated_by)
select fake.id, fake.day, fake.entity, fake.description, fake.amount, admin.id, admin.id
from (values
  ('cf000000-0000-4000-8000-000000000001'::uuid, date '1999-12-31',
    'ce000000-0000-4000-8000-000000000001'::uuid, null, 1500),
  ('cf000000-0000-4000-8000-000000000002'::uuid, date '2000-01-01', null, 'Lampadine', 800),
  ('cf000000-0000-4000-8000-000000000003'::uuid, date '2000-01-03',
    'ce000000-0000-4000-8000-000000000004'::uuid, null, 5000),
  ('cf000000-0000-4000-8000-000000000004'::uuid, date '2000-01-03',
    'ce000000-0000-4000-8000-000000000002'::uuid, null, 999)
) as fake (id, day, entity, description, amount)
cross join (select id from app.operators where name = 'Admin Statistiche') as admin;
update app.cash_expenses
set removed_at = now(), removed_by = (select id from app.operators where name = 'Admin Statistiche')
where id = 'cf000000-0000-4000-8000-000000000004';

-- Who can read ----------------------------------------------------------------------------------
set local role authenticated;

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-c900-000000000002","role":"authenticated"}', true);
select throws_ok($$select app.get_cash_range(date '2000-01-01', date '2000-01-31')$$, '42501',
  'Only an admin can see the statistics', 'an account without an operator is refused');

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-c900-000000000001","role":"authenticated"}', true);
select throws_ok($$select app.get_cash_range(date '2000-01-01', date '2000-01-31')$$, '42501',
  'Only an admin can see the statistics', 'an operator (not an admin) is refused');

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-c900-000000000003","role":"authenticated"}', true);

-- What it answers -------------------------------------------------------------------------------
select is(
  (select jsonb_agg(d->>'day') from jsonb_array_elements(
    app.get_cash_range(date '2000-01-01', date '2000-01-31')->'days') d),
  '["1999-12-31", "2000-01-01", "2000-01-03"]'::jsonb,
  'the days of the range, plus the day before it, in order');
select is(
  app.get_cash_range(date '2000-01-01', date '2000-01-31')->'days'->1,
  '{"day":"2000-01-01","fund_cents":30000,"corrispettivi_cents":60000,"card_cents":25000}'::jsonb,
  'a day carries the three values entered');
select is(
  (select jsonb_agg(e->'amount_cents') from jsonb_array_elements(
    app.get_cash_range(date '2000-01-01', date '2000-01-31')->'expenses') e),
  '[1500, 800, 5000]'::jsonb,
  'the active expenses of the same days, removed ones left out');
select is(
  app.get_cash_range(date '2000-01-01', date '2000-01-31')->'expenses'->1,
  '{"day":"2000-01-01","entity_id":null,"description":"Lampadine","amount_cents":800}'::jsonb,
  'an Altro expense carries its description');
select ok(
  jsonb_array_length(app.get_cash_range(date '2000-01-01', date '2000-01-31')->'entities') >= 5,
  'every entity comes with the range');
select is(
  app.get_cash_range(date '2000-01-01', date '2000-01-31')->>'first', '1970-01-01',
  'first is the first day with a closing overall');
select ok(
  app.get_cash_range(date '2000-01-01', date '2000-01-31')->>'last' >= '2000-02-01',
  'last is the last day with a closing overall');
select is(
  jsonb_array_length(app.get_cash_range(date '2001-01-01', date '2001-01-31')->'days'), 0,
  'a range without closings answers no days');

-- Malformed ranges ------------------------------------------------------------------------------
select throws_ok($$select app.get_cash_range(date '2000-02-01', date '2000-01-01')$$, '22023',
  null, 'to before from is refused');
select throws_ok($$select app.get_cash_range(date '2000-01-01', date '2001-12-31')$$, '22023',
  null, 'more than 400 days is refused');

select * from finish();
rollback;
