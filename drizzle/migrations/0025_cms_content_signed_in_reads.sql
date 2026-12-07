DROP POLICY IF EXISTS "Public can view cms content" ON public.cms_content;
CREATE POLICY "Signed-in users can view cms content" ON public.cms_content FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
REVOKE SELECT ON public.cms_content FROM anon;