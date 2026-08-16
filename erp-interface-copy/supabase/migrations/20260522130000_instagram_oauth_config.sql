-- Stores Meta app credentials for Instagram OAuth.
-- Access is intentionally backend-only through the service role.

CREATE TABLE IF NOT EXISTS public.instagram_oauth_config (
  id text PRIMARY KEY DEFAULT 'default' CHECK (id = 'default'),
  app_id text NOT NULL DEFAULT '',
  app_secret text NOT NULL DEFAULT '',
  redirect_uri text NOT NULL DEFAULT '',
  scope text NOT NULL DEFAULT 'instagram_business_basic',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);

ALTER TABLE public.instagram_oauth_config ENABLE ROW LEVEL SECURITY;
