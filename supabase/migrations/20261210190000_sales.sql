-- sales V1 (docs/specs/SPEC-sales.md): the till's daily sales reports ("Statistiche Vendite"),
-- uploaded from the app and read by the sales dashboard. One report per calendar day: the same
-- report uploaded again changes nothing, a different one replaces the stored day only when asked.
-- Administrators only (owner decision 2026-12-10): an operator, or a till tablet with an operator
-- at the cash desk, is refused.
-- Amounts are integer cents. Tables are read and written only through the RPCs below.
-- Errcodes: 42501 not an administrator · 22023 missing or malformed argument · 23514 value out of
-- range · ES001 future day.

-- Tables -------------------------------------------------------------------------------------

create table app.sales_days (
  day date primary key,
  total_cents int not null check (total_cents between -99999999 and 999999999),
  orders int not null check (orders between 0 and 999999),
  -- md5 of the report as sent (jsonb text is canonical): the same report is recognised.
  report_hash text not null,
  file_name text check (length(file_name) <= 200),
  uploaded_at timestamptz not null default now(),
  uploaded_by uuid not null references app.operators (id)
);

comment on table app.sales_days is
  'One till sales report per day (Europe/Rome). Written only by app.import_sales_day.';

create index sales_days_uploaded_by_idx on app.sales_days (uploaded_by);

-- "Statistiche per Reparto" (level department) and "per Gruppo di reparti" (level group).
create table app.sales_departments (
  day date not null references app.sales_days (day),
  level text not null check (level in ('department', 'group')),
  name text not null check (length(name) between 1 and 100),
  revenue_cents int not null check (revenue_cents between -99999999 and 999999999),
  items numeric(12, 3) not null check (items >= 0),
  orders int not null check (orders >= 0),
  primary key (day, level, name)
);

create table app.sales_payments (
  day date not null references app.sales_days (day),
  method text not null check (length(method) between 1 and 100),
  transactions int not null check (transactions >= 0),
  total_cents int not null check (total_cents between -99999999 and 999999999),
  primary key (day, method)
);

-- "Statistiche per tipo vendita": orders and takings by kind of sale (Banco, Tavolo, ...).
create table app.sales_channels (
  day date not null references app.sales_days (day),
  name text not null check (length(name) between 1 and 100),
  orders int not null check (orders >= 0),
  revenue_cents int not null check (revenue_cents between -99999999 and 999999999),
  primary key (day, name)
);

-- The products, in the report's order (by quantity).
create table app.sales_products (
  day date not null references app.sales_days (day),
  position int not null check (position between 1 and 10000),
  name text not null check (length(name) between 1 and 200),
  quantity numeric(12, 3) not null,
  revenue_cents int not null check (revenue_cents between -99999999 and 999999999),
  primary key (day, position)
);

create index sales_products_name_idx on app.sales_products (name, day);

-- Who uploaded what, and what it did: kept also when a day is replaced.
create table app.sales_uploads (
  id bigint generated always as identity primary key,
  day date not null,
  status text not null check (status in ('created', 'replaced', 'unchanged')),
  report_hash text not null,
  file_name text,
  operator_id uuid not null references app.operators (id),
  at timestamptz not null default now()
);

create index sales_uploads_day_idx on app.sales_uploads (day, at);
create index sales_uploads_operator_idx on app.sales_uploads (operator_id);

-- No API role reads or writes these tables directly: only the RPCs below.
revoke all
  on app.sales_days, app.sales_departments, app.sales_payments, app.sales_channels,
     app.sales_products, app.sales_uploads
  from authenticated, anon;
-- service_role never deletes the record of the uploads.
revoke delete, truncate on app.sales_uploads from service_role;

-- Internal helpers ----------------------------------------------------------------------------

-- The acting administrator (on a till tablet, an admin cashier), or 42501.
create function private.sales_author()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_author uuid := private.acting_operator_id();
begin
  if v_author is null or not private.is_admin() then
    raise exception 'Only an admin can use the sales reports' using errcode = '42501';
  end if;
  return v_author;
end;
$$;

revoke execute on function private.sales_author() from public, anon, authenticated;

-- A text field of the report: trimmed, 1 to p_max characters, or 23514.
create function private.sales_text(p_value text, p_max int)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_text text := btrim(p_value);
begin
  if v_text is null or length(v_text) not between 1 and p_max then
    raise exception 'text must be 1 to % characters', p_max using errcode = '23514';
  end if;
  return v_text;
end;
$$;

revoke execute on function private.sales_text(text, int) from public, anon, authenticated;

-- Reads -------------------------------------------------------------------------------------

-- The first and last day with a report and how many there are; null when there is none.
create function app.get_sales_bounds()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.sales_author();
  return (
    select case when count(*) = 0 then null else jsonb_build_object(
      'first', min(day), 'last', max(day), 'count', count(*)
    ) end
    from app.sales_days
  );
end;
$$;

revoke execute on function app.get_sales_bounds() from public, anon;
grant execute on function app.get_sales_bounds() to authenticated;

-- The days with a report between p_from and p_to (both included, at most 400 days), with their
-- departments, payments and kinds of sale, and the products summed over the range by name.
create function app.get_sales_range(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.sales_author();
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then
    raise exception 'range must be from <= to, at most 400 days' using errcode = '22023';
  end if;

  return jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'days', coalesce((
      select jsonb_agg(jsonb_build_object(
        'day', d.day,
        'total_cents', d.total_cents,
        'orders', d.orders,
        'uploaded_at', d.uploaded_at,
        'uploaded_by', o.name,
        'departments', coalesce((
          select jsonb_agg(jsonb_build_object(
            'level', x.level, 'name', x.name, 'revenue_cents', x.revenue_cents,
            'items', x.items, 'orders', x.orders
          ) order by x.level, x.revenue_cents desc, x.name)
          from app.sales_departments x where x.day = d.day
        ), '[]'::jsonb),
        'payments', coalesce((
          select jsonb_agg(jsonb_build_object(
            'method', p.method, 'transactions', p.transactions, 'total_cents', p.total_cents
          ) order by p.total_cents desc, p.method)
          from app.sales_payments p where p.day = d.day
        ), '[]'::jsonb),
        'channels', coalesce((
          select jsonb_agg(jsonb_build_object(
            'name', c.name, 'orders', c.orders, 'revenue_cents', c.revenue_cents
          ) order by c.revenue_cents desc, c.name)
          from app.sales_channels c where c.day = d.day
        ), '[]'::jsonb)
      ) order by d.day)
      from app.sales_days d
      join app.operators o on o.id = d.uploaded_by
      where d.day between p_from and p_to
    ), '[]'::jsonb),
    'products', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', s.name, 'quantity', s.quantity, 'revenue_cents', s.revenue_cents, 'days', s.days
      ) order by s.revenue_cents desc, s.name)
      from (
        select p.name, sum(p.quantity) as quantity, sum(p.revenue_cents)::bigint as revenue_cents,
          count(distinct p.day)::int as days
        from app.sales_products p
        where p.day between p_from and p_to
        group by p.name
      ) s
    ), '[]'::jsonb)
  );
end;
$$;

revoke execute on function app.get_sales_range(date, date) from public, anon;
grant execute on function app.get_sales_range(date, date) to authenticated;

-- Import ------------------------------------------------------------------------------------

-- Stores a day's report (shape: docs/specs/SPEC-sales.md, "Dati"). Answers {status, day}:
-- created · unchanged (the same report is already stored: nothing written, so a resend is safe) ·
-- exists (another report is stored and p_replace is false: nothing written) · replaced.
create function app.import_sales_day(p_report jsonb, p_file_name text, p_replace boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_author uuid := private.sales_author();
  v_day date;
  v_hash text;
  v_stored text;
  v_status text;
  v_file text := nullif(left(btrim(p_file_name), 200), '');
begin
  if p_report is null or jsonb_typeof(p_report) <> 'object' then
    raise exception 'report is required' using errcode = '22023';
  end if;
  begin
    v_day := (p_report ->> 'day')::date;
  exception when others then
    raise exception 'report day is not a date' using errcode = '22023';
  end;
  if v_day is null then
    raise exception 'report day is required' using errcode = '22023';
  end if;
  if v_day > private.rome_today() then
    raise exception 'A report cannot be for a future day (%)', v_day using errcode = 'ES001';
  end if;
  if jsonb_typeof(p_report -> 'total_cents') is distinct from 'number'
    or jsonb_typeof(p_report -> 'orders') is distinct from 'number'
    or jsonb_typeof(p_report -> 'departments') is distinct from 'array'
    or jsonb_typeof(p_report -> 'payments') is distinct from 'array'
    or jsonb_typeof(p_report -> 'channels') is distinct from 'array'
    or jsonb_typeof(p_report -> 'products') is distinct from 'array' then
    raise exception 'report is malformed' using errcode = '22023';
  end if;

  v_hash := md5(p_report::text);
  -- Two uploads of the same day at once: the second waits here, then sees the first.
  perform pg_advisory_xact_lock(hashtext('app.sales_days'), (v_day - date '2000-01-01'));
  select report_hash into v_stored from app.sales_days where day = v_day;

  if v_stored = v_hash then
    insert into app.sales_uploads (day, status, report_hash, file_name, operator_id)
    values (v_day, 'unchanged', v_hash, v_file, v_author);
    return jsonb_build_object('status', 'unchanged', 'day', v_day);
  end if;
  if v_stored is not null and not coalesce(p_replace, false) then
    return jsonb_build_object('status', 'exists', 'day', v_day);
  end if;

  if v_stored is not null then
    delete from app.sales_departments where day = v_day;
    delete from app.sales_payments where day = v_day;
    delete from app.sales_channels where day = v_day;
    delete from app.sales_products where day = v_day;
    update app.sales_days
    set total_cents = (p_report ->> 'total_cents')::int,
        orders = (p_report ->> 'orders')::int,
        report_hash = v_hash, file_name = v_file,
        uploaded_at = now(), uploaded_by = v_author
    where day = v_day;
    v_status := 'replaced';
  else
    insert into app.sales_days (day, total_cents, orders, report_hash, file_name, uploaded_by)
    values (v_day, (p_report ->> 'total_cents')::int, (p_report ->> 'orders')::int, v_hash, v_file,
      v_author);
    v_status := 'created';
  end if;

  insert into app.sales_departments (day, level, name, revenue_cents, items, orders)
  select v_day, x.level, private.sales_text(x.name, 100), x.revenue_cents, x.items, x.orders
  from jsonb_to_recordset(p_report -> 'departments')
    as x (level text, name text, revenue_cents int, items numeric, orders int);

  insert into app.sales_payments (day, method, transactions, total_cents)
  select v_day, private.sales_text(x.method, 100), x.transactions, x.total_cents
  from jsonb_to_recordset(p_report -> 'payments')
    as x (method text, transactions int, total_cents int);

  insert into app.sales_channels (day, name, orders, revenue_cents)
  select v_day, private.sales_text(x.name, 100), x.orders, x.revenue_cents
  from jsonb_to_recordset(p_report -> 'channels')
    as x (name text, orders int, revenue_cents int);

  insert into app.sales_products (day, position, name, quantity, revenue_cents)
  select v_day, x.position, private.sales_text(x.name, 200), x.quantity, x.revenue_cents
  from jsonb_to_recordset(p_report -> 'products')
    as x (position int, name text, quantity numeric, revenue_cents int);

  insert into app.sales_uploads (day, status, report_hash, file_name, operator_id)
  values (v_day, v_status, v_hash, v_file, v_author);

  return jsonb_build_object('status', v_status, 'day', v_day);
exception
  -- A null, a wrong type or a duplicate inside the report is the report's fault, not the server's.
  when not_null_violation or invalid_text_representation or numeric_value_out_of_range
    or unique_violation or check_violation then
    raise exception 'report has an invalid value: %', sqlerrm using errcode = '23514';
end;
$$;

revoke execute on function app.import_sales_day(jsonb, text, boolean) from public, anon;
grant execute on function app.import_sales_day(jsonb, text, boolean) to authenticated;
