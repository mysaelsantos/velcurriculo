begin;
-- A payment proves ownership of that purchase, not ownership of the payer's typed email.
alter table public.user_profiles add column if not exists pin_payment_id text;
alter table public.profile_sessions add column if not exists authorized_payment_ids text[] not null default '{}';
-- Historical PIN sessions had unrestricted email-based access. Require a fresh scoped session.
update public.profile_sessions set revoked_at=coalesce(revoked_at,now()) where cardinality(authorized_payment_ids)=0;

create or replace function public.configure_profile_pin(token_hash_value text,email_value text,pin_hash_value text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare setup profile_setup_tokens%rowtype; profile user_profiles%rowtype;
begin
  if pin_hash_value is null or pin_hash_value !~ '^scrypt:[a-f0-9]{32}:[a-f0-9]{64}$' then raise exception 'Invalid credential'; end if;
  select * into setup from profile_setup_tokens where token_hash=token_hash_value;
  if not found then return null; end if;
  select * into profile from user_profiles where id=setup.profile_id for update;
  if not found or email_value is null or profile.email<>lower(trim(email_value)) or profile.pin_hash is not null then return null; end if;
  select * into setup from profile_setup_tokens where token_hash=token_hash_value for update;
  if setup.used_at is not null or setup.expires_at<=now() then return null; end if;
  if not exists(select 1 from transactions where payment_id=setup.payment_id and status='succeeded' and lower(trim(customer_email))=profile.email) then return null; end if;
  update profile_setup_tokens set used_at=now() where id=setup.id;
  update user_profiles set pin_hash=pin_hash_value,pin_set_at=now(),updated_at=now(),pin_payment_id=setup.payment_id where id=profile.id returning * into profile;
  return to_jsonb(profile);
end $$;
revoke all on function public.configure_profile_pin(text,text,text) from public,anon,authenticated;
grant execute on function public.configure_profile_pin(text,text,text) to service_role;

create or replace function public.save_pin_resume_site(session_hash_value text,payload_value jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare session profile_sessions%rowtype; resume user_resumes%rowtype; site public_resume_sites%rowtype;
begin
 select * into session from profile_sessions where token_hash=session_hash_value and revoked_at is null and expires_at>now() for update;
 if not found then return null; end if;
 select r.* into resume from user_resumes r join transactions t on t.id=r.transaction_id
   where r.id=(payload_value->>'published_resume_id')::uuid and r.profile_id=session.profile_id
     and r.payment_id=any(session.authorized_payment_ids) and r.product='pdf_plus_site' and t.status='succeeded';
 if not found then return null; end if;
 select * into site from public_resume_sites where profile_id=session.profile_id for update;
 if found and site.published_resume_id is not null and not exists(select 1 from user_resumes r
   where r.id=site.published_resume_id and r.payment_id=any(session.authorized_payment_ids)) then return null; end if;
 insert into public_resume_sites(profile_id,published_resume_id,slug,is_published,title,bio,about,portfolio_url,linkedin_url,whatsapp_url,theme_color,resume_snapshot,updated_at)
 values(session.profile_id,resume.id,payload_value->>'slug',(payload_value->>'is_published')::boolean,payload_value->>'title',payload_value->>'bio',
   payload_value->>'about',payload_value->>'portfolio_url',payload_value->>'linkedin_url',payload_value->>'whatsapp_url',payload_value->>'theme_color',resume.resume_snapshot,now())
 on conflict(profile_id) do update set published_resume_id=excluded.published_resume_id,slug=excluded.slug,is_published=excluded.is_published,
   title=excluded.title,bio=excluded.bio,about=excluded.about,portfolio_url=excluded.portfolio_url,linkedin_url=excluded.linkedin_url,
   whatsapp_url=excluded.whatsapp_url,theme_color=excluded.theme_color,resume_snapshot=excluded.resume_snapshot,updated_at=now()
 where public_resume_sites.published_resume_id is null or public_resume_sites.published_resume_id in
   (select id from user_resumes where profile_id=session.profile_id and payment_id=any(session.authorized_payment_ids))
 returning * into site;
 return case when found then to_jsonb(site) else null end;
end $$;
revoke all on function public.save_pin_resume_site(text,jsonb) from public,anon,authenticated;
grant execute on function public.save_pin_resume_site(text,jsonb) to service_role;
commit;
