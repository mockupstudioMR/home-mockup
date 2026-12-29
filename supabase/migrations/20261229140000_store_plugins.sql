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
  -- free and extra bought credits: never expire, used after the subscription's own
  credits         integer NOT NULL DEFAULT 0 CHECK (credits >= 0),
  -- the subscription: paid until plan_until; its credits start full in each month and don't carry over
  plan            text,
  plan_until      timestamptz,
  plan_period_end timestamptz,
  plan_credits    integer NOT NULL DEFAULT 0 CHECK (plan_credits >= 0),
  -- the most one shopper can use in 24 hours, so nobody can empty a store's credits
  shopper_daily_credits integer NOT NULL DEFAULT 35 CHECK (shopper_daily_credits >= 0),
  -- the owner lets shoppers make the video walk (once each, 210 credits)
  video_enabled   boolean NOT NULL DEFAULT false,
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
-- What stores can buy (approved by Monica, 29 Dec 2026: euros, plus VAT; about 50 % margin at 1.5 cents of AI cost a credit).
CREATE TABLE IF NOT EXISTS public.store_credit_tiers (
  id          text PRIMARY KEY,
  name        text NOT NULL,
  kind        text NOT NULL DEFAULT 'pack' CHECK (kind IN ('pack', 'monthly')),
  credits     integer NOT NULL CHECK (credits > 0),
  price_cents integer CHECK (price_cents >= 0),
  currency    char(3) NOT NULL DEFAULT 'EUR',
  active      boolean NOT NULL DEFAULT false,
  sort        integer NOT NULL DEFAULT 0,
  CHECK (NOT active OR price_cents IS NOT NULL)
);
INSERT INTO public.store_credit_tiers (id, name, kind, credits, price_cents, active, sort) VALUES
  ('monthly-1500', 'Monthly 1,500', 'monthly', 1500, 4900, true, 10),
  ('extra-600', 'Extra 600', 'pack', 600, 1999, true, 20),
  ('extra-1200', 'Extra 1,200', 'pack', 1200, 3999, true, 30),
  ('pro-15000', 'Pro 15,000', 'monthly', 15000, 49900, true, 40)
ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.store_connections ADD CONSTRAINT store_connections_plan_fkey FOREIGN KEY (plan) REFERENCES public.store_credit_tiers(id);

-- 300 free credits, once per shop address (kept when a connection is deleted, so reconnecting gives no second gift).
CREATE TABLE IF NOT EXISTS public.store_free_credits (
  domain   text PRIMARY KEY,
  credits  integer NOT NULL,
  given_at timestamptz NOT NULL DEFAULT now()
);

-- What each AI function costs a store. NULL = not available inside a store. A function not listed is refused.
CREATE TABLE IF NOT EXISTS public.store_credit_costs (
  fn      text PRIMARY KEY,
  credits integer CHECK (credits >= 0)
);
INSERT INTO public.store_credit_costs (fn, credits) VALUES
  ('analyze-style', 2), ('read-design', 2), ('analyze-floorplan', 2), ('analyze-multiroom-plan', 2), ('extract-walls', 2),
  ('extract-room-items', 2), ('identify-item', 2), ('detect-top-view', 2), ('generate-layout', 2), ('suggest-moodboard-item', 2),
  ('segment-photo', 2),
  ('generate-design', 5), ('generate-highlight-visuals', 5), ('generate-wall-scene', 5), ('replace-wall', 5), ('isolate-product-photos', 5),
  ('photoreal', 3),        -- generate-design for "Make it photoreal": once per wall and shopper
  ('make-product-piece', 7),
  ('make-room-tour', 210), -- the whole video walk: once per shopper, only where the shop switched it on
  -- read products of other shops: never inside a store
  ('scrape-shop', NULL), ('import-product-link', NULL), ('search-products', NULL), ('scrape-product-image', NULL)
ON CONFLICT (fn) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.store_credit_ledger (
  id            bigserial PRIMARY KEY,
  connection_id uuid NOT NULL REFERENCES public.store_connections(id) ON DELETE CASCADE,
  delta         integer NOT NULL,              -- change to the credits that don't expire
  cost          integer NOT NULL DEFAULT 0,    -- what the use was worth, whoever paid (subscription or these)
  reason        text NOT NULL CHECK (reason IN ('purchase', 'gift', 'use', 'subscription', 'correction')),
  fn            text,
  user_id       uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  note          text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_store_credit_ledger ON public.store_credit_ledger (connection_id, created_at DESC);

-- What a shopper gets only once in a shop: a photoreal picture per wall ('photoreal:living-room:A'), the video ('video').
CREATE TABLE IF NOT EXISTS public.store_once (
  connection_id uuid NOT NULL REFERENCES public.store_connections(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  what          text NOT NULL CHECK (length(what) <= 80),
  ledger_id     bigint,                              -- what was paid, so a failure can be paid back
  done          boolean NOT NULL DEFAULT false,
  clips         jsonb NOT NULL DEFAULT '{}'::jsonb,  -- the video's clips by turn: {"AB": {"state","value","at","tries"}}
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (connection_id, user_id, what)
);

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
RETURNS TABLE (id uuid, name text, domain text, platform text, stale boolean, has_credits boolean, video boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.id, c.name, c.domain, c.platform,
         c.last_sync_at IS NULL OR c.last_sync_at < now() - interval '6 hours',
         c.credits > 0 OR (c.plan_until > now() AND (c.plan_credits > 0 OR c.plan_period_end <= now())),
         c.video_enabled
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

-- Takes the credits for one use of _fn from a store: its subscription's first, then the ones that don't expire. All in
-- one locked step, so parallel calls can't overspend. _limited: a shopper, held to the store's daily limit (the video,
-- once per shopper, doesn't count towards it). Only the functions below call it.
CREATE OR REPLACE FUNCTION public.take_store_credits(_store uuid, _user uuid, _fn text, _limited boolean)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c store_connections; t store_credit_tiers; _cost integer; _used integer; _from_plan integer := 0;
BEGIN
  SELECT credits INTO _cost FROM store_credit_costs WHERE fn = _fn;
  IF _cost IS NULL THEN RETURN 'blocked'; END IF;
  SELECT * INTO c FROM store_connections WHERE id = _store AND status = 'active' FOR UPDATE;
  IF c.id IS NULL THEN RETURN 'empty'; END IF;
  IF _limited AND _cost > 0 THEN
    SELECT coalesce(sum(cost), 0) INTO _used FROM store_credit_ledger
     WHERE connection_id = _store AND user_id = _user AND reason = 'use' AND fn <> 'make-room-tour' AND created_at > now() - interval '24 hours';
    IF _used + _cost > c.shopper_daily_credits THEN RETURN 'limit'; END IF;
  END IF;
  IF c.plan_until > now() THEN
    SELECT * INTO t FROM store_credit_tiers WHERE id = c.plan;
    -- a new month of the subscription has begun: full again, nothing carried over
    WHILE c.plan_period_end <= now() LOOP
      c.plan_period_end := c.plan_period_end + interval '1 month';
      c.plan_credits := t.credits;
    END LOOP;
    _from_plan := least(c.plan_credits, _cost);
  END IF;
  IF c.credits < _cost - _from_plan THEN RETURN 'empty'; END IF;
  UPDATE store_connections SET plan_period_end = c.plan_period_end, plan_credits = c.plan_credits - _from_plan,
         credits = c.credits - (_cost - _from_plan) WHERE id = _store;
  INSERT INTO store_credit_ledger (connection_id, delta, cost, reason, fn, user_id) VALUES (_store, _from_plan - _cost, _cost, 'use', _fn, _user);
  RETURN 'ok';
END $$;

-- One AI call by a shopper. 'none' = not a store sign-in (MockUp Studio's own site: nothing charged here). Server only.
CREATE OR REPLACE FUNCTION public.spend_store_credits(_session uuid, _user uuid, _fn text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _store uuid;
BEGIN
  SELECT connection_id INTO _store FROM store_sessions WHERE session_id = _session AND user_id = _user;
  IF _store IS NULL THEN RETURN 'none'; END IF;
  RETURN take_store_credits(_store, _user, _fn, true);
END $$;

-- Starts something a shopper gets once, and takes its credits. 'none' = not a store sign-in, 'ok' = go on (paid),
-- 'used' = had already, 'busy' = being made, else the reason take_store_credits gives. Server only.
CREATE OR REPLACE FUNCTION public.claim_store_once(_session uuid, _user uuid, _what text, _fn text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _store uuid; _paid text; o store_once;
BEGIN
  SELECT connection_id INTO _store FROM store_sessions WHERE session_id = _session AND user_id = _user;
  IF _store IS NULL THEN RETURN 'none'; END IF;
  IF _what = 'video' AND NOT (SELECT video_enabled FROM store_connections WHERE id = _store) THEN RETURN 'blocked'; END IF;
  INSERT INTO store_once (connection_id, user_id, what) VALUES (_store, _user, _what) ON CONFLICT DO NOTHING;
  IF FOUND THEN
    _paid := take_store_credits(_store, _user, _fn, _what <> 'video');
    IF _paid <> 'ok' THEN
      DELETE FROM store_once WHERE connection_id = _store AND user_id = _user AND what = _what;
      RETURN _paid;
    END IF;
    -- the store's row is still locked by take_store_credits: the newest row is ours
    UPDATE store_once SET ledger_id = (SELECT max(id) FROM store_credit_ledger WHERE connection_id = _store AND user_id = _user AND fn = _fn)
     WHERE connection_id = _store AND user_id = _user AND what = _what;
    RETURN 'ok';
  END IF;
  IF _what = 'video' THEN RETURN 'ok'; END IF; -- its clips have their own state (start_store_clip)
  SELECT * INTO o FROM store_once WHERE connection_id = _store AND user_id = _user AND what = _what FOR UPDATE;
  IF o.done THEN RETURN 'used'; END IF;
  IF o.created_at > now() - interval '5 minutes' THEN RETURN 'busy'; END IF;
  -- cut off while being made: paid already, made again
  UPDATE store_once SET created_at = now() WHERE connection_id = _store AND user_id = _user AND what = _what;
  RETURN 'ok';
END $$;

-- How it ended: made (kept as used), or failed (its credits go back and the shopper may try again). Server only.
CREATE OR REPLACE FUNCTION public.end_store_once(_session uuid, _user uuid, _what text, _made boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _store uuid; o store_once; l store_credit_ledger;
BEGIN
  SELECT connection_id INTO _store FROM store_sessions WHERE session_id = _session AND user_id = _user;
  IF _made THEN
    UPDATE store_once SET done = true WHERE connection_id = _store AND user_id = _user AND what = _what;
    RETURN;
  END IF;
  DELETE FROM store_once WHERE connection_id = _store AND user_id = _user AND what = _what AND NOT done RETURNING * INTO o;
  IF o.ledger_id IS NULL THEN RETURN; END IF;
  SELECT * INTO l FROM store_credit_ledger WHERE id = o.ledger_id;
  -- back to where they came from; a subscription month that has ended meanwhile gets nothing back
  UPDATE store_connections SET credits = credits - l.delta,
         plan_credits = plan_credits + CASE WHEN l.created_at >= plan_period_end - interval '1 month' THEN l.cost + l.delta ELSE 0 END
   WHERE id = _store;
  INSERT INTO store_credit_ledger (connection_id, delta, cost, reason, fn, user_id, note) VALUES (_store, -l.delta, -l.cost, 'use', l.fn, _user, 'Failed, paid back');
END $$;

-- One clip of the shopper's video, by turn ('AB', 'BC', 'CD', 'DA'). Tells what to do: {"go": true}, {"url"} (made
-- already), {"operation"} (being made: ask for it), {"busy"} or {"spent"} (tried twice). Server only.
CREATE OR REPLACE FUNCTION public.start_store_clip(_session uuid, _user uuid, _turn text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE o store_once; k jsonb;
BEGIN
  IF _turn NOT IN ('AB', 'BC', 'CD', 'DA') THEN RETURN '{"spent": true}'; END IF;
  SELECT x.* INTO o FROM store_once x JOIN store_sessions s ON s.connection_id = x.connection_id AND s.user_id = x.user_id
   WHERE s.session_id = _session AND s.user_id = _user AND x.what = 'video' FOR UPDATE OF x;
  IF o.what IS NULL THEN RETURN '{"spent": true}'; END IF;
  k := o.clips -> _turn;
  IF k ->> 'state' = 'done' THEN RETURN jsonb_build_object('url', k ->> 'value'); END IF;
  IF k ->> 'state' = 'running' AND (k ->> 'at')::timestamptz > now() - interval '15 minutes' THEN
    RETURN CASE WHEN k ->> 'value' IS NULL THEN '{"busy": true}'::jsonb ELSE jsonb_build_object('operation', k ->> 'value') END;
  END IF;
  IF coalesce((k ->> 'tries')::int, 0) >= 2 THEN RETURN '{"spent": true}'; END IF;
  UPDATE store_once SET clips = clips || jsonb_build_object(_turn, jsonb_build_object('state', 'running', 'value', NULL, 'at', now(), 'tries', coalesce((k ->> 'tries')::int, 0) + 1))
   WHERE connection_id = o.connection_id AND user_id = o.user_id AND what = 'video';
  RETURN '{"go": true}';
END $$;

-- What became of a clip that was running: 'running' (its operation), 'done' (its address) or 'failed'. When every clip
-- failed and none is left running, the video is paid back. By turn, or by operation (_turn NULL); false = not theirs.
CREATE OR REPLACE FUNCTION public.set_store_clip(_session uuid, _user uuid, _turn text, _operation text, _state text, _value text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE o store_once; _t text := _turn; _next jsonb;
BEGIN
  SELECT x.* INTO o FROM store_once x JOIN store_sessions s ON s.connection_id = x.connection_id AND s.user_id = x.user_id
   WHERE s.session_id = _session AND s.user_id = _user AND x.what = 'video' FOR UPDATE OF x;
  IF o.what IS NULL THEN RETURN false; END IF;
  IF _t IS NULL THEN SELECT key INTO _t FROM jsonb_each(o.clips) WHERE value ->> 'value' = _operation AND value ->> 'state' = 'running'; END IF;
  IF _t IS NULL OR o.clips -> _t IS NULL THEN RETURN false; END IF;
  IF _state = 'check' THEN RETURN true; END IF;
  IF o.clips -> _t ->> 'state' <> 'running' THEN RETURN true; END IF;
  _next := o.clips || jsonb_build_object(_t, (o.clips -> _t) || jsonb_build_object('state', _state, 'value', _value));
  UPDATE store_once SET clips = _next, done = done OR _state = 'done' WHERE connection_id = o.connection_id AND user_id = o.user_id AND what = 'video';
  IF _state = 'failed' AND NOT EXISTS (SELECT 1 FROM jsonb_each(_next) WHERE value ->> 'state' <> 'failed') THEN
    PERFORM end_store_once(_session, _user, 'video', false);
  END IF;
  RETURN true;
END $$;

-- The owner switches the video walk on or off for their shoppers.
CREATE OR REPLACE FUNCTION public.set_store_video(_connection uuid, _on boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE store_connections SET video_enabled = _on WHERE id = _connection AND owner_user_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'not your shop'; END IF;
END $$;

-- The owner preparing a product's wall picture pays with the store's credits too. Server only.
CREATE OR REPLACE FUNCTION public.spend_connection_credits(_connection uuid, _user uuid, _fn text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM store_connections WHERE id = _connection AND owner_user_id = _user) THEN RETURN 'empty'; END IF;
  RETURN take_store_credits(_connection, _user, _fn, false);
END $$;

-- The key was found on the shop: it goes live, with 300 free credits the first time this shop address does. Server only.
CREATE OR REPLACE FUNCTION public.open_store(_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c store_connections; _free constant integer := 300;
BEGIN
  UPDATE store_connections SET verified_at = coalesce(verified_at, now()), status = CASE WHEN status IN ('pending', 'uninstalled') THEN 'active' ELSE status END
   WHERE id = _id RETURNING * INTO c;
  INSERT INTO store_free_credits (domain, credits) VALUES (regexp_replace(c.domain, '^www\.', ''), _free) ON CONFLICT DO NOTHING;
  IF FOUND THEN
    UPDATE store_connections SET credits = credits + _free WHERE id = _id;
    INSERT INTO store_credit_ledger (connection_id, delta, reason, note) VALUES (_id, _free, 'gift', 'Free credits for a new shop');
  END IF;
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

-- Admins book what a shop paid for (until a payment provider does it by itself): a pack adds its credits, a subscription
-- starts now, or runs one month longer when the shop already has it.
CREATE OR REPLACE FUNCTION public.sell_store_tier(_connection uuid, _tier text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c store_connections; t store_credit_tiers;
BEGIN
  IF NOT has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'admins only'; END IF;
  SELECT * INTO t FROM store_credit_tiers WHERE id = _tier;
  SELECT * INTO c FROM store_connections WHERE id = _connection FOR UPDATE;
  IF t.id IS NULL OR c.id IS NULL THEN RAISE EXCEPTION 'no such store or tier'; END IF;
  IF t.kind = 'pack' THEN
    UPDATE store_connections SET credits = credits + t.credits WHERE id = _connection;
  ELSIF c.plan = t.id AND c.plan_until > now() THEN
    UPDATE store_connections SET plan_until = plan_until + interval '1 month' WHERE id = _connection;
  ELSE
    UPDATE store_connections SET plan = t.id, plan_until = now() + interval '1 month', plan_period_end = now() + interval '1 month',
           plan_credits = t.credits WHERE id = _connection;
  END IF;
  INSERT INTO store_credit_ledger (connection_id, delta, reason, user_id, note)
  VALUES (_connection, CASE WHEN t.kind = 'pack' THEN t.credits ELSE 0 END, CASE WHEN t.kind = 'pack' THEN 'purchase' ELSE 'subscription' END, auth.uid(), t.name);
END $$;

-- What a store has right now, for its owner and admins.
CREATE OR REPLACE FUNCTION public.store_balance(_connection uuid)
RETURNS TABLE (plan_name text, plan_until timestamptz, plan_left integer, extra integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN c.plan_until > now() THEN t.name END, CASE WHEN c.plan_until > now() THEN c.plan_until END,
         CASE WHEN c.plan_until > now() THEN CASE WHEN c.plan_period_end <= now() THEN t.credits ELSE c.plan_credits END ELSE 0 END,
         c.credits
  FROM store_connections c LEFT JOIN store_credit_tiers t ON t.id = c.plan
  WHERE c.id = _connection AND (c.owner_user_id = auth.uid() OR has_role(auth.uid(), 'admin'));
$$;

REVOKE EXECUTE ON FUNCTION public.take_store_credits(uuid, uuid, text, boolean), public.open_store(uuid), public.claim_store_once(uuid, uuid, text, text),
  public.end_store_once(uuid, uuid, text, boolean), public.start_store_clip(uuid, uuid, text), public.set_store_clip(uuid, uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.open_store(uuid), public.claim_store_once(uuid, uuid, text, text), public.end_store_once(uuid, uuid, text, boolean),
  public.start_store_clip(uuid, uuid, text), public.set_store_clip(uuid, uuid, text, text, text, text) TO service_role;
REVOKE EXECUTE ON FUNCTION public.set_store_video(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_store_video(uuid, boolean) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.sell_store_tier(uuid, text), public.store_balance(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sell_store_tier(uuid, text), public.store_balance(uuid) TO authenticated;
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
ALTER TABLE public.store_once          ENABLE ROW LEVEL SECURITY; -- no policies: only the functions above touch it
ALTER TABLE public.store_free_credits  ENABLE ROW LEVEL SECURITY; -- no policies: only open_store touches it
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
  public.store_sessions, public.store_free_credits, public.store_once, public.store_journeys FROM anon, authenticated;
GRANT SELECT, UPDATE ON public.store_connections TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.store_credit_tiers, public.store_credit_costs, public.store_journeys TO authenticated;
GRANT SELECT ON public.store_credit_ledger TO authenticated;
GRANT ALL ON public.store_connections, public.store_credit_tiers, public.store_credit_costs, public.store_credit_ledger,
  public.store_sessions, public.store_free_credits, public.store_once, public.store_journeys TO service_role;
GRANT USAGE ON SEQUENCE public.store_credit_ledger_id_seq TO service_role;
