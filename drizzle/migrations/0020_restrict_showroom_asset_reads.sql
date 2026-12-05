DROP POLICY IF EXISTS "Public read published showroom assets" ON storage.objects;
CREATE POLICY "Signed-in users read showroom assets" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'showroom-scene-assets' AND auth.uid() IS NOT NULL);