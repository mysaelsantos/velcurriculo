DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'app_settings',
    'clients', 'services', 'products', 'comandas', 'comanda_items',
    'subscription_plans', 'subscriptions',
    'users', 'transactions', 'contracts', 'budgets',
    'calendar_events', 'personal_tasks', 'system_notifications',
    'pipeline_stages', 'recurring_expenses',
    'commissions', 'withdrawals', 'payment_records',
    'commission_rules', 'commission_rule_tiers', 'commission_rule_targets',
    'commission_pools', 'commission_pool_participants', 'commission_pool_items',
    'work_schedules', 'work_schedule_exceptions',
    'schedule_change_requests', 'schedule_publications',
    'units', 'unit_members',
    'client_reviews', 'evaluations', 'vacations', 'time_entries',
    'service_credentials', 'goals', 'weekly_checkins', 'client_interactions',
    'cash_movements', 'cash_sessions',
    'referral_goals'
  ] LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', table_name);
    EXCEPTION
      WHEN duplicate_object THEN
        NULL;
      WHEN undefined_table THEN
        NULL;
      WHEN undefined_object THEN
        NULL;
    END;
  END LOOP;
END $$;
