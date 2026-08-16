-- Adds encrypted-at-rest fields for the Instagram/Meta app secret.
-- The legacy app_secret column is kept temporarily for backward-compatible migration.

ALTER TABLE public.instagram_oauth_config
  ADD COLUMN IF NOT EXISTS app_secret_encrypted text,
  ADD COLUMN IF NOT EXISTS app_secret_iv text,
  ADD COLUMN IF NOT EXISTS app_secret_tag text,
  ADD COLUMN IF NOT EXISTS app_secret_key_version text,
  ADD COLUMN IF NOT EXISTS app_secret_encrypted_at timestamptz;

COMMENT ON COLUMN public.instagram_oauth_config.app_secret IS
  'Legacy plaintext fallback. New writes should prefer app_secret_encrypted and clear this field.';

COMMENT ON COLUMN public.instagram_oauth_config.app_secret_encrypted IS
  'AES-256-GCM ciphertext for the Meta app secret, encoded as base64url.';

COMMENT ON COLUMN public.instagram_oauth_config.app_secret_iv IS
  'AES-256-GCM IV/nonce for app_secret_encrypted, encoded as base64url.';

COMMENT ON COLUMN public.instagram_oauth_config.app_secret_tag IS
  'AES-256-GCM authentication tag for app_secret_encrypted, encoded as base64url.';

COMMENT ON COLUMN public.instagram_oauth_config.app_secret_key_version IS
  'Application-managed key version used to encrypt app_secret_encrypted.';
