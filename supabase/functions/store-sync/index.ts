import "../_shared/language.ts";
// Reads a connected store's catalogue into shop_products, and proves the store is its owner's.
//
//  { connectionId }  the owner (or an admin) connects or refreshes their store: at most once a minute
//  { key }           the plugin's page asks for a refresh when the catalogue is over 6 hours old. Anyone may send it:
//                    it only ever re-reads a shop that is already live, and at most once in 6 hours
//
// Proof of ownership: the embed key must be found on the shop itself (in the plugin's feed, or on Shopify in the design
// page's HTML). Only then does the store go live. No AI is used, so this costs no credits.
import { createClient } from "npm:@supabase/supabase-js@2";
import { isAdmin, requireUser } from "../_shared/auth.ts";
import { fetchPublicText } from "../_shared/safeImage.ts";
import { FEED_PATHS, fromFeed, fromShopify, pageHasKey, rowOf, type StoreProduct } from "../_shared/storeCatalog.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const MAX_PAGES = 20;

type Connection = { id: string; embed_key: string; owner_user_id: string; platform: string; domain: string; design_path: string; status: string; verified_at: string | null };

const parse = (t: string | null) => { try { return t ? JSON.parse(t) : null; } catch { return null; } };

/** Every furniture product of the shop. Throws with a reason the owner can act on; a half-read catalogue is an error too. */
async function readCatalogue(c: Connection): Promise<{ products: StoreProduct[]; seen: number; platformDomain?: string }> {
  const at = (path: string) => fetchPublicText(`https://${c.domain}${path}`, c.domain);
  const products: StoreProduct[] = [];
  let seen = 0;
  if (c.platform === "shopify") {
    const page = await at(c.design_path);
    if (!page) throw new Error(`Your page https://${c.domain}${c.design_path} couldn't be opened. Is the shop still protected by a password?`);
    if (!pageHasKey(page, c.embed_key)) throw new Error("Your key wasn't found on that page. Add the MockUp Studio block to it, paste the key and save.");
    const platformDomain = /data-mockup-shop=["']([a-z0-9-]+\.myshopify\.com)["']/.exec(page)?.[1];
    const currency = (parse(await at("/cart.js")) as { currency?: string } | null)?.currency ?? null;
    for (let n = 1; n <= MAX_PAGES; n++) {
      const body = parse(await at(`/products.json?limit=250&page=${n}`));
      if (!body) throw new Error("Your shop's product list couldn't be read. Try again in a few minutes.");
      const got = fromShopify(body, c.domain, currency);
      products.push(...got.products);
      seen += got.seen;
      if (got.seen < 250) break;
    }
    return { products, seen, platformDomain };
  }
  const path = FEED_PATHS[c.platform];
  for (let n: number | null = 1, i = 0; n && i < MAX_PAGES * 3; i++) {
    const body = parse(await at(path(n)));
    if (!body) throw new Error("The plugin didn't answer on your shop. Is it installed, switched on, and is the shop public?");
    const got = fromFeed(body, c.domain, c.embed_key);
    if (got.error) throw new Error(got.error);
    products.push(...got.products);
    seen += got.seen;
    n = got.next;
  }
  return { products, seen };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "POST required" }, 405);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const body = (await req.json().catch(() => ({}))) as { connectionId?: string; key?: string };
  let c: Connection | null = null;
  let every = "1 minute";
  if (typeof body.key === "string") {
    c = (await db.from("store_connections").select("*").eq("embed_key", body.key).eq("status", "active").maybeSingle()).data;
    if (!c?.verified_at) return json({ error: "This shop is not connected." }, 404);
    every = "6 hours";
  } else {
    const caller = await requireUser(req, corsHeaders);
    if (caller instanceof Response) return caller;
    if (typeof body.connectionId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.connectionId)) return json({ error: "connectionId is required" }, 400);
    c = (await db.from("store_connections").select("*").eq("id", body.connectionId).maybeSingle()).data;
    if (!c || (caller.kind === "user" && c.owner_user_id !== caller.userId && !(await isAdmin(caller)))) return json({ error: "Shop not found." }, 404);
  }
  const { data: claimed, error: claimError } = await db.rpc("claim_store_sync", { _id: c.id, _every: every });
  if (claimError) return json({ error: "The shop couldn't be read just now." }, 503);
  if (!claimed) return json({ ok: true, skipped: true });

  try {
    const { products, seen, platformDomain } = await readCatalogue(c);
    // each product once, by the shop's own id; rows keep their id, so rooms that use them stay intact
    const fresh = new Map(products.map((p) => [p.externalId, p]));
    const known = new Map<string, { id: string; name: string; metadata: Record<string, unknown> }>();
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db.from("shop_products").select("id, name, metadata").eq("connection_id", c.id).order("id").range(from, from + 999);
      if (error) throw new Error("Your products couldn't be compared. Try again.");
      for (const r of data ?? []) known.set(String((r.metadata as Record<string, unknown>)?.external_id ?? ""), r as { id: string; name: string; metadata: Record<string, unknown> });
      if ((data ?? []).length < 1000) break;
    }
    const rows = [...fresh.values()].map((p) => ({ id: known.get(p.externalId)?.id ?? crypto.randomUUID(), ...rowOf(p, c!.owner_user_id, c!.id) }));
    for (let i = 0; i < rows.length; i += 200) {
      const { error } = await db.from("shop_products").upsert(rows.slice(i, i + 200), { onConflict: "id" });
      if (error) throw new Error(`Your products couldn't be saved: ${error.message}`);
    }
    // no longer in the shop: hidden, not deleted (a shopper's saved room may show it)
    const gone = [...known.entries()].filter(([ext, r]) => !fresh.has(ext) && r.metadata.gone !== true)
      .map(([, r]) => ({ id: r.id, shop_id: c!.owner_user_id, name: r.name, metadata: { ...r.metadata, gone: true } }));
    for (let i = 0; i < gone.length; i += 200) {
      const { error } = await db.from("shop_products").upsert(gone.slice(i, i + 200), { onConflict: "id" });
      if (error) throw new Error("Products that left your shop couldn't be hidden.");
    }
    const now = new Date().toISOString();
    const { error } = await db.from("store_connections").update({
      last_sync_at: now, last_sync_error: null, product_count: fresh.size, ...(platformDomain ? { platform_domain: platformDomain } : {}),
    }).eq("id", c.id);
    // proven by the key found on the shop: live, with its free credits the first time
    const { error: openError } = error || (c.verified_at && c.status === "active") ? { error } : await db.rpc("open_store", { _id: c.id });
    if (openError) throw new Error(openError.code === "23505" ? "This shop address is already connected by another account." : "Your shop couldn't be switched on.");
    return json({ ok: true, products: fresh.size, skippedProducts: seen - products.length, withoutSize: rows.filter((r) => !r.metadata.size_cm).length });
  } catch (e) {
    const reason = e instanceof Error ? e.message : "Your shop couldn't be read.";
    console.error("[store-sync]", c.domain, reason);
    await db.from("store_connections").update({ last_sync_error: reason }).eq("id", c.id);
    return json({ error: reason }, 422);
  }
});
