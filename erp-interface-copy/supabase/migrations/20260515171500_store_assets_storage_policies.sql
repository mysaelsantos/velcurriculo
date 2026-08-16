INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'store-assets',
  'store-assets',
  true,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml', 'video/mp4', 'video/webm']::text[]
)
ON CONFLICT (id) DO UPDATE
SET
  public = true,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'store_assets_public_read'
  ) THEN
    CREATE POLICY store_assets_public_read
      ON storage.objects
      FOR SELECT
      TO public
      USING (bucket_id = 'store-assets');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'store_assets_authenticated_insert'
  ) THEN
    CREATE POLICY store_assets_authenticated_insert
      ON storage.objects
      FOR INSERT
      TO authenticated
      WITH CHECK (bucket_id = 'store-assets');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'store_assets_authenticated_update'
  ) THEN
    CREATE POLICY store_assets_authenticated_update
      ON storage.objects
      FOR UPDATE
      TO authenticated
      USING (bucket_id = 'store-assets')
      WITH CHECK (bucket_id = 'store-assets');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'store_assets_authenticated_delete'
  ) THEN
    CREATE POLICY store_assets_authenticated_delete
      ON storage.objects
      FOR DELETE
      TO authenticated
      USING (bucket_id = 'store-assets');
  END IF;
END $$;
