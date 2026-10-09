begin;
-- Canonical age is bounded before casting; formatting cannot change identity.
create or replace function vel_private.coupon_age(value text) returns text
language plpgsql immutable set search_path='' as $$
declare clean text:=ltrim(regexp_replace(coalesce(value,''),'[^0-9]','','g'),'0');
begin
 if length(clean) not between 2 and 3 then return '';end if;
 if clean::integer not between 14 and 100 then return '';end if;
 return clean;
end $$;
create or replace function vel_private.coupon_tokens(snapshot jsonb,email_value text) returns text[]
language plpgsql immutable set search_path='' as $$
declare p jsonb:=coalesce(snapshot->'personalInfo','{}'); n text; a text; city text; phone text; e jsonb; content text;
 tokens text[]:='{}'; phones text[]:='{}'; sources text[]:='{}'; item text;
begin
 n:=vel_private.coupon_normalize(p->>'name'); a:=vel_private.coupon_age(p->>'age');
 -- Vel formats addresses as "district, city - UF"; omit district from identity.
 city:=vel_private.coupon_normalize(regexp_replace(coalesce(p->>'address',''),'^.*,\s*','','g'));
 if coalesce(trim(email_value),'')<>'' then sources:=array_append(sources,'email:'||lower(trim(email_value))); end if;
 foreach phone in array array[coalesce(p->>'phone',''),coalesce(p->>'whatsappPhone','')] loop
  phone:=regexp_replace(phone,'[^0-9]','','g');
  if length(phone) in (12,13) and left(phone,2)='55' then phone:=substr(phone,3); end if;
  if length(phone) between 10 and 15 and phone !~ '^([0-9])\1+$' then phones:=array_append(phones,phone); end if;
 end loop;
 if length(n)>=8 then
  foreach phone in array phones loop sources:=array_append(sources,'name-phone:'||n||':'||phone); end loop;
  if a<>'' and length(city)>=3 then
   sources:=array_append(sources,'name-age-city:'||n||':'||a||':'||city);
  end if;
 end if;
 for e in select value from jsonb_array_elements(case when jsonb_typeof(snapshot->'experiences')='array' then snapshot->'experiences' else '[]'::jsonb end) loop
  -- Generic bios, empty histories and short descriptions cannot identify a person.
  if length(vel_private.coupon_normalize(e->>'description'))<80 or length(vel_private.coupon_normalize(e->>'company'))<3 or length(vel_private.coupon_normalize(e->>'jobTitle'))<3 then continue; end if;
  content:=vel_private.coupon_normalize(e->>'company')||':'||vel_private.coupon_normalize(e->>'jobTitle')||':'||vel_private.coupon_normalize(e->>'description');
  if length(n)>=8 then sources:=array_append(sources,'name-experience:'||n||':'||content); end if;
  foreach phone in array phones loop sources:=array_append(sources,'phone-experience:'||phone||':'||content); end loop;
  if a<>'' and length(city)>=3 then sources:=array_append(sources,'demographics-experience:'||a||':'||city||':'||content); end if;
 end loop;
 foreach item in array sources loop tokens:=array_append(tokens,encode(sha256(convert_to(item,'UTF8')),'hex')); end loop;
 return array(select distinct value from unnest(tokens) value order by value);
end $$;
create or replace function public.check_coupon_resume(code_value text,email_value text,snapshot_value jsonb,exclude_reference text default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare c public.coupons%rowtype; tokens text[]; paid_total bigint; pending_total bigint; same_paid bigint; same_pending bigint; old_email bigint;
begin
 select * into c from public.coupons where code=upper(trim(code_value));
 if not found or not c.is_active then return false;end if;
 tokens:=vel_private.coupon_tokens(snapshot_value,email_value);
 select count(*) filter(where (status='succeeded' or sale_recorded_at is not null)),count(*) filter(where status='pending' and created_at>now()-interval '12 minutes'),
 count(*) filter(where (status='succeeded' or sale_recorded_at is not null) and coupon_identity_tokens && tokens),
 count(*) filter(where status='pending' and created_at>now()-interval '12 minutes' and coupon_identity_tokens && tokens)
 into paid_total,pending_total,same_paid,same_pending from public.transactions
 where coupon_code=c.code and (exclude_reference is null or external_reference<>exclude_reference);
 select count(*) into old_email from unnest(c.used_by) value where lower(trim(value))=lower(trim(email_value));
 return greatest(coalesce(c.usage_count,0),paid_total)+pending_total<c.max_uses
 and greatest(old_email,same_paid)+same_pending<coalesce(c.max_uses_per_user,1);
end $$;

-- Refunds already consumed the coupon: preserve matching just as the existing
-- email usage ledger does. Unpaid failures have no recorded sale and stay excluded.
update public.transactions set coupon_identity_tokens=vel_private.coupon_tokens(resume_snapshot,customer_email)
where coalesce(coupon_code,'')<>'';
revoke all on function vel_private.coupon_age(text),vel_private.coupon_tokens(jsonb,text),public.check_coupon_resume(text,text,jsonb,text) from public,anon,authenticated;
grant execute on function vel_private.coupon_age(text),vel_private.coupon_tokens(jsonb,text),public.check_coupon_resume(text,text,jsonb,text) to service_role;
commit;
