create or replace function public.increment_daily_stat(stat_date date, stat_name text, amount numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if stat_name not in ('visitors', 'resumes', 'sales_count', 'revenue') then
    raise exception 'invalid stat name: %', stat_name;
  end if;

  insert into public.stats_daily(date) values (stat_date)
  on conflict (date) do nothing;

  execute format(
    'update public.stats_daily set %I = coalesce(%I, 0) + $1, updated_at = now() where date = $2',
    stat_name,
    stat_name
  ) using amount, stat_date;
end;
$$;

grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant select on public.coupons to anon, authenticated;
grant insert on public.reviews to anon, authenticated;
grant insert on public.bug_reports to anon, authenticated;

revoke execute on function public.increment_daily_stat(date, text, numeric) from public, anon, authenticated;
grant execute on function public.increment_daily_stat(date, text, numeric) to service_role;
