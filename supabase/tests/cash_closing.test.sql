-- cash-closing: the daily cash closing, its entities, its history and the access rules
-- (SPEC-cash-closing.md). Every active operator has the same rights. Fake data only.
begin;
create extension if not exists pgtap with schema extensions;
select plan(67);

insert into auth.users (id, email) values
  ('00000000-0000-4000-c500-000000000001', 'cash.admin@example.com'),
  ('00000000-0000-4000-c500-000000000002', 'cash.operator@example.com'),
  ('00000000-0000-4000-c500-000000000003', 'cash.nobody@example.com');
select private.add_operator('cash.admin@example.com', 'Admin Chiusura', 'admin');
select private.add_operator('cash.operator@example.com', 'Operatore Chiusura', 'operator');

-- Structure and privileges ---------------------------------------------------------------
select has_table('app', 'cash_entities', 'app.cash_entities exists');
select has_table('app', 'cash_days', 'app.cash_days exists');
select has_table('app', 'cash_expenses', 'app.cash_expenses exists');
select has_table('app', 'cash_audit', 'app.cash_audit exists');
select is(
  (select count(*)::int from pg_class
   where oid in ('app.cash_entities'::regclass, 'app.cash_days'::regclass,
     'app.cash_expenses'::regclass, 'app.cash_audit'::regclass, 'app.cash_operations'::regclass)
     and relrowsecurity),
  5,
  'RLS is enabled on every cash table'
);
select is(
  (select pg_get_indexdef('app.cash_entities_name_key'::regclass)),
  'CREATE UNIQUE INDEX cash_entities_name_key ON app.cash_entities USING btree (lower(name))',
  'entity names are unique regardless of case'
);
select is(
  array(
    select t || ':' || p
    from unnest(array['app.cash_entities', 'app.cash_days', 'app.cash_expenses', 'app.cash_audit',
      'app.cash_operations']) t
    cross join unnest(array['insert', 'update', 'delete', 'truncate']) p
    where has_table_privilege('authenticated', t, p) or has_table_privilege('anon', t, p)
  ),
  array[]::text[],
  'no API role writes a cash table directly'
);
select is(
  array(
    select t
    from unnest(array['app.cash_entities', 'app.cash_days', 'app.cash_expenses', 'app.cash_audit',
      'app.cash_operations']) t
    where has_table_privilege('service_role', t, 'delete')
      or has_table_privilege('service_role', t, 'truncate')
  ),
  array[]::text[],
  'not even service_role deletes from a cash table'
);
select ok(
  not has_table_privilege('authenticated', 'app.cash_operations', 'select'),
  'authenticated cannot read app.cash_operations'
);
select ok(
  not has_table_privilege('anon', 'app.cash_days', 'select'),
  'anon has no select on app.cash_days'
);
select is(
  array(
    select f from unnest(array[
      'app.get_cash_day(date)', 'app.get_cash_month(date)',
      'app.set_cash_day_value(uuid, date, text, int)',
      'app.add_cash_expense(uuid, date, uuid, text, int)',
      'app.update_cash_expense(uuid, uuid, int, text)', 'app.remove_cash_expense(uuid, uuid)',
      'app.create_cash_entity(uuid, text, text)', 'app.rename_cash_entity(uuid, text)',
      'app.set_cash_entity_active(uuid, boolean)']) f
    where not has_function_privilege('authenticated', f, 'execute')
      or has_function_privilege('anon', f, 'execute')
  ),
  array[]::text[],
  'every cash RPC is executable by authenticated and not by anon'
);
select is(
  (select count(*)::int from pg_proc
   where pronamespace = 'app'::regnamespace and proname ~ '^(delete|drop)_cash'),
  0,
  'no function deletes cash rows'
);

-- Not an operator ----------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-c500-000000000003","role":"authenticated"}', true);
select throws_ok($$select app.get_cash_day((now() at time zone 'Europe/Rome')::date)$$, '42501', null,
  'a user without an operator profile cannot read a day');
select throws_ok(
  $$select app.set_cash_day_value(gen_random_uuid(), (now() at time zone 'Europe/Rome')::date, 'fund', 100)$$, '42501', null,
  'a user without an operator profile cannot write a day');
select throws_ok(
  $$select app.create_cash_entity(gen_random_uuid(), 'supplier', 'Nessuno Prova')$$, '42501', null,
  'a user without an operator profile cannot add an entity');
select is((select count(*)::int from app.cash_entities), 0,
  'a user without an operator profile reads no entity');

-- Entities: an operator (not an admin) manages them -------------------------------------------
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-c500-000000000002","role":"authenticated"}', true);
select is(
  (app.create_cash_entity('00000000-0000-4000-c600-000000000001', 'supplier', '  Forno Test  ')).name,
  'Forno Test',
  'an operator adds a supplier, trimmed'
);
select is(
  (app.create_cash_entity('00000000-0000-4000-c600-000000000001', 'person', 'Altro nome')).name,
  'Forno Test',
  'a resent creation returns the first row unchanged'
);
select is(
  (app.create_cash_entity('00000000-0000-4000-c600-000000000002', 'person', 'Persona Test')).kind,
  'person',
  'an operator adds a person'
);
select throws_ok(
  $$select app.create_cash_entity(gen_random_uuid(), 'supplier', 'forno test')$$, '23505', null,
  'a name already taken, in another case, is refused');
select throws_ok(
  $$select app.create_cash_entity(gen_random_uuid(), 'customer', 'Tipo Test')$$, '23514', null,
  'an unknown kind is refused');
select throws_ok(
  $$select app.create_cash_entity(gen_random_uuid(), 'supplier', '   ')$$, '23514', null,
  'an empty name is refused');
select is(
  (app.rename_cash_entity('00000000-0000-4000-c600-000000000001', 'Forno Nuovo Test')).name,
  'Forno Nuovo Test',
  'an operator renames an entity'
);
select throws_ok(
  $$select app.rename_cash_entity(gen_random_uuid(), 'Chi Test')$$, 'P0002', null,
  'renaming a missing entity answers P0002');
select is(
  (app.create_cash_entity('00000000-0000-4000-c600-000000000003', 'supplier', 'Spento Test')).active,
  true,
  'a new entity is active'
);
select is(
  (app.set_cash_entity_active('00000000-0000-4000-c600-000000000003', false)).active,
  false,
  'an operator deactivates an entity'
);

-- Day values ---------------------------------------------------------------------------------
select is(
  (app.set_cash_day_value('00000000-0000-4000-c700-000000000001', (now() at time zone 'Europe/Rome')::date - 1, 'fund', 194000)
    ->> 'fund_cents')::int,
  194000,
  'an operator sets the Fondo, creating the day'
);
select is(
  (app.set_cash_day_value('00000000-0000-4000-c700-000000000002', (now() at time zone 'Europe/Rome')::date - 1,
    'corrispettivi', 44310) ->> 'corrispettivi_cents')::int,
  44310,
  'an operator sets the Corrispettivi'
);
select is(
  (app.set_cash_day_value('00000000-0000-4000-c700-000000000003', (now() at time zone 'Europe/Rome')::date - 1, 'card', 24480)
    ->> 'card_cents')::int,
  24480,
  'an operator sets the Carte'
);
select is(
  (select count(*)::int from app.cash_audit where day = (now() at time zone 'Europe/Rome')::date - 1),
  3,
  'each new value writes one history row'
);
select is(
  (app.set_cash_day_value('00000000-0000-4000-c700-000000000003', (now() at time zone 'Europe/Rome')::date - 1, 'card', 99999)
    ->> 'card_cents')::int,
  24480,
  'a resent operation changes nothing, even with other values'
);
select is(
  (select count(*)::int from app.cash_audit where day = (now() at time zone 'Europe/Rome')::date - 1),
  3,
  'a resent operation writes no history'
);
select throws_ok(
  $$select app.set_cash_day_value('00000000-0000-4000-c700-000000000003', (now() at time zone 'Europe/Rome')::date - 1,
    'fund', 1)$$,
  'EK004', null,
  'an operation_id used for another value is refused');
select lives_ok(
  $$select app.set_cash_day_value(gen_random_uuid(), (now() at time zone 'Europe/Rome')::date + 1, 'fund', 100)$$,
  'tomorrow can be written (the next morning''s Fondo, set the evening before)');
select throws_ok(
  $$select app.set_cash_day_value(gen_random_uuid(), (now() at time zone 'Europe/Rome')::date + 2, 'fund', 100)$$,
  'EK001', null,
  'a day after tomorrow is refused');
select throws_ok(
  $$select app.set_cash_day_value(gen_random_uuid(), (now() at time zone 'Europe/Rome')::date - 1, 'totale', 100)$$,
  '22023', null,
  'an unknown field is refused');
select throws_ok(
  $$select app.set_cash_day_value(gen_random_uuid(), (now() at time zone 'Europe/Rome')::date - 1, 'fund', -1)$$,
  '23514', null,
  'a negative value is refused');
select throws_ok(
  $$select app.set_cash_day_value(null, (now() at time zone 'Europe/Rome')::date - 1, 'fund', 1)$$,
  '22023', null,
  'an operation without operation_id is refused');
select is(
  (app.set_cash_day_value(gen_random_uuid(), (now() at time zone 'Europe/Rome')::date - 1, 'fund', 194000)
    ->> 'fund_cents')::int,
  194000,
  'setting the same value again is accepted'
);
select is(
  (select count(*)::int from app.cash_audit where day = (now() at time zone 'Europe/Rome')::date - 1),
  3,
  'an unchanged value writes no history'
);

-- Expenses -----------------------------------------------------------------------------------
select is(
  jsonb_array_length(app.add_cash_expense('00000000-0000-4000-c800-000000000001', (now() at time zone 'Europe/Rome')::date - 1,
    '00000000-0000-4000-c600-000000000001', 'ignorata', 700) -> 'expenses'),
  1,
  'an operator adds an expense to a supplier'
);
select is(
  (select description from app.cash_expenses where id = '00000000-0000-4000-c800-000000000001'),
  null,
  'the description of an entity expense is not stored'
);
select is(
  jsonb_array_length(app.add_cash_expense('00000000-0000-4000-c800-000000000001', (now() at time zone 'Europe/Rome')::date - 1,
    '00000000-0000-4000-c600-000000000001', null, 700) -> 'expenses'),
  1,
  'a resent expense is recorded once'
);
select is(
  jsonb_array_length(app.add_cash_expense('00000000-0000-4000-c800-000000000002', (now() at time zone 'Europe/Rome')::date - 1,
    '00000000-0000-4000-c600-000000000001', null, 4400) -> 'expenses'),
  2,
  'two expenses of the same entity on the same day are allowed'
);
select is(
  (app.add_cash_expense('00000000-0000-4000-c800-000000000003', (now() at time zone 'Europe/Rome')::date - 1, null,
    ' Ferramenta ', 250) -> 'expenses' -> 2 ->> 'description'),
  'Ferramenta',
  'an Altro expense keeps its trimmed description'
);
select throws_ok(
  $$select app.add_cash_expense(gen_random_uuid(), (now() at time zone 'Europe/Rome')::date - 1, null, '  ', 250)$$,
  '23514', null,
  'an Altro expense without description is refused');
select throws_ok(
  $$select app.add_cash_expense(gen_random_uuid(), (now() at time zone 'Europe/Rome')::date - 1,
    '00000000-0000-4000-c600-000000000003', null, 250)$$,
  'EK002', null,
  'an expense to a deactivated entity is refused');
select throws_ok(
  $$select app.add_cash_expense(gen_random_uuid(), (now() at time zone 'Europe/Rome')::date - 1,
    '00000000-0000-4000-c600-000000000001', null, 0)$$,
  '23514', null,
  'an expense of 0 cents is refused');
select throws_ok(
  $$select app.add_cash_expense(gen_random_uuid(), (now() at time zone 'Europe/Rome')::date + 2, null, 'Dopodomani', 100)$$,
  'EK001', null,
  'an expense after tomorrow is refused');

-- An admin corrects the operator's expense the day after: the history shows who and when.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-c500-000000000001","role":"authenticated"}', true);
select is(
  (app.update_cash_expense('00000000-0000-4000-c900-000000000001',
    '00000000-0000-4000-c800-000000000002', 4000, null) -> 'expenses' -> 1 ->> 'amount_cents')::int,
  4000,
  'an expense amount is corrected'
);
select is(
  (select array[before_value, after_value, o.name]
   from app.cash_audit a join app.operators o on o.id = a.operator_id
   where a.expense_id = '00000000-0000-4000-c800-000000000002' and a.field = 'expense_amount'),
  array['4400', '4000', 'Admin Chiusura'],
  'the correction is in the history with before, after and author'
);
select is(
  (app.get_cash_day((now() at time zone 'Europe/Rome')::date - 1) -> 'audit' -> 0 ->> 'label'),
  'Forno Nuovo Test',
  'the history names the expense by its entity'
);
select is(
  (app.update_cash_expense(gen_random_uuid(), '00000000-0000-4000-c800-000000000003', 300,
    'Ferramenta centro') -> 'expenses' -> 2 ->> 'description'),
  'Ferramenta centro',
  'an Altro description is corrected'
);
select is(
  jsonb_array_length(app.remove_cash_expense('00000000-0000-4000-c900-000000000002',
    '00000000-0000-4000-c800-000000000003') -> 'expenses'),
  2,
  'a removed expense leaves the day'
);
select isnt(
  (select removed_at from app.cash_expenses where id = '00000000-0000-4000-c800-000000000003'),
  null,
  'a removed expense is kept, marked removed'
);
select is(
  jsonb_array_length(app.remove_cash_expense('00000000-0000-4000-c900-000000000002',
    '00000000-0000-4000-c800-000000000003') -> 'expenses'),
  2,
  'a resent removal is accepted'
);
select throws_ok(
  $$select app.remove_cash_expense(gen_random_uuid(), '00000000-0000-4000-c800-000000000003')$$,
  'EK003', null,
  'removing it again with a new operation is refused');
select throws_ok(
  $$select app.update_cash_expense(gen_random_uuid(), '00000000-0000-4000-c800-000000000003', 1,
    'x')$$,
  'EK003', null,
  'a removed expense cannot be changed');
select throws_ok(
  $$select app.remove_cash_expense(gen_random_uuid(), gen_random_uuid())$$, 'P0002', null,
  'removing a missing expense answers P0002');

-- Reads: the day, the day before and the month ------------------------------------------------
select is(
  (app.get_cash_day((now() at time zone 'Europe/Rome')::date - 1) -> 'expenses' -> 0 ->> 'entity_name'),
  'Forno Nuovo Test',
  'an expense shows the entity''s current name'
);
select is(
  (app.get_cash_day((now() at time zone 'Europe/Rome')::date) -> 'previous'),
  jsonb_build_object('fund_cents', 194000, 'corrispettivi_cents', 44310, 'card_cents', 24480,
    'expenses_cents', 4700),
  'the next day reads the previous day''s values and active expenses'
);
select is(
  (app.get_cash_day((now() at time zone 'Europe/Rome')::date) ->> 'exists')::boolean,
  false,
  'a day without a closing exists = false'
);
select is(
  (app.get_cash_day((now() at time zone 'Europe/Rome')::date - 2) -> 'previous'),
  'null'::jsonb,
  'a day after no closing has previous = null'
);
select is(
  jsonb_array_length(app.get_cash_month((now() at time zone 'Europe/Rome')::date - 1) -> 'expenses'),
  2,
  'the month lists the active expenses only'
);
select is(
  (select array_agg(e ->> 'name' order by ord)
   from jsonb_array_elements(app.get_cash_month((now() at time zone 'Europe/Rome')::date) -> 'entities')
     with ordinality as x(e, ord)
   where e ->> 'name' like '%Test'),
  array['Forno Nuovo Test', 'Spento Test', 'Persona Test'],
  'the month lists suppliers before people, in creation order, inactive ones too'
);
select throws_ok($$select app.get_cash_month(null)$$, '22023', null, 'a month is required');

-- Nothing else ----------------------------------------------------------------------------------
reset role;
select is(
  (select count(*)::int from app.cash_operations c
   join app.operators o on o.id = c.operator_id
   where o.name in ('Admin Chiusura', 'Operatore Chiusura')),
  11,
  'every applied operation is recorded once'
);

select * from finish();
rollback;
