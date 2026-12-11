-- Development seed. Fake data only: this repository is public, never put real
-- customer data here.

-- Fake accounts for local development, E2E and integration tests.
-- Password for all: password-di-prova. recupero@example.com is reserved to e2e/password.spec.ts,
-- which changes its password: no other test signs in with it.
-- tablet-kiosk: pin@example.com is reserved to the E2E that sets a PIN from the phone (it starts
-- without one); cassa@example.com is the till tablet (device account) and cassa-blocco@example.com
-- a second tablet reserved to the E2E of the 5-wrong-PIN lock, so the lock never stops other tests;
-- cassa-pin@example.com a third tablet reserved to the E2E of the PIN set from the phone, so its
-- cashier never replaces the one of the tests on cassa@example.com running at the same time;
-- cassa-layout@example.com a fourth tablet reserved to the E2E of the 1280×800 layouts, likewise;
-- cassa-card@example.com a sixth tablet reserved to the E2E of «Card non attiva» from the USB
-- reader (customers-v2), with an admin at its till.
-- operators: disattiva@example.com "Disattiva Prova" and ruolo@example.com "Ruolo Prova" (operators)
-- and admin-operatori@example.com "Admin Operatori" (admin) are reserved to the E2E of the Operatori
-- screen, which deactivate them or change their role and restore them; cassa-operatori@example.com
-- a fifth tablet reserved to its tablet E2E, with turno@example.com "Turno Prova" (an operator with a
-- PIN, deactivated while at that till and reactivated) and nuovo@example.com "Nuovo Prova" (an
-- operator who never sets a PIN). No other test uses them.
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change, email_change_token_new
)
select
  '00000000-0000-0000-0000-000000000000', id, 'authenticated', 'authenticated', email,
  extensions.crypt('password-di-prova', extensions.gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', ''
from (values
  ('11111111-1111-4111-8111-111111111111'::uuid, 'admin@example.com'),
  ('22222222-2222-4222-8222-222222222222'::uuid, 'operatore@example.com'),
  ('33333333-3333-4333-8333-333333333333'::uuid, 'recupero@example.com'),
  ('44444444-4444-4444-8444-444444444444'::uuid, 'pin@example.com'),
  ('55555555-5555-4555-8555-555555555555'::uuid, 'cassa@example.com'),
  ('66666666-6666-4666-8666-666666666666'::uuid, 'cassa-blocco@example.com'),
  ('77777777-7777-4777-8777-777777777777'::uuid, 'cassa-pin@example.com'),
  ('88888888-8888-4888-8888-888888888888'::uuid, 'cassa-layout@example.com'),
  ('99999999-9999-4999-8999-999999999999'::uuid, 'disattiva@example.com'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, 'ruolo@example.com'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid, 'admin-operatori@example.com'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc'::uuid, 'cassa-operatori@example.com'),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd'::uuid, 'turno@example.com'),
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'::uuid, 'nuovo@example.com'),
  ('abababab-abab-4bab-8bab-abababababab'::uuid, 'cassa-card@example.com')
) as fake (id, email);

insert into auth.identities (
  id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at
)
select
  gen_random_uuid(), id, id::text, 'email',
  jsonb_build_object('sub', id::text, 'email', email, 'email_verified', true),
  now(), now(), now()
from auth.users
where email in ('admin@example.com', 'operatore@example.com', 'recupero@example.com',
                'pin@example.com', 'cassa@example.com', 'cassa-blocco@example.com',
                'cassa-pin@example.com', 'cassa-layout@example.com', 'disattiva@example.com',
                'ruolo@example.com', 'admin-operatori@example.com', 'cassa-operatori@example.com',
                'turno@example.com', 'nuovo@example.com', 'cassa-card@example.com');

select private.add_operator('admin@example.com', 'Admin Prova', 'admin');
select private.add_operator('operatore@example.com', 'Operatore Prova', 'operator');
select private.add_operator('recupero@example.com', 'Recupero Prova', 'operator');
select private.add_operator('pin@example.com', 'Pin Prova', 'operator');
select private.add_operator('disattiva@example.com', 'Disattiva Prova', 'operator');
select private.add_operator('ruolo@example.com', 'Ruolo Prova', 'operator');
select private.add_operator('admin-operatori@example.com', 'Admin Operatori', 'admin');
select private.add_operator('turno@example.com', 'Turno Prova', 'operator');
select private.add_operator('nuovo@example.com', 'Nuovo Prova', 'operator');

-- Device accounts (tablet-kiosk): no cashier, unlocked.
select private.add_device('cassa@example.com', 'Tablet cassa');
select private.add_device('cassa-blocco@example.com', 'Tablet blocco');
select private.add_device('cassa-pin@example.com', 'Tablet cambio PIN');
select private.add_device('cassa-layout@example.com', 'Tablet layout');
select private.add_device('cassa-operatori@example.com', 'Tablet operatori');
select private.add_device('cassa-card@example.com', 'Tablet card non attiva');

-- Fake till PINs (tablet-kiosk), stored as set_my_pin stores them (bcrypt, cost 8):
-- Admin Prova 2468, Operatore Prova 1357, Recupero Prova 8024, Disattiva Prova 3579,
-- Ruolo Prova 4680, Admin Operatori 9753, Turno Prova 8642. Pin Prova and Nuovo Prova have none.
insert into private.operator_pins (operator_id, pin_hash)
select o.id, extensions.crypt(fake.pin, extensions.gen_salt('bf', 8))
from (values
  ('Admin Prova', '2468'),
  ('Operatore Prova', '1357'),
  ('Recupero Prova', '8024'),
  ('Disattiva Prova', '3579'),
  ('Ruolo Prova', '4680'),
  ('Admin Operatori', '9753'),
  ('Turno Prova', '8642')
) as fake (name, pin)
join app.operators o on o.name = fake.name;

-- Fake customers (customers module): invented names, invented @example.com emails; two
-- customers without an email (it is optional, SPEC-customers-v2 point 2).
insert into app.customers (id, name, email, privacy_consent_at, notes, created_by, create_operation_id)
select
  fake.id, fake.name, fake.email, now(), fake.notes,
  (select id from app.operators where name = 'Admin Prova'), fake.operation_id
from (values
  ('c0000000-0000-4000-8000-000000000001'::uuid, 'Giulia Bianchi', 'giulia.bianchi@example.com',
   'Cappuccino d''orzo', 'c1000000-0000-4000-8000-000000000001'::uuid),
  ('c0000000-0000-4000-8000-000000000002'::uuid, 'Marco Esposito', 'marco.esposito@example.com', null,
   'c1000000-0000-4000-8000-000000000002'::uuid),
  ('c0000000-0000-4000-8000-000000000003'::uuid, 'Anna Ferrari', null, null,
   'c1000000-0000-4000-8000-000000000003'::uuid),
  ('c0000000-0000-4000-8000-000000000004'::uuid, 'Luca Romano', null, null,
   'c1000000-0000-4000-8000-000000000004'::uuid),
  ('c0000000-0000-4000-8000-000000000005'::uuid, 'Sara Colombo', 'sara.colombo@example.com',
   'Senza lattosio', 'c1000000-0000-4000-8000-000000000005'::uuid)
) as fake (id, name, email, notes, operation_id);

-- Fake rewards (rewards module): the catalogue of the "Catalogo premi" wireframe.
-- The ledger E2E relies on them: tests never modify these rows.
insert into app.rewards (id, name, points, active, created_by, updated_by)
select
  fake.id, fake.name, fake.points, fake.active, admin.id, admin.id
from (values
  ('e0000000-0000-4000-8000-000000000001'::uuid, 'Caffè', 50, true),
  ('e0000000-0000-4000-8000-000000000002'::uuid, 'Cornetto e cappuccino', 100, true),
  ('e0000000-0000-4000-8000-000000000003'::uuid, 'Dolce del giorno', 120, false),
  ('e0000000-0000-4000-8000-000000000004'::uuid, 'Colazione per due', 180, true),
  ('e0000000-0000-4000-8000-000000000005'::uuid, 'Aperitivo', 200, true)
) as fake (id, name, points, active)
cross join (select id from app.operators where name = 'Admin Prova') as admin;

-- Fake card (cards module): an invented uid on a fake customer, its link not written.
-- No token here: the repository is public. Tests never modify this row.
insert into app.cards (id, uid, customer_id, associated_by)
select
  'ca000000-0000-4000-8000-000000000001'::uuid, '04AABBCCDDEE01',
  'c0000000-0000-4000-8000-000000000003'::uuid, admin.id
from (select id from app.operators where name = 'Admin Prova') as admin;

-- Fake cash entities (cash-closing): invented suppliers and people of the bar. The real names
-- of the sheet go only into the production database (SPEC-cash-closing point 5). Same created_at:
-- the columns of the export follow the id, in the order below. Tests never modify these rows.
insert into app.cash_entities (id, kind, name, created_by, updated_by)
select fake.id, fake.kind, fake.name, admin.id, admin.id
from (values
  ('ce000000-0000-4000-8000-000000000001'::uuid, 'supplier', 'Forno Prova'),
  ('ce000000-0000-4000-8000-000000000002'::uuid, 'supplier', 'Caseificio Prova'),
  ('ce000000-0000-4000-8000-000000000003'::uuid, 'supplier', 'Bibite Prova'),
  ('ce000000-0000-4000-8000-000000000004'::uuid, 'person', 'Barista Uno'),
  ('ce000000-0000-4000-8000-000000000005'::uuid, 'person', 'Barista Due')
) as fake (id, kind, name)
cross join (select id from app.operators where name = 'Admin Prova') as admin;

-- One fake closing far in the past (1970, a day no test writes), so every cash table has a row:
-- the access tests read 0 rows as "hidden", never as "empty" (tests/integration/tablet-kiosk.test.ts).
insert into app.cash_days (day, fund_cents, created_by, updated_by)
select date '1970-01-01', 10000, admin.id, admin.id
from (select id from app.operators where name = 'Admin Prova') as admin;
insert into app.cash_expenses (id, day, entity_id, amount_cents, created_by, updated_by)
select 'ce100000-0000-4000-8000-000000000001'::uuid, date '1970-01-01',
  'ce000000-0000-4000-8000-000000000001'::uuid, 500, admin.id, admin.id
from (select id from app.operators where name = 'Admin Prova') as admin;
insert into app.cash_audit (day, field, after_value, operator_id)
select date '1970-01-01', 'fund', '10000', admin.id
from (select id from app.operators where name = 'Admin Prova') as admin;
insert into app.cash_operations (operation_id, kind, target, operator_id)
select 'ce200000-0000-4000-8000-000000000001'::uuid, 'set_day_value', '1970-01-01:fund', admin.id
from (select id from app.operators where name = 'Admin Prova') as admin;

-- One fake sales report far in the past (1970, a day no test writes), so every sales table has a
-- row: the access tests read 0 rows as "hidden", never as "empty" (SPEC-sales).
insert into app.sales_days (day, total_cents, orders, report_hash, file_name, uploaded_by)
select date '1970-01-01', 1000, 2, 'seed', 'seed.xls', admin.id
from (select id from app.operators where name = 'Admin Prova') as admin;
insert into app.sales_departments (day, level, name, revenue_cents, items, orders)
values (date '1970-01-01', 'department', 'REPARTO PROVA', 1000, 3, 2);
insert into app.sales_payments (day, method, transactions, total_cents)
values (date '1970-01-01', 'CONTANTI PROVA', 2, 1000);
insert into app.sales_channels (day, name, orders, revenue_cents)
values (date '1970-01-01', 'Banco', 2, 1000);
insert into app.sales_products (day, position, name, quantity, revenue_cents)
values (date '1970-01-01', 1, 'PRODOTTO PROVA', 3, 1000);
insert into app.sales_uploads (day, status, report_hash, file_name, operator_id)
select date '1970-01-01', 'created', 'seed', 'seed.xls', admin.id
from (select id from app.operators where name = 'Admin Prova') as admin;
