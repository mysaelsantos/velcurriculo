begin;
-- The server obtains this identity from auth.getUser; browser metadata is never
-- accepted as authority. A lock prevents a second identity replacing the first.
create or replace function public.resolve_verified_profile(auth_user_id_value uuid,email_value text,name_value text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare profile user_profiles%rowtype; clean_email text:=lower(trim(email_value));
begin
 if auth_user_id_value is null or clean_email is null or clean_email='' then return null; end if;
 select * into profile from user_profiles where auth_user_id=auth_user_id_value for update;
 if found then return to_jsonb(profile); end if;
 insert into user_profiles(email,name) values(clean_email,left(coalesce(name_value,'Profissional'),120))
 on conflict(email) do nothing;
 select * into profile from user_profiles where email=clean_email for update;
 if not found or (profile.auth_user_id is not null and profile.auth_user_id<>auth_user_id_value) then return null; end if;
 update user_profiles set auth_user_id=auth_user_id_value,name=coalesce(nullif(name,''),left(name_value,120)),updated_at=now()
 where id=profile.id returning * into profile;
 return to_jsonb(profile);
end $$;
revoke all on function public.resolve_verified_profile(uuid,text,text) from public,anon,authenticated;
grant execute on function public.resolve_verified_profile(uuid,text,text) to service_role;
commit;
