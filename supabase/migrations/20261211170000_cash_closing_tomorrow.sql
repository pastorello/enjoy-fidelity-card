-- cash-closing: a closing can be written up to tomorrow in Rome (owner's request of 2026-12-11).
-- The staff set the next morning's Fondo at the evening closing, so tomorrow's page must accept it;
-- later days are still refused with EK001. Sales reports keep refusing any day after today.

create or replace function private.cash_check_day(p_day date)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_day is null then
    raise exception 'day is required' using errcode = '22023';
  end if;
  if p_day > private.rome_today() + 1 then
    raise exception 'A closing cannot be recorded after tomorrow (%)', p_day using errcode = 'EK001';
  end if;
end;
$$;

revoke execute on function private.cash_check_day(date) from public, anon, authenticated;
