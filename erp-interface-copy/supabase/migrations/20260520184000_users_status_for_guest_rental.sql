-- Persist team member active/inactive state so guest rental sync can respect inactive professionals.

alter table public.users
  add column if not exists status text not null default 'Active';

do $$
begin
  alter table public.users
    drop constraint if exists users_status_check;
  alter table public.users
    add constraint users_status_check
    check (status in ('Active', 'Inactive'));
end $$;

create index if not exists idx_users_status
  on public.users using btree (status);
