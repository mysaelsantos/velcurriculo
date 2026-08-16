-- Commission action plan fixes: persist tip policy/base and project session payment links.

alter table public.comandas
  add column if not exists "tipAmount" numeric(12,2) default 0,
  add column if not exists "tipCommissionPolicy" text default 'exclude';

alter table public.tattoo_project_payments
  add column if not exists "projectSessionId" text,
  add column if not exists "tipAmount" numeric(12,2) default 0,
  add column if not exists "commissionBaseAmount" numeric(12,2),
  add column if not exists "tipCommissionPolicy" text default 'exclude';

do $$
begin
  alter table public.comandas
    drop constraint if exists comandas_tip_commission_policy_check;
  alter table public.comandas
    add constraint comandas_tip_commission_policy_check
    check ("tipCommissionPolicy" is null or "tipCommissionPolicy" in ('exclude', 'include_in_base', 'artist_full'));

  alter table public.tattoo_project_payments
    drop constraint if exists tattoo_project_payments_tip_commission_policy_check;
  alter table public.tattoo_project_payments
    add constraint tattoo_project_payments_tip_commission_policy_check
    check ("tipCommissionPolicy" is null or "tipCommissionPolicy" in ('exclude', 'include_in_base', 'artist_full'));
end $$;

create index if not exists idx_tattoo_project_payments_project_session
  on public.tattoo_project_payments using btree ("projectSessionId");
