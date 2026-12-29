// The three privacy webhooks Shopify asks of every App Store app, and "app/uninstalled".
// Every request is checked against Shopify's signature with SHOPIFY_API_SECRET; without the secret nothing is accepted.
//
// The plugin never receives Shopify customer records: a shopper who saves a room gives their email to MockUp Studio
// directly. So the two customer webhooks have nothing to look up and are acknowledged; shop/redact and app/uninstalled
// switch the store off and hide its products.
import { createClient } from "npm:@supabase/supabase-js@2";

const same = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("POST required", { status: 405 });
  const secret = Deno.env.get("SHOPIFY_API_SECRET");
  if (!secret) return new Response("SHOPIFY_API_SECRET is not set", { status: 503 });
  const raw = new Uint8Array(await req.arrayBuffer());
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign("HMAC", key, raw))));
  if (!same(mac, req.headers.get("x-shopify-hmac-sha256") ?? "")) return new Response("Bad signature", { status: 401 });

  const topic = req.headers.get("x-shopify-topic") ?? "";
  if (topic === "shop/redact" || topic === "app/uninstalled") {
    const shop = (req.headers.get("x-shopify-shop-domain") ?? "").toLowerCase();
    if (!/^[a-z0-9-]+\.myshopify\.com$/.test(shop)) return new Response("Unknown shop", { status: 400 });
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const { error } = await db.from("store_connections").update({ status: "uninstalled" }).eq("platform", "shopify").eq("status", "active").or(`domain.eq.${shop},platform_domain.eq.${shop}`);
    if (error) return new Response("Try again", { status: 500 });
  }
  return new Response("ok");
});
