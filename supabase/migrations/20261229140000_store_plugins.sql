-- =====================================================================
-- Store plugins: "I'm designing my home" inside a furniture shop's own site
-- (Shopify, WooCommerce, Shopware, Magento). Decisions by Monica, 29 Dec 2026:
--   * guests browse and plan freely; anything that uses AI needs an email
--   * AI is paid with credits each store buys in tiers
--   * only that store's products; the store owner approves their wall pictures
-- Safe on live data: only new tables, functions and one nullable column.
-- =====================================================================

-- 1. One row per connected store ---------------------------------------
CREATE TABLE IF NOT EXISTS public.store_connections (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  embed_key       text NOT NULL UNIQUE DEFAULT ('ms_' || replace(gen_random_uuid()::text, '-', '')),
  owner_user_id   uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  platform        text NOT NULL CHECK (platform IN ('shopify', 'woocommerce', 'shopware', 'magento')),
  name            text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  domain          text NOT NULL CHECK (domain ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'),
  -- Shopify's own address of the shop ("name.myshopify.com"), read from the design page: webhooks come with it
  platform_domain text,
  -- the page of the shop that shows the planner; must carry the embed key (proves the shop is the owner's)
  design_path     text NOT NULL DEFAULT '/' CHECK (design_path LIKE '/%' AND length(design_path) <= 300),
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'uninstalled', 'paused')),
  credits         integer NOT NULL DEFAULT 0 CHECK (credits >= 0),
  -- the most one shopper can use in 24 hours, so nobody can empty a store's credits
  shopper_daily_credits integer NOT NULL DEFAULT 100 CHECK (shopper_daily_credits >= 0),
  verified_at     timestamptz,
  sync_started_at timestamptz,
  last_sync_at    timestamptz,
  last_sync_error text,
  product_count   integer NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now()
);
-- one live connection per shop address (several people may try; only the one who proves it goes live)
CREATE UNIQUE INDEX IF NOT EXISTS store_connections_live_domain ON public.store_connections (domain) WHERE verified_at IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS store_connections_owner_domain ON public.store_connections (owner_user_id, domain);

-- a store's products stay is_active = false, so they never show on the main site; the embed reads them by key
ALTER TABLE public.shop_products ADD COLUMN IF NOT EXISTS connection_id uuid REFERENCES public.store_connections(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_shop_products_connection ON public.shop_products (connection_id) WHERE connection_id IS NOT NULL;

-- 2. Credits -----------------------------------------------------------
-- What stores can buy. Prices are Monica's to set: a tier is only offered once it has a price and is switched on.
CREATE TABLE IF NOT EXISTS public.store_credit_tiers (
  id          text PRIMARY KEY,
  name        text NOT NULL,
  credits     integer NOT NULL CHECK (credits > 0),
  price_cents integer CHECK (price_cents >= 0),
  currency    char(3) NOT NULL DEFAULT 'EUR',
  active      boolean NOT NULL DEFAULT false,
  sort        integer NOT NULL DEFAULT 0,
  CHECK (NOT active OR price_cents IS NOT NULL)
);

-- What each AI function costs a store. NULL = not available inside a store. A function not listed is refused.
CREATE TABLE IF NOT EXISTS public.store_credit_costs (
  fn      text PRIMARY KEY,
  credits integer CHECK (credits >= 0)
);
INSERT INTO public.store_credit_costs (fn, credits) VALUES
  ('analyze-style', 1), ('read-design', 1), ('analyze-floorplan', 1), ('analyze-multiroom-plan', 1), ('extract-walls', 1),
  ('extract-room-items', 1), ('identify-item', 1), ('detect-top-view', 1), ('generate-layout', 1), ('suggest-moodboard-item', 1),
  ('segment-photo', 1),
  ('generate-design', 5), ('generate-highlight-visuals', 5), ('generate-wall-scene', 5), ('replace-wall', 5), ('isolate-product-photos', 5),
  ('make-product-piece', 5),
  -- read products of other shops, or are expensive video: never inside a store
  ('scrape-shop', NULL), ('import-product-link', NULL), ('search-products', NULL), ('scrape-product-image', NULL), ('make-room-tour', NULL)
ON CONFLICT (fn) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.store_credit_ledger (
  id            bigserial PRIMARY KEY,
  connection_id uuid NOT NULL REFERENCES public.store_connections(id) ON DELETE CASCADE,
  delta         integer NOT NULL,
  reason        text NOT NULL CHECK (reason IN ('purchase', 'gift', 'use', 'correction')),
  fn            text,
  user_id       uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  note          text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_store_credit_ledger ON public.store_credit_ledger (connection_id, created_at DESC);

-- 3. Shoppers ----------------------------------------------------------
-- A sign-in made inside a store belongs to that store: the AI it uses is paid by it. Bound to the auth session,
-- not to the person, so the same email on MockUp Studio's own site is never charged to a shop.
CREATE TABLE IF NOT EXISTS public.store_sessions (
  session_id    uuid PRIMARY KEY,
  user_id       uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  connection_id uuid NOT NULL REFERENCES public.store_connections(id) ON DELETE CASCADE,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- A shopper's saved room, kept apart per store and apart from their own MockUp Studio projects.
CREATE TABLE IF NOT EXISTS public.store_journeys (
  user_id       uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  connection_id uuid NOT NULL REFERENCES public.store_connections(id) ON DELETE CASCADE,
  state         jsonb NOT NULL,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, connection_id)
);

-- 4. Functions ---------------------------------------------------------
-- What the embed may know about a store before anyone signs in.
CREATE OR REPLACE FUNCTION public.store_by_key(_key text)
RETURNS TABLE (id uuid, name text, domain text, platform text, stale boolean, has_credits boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.id, c.name, c.domain, c.platform,
         c.last_sync_at IS NULL OR c.last_sync_at < now() - interval '6 hours',
         c.credits > 0
  FROM store_connections c WHERE c.embed_key = _key AND c.status = 'active' AND c.verified_at IS NOT NULL;
$$;

-- The store's own products for the kinds asked for ("sofa", "couch"). Never another store's.
CREATE OR REPLACE FUNCTION public.store_products(_key text, _words text[])
RETURNS SETOF public.shop_products
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.* FROM shop_products p
  JOIN store_connections c ON c.id = p.connection_id
  WHERE c.embed_key = _key AND c.status = 'active' AND c.verified_at IS NOT NULL
    AND coalesce(p.metadata ->> 'in_stock', 'true') <> 'false'
    AND coalesce(p.metadata ->> 'gone', 'false') <> 'true'
    AND EXISTS (SELECT 1 FROM unnest(_words[1:12]) w
                WHERE length(w) > 1 AND (position(lower(w) IN lower(p.name)) > 0
                   OR position(lower(w) IN lower(coalesce(p.type, ''))) > 0
                   OR position(lower(w) IN lower(coalesce(p.metadata ->> 'kind', ''))) > 0))
  ORDER BY p.id LIMIT 200;
$$;

-- Ties the caller's current sign-in to the store it was made in. The first store stays.
CREATE OR REPLACE FUNCTION public.join_store(_key text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _store uuid; _session uuid := nullif(auth.jwt() ->> 'session_id', '')::uuid; _bound uuid;
BEGIN
  IF auth.uid() IS NULL OR _session IS NULL THEN RAISE EXCEPTION 'sign in first'; END IF;
  SELECT c.id INTO _store FROM store_connections c WHERE c.embed_key = _key AND c.status = 'active' AND c.verified_at IS NOT NULL;
  IF _store IS NULL THEN RAISE EXCEPTION 'this shop is not connected'; END IF;
  INSERT INTO store_sessions (session_id, user_id, connection_id) VALUES (_session, auth.uid(), _store)
  ON CONFLICT (session_id) DO NOTHING;
  SELECT connection_id INTO _bound FROM store_sessions WHERE session_id = _session AND user_id = auth.uid();
  IF _bound IS DISTINCT FROM _store THEN RAISE EXCEPTION 'this sign-in belongs to another shop'; END IF;
  RETURN _store;
END $$;

-- Takes the credits for one AI call, all at once so parallel calls can't overspend. Server only.
-- 'none' = not a store sign-in (MockUp Studio's own site: nothing charged here).
CREATE OR REPLACE FUNCTION public.spend_store_credits(_session uuid, _user uuid, _fn text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _store uuid; _cost integer; _listed boolean; _limit integer; _used integer;
BEGIN
  SELECT connection_id INTO _store FROM store_sessions WHERE session_id = _session AND user_id = _user;
  IF _store IS NULL THEN RETURN 'none'; END IF;
  SELECT true, credits INTO _listed, _cost FROM store_credit_costs WHERE fn = _fn;
  IF _listed IS NULL OR _cost IS NULL THEN RETURN 'blocked'; END IF;
  -- the store's row is locked first, so a shopper's parallel calls are counted one after another
  UPDATE store_connections SET credits = credits - _cost WHERE id = _store AND status = 'active' AND credits >= _cost
  RETURNING shopper_daily_credits INTO _limit;
  IF NOT FOUND THEN RETURN 'empty'; END IF;
  SELECT coalesce(-sum(delta), 0) INTO _used FROM store_credit_ledger
   WHERE connection_id = _store AND user_id = _user AND reason = 'use' AND created_at > now() - interval '24 hours';
  IF _cost > 0 AND _used + _cost > _limit THEN
    UPDATE store_connections SET credits = credits + _cost WHERE id = _store;
    RETURN 'limit';
  END IF;
  INSERT INTO store_credit_ledger (connection_id, delta, reason, fn, user_id) VALUES (_store, -_cost, 'use', _fn, _user);
  RETURN 'ok';
END $$;

-- The owner preparing a product's wall picture pays with the store's credits too. Server only.
CREATE OR REPLACE FUNCTION public.spend_connection_credits(_connection uuid, _user uuid, _fn text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _cost integer;
BEGIN
  SELECT credits INTO _cost FROM store_credit_costs WHERE fn = _fn;
  IF _cost IS NULL THEN RETURN 'blocked'; END IF;
  UPDATE store_connections SET credits = credits - _cost
   WHERE id = _connection AND owner_user_id = _user AND status = 'active' AND credits >= _cost;
  IF NOT FOUND THEN RETURN 'empty'; END IF;
  INSERT INTO store_credit_ledger (connection_id, delta, reason, fn, user_id) VALUES (_connection, -_cost, 'use', _fn, _user);
  RETURN 'ok';
END $$;

-- Claims a catalogue refresh: at most one every _every, so a public page can ask for it safely. Server only.
CREATE OR REPLACE FUNCTION public.claim_store_sync(_id uuid, _every interval)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH c AS (UPDATE store_connections SET sync_started_at = now()
             WHERE id = _id AND (sync_started_at IS NULL OR sync_started_at < now() - _every) RETURNING 1)
  SELECT EXISTS (SELECT 1 FROM c);
$$;

-- An owner connects a store. It goes live only after store-sync has found the embed key on the shop itself.
CREATE OR REPLACE FUNCTION public.connect_store(_platform text, _domain text, _name text, _path text DEFAULT '/')
RETURNS public.store_connections LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _row store_connections;
  _host text := lower(regexp_replace(regexp_replace(trim(_domain), '^https?://', '', 'i'), '[/?#].*$', ''));
BEGIN
  IF auth.uid() IS NULL OR NOT (has_role(auth.uid(), 'furniture_shop') OR has_role(auth.uid(), 'admin')) THEN
    RAISE EXCEPTION 'shop accounts only';
  END IF;
  INSERT INTO store_connections (owner_user_id, platform, domain, name, design_path)
  VALUES (auth.uid(), _platform, _host, trim(_name), coalesce(nullif(trim(_path), ''), '/'))
  ON CONFLICT (owner_user_id, domain) DO UPDATE
    SET platform = excluded.platform, name = excluded.name, design_path = excluded.design_path
  RETURNING * INTO _row;
  RETURN _row;
END $$;

-- The owner approves the wall picture they had made of their own product: from then on every shopper sees it.
CREATE OR REPLACE FUNCTION public.approve_store_piece(_product uuid, _category text, _view integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _shared text := format('product:%s:%s:%s', _product, _category, _view);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM shop_products p JOIN store_connections c ON c.id = p.connection_id
                 WHERE p.id = _product AND c.owner_user_id = auth.uid()) THEN
    RAISE EXCEPTION 'not a product of your shop';
  END IF;
  IF EXISTS (SELECT 1 FROM showroom_asset_library WHERE camera_key = 'ortho-p20' AND asset_key = _shared AND NOT approved) THEN
    RAISE EXCEPTION 'MockUp Studio withdrew this picture';
  END IF;
  UPDATE showroom_asset_library SET asset_key = _shared, approved = true
   WHERE camera_key = 'ortho-p20' AND asset_key = _shared || ':' || auth.uid()::text AND 'ready' = ANY (style_tags);
  IF NOT FOUND THEN RAISE EXCEPTION 'make the picture first'; END IF;
END $$;

-- The owner doesn't like the picture: it is dropped, so it can be made again.
CREATE OR REPLACE FUNCTION public.reject_store_piece(_product uuid, _category text, _view integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM shop_products p JOIN store_connections c ON c.id = p.connection_id
                 WHERE p.id = _product AND c.owner_user_id = auth.uid()) THEN
    RAISE EXCEPTION 'not a product of your shop';
  END IF;
  -- renamed, not deleted: it still counts towards the day's limit
  UPDATE showroom_asset_library SET asset_key = 'rejected:' || id, approved = false
   WHERE camera_key = 'ortho-p20' AND asset_key IN (
     format('product:%s:%s:%s:%s', _product, _category, _view, auth.uid()),
     format('product:%s:%s:%s', _product, _category, _view))
     AND 'by:' || auth.uid()::text = ANY (style_tags);
END $$;

-- Every picture made for the caller's store products (approved or waiting).
CREATE OR REPLACE FUNCTION public.my_store_pieces(_connection uuid)
RETURNS TABLE (product_id uuid, category text, view integer, approved boolean, image_url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.id, split_part(a.asset_key, ':', 3), split_part(a.asset_key, ':', 4)::int, a.approved, a.image_paths[1]
  FROM store_connections c
  JOIN shop_products p ON p.connection_id = c.id
  JOIN showroom_asset_library a ON a.camera_key = 'ortho-p20' AND a.asset_key LIKE 'product:' || p.id || ':%'
  WHERE c.id = _connection AND c.owner_user_id = auth.uid() AND 'ready' = ANY (a.style_tags)
    AND (a.approved OR a.asset_key LIKE '%:' || auth.uid()::text);
$$;

-- Admins book purchased or gifted credits (until a payment provider does it by itself).
CREATE OR REPLACE FUNCTION public.add_store_credits(_connection uuid, _credits integer, _reason text, _note text DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _left integer;
BEGIN
  IF NOT has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'admins only'; END IF;
  UPDATE store_connections SET credits = credits + _credits WHERE id = _connection RETURNING credits INTO _left;
  IF _left IS NULL THEN RAISE EXCEPTION 'no such store'; END IF;
  INSERT INTO store_credit_ledger (connection_id, delta, reason, user_id, note) VALUES (_connection, _credits, _reason, auth.uid(), _note);
  RETURN _left;
END $$;

REVOKE EXECUTE ON FUNCTION public.spend_store_credits(uuid, uuid, text), public.spend_connection_credits(uuid, uuid, text),
  public.claim_store_sync(uuid, interval) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.spend_store_credits(uuid, uuid, text), public.spend_connection_credits(uuid, uuid, text),
  public.claim_store_sync(uuid, interval) TO service_role;
REVOKE EXECUTE ON FUNCTION public.join_store(text), public.connect_store(text, text, text, text), public.approve_store_piece(uuid, text, integer),
  public.reject_store_piece(uuid, text, integer), public.my_store_pieces(uuid), public.add_store_credits(uuid, integer, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_store(text), public.connect_store(text, text, text, text), public.approve_store_piece(uuid, text, integer),
  public.reject_store_piece(uuid, text, integer), public.my_store_pieces(uuid), public.add_store_credits(uuid, integer, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.store_by_key(text), public.store_products(text, text[]) TO anon, authenticated;

-- 5. Access ------------------------------------------------------------
ALTER TABLE public.store_connections   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_credit_tiers  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_credit_costs  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_credit_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_sessions      ENABLE ROW LEVEL SECURITY; -- no policies: only the functions above touch it
ALTER TABLE public.store_journeys      ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owners see their store" ON public.store_connections FOR SELECT TO authenticated
  USING (owner_user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins change stores" ON public.store_connections FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Owners see offered tiers" ON public.store_credit_tiers FOR SELECT TO authenticated
  USING (active OR public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins set tiers" ON public.store_credit_tiers FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Signed in read costs" ON public.store_credit_costs FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admins set costs" ON public.store_credit_costs FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Owners see their ledger" ON public.store_credit_ledger FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin')
         OR EXISTS (SELECT 1 FROM store_connections c WHERE c.id = connection_id AND c.owner_user_id = auth.uid()));
CREATE POLICY "Shoppers keep their room" ON public.store_journeys FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

REVOKE ALL ON public.store_connections, public.store_credit_tiers, public.store_credit_costs, public.store_credit_ledger,
  public.store_sessions, public.store_journeys FROM anon, authenticated;
GRANT SELECT, UPDATE ON public.store_connections TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.store_credit_tiers, public.store_credit_costs, public.store_journeys TO authenticated;
GRANT SELECT ON public.store_credit_ledger TO authenticated;
GRANT ALL ON public.store_connections, public.store_credit_tiers, public.store_credit_costs, public.store_credit_ledger,
  public.store_sessions, public.store_journeys TO service_role;
GRANT USAGE ON SEQUENCE public.store_credit_ledger_id_seq TO service_role;
