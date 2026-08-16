ALTER TABLE public.units
  ADD COLUMN IF NOT EXISTS "coverImage" text,
  ADD COLUMN IF NOT EXISTS "profileImage" text;

UPDATE public.units
SET "profileImage" = image
WHERE "profileImage" IS NULL
  AND image IS NOT NULL;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'unit-images',
  'unit-images',
  true,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml']::text[]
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
      AND policyname = 'unit_images_public_read'
  ) THEN
    CREATE POLICY unit_images_public_read
      ON storage.objects
      FOR SELECT
      TO public
      USING (bucket_id = 'unit-images');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'unit_images_authenticated_insert'
  ) THEN
    CREATE POLICY unit_images_authenticated_insert
      ON storage.objects
      FOR INSERT
      TO authenticated
      WITH CHECK (bucket_id = 'unit-images');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'unit_images_authenticated_update'
  ) THEN
    CREATE POLICY unit_images_authenticated_update
      ON storage.objects
      FOR UPDATE
      TO authenticated
      USING (bucket_id = 'unit-images')
      WITH CHECK (bucket_id = 'unit-images');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'unit_images_authenticated_delete'
  ) THEN
    CREATE POLICY unit_images_authenticated_delete
      ON storage.objects
      FOR DELETE
      TO authenticated
      USING (bucket_id = 'unit-images');
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
