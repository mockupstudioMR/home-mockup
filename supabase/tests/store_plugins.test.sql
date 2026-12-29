-- Checks for 20261229140000_store_plugins.sql (shop plugins: credits, access, approval).
-- Run on a fresh scratch database with every migration applied. Prints PASS / FAIL.
\set ON_ERROR_STOP 0
\pset tuples_only on
\pset format unaligned

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'owner@test.local'), ('00000000-0000-0000-0000-0000000000a2', 'other-owner@test.local'),
  ('00000000-0000-0000-0000-0000000000a3', 'shopper@test.local'), ('00000000-0000-0000-0000-0000000000a4', 'admin@test.local');
INSERT INTO public.user_roles (user_id, role) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'furniture_shop'), ('00000000-0000-0000-0000-0000000000a2', 'furniture_shop'), ('00000000-0000-0000-0000-0000000000a4', 'admin') ON CONFLICT DO NOTHING;
CREATE FUNCTION pg_temp.as_user(u text, sess text DEFAULT NULL) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'session_id', sess)::text, false) $$;
CREATE FUNCTION pg_temp.fails(q text) RETURNS boolean LANGUAGE plpgsql AS $$ BEGIN EXECUTE q; RETURN false; EXCEPTION WHEN OTHERS THEN RETURN true; END $$;
CREATE FUNCTION pg_temp.ok(c boolean, what text) RETURNS text LANGUAGE sql AS $$ SELECT CASE WHEN c THEN 'PASS ' ELSE 'FAIL ' END || what $$;

SET ROLE authenticated;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a3', '10000000-0000-0000-0000-000000000003') \g /dev/null
SELECT pg_temp.ok(pg_temp.fails($$SELECT connect_store('shopify','oak.example','Oak')$$), 'S1 a shopper cannot connect a shop');
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a1') \g /dev/null
SELECT pg_temp.ok((connect_store('shopify', 'https://Oak.example/collections', 'Oak', '/pages/plan')).domain = 'oak.example', 'S2 an owner connects a shop, its address cleaned');
SELECT pg_temp.ok(pg_temp.fails($$SELECT connect_store('shopify','localhost','x')$$), 'S3 not a shop address');
SELECT pg_temp.ok(pg_temp.fails($$INSERT INTO store_connections (owner_user_id, platform, name, domain, credits) VALUES (auth.uid(),'shopify','x','x.example',999)$$), 'S4 nobody writes a connection directly');
UPDATE store_connections SET credits = 999;
SELECT pg_temp.ok(credits = 0, 'S5 an owner cannot give themselves credits') FROM store_connections;
SELECT pg_temp.ok(pg_temp.fails($$SELECT add_store_credits((SELECT id FROM store_connections), 50, 'gift')$$), 'S6 only admins add credits');
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a2') \g /dev/null
SELECT pg_temp.ok(count(*) = 0, 'S7 another owner does not see it') FROM store_connections;
RESET ROLE;

SELECT embed_key AS key, id AS store FROM store_connections \gset
SELECT pg_temp.ok(count(*) = 0, 'S8 not visible to shoppers before it is proven') FROM store_by_key(:'key');
SELECT open_store(:'store'), open_store(:'store') \g /dev/null
SELECT pg_temp.ok(credits = 300, 'S9a going live gives 300 free credits, once') FROM store_connections WHERE id = :'store';
UPDATE store_connections SET credits = 0 WHERE id = :'store';
DELETE FROM store_credit_ledger;
SELECT pg_temp.ok(count(*) = 1, 'S9 visible once live') FROM store_by_key(:'key');
SELECT connect_store FROM (SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2"}', false)) x, LATERAL connect_store('shopify', 'oak.example', 'Fake') \g /dev/null
SELECT pg_temp.ok(pg_temp.fails($$UPDATE store_connections SET verified_at = now() WHERE name = 'Fake'$$), 'S10 one live connection per shop address');

INSERT INTO shop_products (id, shop_id, connection_id, is_active, name, type, metadata) VALUES
  ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', :'store', false, 'Oslo', 'sofa', '{"kind":"sofa","in_stock":true}'),
  ('20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1', :'store', false, 'Gone', 'sofa', '{"kind":"sofa","gone":true}'),
  ('20000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000a2', NULL, true, 'Elsewhere', 'sofa', '{"kind":"sofa"}');
SET ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', false) \g /dev/null
SELECT pg_temp.ok(string_agg(name, ',') = 'Oslo', 'S11 a guest gets this shop''s products only') FROM store_products(:'key', ARRAY['sofa']);
SELECT pg_temp.ok(count(*) = 0, 'S12 the main site never shows them') FROM shop_products WHERE name = 'Oslo';
SELECT pg_temp.ok(pg_temp.fails(format('SELECT join_store(%L)', :'key')), 'S13 a guest cannot join without an email');
SET ROLE authenticated;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a3', '10000000-0000-0000-0000-000000000003') \g /dev/null
SELECT pg_temp.ok(join_store(:'key') = :'store', 'S14 a shopper joins');
SELECT pg_temp.ok(pg_temp.fails($$SELECT spend_store_credits('10000000-0000-0000-0000-000000000003', auth.uid(), 'analyze-style')$$), 'S15 nobody spends or refunds from the browser');
RESET ROLE;

\set shopper '00000000-0000-0000-0000-0000000000a3'
\set sess '10000000-0000-0000-0000-000000000003'
SELECT pg_temp.ok(spend_store_credits(:'sess', :'shopper', 'generate-design') = 'empty', 'S16 no credits, no AI');
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a4') \g /dev/null
SELECT pg_temp.ok(add_store_credits(:'store', 200, 'purchase') = 200, 'S17 an admin books credits');
SELECT pg_temp.ok(spend_store_credits(:'sess', :'shopper', 'generate-design') = 'ok', 'S18 a picture is paid');
SELECT pg_temp.ok(credits = 195, 'S19 five credits taken') FROM store_connections WHERE id = :'store';
SELECT pg_temp.ok(spend_store_credits(gen_random_uuid(), :'shopper', 'generate-design') = 'none', 'S20 the same person on the main site is not charged to the shop');
SELECT pg_temp.ok(spend_store_credits(:'sess', :'shopper', 'scrape-shop') = 'blocked' AND spend_store_credits(:'sess', :'shopper', 'something-new') = 'blocked', 'S21 other shops'' tools and unknown functions are refused');
SELECT count(*) FROM (SELECT spend_store_credits(:'sess', :'shopper', 'generate-design') FROM generate_series(1, 30)) x \g /dev/null
SELECT pg_temp.ok(credits = 170, 'S22 one shopper stops at the daily limit') FROM store_connections WHERE id = :'store';
SELECT pg_temp.ok(spend_store_credits(:'sess', :'shopper', 'analyze-style') = 'limit', 'S23 and is told so');
SELECT pg_temp.ok(200 + sum(delta) FILTER (WHERE reason = 'use') = 170, 'S24 the ledger adds up') FROM store_credit_ledger;

-- packages (29 Dec 2026)
SELECT pg_temp.ok(string_agg(id || ' ' || coalesce(credits::text, 'unlimited') || ' ' || price_cents, ', ' ORDER BY sort) = 'monthly-1500 1500 3000, extra-600 600 1999, extra-1200 1200 3499, unlimited unlimited 49900', 'S31 the packages and prices') FROM store_credit_tiers WHERE active;
UPDATE store_connections SET shopper_daily_credits = 100000 WHERE id = :'store';
SELECT sell_store_tier(:'store', 'extra-600') \g /dev/null
SELECT pg_temp.ok(credits = 770 AND plan IS NULL, 'S32 a pack adds its credits') FROM store_connections WHERE id = :'store';
SELECT sell_store_tier(:'store', 'monthly-1500'), spend_store_credits(:'sess', :'shopper', 'generate-design') \g /dev/null
SELECT pg_temp.ok(plan_credits = 1495 AND credits = 770, 'S33 the month''s credits are used first') FROM store_connections WHERE id = :'store';
UPDATE store_connections SET plan_credits = 3 WHERE id = :'store';
SELECT spend_store_credits(:'sess', :'shopper', 'generate-design') \g /dev/null
SELECT pg_temp.ok(plan_credits = 0 AND credits = 768, 'S34 then the ones that don''t expire') FROM store_connections WHERE id = :'store';
SELECT sell_store_tier(:'store', 'monthly-1500') \g /dev/null
SELECT pg_temp.ok(plan_until > now() + interval '55 days' AND plan_credits = 0, 'S35 paying again adds a month, not credits now') FROM store_connections WHERE id = :'store';
UPDATE store_connections SET plan_credits = 900, plan_period_end = now() - interval '1 day', plan_until = plan_period_end WHERE id = :'store';
SELECT pg_temp.ok(plan_left = 1500 AND extra = 768, 'S36 a new month starts at 1,500, nothing carried over') FROM store_balance(:'store');
SELECT spend_store_credits(:'sess', :'shopper', 'generate-design') \g /dev/null
SELECT pg_temp.ok(plan_credits = 1495 AND plan_period_end > now(), 'S37 and is used from there') FROM store_connections WHERE id = :'store';
UPDATE store_connections SET plan_until = now() - interval '1 minute' WHERE id = :'store';
SELECT spend_store_credits(:'sess', :'shopper', 'generate-design') \g /dev/null
SELECT pg_temp.ok(plan_credits = 1495 AND credits = 763, 'S38 an unpaid subscription pays nothing') FROM store_connections WHERE id = :'store';
SELECT sell_store_tier(:'store', 'unlimited') \g /dev/null
UPDATE store_connections SET credits = 0 WHERE id = :'store';
SELECT pg_temp.ok(spend_store_credits(:'sess', :'shopper', 'generate-design') = 'ok' AND (SELECT has_credits FROM store_by_key(:'key')), 'S39 unlimited needs no credits');
UPDATE store_connections SET shopper_daily_credits = 30 WHERE id = :'store';
SELECT pg_temp.ok(spend_store_credits(:'sess', :'shopper', 'generate-design') = 'limit', 'S40 but keeps the 30 a day per shopper');
SET ROLE authenticated;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a1') \g /dev/null
SELECT pg_temp.ok(pg_temp.fails(format('SELECT sell_store_tier(%L, ''unlimited'')', :'store')), 'S41 an owner cannot book a package');
SELECT pg_temp.ok(unlimited AND plan_name = 'Unlimited', 'S42 the owner sees what they have') FROM store_balance(:'store');
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a2') \g /dev/null
SELECT pg_temp.ok(count(*) = 0, 'S43 nobody else does') FROM store_balance(:'store');
RESET ROLE;

INSERT INTO showroom_asset_library (category, room_type, camera_key, asset_key, width, height, image_paths, style_tags, approved) VALUES
  ('furniture', 'any', 'ortho-p20', 'product:20000000-0000-0000-0000-000000000001:sofa:0:00000000-0000-0000-0000-0000000000a1', 1024, 1024, ARRAY['a','b'], ARRAY['product','sofa','by:00000000-0000-0000-0000-0000000000a1','ready'], false);
SET ROLE authenticated;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a2') \g /dev/null
SELECT pg_temp.ok(pg_temp.fails($$SELECT approve_store_piece('20000000-0000-0000-0000-000000000001','sofa',0)$$), 'S25 another owner cannot approve');
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a3') \g /dev/null
SELECT pg_temp.ok(count(*) = 0, 'S26 shoppers do not see an unapproved picture') FROM showroom_asset_library WHERE asset_key LIKE 'product:%';
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a1') \g /dev/null
SELECT pg_temp.ok(count(*) = 1 AND NOT bool_or(approved), 'S27 the owner sees it waiting') FROM my_store_pieces(:'store');
SELECT approve_store_piece('20000000-0000-0000-0000-000000000001', 'sofa', 0) \g /dev/null
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a3') \g /dev/null
SELECT pg_temp.ok(count(*) = 1, 'S28 after approval every shopper sees it') FROM showroom_asset_library WHERE asset_key = 'product:20000000-0000-0000-0000-000000000001:sofa:0';
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a1') \g /dev/null
SELECT reject_store_piece('20000000-0000-0000-0000-000000000001', 'sofa', 0) \g /dev/null
SELECT pg_temp.ok(count(*) = 0, 'S29 removing it takes it off the walls') FROM showroom_asset_library WHERE asset_key LIKE 'product:%' AND approved;
RESET ROLE;
SELECT pg_temp.ok(claim_store_sync(:'store', '6 hours') AND NOT claim_store_sync(:'store', '6 hours'), 'S30 one catalogue refresh at a time');
