do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'team_members',
    'role_permissions',
    'member_permission_overrides',
    'tasks',
    'projects',
    'bank_accounts',
    'payroll_periods'
  ] loop
    begin
      execute format('alter table only public.%I replica identity full', table_name);
    exception
      when undefined_table then
        null;
    end;

    begin
      execute format('alter publication supabase_realtime add table public.%I', table_name);
    exception
      when duplicate_object then
        null;
      when undefined_table then
        null;
      when undefined_object then
        null;
    end;
  end loop;
end $$;
