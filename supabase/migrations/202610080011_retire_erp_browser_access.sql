begin;
-- ERP-only flows were explicitly removed from the product. Keep historical data,
-- but remove browser access, including inherited PUBLIC and column privileges.
do $retired$
declare name text; columns text; signature text;
begin
 foreach name in array array['users','units','unit_members','services','work_schedules','work_schedule_exceptions','subscription_plans','referral_goals','clients','subscriptions','calendar_events','calendar_reschedule_requests','tattoo_projects','tattoo_quote_requests','client_saved_inspirations','client_notifications','barber_notifications','client_reviews','feed_posts','feed_post_media','feed_post_mappings','feed_campaign_drafts','feed_events','instagram_connections','push_subscriptions'] loop
   if to_regclass('public.'||name) is not null then
     select string_agg(quote_ident(column_name),',') into columns from information_schema.columns where table_schema='public' and table_name=name;
     execute format('revoke all on public.%I from public,anon,authenticated',name);
     execute format('revoke select(%1$s),insert(%1$s),update(%1$s),references(%1$s) on public.%2$I from public,anon,authenticated',columns,name);
   end if;
 end loop;
 foreach signature in array array['get_or_create_public_client_profile(text,text,text)','lookup_legacy_client(text)','claim_legacy_client(text,text,text,text)','create_calendar_booking_atomic(jsonb,text,boolean)','accept_tattoo_quote_and_create_booking(text)','decline_tattoo_quote_request(text,text)'] loop
   if to_regprocedure('public.'||signature) is not null then execute 'revoke all on function public.'||signature||' from public,anon,authenticated'; end if;
 end loop;
end $retired$;
commit;
