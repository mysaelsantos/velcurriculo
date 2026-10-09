begin;

alter table public.transactions add column if not exists sale_recorded_at timestamptz;
alter table public.transactions add column if not exists provider_updated_at timestamptz;
-- Existing approved sales were already counted by the old webhook. Do not count them again.
update public.transactions set sale_recorded_at = coalesce(approved_at, created_at)
where sale_recorded_at is null and (status = 'succeeded' or approved_at is not null);

-- Status, coupon consumption and sales counters commit together. A failed call can be retried.
create or replace function public.reconcile_resume_payment(payment_value jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  item transactions%rowtype; payment_id_value text := payment_value->>'id';
  reference_value text := payment_value->>'external_reference';
  provider_status text := payment_value->>'status'; next_status text;
  provider_date timestamptz := nullif(payment_value->>'date_last_updated','')::timestamptz;
  coupon_result jsonb; redeemed boolean; stats_date date;
begin
  if coalesce(payment_id_value,'') !~ '^[0-9]{1,30}$' then raise exception 'Invalid payment'; end if;
  select * into item from transactions where external_reference = reference_value for update;
  if not found then return null; end if; -- Unrelated Mercado Pago products cannot create resume entitlements.
  if (item.payment_id is not null and item.payment_id <> payment_id_value)
     or reference_value is distinct from item.external_reference then raise exception 'Payment binding mismatch'; end if;
  if provider_date is not null and item.provider_updated_at is not null and provider_date < item.provider_updated_at then
    return to_jsonb(item);
  end if;
  next_status := case when provider_status in ('approved','succeeded') then 'succeeded'
    when provider_status in ('rejected','cancelled','canceled','failed','refunded','charged_back') then 'failed' else 'pending' end;
  -- A stale approval cannot revive a refunded payment, even if a provider timestamp is absent.
  if item.raw_payment->>'status' in ('refunded','charged_back') and provider_status not in ('refunded','charged_back') then return to_jsonb(item); end if;
  if next_status = 'pending' and item.status in ('succeeded','failed') then return to_jsonb(item); end if;
  if next_status = 'succeeded' then
    if item.resume_hash is null or item.resume_snapshot is null
       or coalesce(item.product,'pdf_only') not in ('pdf_only','pdf_plus_site')
       or round((payment_value->>'transaction_amount')::numeric * 100) is distinct from round(item.amount * 100)
       or (payment_value->>'currency_id' is not null and payment_value->>'currency_id' <> 'BRL')
       or (payment_value#>>'{metadata,product}' is not null and payment_value#>>'{metadata,product}' <> coalesce(item.product,'pdf_only'))
       or (payment_value#>>'{metadata,resume_hash}' is not null and payment_value#>>'{metadata,resume_hash}' <> item.resume_hash) then
      raise exception 'Payment verification failed';
    end if;
    if coalesce(trim(item.coupon_code),'') <> '' then
      redeemed := redeem_coupon_usage(item.coupon_code,item.customer_email,payment_id_value);
      coupon_result := jsonb_build_object('status',case when redeemed then 'redeemed' else 'failed' end,
        'coupon_code',item.coupon_code,'checked_at',now());
    end if;
    if item.sale_recorded_at is null then
      stats_date := (coalesce(item.approved_at,now()) at time zone 'UTC')::date;
      perform increment_daily_stat(stats_date,'sales_count',1);
      perform increment_daily_stat(stats_date,'revenue',item.amount);
      insert into analytics_events(event_name,entity,entity_id,amount)
        values('payment_approved','transactions',item.id::text,item.amount);
      item.sale_recorded_at := now();
    end if;
  end if;
  update transactions set payment_id=payment_id_value,status=next_status,
    approved_at=case when next_status='succeeded' then coalesce(item.approved_at,now()) else item.approved_at end,
    sale_recorded_at=item.sale_recorded_at,provider_updated_at=coalesce(provider_date,item.provider_updated_at),
    raw_payment=payment_value || case when coupon_result is null then '{}'::jsonb else jsonb_build_object('coupon_redemption',coupon_result) end
    where id=item.id returning * into item;
  return to_jsonb(item);
end $$;
revoke all on function public.reconcile_resume_payment(jsonb) from public,anon,authenticated;
grant execute on function public.reconcile_resume_payment(jsonb) to service_role;

-- Serialize provisioning by transaction and email. Repeated status checks preserve user edits.
create or replace function public.provision_paid_resume(transaction_id_value uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare item transactions%rowtype; profile user_profiles%rowtype; saved user_resumes%rowtype; email_value text;
begin
  select * into item from transactions where id=transaction_id_value for update;
  if not found or item.status <> 'succeeded' or item.resume_hash is null or item.resume_snapshot is null
    or coalesce(trim(item.customer_email),'')='' then return null; end if;
  email_value := lower(trim(item.customer_email));
  insert into user_profiles(email,name) values(email_value,coalesce(item.customer_name,item.resume_snapshot#>>'{personalInfo,name}'))
    on conflict(email) do nothing;
  select * into profile from user_profiles where email=email_value for update;
  select * into saved from user_resumes where transaction_id=item.id order by created_at,id limit 1;
  if not found then
    insert into user_resumes(profile_id,transaction_id,payment_id,resume_hash,resume_snapshot,product)
      values(profile.id,item.id,item.payment_id,item.resume_hash,item.resume_snapshot,coalesce(item.product,'pdf_only')) returning * into saved;
    if item.product='pdf_plus_site' then
      insert into public_resume_sites(profile_id,published_resume_id,resume_snapshot,title,bio,about,linkedin_url,whatsapp_url,theme_color)
        values(profile.id,saved.id,item.resume_snapshot,item.resume_snapshot#>>'{personalInfo,jobTitle}',
          item.resume_snapshot->>'summary',item.resume_snapshot->>'summary',item.resume_snapshot#>>'{personalInfo,linkedin}',
          coalesce(nullif(item.resume_snapshot#>>'{personalInfo,whatsappPhone}',''),item.resume_snapshot#>>'{personalInfo,phone}'),
          item.resume_snapshot#>>'{style,color}') on conflict(profile_id) do nothing;
    end if;
  end if;
  update transactions set profile_id=profile.id,user_resume_id=saved.id where id=item.id;
  return jsonb_build_object('profile',to_jsonb(profile),'resume',to_jsonb(saved));
end $$;
revoke all on function public.provision_paid_resume(uuid) from public,anon,authenticated;
grant execute on function public.provision_paid_resume(uuid) to service_role;

-- Multiple outstanding setup links cannot overwrite a PIN already configured.
-- Consuming the link and setting the credential are one transaction.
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
  update profile_setup_tokens set used_at=now() where id=setup.id;
  update user_profiles set pin_hash=pin_hash_value,pin_set_at=now(),updated_at=now() where id=profile.id returning * into profile;
  return to_jsonb(profile);
end $$;
revoke all on function public.configure_profile_pin(text,text,text) from public,anon,authenticated;
grant execute on function public.configure_profile_pin(text,text,text) to service_role;
commit;
