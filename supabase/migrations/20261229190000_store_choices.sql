-- =====================================================================
-- What shoppers choose in a shop's room planner, recorded to learn which furniture people combine.
-- Nothing is recorded unless ALL of these hold:
--   1. an admin has offered the terms to shops (the draft below is switched off until a lawyer has checked it)
--   2. the shop's owner agreed to those terms
--   3. the shopper pressed "Yes, share" in the planner
-- No name, email, account, photo, address or free text is stored: only fixed words, sizes in bands, and the shop's
-- own product numbers, under a random code made in the shopper's browser. With that code the shopper can delete it all.
-- Safe on live data: new tables and functions, one nullable column, one function replaced with one more answer.
-- =====================================================================

-- 1. The terms a shop agrees to, word for word. Their text never changes; a new version is a new row.
CREATE TABLE IF NOT EXISTS public.store_learning_terms (
  version    text PRIMARY KEY,
  body       text NOT NULL,
  offered    boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS store_learning_terms_one_offered ON public.store_learning_terms (offered) WHERE offered;
INSERT INTO public.store_learning_terms (version, body) VALUES ('draft-2026-12-29',
'I allow MockUp Studio to record which of my products customers are shown, choose, remove and put in the cart in the room planner, and to use these records, my product data and results derived from them to develop, train and improve MockUp Studio''s own recommendation and AI models, also for other shops. Other shops never see my records or my shop''s name. Customers are asked first, and no names, emails or photos are recorded. I can switch this off at any time: recording stops and my shop''s records are deleted. Models already trained are not undone.')
ON CONFLICT (version) DO NOTHING;

-- 2. Each shop's yes and no, kept as proof.
ALTER TABLE public.store_connections ADD COLUMN IF NOT EXISTS learning_since timestamptz;
CREATE TABLE IF NOT EXISTS public.store_learning_consents (
  id            bigserial PRIMARY KEY,
  connection_id uuid NOT NULL REFERENCES public.store_connections(id) ON DELETE CASCADE,
  agreed        boolean NOT NULL,
  version       text REFERENCES public.store_learning_terms(version),
  user_id       uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_store_learning_consents ON public.store_learning_consents (connection_id, id DESC);

-- 3. The choices. "day", not a time, so a row can't be matched with a sign-in or an order.
CREATE TABLE IF NOT EXISTS public.store_choices (
  id            bigserial PRIMARY KEY,
  connection_id uuid NOT NULL REFERENCES public.store_connections(id) ON DELETE CASCADE,
  room          uuid NOT NULL,                 -- the random code, not an account or project
  day           date NOT NULL DEFAULT current_date,
  event         text NOT NULL CHECK (event IN ('suggested', 'missing', 'chosen', 'removed', 'cart')),
  piece         text NOT NULL CHECK (piece ~ '^[a-z ]{2,30}$'),
  product_id    uuid,                          -- the shop's product; none for 'missing'
  price         numeric,
  currency      text,
  shown         uuid[] NOT NULL DEFAULT '{}',  -- 'chosen': the products offered, in their order
  room_type     text,
  room_size     text CHECK (room_size IN ('S', 'M', 'L', 'XL')),
  styles        text[] NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_store_choices_room ON public.store_choices (connection_id, room);
CREATE INDEX IF NOT EXISTS idx_store_choices_day ON public.store_choices (day);

-- 4. The planner learns whether this shop takes part.
DROP FUNCTION IF EXISTS public.store_by_key(text);
CREATE FUNCTION public.store_by_key(_key text)
RETURNS TABLE (id uuid, name text, domain text, platform text, stale boolean, has_credits boolean, video boolean, learning boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.id, c.name, c.domain, c.platform,
         c.last_sync_at IS NULL OR c.last_sync_at < now() - interval '6 hours',
         c.credits > 0 OR (c.plan_until > now() AND (c.plan_credits > 0 OR c.plan_period_end <= now())),
         c.video_enabled, c.learning_since IS NOT NULL
  FROM store_connections c WHERE c.embed_key = _key AND c.status = 'active' AND c.verified_at IS NOT NULL;
$$;

-- The owner agrees to the offered terms, or takes it back: then the shop's records are deleted at once.
CREATE OR REPLACE FUNCTION public.set_store_learning(_connection uuid, _version text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF _version IS NOT NULL AND NOT EXISTS (SELECT 1 FROM store_learning_terms WHERE version = _version AND offered) THEN
    RAISE EXCEPTION 'these terms are not offered';
  END IF;
  UPDATE store_connections SET learning_since = CASE WHEN _version IS NULL THEN NULL ELSE coalesce(learning_since, now()) END
   WHERE id = _connection AND owner_user_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'not your shop'; END IF;
  INSERT INTO store_learning_consents (connection_id, agreed, version, user_id) VALUES (_connection, _version IS NOT NULL, _version, auth.uid());
  IF _version IS NULL THEN DELETE FROM store_choices WHERE connection_id = _connection; END IF;
END $$;

-- A shop that uninstalls (or that Shopify asks us to forget) has taken its yes back too.
CREATE OR REPLACE FUNCTION public.end_store_learning() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status = 'uninstalled' AND OLD.status <> 'uninstalled' AND OLD.learning_since IS NOT NULL THEN
    NEW.learning_since := NULL;
    INSERT INTO store_learning_consents (connection_id, agreed) VALUES (NEW.id, false);
    DELETE FROM store_choices WHERE connection_id = NEW.id;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS end_store_learning ON public.store_connections;
CREATE TRIGGER end_store_learning BEFORE UPDATE OF status ON public.store_connections FOR EACH ROW EXECUTE FUNCTION public.end_store_learning();

-- Writes a shopper's choices. The shop comes from the sign-in, never from the browser; who it was is not stored.
-- Anything unknown is dropped, never stored: another shop's product, an unlisted word. Returns how many were kept.
CREATE OR REPLACE FUNCTION public.record_store_choices(_room uuid, _context jsonb, _events jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _store uuid; _kept integer; _size text := _context ->> 'size'; _type text := _context ->> 'room'; _styles text[];
  _rooms constant text[] := ARRAY['living-room', 'bedroom', 'kitchen', 'dining-room', 'office', 'bathroom', 'kids-room', 'hallway'];
  _words constant text[] := ARRAY['modern', 'contemporary', 'minimalist', 'scandinavian', 'japandi', 'industrial', 'rustic', 'farmhouse', 'bohemian',
    'classic', 'traditional', 'mid-century', 'art deco', 'coastal', 'mediterranean', 'vintage', 'glam', 'eclectic', 'organic', 'transitional'];
BEGIN
  SELECT c.id INTO _store FROM store_sessions s JOIN store_connections c ON c.id = s.connection_id
   WHERE s.session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid AND s.user_id = auth.uid()
     AND c.status = 'active' AND c.learning_since IS NOT NULL;
  IF _store IS NULL OR _room IS NULL OR jsonb_typeof(_events) IS DISTINCT FROM 'array' THEN RETURN 0; END IF;
  -- nobody fills the table: 500 rows a room, 20,000 a shop a day
  IF (SELECT count(*) FROM store_choices WHERE connection_id = _store AND room = _room) >= 500
     OR (SELECT count(*) FROM store_choices WHERE connection_id = _store AND day = current_date) >= 20000 THEN RETURN 0; END IF;
  -- nothing is kept longer than two years
  DELETE FROM store_choices WHERE day < current_date - 730;
  IF NOT coalesce(_type = ANY (_rooms), false) THEN _type := NULL; END IF;
  IF NOT coalesce(_size IN ('S', 'M', 'L', 'XL'), false) THEN _size := NULL; END IF;
  IF jsonb_typeof(_context -> 'styles') = 'array' THEN
    SELECT array_agg(DISTINCT w) INTO _styles FROM jsonb_array_elements_text(_context -> 'styles') w WHERE w = ANY (_words);
  END IF;
  INSERT INTO store_choices (connection_id, room, event, piece, product_id, price, currency, shown, room_type, room_size, styles)
  SELECT _store, _room, e ->> 'event', e ->> 'piece', p.id, p.price, p.currency,
         CASE WHEN e ->> 'event' = 'chosen' AND jsonb_typeof(e -> 'shown') = 'array' THEN coalesce((
           SELECT array_agg(q.id ORDER BY x.n) FROM jsonb_array_elements_text(e -> 'shown') WITH ORDINALITY x(v, n)
           JOIN shop_products q ON q.id::text = x.v AND q.connection_id = _store WHERE x.n <= 5), '{}') ELSE '{}' END,
         _type, _size, coalesce(_styles, '{}')
  FROM (SELECT v AS e, n FROM jsonb_array_elements(_events) WITH ORDINALITY t(v, n) WHERE n <= 60) t
  LEFT JOIN shop_products p ON p.id::text = e ->> 'product' AND p.connection_id = _store
  WHERE e ->> 'event' IN ('suggested', 'missing', 'chosen', 'removed', 'cart') AND e ->> 'piece' = ANY (ARRAY['coffee table', 'side table',
      'dining table', 'dining chair', 'armchair', 'bench', 'tv unit', 'wardrobe', 'sideboard', 'bookcase', 'desk', 'sofa bed', 'sofa', 'bed',
      'floor lamp', 'pendant', 'sconce', 'lamp', 'mirror', 'rug', 'curtain', 'table', 'chair', 'other'])
    AND (e ->> 'event' = 'missing') = (p.id IS NULL)
  ORDER BY n;
  GET DIAGNOSTICS _kept = ROW_COUNT;
  RETURN _kept;
END $$;

-- The shopper takes it back: everything under their code goes. Works after the shop has stopped taking part, too.
CREATE OR REPLACE FUNCTION public.forget_store_choices(_room uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  DELETE FROM store_choices WHERE room = _room;
$$;

-- What an owner sees: since when, and how much. No rooms, no codes.
CREATE OR REPLACE FUNCTION public.store_learning(_connection uuid)
RETURNS TABLE (since timestamptz, rooms bigint, choices bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.learning_since, count(DISTINCT x.room), count(x.id)
  FROM store_connections c LEFT JOIN store_choices x ON x.connection_id = c.id
  WHERE c.id = _connection AND (c.owner_user_id = auth.uid() OR has_role(auth.uid(), 'admin')) GROUP BY c.id;
$$;

REVOKE EXECUTE ON FUNCTION public.end_store_learning() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.set_store_learning(uuid, text), public.record_store_choices(uuid, jsonb, jsonb), public.store_learning(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_store_learning(uuid, text), public.record_store_choices(uuid, jsonb, jsonb), public.store_learning(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.store_by_key(text), public.forget_store_choices(uuid) TO anon, authenticated;

-- 5. Access ------------------------------------------------------------
ALTER TABLE public.store_learning_terms    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_learning_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_choices           ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Offered terms are read" ON public.store_learning_terms FOR SELECT TO authenticated
  USING (offered OR public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins offer terms" ON public.store_learning_terms FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Owners see their agreements" ON public.store_learning_consents FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR EXISTS (SELECT 1 FROM store_connections c WHERE c.id = connection_id AND c.owner_user_id = auth.uid()));
CREATE POLICY "Admins read choices" ON public.store_choices FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
REVOKE ALL ON public.store_learning_terms, public.store_learning_consents, public.store_choices FROM anon, authenticated;
GRANT SELECT ON public.store_learning_terms, public.store_learning_consents, public.store_choices TO authenticated;
GRANT UPDATE (offered) ON public.store_learning_terms TO authenticated; -- never the words themselves
GRANT ALL ON public.store_learning_terms, public.store_learning_consents, public.store_choices TO service_role;
GRANT USAGE ON SEQUENCE public.store_choices_id_seq, public.store_learning_consents_id_seq TO service_role;
