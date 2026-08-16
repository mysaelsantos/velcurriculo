drop trigger if exists admin_realtime_pdf_renders on public.pdf_renders;
create trigger admin_realtime_pdf_renders
after insert or update or delete on public.pdf_renders
for each row execute function public.notify_admin_dashboard();

drop trigger if exists admin_realtime_public_resume_sites on public.public_resume_sites;
create trigger admin_realtime_public_resume_sites
after insert or update or delete on public.public_resume_sites
for each row execute function public.notify_admin_dashboard();

create or replace function public.admin_realtime_health()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with expected(trigger_name, relation_name) as (
    values
      ('admin_realtime_leads_light', 'public.leads_light'),
      ('admin_realtime_transactions', 'public.transactions'),
      ('admin_realtime_stats_daily', 'public.stats_daily'),
      ('admin_realtime_reviews', 'public.reviews'),
      ('admin_realtime_bug_reports', 'public.bug_reports'),
      ('admin_realtime_coupons', 'public.coupons'),
      ('admin_realtime_pdf_renders', 'public.pdf_renders'),
      ('admin_realtime_public_resume_sites', 'public.public_resume_sites')
  ),
  checks as (
    select
      expected.trigger_name,
      expected.relation_name,
      exists (
        select 1
        from pg_catalog.pg_trigger trigger_row
        where trigger_row.tgname = expected.trigger_name
          and trigger_row.tgrelid = pg_catalog.to_regclass(expected.relation_name)
          and not trigger_row.tgisinternal
      ) as present
    from expected
  )
  select jsonb_build_object(
    'ok', bool_and(present),
    'missingCount', count(*) filter (where not present),
    'triggers', coalesce(jsonb_agg(jsonb_build_object(
      'name', trigger_name,
      'table', relation_name,
      'present', present
    ) order by trigger_name), '[]'::jsonb)
  )
  from checks;
$$;

revoke execute on function public.admin_realtime_health() from public, anon, authenticated;
grant execute on function public.admin_realtime_health() to service_role;
