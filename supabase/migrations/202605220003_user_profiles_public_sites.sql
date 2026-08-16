create table if not exists user_profiles (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  name text,
  pin_hash text,
  pin_set_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists profile_sessions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references user_profiles(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists profile_setup_tokens (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references user_profiles(id) on delete cascade,
  payment_id text,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists user_resumes (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references user_profiles(id) on delete cascade,
  transaction_id uuid references transactions(id) on delete set null,
  payment_id text,
  resume_hash text not null,
  resume_snapshot jsonb not null,
  product text not null default 'pdf_only' check (product in ('pdf_only', 'pdf_plus_site')),
  created_at timestamptz not null default now()
);

create table if not exists public_resume_sites (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references user_profiles(id) on delete cascade,
  published_resume_id uuid references user_resumes(id) on delete set null,
  slug text,
  is_published boolean not null default false,
  title text,
  bio text,
  about text,
  portfolio_url text,
  linkedin_url text,
  whatsapp_url text,
  theme_color text,
  resume_snapshot jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table transactions add column if not exists product text not null default 'pdf_only';
alter table transactions add column if not exists profile_id uuid references user_profiles(id) on delete set null;
alter table transactions add column if not exists user_resume_id uuid references user_resumes(id) on delete set null;

alter table user_profiles enable row level security;
alter table profile_sessions enable row level security;
alter table profile_setup_tokens enable row level security;
alter table user_resumes enable row level security;
alter table public_resume_sites enable row level security;

create unique index if not exists user_profiles_email_unique_idx on user_profiles(lower(email));
create index if not exists profile_sessions_profile_id_idx on profile_sessions(profile_id);
create index if not exists profile_sessions_token_hash_idx on profile_sessions(token_hash);
create index if not exists profile_setup_tokens_token_hash_idx on profile_setup_tokens(token_hash);
create index if not exists profile_setup_tokens_profile_id_idx on profile_setup_tokens(profile_id);
create unique index if not exists user_resumes_transaction_id_unique_idx on user_resumes(transaction_id) where transaction_id is not null;
create unique index if not exists user_resumes_payment_id_unique_idx on user_resumes(payment_id) where payment_id is not null;
create index if not exists user_resumes_profile_id_created_at_idx on user_resumes(profile_id, created_at desc);
create unique index if not exists public_resume_sites_profile_unique_idx on public_resume_sites(profile_id);
create unique index if not exists public_resume_sites_slug_unique_idx on public_resume_sites(lower(slug)) where slug is not null;
create index if not exists public_resume_sites_published_slug_idx on public_resume_sites(lower(slug), is_published);
create index if not exists transactions_product_idx on transactions(product);
create index if not exists transactions_profile_id_idx on transactions(profile_id);

grant all on public.user_profiles to service_role;
grant all on public.profile_sessions to service_role;
grant all on public.profile_setup_tokens to service_role;
grant all on public.user_resumes to service_role;
grant all on public.public_resume_sites to service_role;
