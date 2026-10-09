begin;
-- Both entry points commit publication while holding the payment lock. A concurrent
-- refund then prevents subsequent public reads without touching the local editor.
create or replace function public.save_authorized_resume_site(profile_id_value uuid,payload_value jsonb,payment_ids_value text[],auth_user_id_value uuid default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare resume user_resumes%rowtype; site public_resume_sites%rowtype;
begin
 if payment_ids_value is null and auth_user_id_value is null then return null; end if;
 select r.* into resume from user_resumes r join transactions t on t.id=r.transaction_id
 where r.id=(payload_value->>'published_resume_id')::uuid and r.profile_id=profile_id_value
   and (payment_ids_value is null or r.payment_id=any(payment_ids_value))
   and r.product='pdf_plus_site' and t.product='pdf_plus_site' and t.status='succeeded'
   and t.payment_id=r.payment_id and t.resume_hash=r.resume_hash and t.resume_snapshot=r.resume_snapshot
 for share of t;
 if not found then return null; end if;
 -- Keep the transaction -> profile -> site order used by provisioning.
 perform 1 from user_profiles where id=profile_id_value and (auth_user_id_value is null or auth_user_id=auth_user_id_value) for update;
 if not found then return null; end if;
 select * into site from public_resume_sites where profile_id=profile_id_value for update;
 if found and payment_ids_value is not null and site.published_resume_id is not null and not exists
   (select 1 from user_resumes where id=site.published_resume_id and profile_id=profile_id_value and payment_id=any(payment_ids_value)) then return null; end if;
 insert into public_resume_sites(profile_id,published_resume_id,slug,is_published,title,bio,about,portfolio_url,linkedin_url,whatsapp_url,theme_color,resume_snapshot,updated_at)
 values(profile_id_value,resume.id,payload_value->>'slug',(payload_value->>'is_published')::boolean,payload_value->>'title',payload_value->>'bio',
   payload_value->>'about',payload_value->>'portfolio_url',payload_value->>'linkedin_url',payload_value->>'whatsapp_url',payload_value->>'theme_color',resume.resume_snapshot,now())
 on conflict(profile_id) do update set published_resume_id=excluded.published_resume_id,slug=excluded.slug,is_published=excluded.is_published,
   title=excluded.title,bio=excluded.bio,about=excluded.about,portfolio_url=excluded.portfolio_url,linkedin_url=excluded.linkedin_url,
   whatsapp_url=excluded.whatsapp_url,theme_color=excluded.theme_color,resume_snapshot=excluded.resume_snapshot,updated_at=now()
 returning * into site;
 return to_jsonb(site);
end $$;

create or replace function public.save_pin_resume_site(session_hash_value text,payload_value jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare session profile_sessions%rowtype;
begin
 select * into session from profile_sessions where token_hash=session_hash_value and revoked_at is null and expires_at>now() for update;
 if not found then return null; end if;
 return save_authorized_resume_site(session.profile_id,payload_value,session.authorized_payment_ids);
end $$;

create or replace function public.save_auth_resume_site(profile_id_value uuid,auth_user_id_value uuid,payload_value jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if auth_user_id_value is null then return null; end if;
 return save_authorized_resume_site(profile_id_value,payload_value,null,auth_user_id_value);
end $$;

create or replace function public.get_paid_public_resume_site(slug_value text)
returns jsonb language sql security definer set search_path=public,pg_temp as $$
 select to_jsonb(s) from public_resume_sites s
 join user_resumes r on r.id=s.published_resume_id and r.profile_id=s.profile_id
 join transactions t on t.id=r.transaction_id and t.payment_id=r.payment_id
 where lower(s.slug)=lower(slug_value) and s.is_published
   and r.product='pdf_plus_site' and t.product='pdf_plus_site' and t.status='succeeded'
   and t.resume_hash=r.resume_hash and t.resume_snapshot=r.resume_snapshot and s.resume_snapshot=t.resume_snapshot;
$$;

revoke all on function public.save_authorized_resume_site(uuid,jsonb,text[],uuid),public.save_pin_resume_site(text,jsonb),
 public.save_auth_resume_site(uuid,uuid,jsonb),public.get_paid_public_resume_site(text) from public,anon,authenticated;
grant execute on function public.save_authorized_resume_site(uuid,jsonb,text[],uuid),public.save_pin_resume_site(text,jsonb),
 public.save_auth_resume_site(uuid,uuid,jsonb),public.get_paid_public_resume_site(text) to service_role;
commit;
