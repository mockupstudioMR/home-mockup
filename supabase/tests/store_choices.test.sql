-- Checks for 20261229190000_store_choices.sql (recording shoppers' choices, only with both yeses).
-- Run on a fresh scratch database with every migration applied. Prints PASS / FAIL.
\set ON_ERROR_STOP 0
\pset tuples_only on
\pset format unaligned
\set owner '00000000-0000-0000-0000-0000000000a1'
\set other '00000000-0000-0000-0000-0000000000a2'
\set shopper '00000000-0000-0000-0000-0000000000a3'
\set admin '00000000-0000-0000-0000-0000000000a4'
\set sess '10000000-0000-0000-0000-000000000003'
\set room '40000000-0000-4000-8000-000000000001'
INSERT INTO auth.users (id, email) VALUES (:'owner', 'o@test.local'), (:'other', 'x@test.local'), (:'shopper', 's@test.local'), (:'admin', 'a@test.local');
INSERT INTO public.user_roles (user_id, role) VALUES (:'owner', 'furniture_shop'), (:'other', 'furniture_shop'), (:'admin', 'admin') ON CONFLICT DO NOTHING;
CREATE FUNCTION pg_temp.as_user(u text, sess text DEFAULT NULL) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'session_id', sess)::text, false) $$;
CREATE FUNCTION pg_temp.fails(q text) RETURNS boolean LANGUAGE plpgsql AS $$ BEGIN EXECUTE q; RETURN false; EXCEPTION WHEN OTHERS THEN RETURN true; END $$;
CREATE FUNCTION pg_temp.ok(c boolean, what text) RETURNS text LANGUAGE sql AS $$ SELECT CASE WHEN c THEN 'PASS ' ELSE 'FAIL ' END || what $$;
INSERT INTO store_connections (owner_user_id, platform, name, domain, status, verified_at) VALUES
  (:'owner', 'shopify', 'Oak', 'oak.example', 'active', now()), (:'other', 'shopify', 'Elm', 'elm.example', 'active', now());
SELECT id AS store, embed_key AS key FROM store_connections WHERE name = 'Oak' \gset
SELECT id AS elm FROM store_connections WHERE name = 'Elm' \gset
INSERT INTO shop_products (id, shop_id, connection_id, is_active, name, type, price, currency, metadata) VALUES
  ('20000000-0000-0000-0000-000000000001', :'owner', :'store', false, 'Oslo', 'sofa', 900, 'EUR', '{"kind":"sofa"}'),
  ('20000000-0000-0000-0000-000000000002', :'owner', :'store', false, 'Lund', 'sofa', 700, 'EUR', '{"kind":"sofa"}'),
  ('20000000-0000-0000-0000-000000000009', :'other', :'elm', false, 'Elm sofa', 'sofa', 500, 'EUR', '{"kind":"sofa"}');
INSERT INTO store_sessions (session_id, user_id, connection_id) VALUES (:'sess', :'shopper', :'store');
\set ctx '{"room":"living-room","size":"L","styles":["japandi","my name is Ann"]}'
\set ev '[{"event":"chosen","piece":"sofa","product":"20000000-0000-0000-0000-000000000001","shown":["20000000-0000-0000-0000-000000000002","20000000-0000-0000-0000-000000000009","20000000-0000-0000-0000-000000000001"]}]'

SET ROLE authenticated;
SELECT pg_temp.as_user(:'owner') \g /dev/null
SELECT pg_temp.ok(count(*) = 0, 'C1 shops do not see terms that are not offered') FROM store_learning_terms;
SELECT pg_temp.ok(pg_temp.fails(format('SELECT set_store_learning(%L, %L)', :'store', 'draft-2026-12-29')), 'C2 and cannot agree to them');
SELECT pg_temp.as_user(:'shopper', :'sess') \g /dev/null
SELECT pg_temp.ok(record_store_choices(:'room', :'ctx', :'ev') = 0, 'C3 nothing is recorded while the shop has not agreed');
SELECT pg_temp.as_user(:'admin') \g /dev/null
SELECT pg_temp.ok(pg_temp.fails($$UPDATE store_learning_terms SET body = 'other words'$$), 'C4 nobody changes the words of the terms');
UPDATE store_learning_terms SET offered = true WHERE version = 'draft-2026-12-29';
SELECT pg_temp.as_user(:'other') \g /dev/null
SELECT pg_temp.ok(pg_temp.fails(format('SELECT set_store_learning(%L, %L)', :'store', 'draft-2026-12-29')), 'C5 nobody agrees for another shop');
SELECT pg_temp.as_user(:'owner') \g /dev/null
SELECT set_store_learning(:'store', 'draft-2026-12-29') \g /dev/null
SELECT pg_temp.ok(count(*) = 1 AND bool_and(agreed AND user_id = :'owner'), 'C6 the yes is kept, with its version and who said it') FROM store_learning_consents WHERE version = 'draft-2026-12-29';
SET ROLE anon;
SELECT pg_temp.ok(learning, 'C7 the planner knows the shop takes part') FROM store_by_key(:'key');
SELECT pg_temp.ok(pg_temp.fails(format('SELECT record_store_choices(%L, %L, %L)', :'room', :'ctx', :'ev')), 'C8 no recording without a sign-in');
SET ROLE authenticated;
SELECT pg_temp.as_user(:'other', '10000000-0000-0000-0000-000000000099') \g /dev/null
SELECT pg_temp.ok(record_store_choices(:'room', :'ctx', :'ev') = 0, 'C9 nor from a sign-in of another place');
SELECT pg_temp.as_user(:'shopper', :'sess') \g /dev/null
SELECT pg_temp.ok(record_store_choices(:'room', :'ctx', :'ev') = 1, 'C10 a choice is recorded');
SELECT pg_temp.ok(record_store_choices(:'room', '{"room":"Ann''s den","size":"4.2","styles":"x"}',
  '[{"event":"chosen","piece":"sofa","product":"20000000-0000-0000-0000-000000000009"},{"event":"chosen","piece":"ann smith","product":"20000000-0000-0000-0000-000000000001"},{"event":"spy","piece":"sofa"},{"event":"cart","piece":"sofa","product":"not-an-id"},7,{"event":"missing","piece":"rug"}]') = 1, 'C11 other shops'' products, free text and rubbish are dropped, the rest kept');
SELECT pg_temp.ok(record_store_choices(:'room', NULL, '{}') = 0 AND record_store_choices(NULL, '{}', :'ev') = 0, 'C12 broken calls record nothing');
SELECT pg_temp.ok(count(*) = 0, 'C13 shoppers cannot read choices') FROM store_choices;
RESET ROLE;
SELECT pg_temp.ok(price = 900 AND shown = ARRAY['20000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001']::uuid[] AND styles = ARRAY['japandi'] AND room_type = 'living-room' AND room_size = 'L',
  'C14 the price is the shop''s own, what was shown keeps its order, only known words') FROM store_choices WHERE event = 'chosen';
SELECT pg_temp.ok(room_type IS NULL AND room_size IS NULL AND styles = '{}', 'C15 an unknown room, size or style is left empty') FROM store_choices WHERE event = 'missing';
SELECT pg_temp.ok(string_agg(column_name, ',' ORDER BY ordinal_position) = 'id,connection_id,room,day,event,piece,product_id,price,currency,shown,room_type,room_size,styles', 'C16 no column for a person or a time') FROM information_schema.columns WHERE table_name = 'store_choices';
SET ROLE authenticated;
SELECT pg_temp.as_user(:'owner') \g /dev/null
SELECT pg_temp.ok(rooms = 1 AND choices = 2, 'C17 the owner sees how much') FROM store_learning(:'store');
SELECT pg_temp.as_user(:'other') \g /dev/null
SELECT pg_temp.ok(count(*) = 0, 'C18 another owner does not') FROM store_learning(:'store');
RESET ROLE;
INSERT INTO store_choices (connection_id, room, day, event, piece) VALUES (:'elm', gen_random_uuid(), current_date - 731, 'missing', 'rug');
INSERT INTO store_choices (connection_id, room, event, piece) SELECT :'store', '40000000-0000-4000-8000-000000000002', 'missing', 'rug' FROM generate_series(1, 500);
SET ROLE authenticated;
SELECT pg_temp.as_user(:'shopper', :'sess') \g /dev/null
SELECT pg_temp.ok(record_store_choices('40000000-0000-4000-8000-000000000002', '{}', :'ev') = 0, 'C19 one room cannot fill the table');
SELECT record_store_choices(:'room', '{}', :'ev') \g /dev/null
SET ROLE anon;
SELECT forget_store_choices(:'room') \g /dev/null
RESET ROLE;
SELECT pg_temp.ok(count(*) FILTER (WHERE room = :'room') = 0 AND count(*) = 500, 'C20 a shopper takes theirs back; older than two years is gone') FROM store_choices;
SET ROLE authenticated;
SELECT pg_temp.as_user(:'owner') \g /dev/null
SELECT set_store_learning(:'store', NULL) \g /dev/null
RESET ROLE;
SELECT pg_temp.ok((SELECT count(*) FROM store_choices) = 0 AND learning_since IS NULL, 'C21 a shop takes it back: records deleted, recording off') FROM store_connections WHERE id = :'store';
SET ROLE authenticated;
SELECT set_store_learning(:'store', 'draft-2026-12-29') \g /dev/null
SELECT pg_temp.as_user(:'shopper', :'sess') \g /dev/null
SELECT record_store_choices(:'room', :'ctx', :'ev') \g /dev/null
RESET ROLE;
UPDATE store_connections SET status = 'uninstalled' WHERE id = :'store';
SELECT pg_temp.ok((SELECT count(*) FROM store_choices) = 0 AND learning_since IS NULL AND (SELECT NOT agreed FROM store_learning_consents WHERE connection_id = :'store' ORDER BY id DESC LIMIT 1), 'C22 uninstalling ends it and deletes them') FROM store_connections WHERE id = :'store';
