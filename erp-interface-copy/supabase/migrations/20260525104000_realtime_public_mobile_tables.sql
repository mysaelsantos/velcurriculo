do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'store_settings',
    'client_notifications',
    'barber_notifications',
    'feed_posts',
    'feed_post_media',
    'feed_post_mappings'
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
