begin;
-- Browser identities are verified by the API; these functions are service-only.
-- Explicit saved state makes retries idempotent; profile locking serializes actions.
create or replace function public.set_portal_saved_job(profile_value uuid,auth_user_value uuid,job_value uuid,saved_value boolean)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare current_item saved_jobs%rowtype;
begin
 perform 1 from user_profiles where id=profile_value and auth_user_id=auth_user_value for update;
 if not found or auth_user_value is null then raise exception 'Unauthorized profile' using errcode='42501'; end if;
 if saved_value is null then raise exception 'Invalid saved state' using errcode='22023'; end if;
 -- Removal still works when a previously saved vacancy has been archived.
 perform 1 from job_posts where id=job_value and (status='published' or not saved_value) for share;
 if not found then raise exception 'Unavailable job' using errcode='P0002'; end if;
 if saved_value then
   insert into saved_jobs(profile_id,job_id) values(profile_value,job_value) on conflict(profile_id,job_id) do nothing;
   select * into current_item from saved_jobs where profile_id=profile_value and job_id=job_value;
 else
   delete from saved_jobs where profile_id=profile_value and job_id=job_value;
 end if;
 return jsonb_build_object('saved',saved_value,'jobId',job_value,'item',case when saved_value then to_jsonb(current_item) else null end);
end $$;

create or replace function public.submit_portal_job_application(profile_value uuid,auth_user_value uuid,job_value uuid,resume_value uuid,note_value text,status_value text default 'started')
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare current_item job_applications%rowtype;
begin
 perform 1 from user_profiles where id=profile_value and auth_user_id=auth_user_value for update;
 if not found or auth_user_value is null then raise exception 'Unauthorized profile' using errcode='42501'; end if;
 if length(coalesce(note_value,''))>2000 or status_value is null or status_value not in ('started','applied') then raise exception 'Invalid application' using errcode='22023'; end if;
 perform 1 from job_posts where id=job_value and status='published' for share;
 if not found then raise exception 'Unavailable job' using errcode='P0002'; end if;
 if resume_value is not null then
   perform 1 from user_resumes r join transactions t on t.payment_id=r.payment_id and t.resume_hash=r.resume_hash
   where r.id=resume_value and r.profile_id=profile_value and t.status='succeeded'
     and lower(trim(t.customer_email))=(select lower(trim(email)) from user_profiles where id=profile_value) for share of r,t;
   if not found then raise exception 'Unauthorized resume' using errcode='42501'; end if;
 end if;
 select * into current_item from job_applications where profile_id=profile_value and job_id=job_value for update;
 -- Retrying cannot downgrade employer decisions or change an already submitted application.
 if found and current_item.status<>'started' then return to_jsonb(current_item); end if;
 insert into job_applications(profile_id,job_id,resume_id,status,cover_note)
 values(profile_value,job_value,resume_value,status_value,nullif(note_value,''))
 on conflict(profile_id,job_id) do update set resume_id=excluded.resume_id,status=excluded.status,cover_note=excluded.cover_note,updated_at=now()
 returning * into current_item;
 return to_jsonb(current_item);
end $$;
revoke all on function public.set_portal_saved_job(uuid,uuid,uuid,boolean),public.submit_portal_job_application(uuid,uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.set_portal_saved_job(uuid,uuid,uuid,boolean),public.submit_portal_job_application(uuid,uuid,uuid,uuid,text,text) to service_role;
commit;
