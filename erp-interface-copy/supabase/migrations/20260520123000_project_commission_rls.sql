-- Allow project commission source types and self-owned project commission inserts.

alter table public.commission_pool_items
  drop constraint if exists "commission_pool_items_sourceType_check";

alter table public.commission_pool_items
  add constraint "commission_pool_items_sourceType_check"
  check (
    "sourceType" = any (
      array[
        'single_service'::text,
        'project_service'::text,
        'project_payment'::text,
        'subscription_service'::text,
        'product_sale'::text,
        'subscription_sale'::text,
        'manual_adjustment'::text
      ]
    )
  );

alter table public.commission_rules
  drop constraint if exists commission_rules_sourcetype_check;

alter table public.commission_rules
  add constraint commission_rules_sourcetype_check
  check (
    "sourceType" = any (
      array[
        'single_service'::text,
        'project_service'::text,
        'project_payment'::text,
        'subscription_service'::text,
        'product_sale'::text,
        'subscription_sale'::text,
        'goal_bonus'::text,
        'operational_bonus'::text,
        'cash_balance_bonus'::text,
        'manual_adjustment'::text
      ]
    )
  );

alter table public.commissions
  drop constraint if exists commissions_sourcetype_check;

alter table public.commissions
  add constraint commissions_sourcetype_check
  check (
    "sourceType" is null
    or "sourceType" = any (
      array[
        'single_service'::text,
        'project_service'::text,
        'project_payment'::text,
        'subscription_service'::text,
        'product_sale'::text,
        'subscription_sale'::text,
        'goal_bonus'::text,
        'operational_bonus'::text,
        'cash_balance_bonus'::text,
        'manual_adjustment'::text
      ]
    )
  );

drop policy if exists commissions_project_self_insert on public.commissions;

create policy commissions_project_self_insert
  on public.commissions
  for insert
  to authenticated
  with check (
    "employeeId" = auth.uid()::text
    and status = 'pending'
    and "sourceType" in ('project_service', 'project_payment')
  );
