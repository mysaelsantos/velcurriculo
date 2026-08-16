-- Audit trail for Instagram/Meta OAuth configuration changes.
-- Secrets are intentionally never stored here.

CREATE TABLE IF NOT EXISTS public.instagram_oauth_config_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  config_id text NOT NULL DEFAULT 'default',
  action text NOT NULL DEFAULT 'upsert',
  changed_fields text[] NOT NULL DEFAULT '{}',
  requires_reconnect boolean NOT NULL DEFAULT false,
  old_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  new_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  changed_by text,
  changed_by_email text,
  changed_by_role text,
  source text NOT NULL DEFAULT 'admin_panel',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT instagram_oauth_config_audit_config_id_check CHECK (config_id = 'default')
);

CREATE INDEX IF NOT EXISTS idx_instagram_oauth_config_audit_created
  ON public.instagram_oauth_config_audit (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_instagram_oauth_config_audit_config
  ON public.instagram_oauth_config_audit (config_id, created_at DESC);

ALTER TABLE public.instagram_oauth_config_audit ENABLE ROW LEVEL SECURITY;
