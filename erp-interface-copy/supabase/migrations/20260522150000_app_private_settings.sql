-- Private application settings used only by server-side handlers.
-- RLS is enabled and no client policies are created; access is expected through
-- Supabase service role from trusted backend code.

CREATE TABLE IF NOT EXISTS public.app_private_settings (
  key text PRIMARY KEY,
  value text NOT NULL,
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.app_private_settings ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.app_private_settings IS
  'Server-only private settings. Do not expose through frontend or anon/authenticated policies.';

COMMENT ON COLUMN public.app_private_settings.value IS
  'Sensitive value consumed only by service-role backend code.';
