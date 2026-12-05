DROP POLICY IF EXISTS "Signed-in users can read showroom assets" ON storage.objects;
CREATE POLICY "Signed-in users read library pieces; project members read their scenes" ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'showroom-scene-assets' AND (
    (storage.foldername(name))[1] = 'library'
    OR (
      (storage.foldername(name))[2] ~ '^[0-9a-f-]{36}$'
      AND public.can_access_project(((storage.foldername(name))[2])::uuid)
    )
  )
);