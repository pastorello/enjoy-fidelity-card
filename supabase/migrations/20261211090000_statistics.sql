-- statistics: the cash closing over a range of days, for the "Statistiche" page
-- (docs/specs/SPEC-statistics.md). Administrators only, like the sales reports it sits beside
-- (owner decision 2026-12-10). Read only: nothing is stored here.

-- The days of p_from..p_to with a closing, plus the day before p_from (Entrate B of the first day),
-- their active expenses, every entity, and the first and last day with a closing overall (the
-- page's navigation). The same shape as app.get_cash_month, so the app reads both the same way.
create function app.get_cash_range(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if private.acting_operator_id() is null or not private.is_admin() then
    raise exception 'Only an admin can see the statistics' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then
    raise exception 'from and to must be a range of at most 400 days' using errcode = '22023';
  end if;

  return jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'first', (select min(day) from app.cash_days),
    'last', (select max(day) from app.cash_days),
    'days', coalesce((
      select jsonb_agg(jsonb_build_object(
        'day', d.day,
        'fund_cents', d.fund_cents,
        'corrispettivi_cents', d.corrispettivi_cents,
        'card_cents', d.card_cents
      ) order by d.day)
      from app.cash_days d
      where d.day between p_from - 1 and p_to
    ), '[]'::jsonb),
    'expenses', coalesce((
      select jsonb_agg(jsonb_build_object(
        'day', e.day,
        'entity_id', e.entity_id,
        'description', e.description,
        'amount_cents', e.amount_cents
      ) order by e.day, e.created_at, e.id)
      from app.cash_expenses e
      where e.day between p_from - 1 and p_to and e.removed_at is null
    ), '[]'::jsonb),
    'entities', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', n.id,
        'kind', n.kind,
        'name', n.name,
        'active', n.active
      ) order by n.kind desc, n.created_at, n.id)
      from app.cash_entities n
    ), '[]'::jsonb)
  );
end;
$$;

revoke execute on function app.get_cash_range(date, date) from public, anon;
grant execute on function app.get_cash_range(date, date) to authenticated;
