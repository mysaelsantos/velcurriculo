begin;

-- A purchase remains immutable. A one-use render token may authorize one revised snapshot.
alter table public.render_tokens add column if not exists authorized_snapshot jsonb;
alter table public.render_tokens add column if not exists source_resume_hash text;

create table if not exists public.resume_conversations (
  profile_id uuid not null references public.user_profiles(id) on delete cascade,
  id text not null check (id ~ '^[A-Za-z0-9_-]{1,100}$'),
  payment_id text not null,
  resume_snapshot jsonb not null,
  flow_state jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (profile_id, id)
);
create index if not exists resume_conversations_profile_updated_idx on public.resume_conversations(profile_id, updated_at desc);
alter table public.resume_conversations enable row level security;
revoke all on public.resume_conversations from public, anon, authenticated;
grant all on public.resume_conversations to service_role;
-- Existing render-token browser restrictions remain in effect for the new columns too.
revoke all on public.render_tokens from public, anon, authenticated;
grant all on public.render_tokens to service_role;

notify pgrst, 'reload schema';
commit;
