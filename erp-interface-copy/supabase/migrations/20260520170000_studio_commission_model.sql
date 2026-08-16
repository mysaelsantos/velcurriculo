-- Studio commission model: store studio share explicitly while keeping commissions.amount as artist payout.

alter table public.calendar_events
  add column if not exists "bookingChannel" text default 'walk_in';

alter table public.comandas
  add column if not exists "bookingChannel" text default 'walk_in';

alter table public.tattoo_quote_requests
  add column if not exists "bookingChannel" text default 'walk_in';

alter table public.tattoo_projects
  add column if not exists "bookingChannel" text default 'walk_in';

alter table public.tattoo_project_payments
  add column if not exists "bookingChannel" text default 'walk_in';

alter table public.team_members
  add column if not exists "compensationProfile" text default 'commission',
  add column if not exists "guestRentalPeriod" text,
  add column if not exists "guestRentalAmount" numeric(12,2) default 0,
  add column if not exists "specialCommissionEligible" boolean default false;

alter table public.commission_rules
  add column if not exists "bookingChannel" text,
  add column if not exists "studioRatePercent" numeric,
  add column if not exists "calculationModel" text default 'studio_share',
  add column if not exists "compensationProfile" text default 'commission',
  add column if not exists "rentalPeriod" text,
  add column if not exists "rentalAmount" numeric(12,2) default 0;

alter table public.commissions
  add column if not exists "bookingChannel" text,
  add column if not exists "studioRatePercent" numeric,
  add column if not exists "studioAmount" numeric(12,2),
  add column if not exists "artistRatePercent" numeric,
  add column if not exists "calculationModel" text default 'studio_share';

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
        'manual_adjustment'::text,
        'space_rental'::text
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
        'manual_adjustment'::text,
        'space_rental'::text
      ]
    )
  );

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
        'manual_adjustment'::text,
        'space_rental'::text
      ]
    )
  );

do $$
begin
  alter table public.calendar_events
    drop constraint if exists calendar_events_booking_channel_check;
  alter table public.calendar_events
    add constraint calendar_events_booking_channel_check
    check ("bookingChannel" is null or "bookingChannel" in ('walk_in', 'tempo_bar', 'ab', 'special'));

  alter table public.comandas
    drop constraint if exists comandas_booking_channel_check;
  alter table public.comandas
    add constraint comandas_booking_channel_check
    check ("bookingChannel" is null or "bookingChannel" in ('walk_in', 'tempo_bar', 'ab', 'special'));

  alter table public.tattoo_quote_requests
    drop constraint if exists tattoo_quote_requests_booking_channel_check;
  alter table public.tattoo_quote_requests
    add constraint tattoo_quote_requests_booking_channel_check
    check ("bookingChannel" is null or "bookingChannel" in ('walk_in', 'tempo_bar', 'ab', 'special'));

  alter table public.tattoo_projects
    drop constraint if exists tattoo_projects_booking_channel_check;
  alter table public.tattoo_projects
    add constraint tattoo_projects_booking_channel_check
    check ("bookingChannel" is null or "bookingChannel" in ('walk_in', 'tempo_bar', 'ab', 'special'));

  alter table public.tattoo_project_payments
    drop constraint if exists tattoo_project_payments_booking_channel_check;
  alter table public.tattoo_project_payments
    add constraint tattoo_project_payments_booking_channel_check
    check ("bookingChannel" is null or "bookingChannel" in ('walk_in', 'tempo_bar', 'ab', 'special'));

  alter table public.commissions
    drop constraint if exists commissions_booking_channel_check;
  alter table public.commissions
    add constraint commissions_booking_channel_check
    check ("bookingChannel" is null or "bookingChannel" in ('walk_in', 'tempo_bar', 'ab', 'special'));

  alter table public.commission_rules
    drop constraint if exists commission_rules_booking_channel_check;
  alter table public.commission_rules
    add constraint commission_rules_booking_channel_check
    check ("bookingChannel" is null or "bookingChannel" in ('walk_in', 'tempo_bar', 'ab', 'special'));

  alter table public.team_members
    drop constraint if exists team_members_compensation_profile_check;
  alter table public.team_members
    add constraint team_members_compensation_profile_check
    check ("compensationProfile" in ('commission', 'guest_rental'));

  alter table public.team_members
    drop constraint if exists team_members_guest_rental_period_check;
  alter table public.team_members
    add constraint team_members_guest_rental_period_check
    check ("guestRentalPeriod" is null or "guestRentalPeriod" in ('weekly', 'monthly'));

  alter table public.commission_rules
    drop constraint if exists commission_rules_calculation_model_check;
  alter table public.commission_rules
    add constraint commission_rules_calculation_model_check
    check ("calculationModel" in ('studio_share', 'manual_adjustment', 'legacy'));

  alter table public.commission_rules
    drop constraint if exists commission_rules_compensation_profile_check;
  alter table public.commission_rules
    add constraint commission_rules_compensation_profile_check
    check ("compensationProfile" is null or "compensationProfile" in ('commission', 'guest_rental'));

  alter table public.commission_rules
    drop constraint if exists commission_rules_rental_period_check;
  alter table public.commission_rules
    add constraint commission_rules_rental_period_check
    check ("rentalPeriod" is null or "rentalPeriod" in ('weekly', 'monthly'));

  alter table public.commissions
    drop constraint if exists commissions_calculation_model_check;
  alter table public.commissions
    add constraint commissions_calculation_model_check
    check ("calculationModel" is null or "calculationModel" in ('studio_share', 'manual_adjustment', 'legacy'));
end $$;

create index if not exists idx_commission_rules_booking_channel
  on public.commission_rules using btree ("bookingChannel", active, priority);

create index if not exists idx_commissions_booking_channel
  on public.commissions using btree ("bookingChannel", period);

-- Seed the default tattoo studio channels. Existing rows with the same generated IDs are updated in place.
insert into public.commission_rules (
  id, name, description, "sourceType", "calculationMode", "valueMode", "ratePercent",
  "studioRatePercent", "bookingChannel", "calculationModel", "periodScope", priority,
  "ruleVersion", active, metadata
) values
  ('00000000-0000-4000-8000-000000000501', 'Walk-in / Página', 'Cliente de rua ou agendado pela página do estúdio.', 'single_service', 'individual', 'percent', 50, 50, 'walk_in', 'studio_share', 'month', 10, 1, true, '{"seed":"studio_commission_model"}'::jsonb),
  ('00000000-0000-4000-8000-000000000502', 'Tempo Bar', 'Cliente vindo do canal Tempo Bar.', 'single_service', 'individual', 'percent', 60, 40, 'tempo_bar', 'studio_share', 'month', 20, 1, true, '{"seed":"studio_commission_model"}'::jsonb),
  ('00000000-0000-4000-8000-000000000503', 'AB', 'Cliente vindo do canal AB.', 'single_service', 'individual', 'percent', 70, 30, 'ab', 'studio_share', 'month', 30, 1, true, '{"seed":"studio_commission_model"}'::jsonb),
  ('00000000-0000-4000-8000-000000000504', 'Agendamento Especial', 'Exceção especial por profissional elegível.', 'single_service', 'individual', 'percent', 75, 25, 'special', 'studio_share', 'month', 1, 1, true, '{"seed":"studio_commission_model"}'::jsonb),
  ('00000000-0000-4000-8000-000000000511', 'Walk-in / Página · Projeto', 'Cliente de rua ou página em pagamento de projeto.', 'project_payment', 'individual', 'percent', 50, 50, 'walk_in', 'studio_share', 'month', 10, 1, true, '{"seed":"studio_commission_model"}'::jsonb),
  ('00000000-0000-4000-8000-000000000512', 'Tempo Bar · Projeto', 'Cliente Tempo Bar em pagamento de projeto.', 'project_payment', 'individual', 'percent', 60, 40, 'tempo_bar', 'studio_share', 'month', 20, 1, true, '{"seed":"studio_commission_model"}'::jsonb),
  ('00000000-0000-4000-8000-000000000513', 'AB · Projeto', 'Cliente AB em pagamento de projeto.', 'project_payment', 'individual', 'percent', 70, 30, 'ab', 'studio_share', 'month', 30, 1, true, '{"seed":"studio_commission_model"}'::jsonb),
  ('00000000-0000-4000-8000-000000000514', 'Agendamento Especial · Projeto', 'Exceção especial por profissional em projeto.', 'project_payment', 'individual', 'percent', 75, 25, 'special', 'studio_share', 'month', 1, 1, true, '{"seed":"studio_commission_model"}'::jsonb)
on conflict (id) do update set
  name = excluded.name,
  description = excluded.description,
  "sourceType" = excluded."sourceType",
  "calculationMode" = excluded."calculationMode",
  "valueMode" = excluded."valueMode",
  "ratePercent" = excluded."ratePercent",
  "studioRatePercent" = excluded."studioRatePercent",
  "bookingChannel" = excluded."bookingChannel",
  "calculationModel" = excluded."calculationModel",
  priority = excluded.priority,
  active = excluded.active,
  metadata = coalesce(commission_rules.metadata, '{}'::jsonb) || excluded.metadata,
  "updatedAt" = now();
