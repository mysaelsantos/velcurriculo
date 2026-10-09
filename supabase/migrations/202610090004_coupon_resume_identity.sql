begin;
create schema if not exists vel_private;
revoke all on schema vel_private from public,anon;
alter table public.transactions add column if not exists coupon_identity_tokens text[] not null default '{}';

create or replace function vel_private.coupon_normalize(value text) returns text
language sql immutable set search_path='' as $$
 select regexp_replace(translate(lower(coalesce(value,'')),'áàãâäéèêëíìîïóòõôöúùûüçñ','aaaaaeeeeiiiiooooouuuucn'),'[^a-z0-9]','','g')
$$;
create or replace function vel_private.coupon_tokens(snapshot jsonb,email_value text) returns text[]
language plpgsql immutable set search_path='' as $$
declare p jsonb:=coalesce(snapshot->'personalInfo','{}'); n text; a text; city text; phone text; e jsonb; content text;
 tokens text[]:='{}'; phones text[]:='{}'; sources text[]:='{}'; item text;
begin
 n:=vel_private.coupon_normalize(p->>'name'); a:=regexp_replace(coalesce(p->>'age',''),'[^0-9]','','g');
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
  if a ~ '^[0-9]{2,3}$' and a::integer between 14 and 100 and length(city)>=3 then
   sources:=array_append(sources,'name-age-city:'||n||':'||a||':'||city);
  end if;
 end if;
 for e in select value from jsonb_array_elements(case when jsonb_typeof(snapshot->'experiences')='array' then snapshot->'experiences' else '[]'::jsonb end) loop
  -- Generic bios, empty histories and short descriptions cannot identify a person.
  if length(vel_private.coupon_normalize(e->>'description'))<80 or length(vel_private.coupon_normalize(e->>'company'))<3 or length(vel_private.coupon_normalize(e->>'jobTitle'))<3 then continue; end if;
  content:=vel_private.coupon_normalize(e->>'company')||':'||vel_private.coupon_normalize(e->>'jobTitle')||':'||vel_private.coupon_normalize(e->>'description');
  if length(n)>=8 then sources:=array_append(sources,'name-experience:'||n||':'||content); end if;
  foreach phone in array phones loop sources:=array_append(sources,'phone-experience:'||phone||':'||content); end loop;
  if a ~ '^[0-9]{2,3}$' and a::integer between 14 and 100 and length(city)>=3 then sources:=array_append(sources,'demographics-experience:'||a||':'||city||':'||content); end if;
 end loop;
 foreach item in array sources loop tokens:=array_append(tokens,encode(sha256(convert_to(item,'UTF8')),'hex')); end loop;
 return array(select distinct value from unnest(tokens) value order by value);
end $$;
create or replace function vel_private.set_coupon_tokens() returns trigger
language plpgsql set search_path='' as $$ begin new.coupon_identity_tokens:=vel_private.coupon_tokens(new.resume_snapshot,new.customer_email);return new;end $$;
drop trigger if exists transaction_coupon_identity on public.transactions;
create trigger transaction_coupon_identity before insert or update of resume_snapshot,customer_email on public.transactions
for each row execute function vel_private.set_coupon_tokens();
update public.transactions set coupon_identity_tokens=vel_private.coupon_tokens(resume_snapshot,customer_email) where coalesce(coupon_code,'')<>'';
create index if not exists transaction_coupon_identity_idx on public.transactions using gin(coupon_identity_tokens) where coupon_code is not null;

create or replace function public.check_coupon_resume(code_value text,email_value text,snapshot_value jsonb,exclude_reference text default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare c public.coupons%rowtype; tokens text[]; paid_total bigint; pending_total bigint; same_paid bigint; same_pending bigint; old_email bigint;
begin
 select * into c from public.coupons where code=upper(trim(code_value));
 if not found or not c.is_active then return false;end if;
 tokens:=vel_private.coupon_tokens(snapshot_value,email_value);
 select count(*) filter(where status='succeeded'),count(*) filter(where status='pending' and created_at>now()-interval '12 minutes'),
 count(*) filter(where status='succeeded' and coupon_identity_tokens && tokens),
 count(*) filter(where status='pending' and created_at>now()-interval '12 minutes' and coupon_identity_tokens && tokens)
 into paid_total,pending_total,same_paid,same_pending from public.transactions
 where coupon_code=c.code and (exclude_reference is null or external_reference<>exclude_reference);
 select count(*) into old_email from unnest(c.used_by) value where lower(trim(value))=lower(trim(email_value));
 return greatest(coalesce(c.usage_count,0),paid_total)+pending_total<c.max_uses
 and greatest(old_email,same_paid)+same_pending<coalesce(c.max_uses_per_user,1);
end $$;

-- Insert the priced intent under the coupon lock: concurrent checkouts cannot both reserve the last use.
create or replace function public.create_coupon_payment_intent(input_value jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c public.coupons%rowtype;t public.transactions%rowtype;reference_value text:=input_value->>'external_reference';
begin
 select * into c from public.coupons where code=upper(trim(input_value->>'coupon_code')) for update;
 if not found then return null;end if;
 select * into t from public.transactions where external_reference=reference_value;
 if found then
  if t.customer_email is distinct from input_value->>'customer_email' or t.resume_hash is distinct from input_value->>'resume_hash' or t.coupon_code is distinct from c.code then raise exception 'Intent mismatch';end if;
  return to_jsonb(t);
 end if;
 if not public.check_coupon_resume(c.code,input_value->>'customer_email',input_value->'resume_snapshot') then return null;end if;
 insert into public.transactions(external_reference,amount,customer_name,customer_email,coupon_code,resume_snapshot,resume_hash,status_secret_hash,product,status,payment_method)
 values(reference_value,(input_value->>'amount')::numeric,input_value->>'customer_name',input_value->>'customer_email',c.code,input_value->'resume_snapshot',input_value->>'resume_hash',input_value->>'status_secret_hash',input_value->>'product','pending','pix') returning * into t;
 return to_jsonb(t);
end $$;
revoke all on function vel_private.coupon_normalize(text),vel_private.coupon_tokens(jsonb,text),vel_private.set_coupon_tokens() from public,anon,authenticated;
grant execute on function vel_private.coupon_tokens(jsonb,text),vel_private.coupon_normalize(text),vel_private.set_coupon_tokens() to service_role;
grant usage on schema vel_private to service_role;
revoke all on function public.check_coupon_resume(text,text,jsonb,text),public.create_coupon_payment_intent(jsonb) from public,anon,authenticated;
grant execute on function public.check_coupon_resume(text,text,jsonb,text),public.create_coupon_payment_intent(jsonb) to service_role;
commit;
