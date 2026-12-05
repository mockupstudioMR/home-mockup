/**
 * What a scraped product needs so the walls can show it as a layer (scrape-shop, import-product-link):
 * what kind of piece it is, its real size, its materials and colour, and every product photo, not just one.
 *
 * The AI reads the product page and fills `PRODUCT_FIELDS`; `productFacts` checks what came back (sizes that can't be
 * a piece of furniture are dropped, only real image links are kept) and turns it into `shop_products.metadata`.
 * Plain TS, no Deno APIs: used by the edge functions and by the app's tests.
 */

/** The extra fields asked for on every product (appended even to an admin's own prompt template). */
export const PRODUCT_FIELDS = `For every product ALSO give, when the page shows it (null when it doesn't):
- kind: what piece it is in two or three plain words, e.g. "3-seat sofa", "coffee table", "dining chair", "bookcase", "floor lamp", "rug"
- size_cm: { "w": width, "d": depth, "h": height } in centimetres, copied from the page's dimensions (convert mm, m or inches to cm; width = the longest side seen from the front). For a rug, h is its pile height or null.
- materials: up to 4 short words, e.g. ["oak", "linen", "black steel"]
- colour: { "name": the shop's colour name, "hex": the main colour as #RRGGBB }
- image_urls: up to 4 links to photos of this product (product photos first, no logos, icons, payment badges or banners)
- currency: ISO code of the price, e.g. "EUR", "CHF", "GBP"`;

export type SizeCm = { w: number; d: number; h: number | null };
export type ProductFacts = {
  kind: string | null;
  size_cm: SizeCm | null;
  materials: string[];
  colour: { name: string | null; hex: string | null } | null;
  image_urls: string[];
  currency: string | null;
};

const num = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v.replace(",", ".").replace(/[^\d.]/g, "")) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) && n > 0 ? Math.round(n * 10) / 10 : null;
};

/** A size a piece of furniture can have, in cm: w and d between 10 and 600, h between 1 and 300 (or none). */
export function sizeOf(v: unknown): SizeCm | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const w = num(o.w ?? o.width), d = num(o.d ?? o.depth ?? o.length), h = num(o.h ?? o.height);
  if (w == null || d == null || w < 10 || d < 10 || w > 600 || d > 600) return null;
  return { w, d, h: h != null && h >= 1 && h <= 300 ? h : null };
}

const HEX = /^#[0-9a-f]{6}$/i;
const JUNK_IMAGE = /logo|icon|sprite|favicon|badge|payment|banner|placeholder|\.svg(\?|$)|data:/i;

/** Up to `max` distinct https image links, product photos only (no logos, icons, badges, SVGs). */
export function imageLinks(v: unknown, extra: unknown[] = [], max = 4): string[] {
  const all = [...(Array.isArray(v) ? v : [v]), ...extra];
  const out: string[] = [];
  for (const u of all) {
    if (typeof u !== "string") continue;
    const t = u.trim().replace(/^\/\//, "https://");
    if (!/^https:\/\/\S+$/.test(t) || JUNK_IMAGE.test(t) || out.includes(t)) continue;
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
}

/** The checked facts of one extracted product. `image_url` (the old single field) counts as a photo too. */
export function productFacts(p: Record<string, unknown>): ProductFacts {
  const c = p.colour && typeof p.colour === "object" ? (p.colour as Record<string, unknown>) : null;
  const hex = typeof c?.hex === "string" && HEX.test(c.hex.trim()) ? c.hex.trim().toUpperCase() : null;
  const name = typeof c?.name === "string" && c.name.trim() ? c.name.trim().slice(0, 40) : null;
  return {
    kind: typeof p.kind === "string" && p.kind.trim() ? p.kind.trim().toLowerCase().slice(0, 40) : null,
    size_cm: sizeOf(p.size_cm),
    materials: (Array.isArray(p.materials) ? p.materials : []).filter((m): m is string => typeof m === "string" && !!m.trim()).map((m) => m.trim().toLowerCase().slice(0, 30)).slice(0, 4),
    colour: hex || name ? { name, hex } : null,
    image_urls: imageLinks(p.image_urls, [p.image_url]),
    currency: typeof p.currency === "string" && /^[A-Z]{3}$/.test(p.currency.trim().toUpperCase()) ? p.currency.trim().toUpperCase() : null,
  };
}

/** The facts as stored in `shop_products.metadata` (merged over what is there already). */
export function metadataOf(f: ProductFacts, prev: unknown = null, source: "scrape" | "link" = "scrape") {
  const base = prev && typeof prev === "object" && !Array.isArray(prev) ? (prev as Record<string, unknown>) : {};
  // a fact this reading missed keeps what an earlier one found
  return { ...base, kind: f.kind ?? base.kind ?? null, size_cm: f.size_cm ?? base.size_cm ?? null, materials: f.materials.length ? f.materials : base.materials ?? [], colour: f.colour ?? base.colour ?? null, source, read_at: new Date().toISOString() };
}

/** The first JSON object in a model's answer ("```json …```" or prose round it), or null. */
export function firstJson(text: string): Record<string, unknown> | null {
  const start = text.indexOf("{");
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) {
      try { return JSON.parse(text.slice(start, i + 1)); } catch { return null; }
    }
  }
  return null;
}

/** Image links written in a page's markdown (`![alt](url)`) and its metadata (og:image), in page order. */
export function pageImages(markdown: string, metadata: Record<string, unknown> = {}): string[] {
  const og = [metadata.ogImage, metadata["og:image"], metadata.image].flat().filter((x) => typeof x === "string");
  const md = [...markdown.matchAll(/!\[[^\]]*\]\((\S+?)(?:\s+"[^"]*")?\)/g)].map((m) => m[1]);
  return imageLinks(og, md, 12);
}
