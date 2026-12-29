// "What's your website?" in the retailer flow (RetailerStyleFlow): reads a furniture shop's site and says what
// its Home Mockup experience would look like — how many products, which rooms, activities and styles they map to,
// the brand look — and picks 5 of its products that go together, to be shown in one showroom.
//
// One call: the site's map (Firecrawl), its home page (branding + text), up to 8 product pages read at once,
// then one text-model call that sums it up. No picture is made here (the showroom picture is
// generate-retailer-scenes with `showroom: true`, asked for by the page).
//
//   { url } → { experience: { site, productPages, categories, rooms, activities, styles, summary }, brand, products }
//
// Secrets: FIRECRAWL_API_KEY; the text model as every function (aiModels.ts).
import "../_shared/language.ts";
import { requireUser } from "../_shared/auth.ts";
import { fetchWithTimeout } from "../_shared/http.ts";
import { MODELS, useModels as routeModels } from "../_shared/aiModels.ts";
import { firstJson, pageImages } from "../_shared/productFields.ts";
import { productUrls, siteUrl } from "../_shared/shopUrls.ts";

routeModels({ "google/gemini-2.5-flash": MODELS.text });

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const ROOMS = ["Living room", "Dining room", "Bedroom", "Kids' room", "Home office", "Kitchen", "Bathroom", "Hallway", "Outdoor"];
const ACTIVITIES = ["Relaxing", "Dining", "Entertaining guests", "Sleeping", "Working from home", "Reading", "Watching TV", "Storing", "Getting ready", "Playing", "Cooking", "Being outdoors"];

async function firecrawl(path: "map" | "scrape", body: Record<string, unknown>, key: string) {
  const res = await fetchWithTimeout(`https://api.firecrawl.dev/v1/${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`The website could not be read (${res.status}${data?.error ? `: ${String(data.error).slice(0, 160)}` : ""})`);
  return data;
}

const names = (v: unknown, max: number) =>
  (Array.isArray(v) ? v : [])
    .map((x) => (typeof x === "string" ? { name: x } : x && typeof x === "object" ? (x as { name?: unknown; count?: unknown }) : null))
    .filter((x): x is { name: string; count?: unknown } => !!x && typeof x.name === "string" && !!x.name.trim())
    .slice(0, max)
    .map((x) => ({ name: x.name.trim(), ...(typeof x.count === "number" && x.count > 0 ? { count: Math.round(x.count) } : {}) }));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const caller = await requireUser(req, corsHeaders);
  if (caller instanceof Response) return caller;

  try {
    const key = Deno.env.get("FIRECRAWL_API_KEY");
    if (!key) return json({ error: "Reading websites needs the FIRECRAWL_API_KEY secret on the functions." }, 503);
    const body = await req.json().catch(() => ({}));
    const site = siteUrl(String(body?.url ?? ""));
    if (!site) return json({ error: "Type your shop's website address, like myshop.com" }, 400);

    // 1. the site's pages and its home page, together
    const [map, home] = await Promise.all([
      firecrawl("map", { url: site, limit: 1000, includeSubdomains: false }, key).catch(() => ({ links: [] })),
      firecrawl("scrape", { url: site, formats: ["markdown", "branding"], onlyMainContent: false }, key)
        .catch(() => firecrawl("scrape", { url: site, formats: ["markdown"], onlyMainContent: false }, key)),
    ]);
    const links: string[] = (map?.links ?? []).map((l: unknown) => (typeof l === "string" ? l : (l as { url?: string })?.url)).filter((l: unknown): l is string => typeof l === "string");
    const products = productUrls(links, site);
    const page = home?.data ?? {};
    const meta = page.metadata ?? {};
    const branding = page.branding ?? {};
    const siteColours: string[] = Object.values(branding.colors ?? {}).filter((c): c is string => typeof c === "string" && /^#|rgb/i.test(c)).slice(0, 8);

    // 2. a sample of product pages, read (a spread across the list, not only the first ones)
    // 8 at once: the whole call must stay under the edge function's ~150 s limit
    const step = Math.max(1, Math.floor(products.length / 8));
    const sample = products.filter((_, i) => i % step === 0).slice(0, 8);
    const read: { url: string; title: string; image: string | null; text: string }[] = [];
    for (let i = 0; i < sample.length; i += 8) {
      await Promise.all(sample.slice(i, i + 8).map(async (url) => {
        try {
          const d = (await firecrawl("scrape", { url, formats: ["markdown"], onlyMainContent: true }, key))?.data ?? {};
          const m = d.metadata ?? {};
          const image = pageImages(String(d.markdown ?? ""), m)[0] ?? null;
          read.push({ url, title: String(m.title ?? m.ogTitle ?? "").slice(0, 120), image, text: String(d.markdown ?? "").slice(0, 700) });
        } catch {
          /* a page that can't be read is left out */
        }
      }));
    }
    read.sort((a, b) => sample.indexOf(a.url) - sample.indexOf(b.url));

    // 3. one summing-up
    const prompt = `You map a furniture or home shop onto Home Mockup, an app where people design their rooms with real products.
Shop: ${site}
Title: ${meta.title ?? ""}
Description: ${meta.description ?? ""}
Brand colours found: ${siteColours.join(", ") || "none"}
Home page (start):
${String(page.markdown ?? "").slice(0, 3500)}

Product pages found on the site: ${products.length}. A sample of their addresses:
${products.slice(0, 80).map((u) => new URL(u).pathname).join("\n")}

Product pages read (index: title — text):
${read.map((r, i) => `${i}: ${r.title} — ${r.text.replace(/\s+/g, " ").slice(0, 400)}`).join("\n")}

Return ONLY JSON:
{
  "brandName": "short brand name",
  "styleName": "2-4 word interior style that matches the shop",
  "description": "2 sentences: the shop's look and the rooms it furnishes",
  "keywords": ["5-7 style keywords"],
  "palette": ["5 #hex colours of the brand"],
  "materials": ["3-5 typical materials"],
  "categories": [{"name": "product category, e.g. Sofas", "count": estimated number of products in it}],
  "rooms": [{"name": one of ${JSON.stringify(ROOMS)}, "count": estimated products for that room}],
  "activities": [up to 6 of ${JSON.stringify(ACTIVITIES)} that the products serve],
  "styles": ["2-5 interior styles the range fits, e.g. Japandi, Scandinavian, Modern classic"],
  "summary": "one sentence starting 'Your customers could…' saying what they could do with this shop in the app",
  "picks": [5 indices of the product pages read above that are furniture, look good together in ONE room and best show the range; fewer if fewer were read],
  "pickInfo": [{"index": n, "name": "short product name", "category": "category", "room": "room"}]
}
Counts: spread the ${products.length} product pages over categories and rooms in proportion to what the addresses and pages show.`;

    let out: Record<string, unknown> | null = null;
    for (let attempt = 1; attempt <= 3 && !out; attempt++) {
      const res = await fetchWithTimeout("https://ai.gateway.lovable.dev/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${Deno.env.get("LOVABLE_API_KEY") ?? ""}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: "google/gemini-2.5-flash", messages: [{ role: "user", content: prompt }] }),
      });
      if (res.status === 429 || res.status >= 500) {
        await new Promise((r) => setTimeout(r, 1200 * attempt));
        continue;
      }
      if (!res.ok) return json({ error: (await res.text()).slice(0, 300) }, res.status);
      const data = await res.json();
      out = firstJson(String(data?.choices?.[0]?.message?.content ?? ""));
    }
    if (!out) throw new Error("The website could not be summed up. Try again.");

    const info = new Map((Array.isArray(out.pickInfo) ? out.pickInfo : []).map((p: { index?: number }) => [Number(p?.index), p as { name?: string; category?: string; room?: string }]));
    const picked = (Array.isArray(out.picks) ? out.picks : []).map(Number).filter((i) => Number.isInteger(i) && read[i]);
    // never fewer than the pages read allow: the AI's picks first, then the next pages that have a picture
    const order = [...new Set([...picked, ...read.map((_, i) => i)])].filter((i) => read[i].image).slice(0, 5);
    const productsOut = order.map((i) => ({
      url: read[i].url,
      image: read[i].image,
      name: info.get(i)?.name || read[i].title || new URL(read[i].url).pathname.split("/").filter(Boolean).pop()?.replace(/[-_]+/g, " ") || "Product",
      category: info.get(i)?.category ?? "",
      room: info.get(i)?.room ?? "",
    }));

    return json({
      experience: {
        site,
        productPages: products.length,
        categories: names(out.categories, 10),
        rooms: names(out.rooms, 9),
        activities: names(out.activities, 8).map((a) => a.name),
        styles: names(out.styles, 6).map((a) => a.name),
        summary: typeof out.summary === "string" ? out.summary : "",
      },
      brand: {
        url: site,
        brandName: (out.brandName as string) || meta.title || site,
        styleName: (out.styleName as string) || "Brand style",
        description: (out.description as string) || "",
        keywords: Array.isArray(out.keywords) ? (out.keywords as string[]).slice(0, 8) : [],
        palette: ((Array.isArray(out.palette) && out.palette.length ? out.palette : siteColours) as string[]).slice(0, 6),
        materials: Array.isArray(out.materials) ? (out.materials as string[]).slice(0, 6) : [],
        logo: branding.logo || branding.images?.logo || meta.ogImage || null,
        title: meta.title ?? null,
      },
      products: productsOut,
    });
  } catch (e) {
    console.error("map-shop-experience error:", e);
    return json({ error: e instanceof Error ? e.message : "The website could not be read." }, 500);
  }
});
