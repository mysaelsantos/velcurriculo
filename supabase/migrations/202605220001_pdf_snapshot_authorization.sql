create extension if not exists pgcrypto;

alter table public.transactions add column if not exists resume_snapshot jsonb;
alter table public.transactions add column if not exists resume_hash text;
alter table public.transactions add column if not exists status_secret_hash text;

create table if not exists public.render_tokens (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  payment_id text not null,
  customer_email text,
  resume_hash text,
  expires_at timestamptz not null,
  claimed_at timestamptz,
  claim_expires_at timestamptz,
  claim_id uuid,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.coupon_redemptions (
  payment_id text primary key,
  coupon_code text not null references public.coupons(code),
  user_email text not null,
  created_at timestamptz not null default now()
);

alter table public.render_tokens add column if not exists resume_hash text;
alter table public.render_tokens add column if not exists claimed_at timestamptz;
alter table public.render_tokens add column if not exists claim_expires_at timestamptz;
alter table public.render_tokens add column if not exists claim_id uuid;

update public.render_tokens
set resume_hash = 'legacy-unscoped'
where resume_hash is null;

alter table public.render_tokens alter column resume_hash set not null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'transactions_coupon_code_fkey'
      and conrelid = 'public.transactions'::regclass
  ) then
    alter table public.transactions
      add constraint transactions_coupon_code_fkey
      foreign key (coupon_code) references public.coupons(code);
  end if;
end;
$$;

create unique index if not exists transactions_external_reference_unique_idx
  on public.transactions(external_reference)
  where external_reference is not null;

create index if not exists transactions_payment_id_idx on public.transactions(payment_id);
create index if not exists transactions_status_created_at_idx on public.transactions(status, created_at desc);
create index if not exists transactions_coupon_code_idx on public.transactions(coupon_code);
create index if not exists transactions_resume_hash_idx on public.transactions(resume_hash);
create index if not exists render_tokens_token_hash_idx on public.render_tokens(token_hash);
create index if not exists render_tokens_payment_id_idx on public.render_tokens(payment_id);
create index if not exists render_tokens_resume_hash_idx on public.render_tokens(resume_hash);
create index if not exists render_tokens_claim_id_idx on public.render_tokens(claim_id);
create index if not exists render_tokens_claim_expires_at_idx on public.render_tokens(claim_expires_at);
create index if not exists coupon_redemptions_payment_id_idx on public.coupon_redemptions(payment_id);
create index if not exists coupon_redemptions_coupon_code_idx on public.coupon_redemptions(coupon_code);

alter table public.render_tokens enable row level security;
alter table public.coupon_redemptions enable row level security;

create or replace function public.redeem_coupon_usage(coupon_code text, user_email text, payment_id_value text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  coupon_row public.coupons%rowtype;
  normalized_code text := upper(trim(coupon_code));
  normalized_email text := lower(trim(user_email));
begin
  if normalized_code = '' or normalized_email = '' then
    return false;
  end if;

  select * into coupon_row
  from public.coupons
  where code = normalized_code
  for update;

  if not found or not coupon_row.is_active then
    return false;
  end if;

  if exists (select 1 from public.coupon_redemptions where payment_id = payment_id_value) then
    return true;
  end if;

  if coupon_row.usage_count >= coupon_row.max_uses then
    return false;
  end if;

  if (
    select count(*)
    from unnest(coupon_row.used_by) as used_email
    where used_email = normalized_email
  ) >= coalesce(coupon_row.max_uses_per_user, 1) then
    return false;
  end if;

  update public.coupons
  set usage_count = usage_count + 1,
      used_by = array_append(used_by, normalized_email)
  where code = normalized_code;

  insert into public.coupon_redemptions(payment_id, coupon_code, user_email)
  values (payment_id_value, normalized_code, normalized_email)
  on conflict (payment_id) do nothing;

  return true;
end;
$$;

revoke all on public.render_tokens from anon, authenticated;
revoke all on public.coupon_redemptions from anon, authenticated;
revoke execute on function public.redeem_coupon_usage(text, text, text) from public, anon, authenticated;
grant execute on function public.redeem_coupon_usage(text, text, text) to service_role;
