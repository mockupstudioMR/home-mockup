import "../_shared/language.ts";
// Step 5 · "Seen one you like? Paste its link": reads that one product page and keeps it as the person's own product
// (`shop_products`, their id as shop, not active: only they see it, it never joins the shared catalogue), with what
// the walls need to show it as a layer: its kind, real size, materials, colour and up to 4 photos (re-hosted).
// Reading the same link again updates its row. One Firecrawl page and one text-model call; no picture is made here.
import { createClient } from "npm:@supabase/supabase-js@2";
import { requireUser } from "../_shared/auth.ts";
import { fetchWithTimeout, UpstreamTimeoutError } from "../_shared/http.ts";
import { MODELS, useModels } from "../_shared/aiModels.ts";
import { PRODUCT_FIELDS, firstJson, metadataOf, pageImages, productFacts } from "../_shared/productFields.ts";
import { rehostImage } from "../_shared/safeImage.ts";

// which model does this function's work (see _shared/aiModels.ts)
// eslint-disable-next-line react-hooks/rules-of-hooks -- not a React hook: it maps model ids (see aiModels.ts)
useModels({ "google/gemini-2.5-flash": MODELS.text });

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const DAILY_LIMIT = 30;
const CATEGORIES = ["sofa", "chair", "table", "bed", "storage", "lighting", "decor", "rug", "outdoor", "other"];

const prompt = (url: string, title: string, images: string[], page: string) => `This is one product page of a furniture or home decor shop. Read the product it sells and answer with JSON only:
{
  "is_product": true or false (false when the page is not one product: a category page, a search, a blog post),
  "name": the product's name,
  "description": a short description (max 200 characters),
  "category": one of ${CATEGORIES.join(", ")},
  "style": one of modern-minimal, bohemian-eclectic, glam-luxe, rustic-nature, mediterranean, classic-historical, or null,
  "price": the price as a number (no currency sign), or null,
  "ai_image_description": what the product looks like (max 150 characters),
  "kind": ..., "size_cm": ..., "materials": ..., "colour": ..., "image_urls": ..., "currency": ...
}
${PRODUCT_FIELDS}

URL: ${url}
Title: ${title || "unknown"}
Images on the page: ${images.join(" ") || "none"}
Page:
${page.slice(0, 12000)}`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "POST required" }, 405);
  const caller = await requireUser(req, corsHeaders);
  if (caller instanceof Response) return caller;
  if (caller.kind !== "user") return json({ error: "Sign in to add a product from a link." }, 401);
  try {
    const FIRECRAWL = Deno.env.get("FIRECRAWL_API_KEY");
    if (!FIRECRAWL) return json({ error: "Reading shop pages isn't set up: the FIRECRAWL_API_KEY secret is missing." }, 503);
    const AI_KEY = Deno.env.get("LOVABLE_API_KEY") ?? "direct";
    const { url: raw } = (await req.json()) as { url?: string };
    let url = (raw ?? "").trim();
    if (url && !/^https?:\/\//i.test(url)) url = `https://${url}`;
    try { if (!/^https?:$/.test(new URL(url).protocol)) throw 0; } catch { return json({ error: "Paste a full shop link, starting with https://" }, 400); }

    // at most DAILY_LIMIT attempts a day per person (each is a scraped page and an AI call): every attempt leaves a
    // marker first, in a folder only the backend and admins can write (the person can't reset it), then they are
    // counted, so parallel calls can't slip past; the count failing refuses
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const uid = caller.userId;
    const usage = db.storage.from("showroom-scene-assets"), day = `usage/product-links/${uid}/${new Date().toISOString().slice(0, 10)}`;
    const { error: markError } = await usage.upload(`${day}/${crypto.randomUUID()}.txt`, new TextEncoder().encode("1"), { contentType: "text/plain", upsert: false });
    const { data: marks, error: countError } = markError ? { data: null, error: markError } : await usage.list(day, { limit: DAILY_LIMIT + 5 });
    if (countError || !marks) return json({ error: "Links can't be read just now. Please try again later." }, 503);
    if (marks.length > DAILY_LIMIT) return json({ error: `You've added ${DAILY_LIMIT} products from links today. More can be added tomorrow.`, limit: true }, 429);

    // 1. the page
    const page = await fetchWithTimeout("https://api.firecrawl.dev/v1/scrape", {
      method: "POST",
      headers: { Authorization: `Bearer ${FIRECRAWL}`, "Content-Type": "application/json" },
      body: JSON.stringify({ url, formats: ["markdown"], onlyMainContent: true, waitFor: 2000 }),
    });
    const pageData = await page.json().catch(() => ({}));
    const markdown: string = pageData?.data?.markdown ?? "";
    if (!page.ok || !markdown) return json({ error: "That page couldn't be read. Check the link, or try the product's own page." }, 422);
    const metadata = (pageData.data.metadata ?? {}) as Record<string, unknown>;
    const images = pageImages(markdown, metadata);

    // 2. the product on it
    const ai = await fetchWithTimeout("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${AI_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "google/gemini-2.5-flash", messages: [{ role: "user", content: prompt(url, String(metadata.title ?? ""), images, markdown) }] }),
    });
    if (ai.status === 402) return json({ error: "The AI account is out of credits." }, 402);
    if (ai.status === 429) return json({ error: "Too many requests just now. Please try again in a minute." }, 429);
    if (!ai.ok) return json({ error: `The product couldn't be read (the AI answered ${ai.status}).` }, 502);
    const answer = await ai.json();
    const product = firstJson(answer?.choices?.[0]?.message?.content ?? "");
    if (!product || product.is_product === false || typeof product.name !== "string" || !product.name.trim()) {
      return json({ error: "No single product was found on that page. Paste the link of the product's own page." }, 422);
    }
    const facts = productFacts({ ...product, image_urls: [...(Array.isArray(product.image_urls) ? product.image_urls : []), ...images] });

    // 3. its photos, re-hosted (a photo that can't be copied keeps its link)
    const photos = (await Promise.all(facts.image_urls.map((src) => rehostImage(db.storage.from("product-images"), `${uid}/links`, src)))).filter((u): u is string => !!u);

    // 4. kept as the person's own product (the same link again updates it)
    const price = typeof product.price === "number" ? product.price : Number(product.price) || null;
    const category = CATEGORIES.includes(String(product.category)) ? String(product.category) : "other";
    // only the person's own private link products: a catalogue product read under their id (a shop they added) is
    // never touched
    const { data: existing } = await db.from("shop_products").select("id, metadata, image_urls").eq("shop_id", uid).eq("source_url", url).is("shop_ref", null).eq("is_active", false).limit(1).maybeSingle();
    const row = {
      shop_id: uid, shop_ref: null, name: product.name.trim().slice(0, 160),
      description: typeof product.description === "string" ? product.description.slice(0, 400) : null,
      type: category, style: typeof product.style === "string" ? product.style : null,
      price, currency: facts.currency, source_url: url,
      image_urls: photos.length ? photos : existing?.image_urls ?? [],
      is_active: false,
      ai_image_description: typeof product.ai_image_description === "string" ? product.ai_image_description.slice(0, 300) : null,
      metadata: metadataOf(facts, existing?.metadata, "link"),
    };
    const { data, error } = existing
      ? await db.from("shop_products").update(row).eq("id", existing.id).select().single()
      : await db.from("shop_products").insert(row).select().single();
    if (error || !data) return json({ error: `The product couldn't be saved: ${error?.message ?? "no row came back"}` }, 500);
    return json({
      product: {
        id: data.id, name: data.name, image: data.image_urls?.[0] ?? null, url, price: data.price, currency: data.currency,
        kind: facts.kind, sizeCm: facts.size_cm, photos: data.image_urls ?? [],
      },
    });
  } catch (e) {
    if (e instanceof UpstreamTimeoutError) return json({ error: e.message, retryable: true }, 504);
    console.error("[import-product-link]", e);
    return json({ error: e instanceof Error ? e.message : "The product couldn't be read." }, 500);
  }
});
