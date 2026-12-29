/**
 * Which of a shop's pages are product pages, from their addresses alone (the site's map, before any page is read).
 * Pure, so it is tested in vitest. Used by map-shop-experience (the retailer flow's "What's your website?").
 */

/** Paths that are never a product: company pages, account, service, editorial, listings. */
const NOT_PRODUCT = [
  "/career", "/about", "/privacy", "/contact", "/b2b", "/affiliate", "/terms", "/imprint", "/impressum", "/faq", "/help",
  "/service", "/support", "/press", "/blog", "/magazine", "/looks", "/inspiration", "/account", "/login", "/register",
  "/cart", "/basket", "/checkout", "/wishlist", "/search", "/filter", "/sort", "/category", "/categories", "/collection",
  "/policy", "/shipping", "/returns", "/legal", "/cookie", "/sitemap", "/newsletter", "/subscribe", "/unsubscribe",
  "/care-guide", "/delivery", "/payment", "/gift", "/voucher", "/brands/", "/campaign", "/sale", "/stores", "/showroom",
  "/agb", "/datenschutz", "/kontakt", "/jobs", "/tag/", "/author/", "/page/",
];
const FILES = /\.(pdf|xml|txt|jpe?g|png|webp|gif|svg|css|js|json|zip)$/i;
/** Path parts that mark a product page on most shop systems (Shopify /products/x, WooCommerce /product/x, /p/123). */
const PRODUCT_HINT = /\/(products?|produkt|produkte|artikel|item|items|p|dp|shop\/[^/]+)\/[^/]+/i;

/** Whether an address looks like a product page of the shop at `site`. */
export function isProductUrl(url: string, site?: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (site) {
    try {
      const host = (h: string) => h.replace(/^www\./, "");
      if (host(u.hostname) !== host(new URL(site).hostname)) return false;
    } catch {
      /* no site to compare with */
    }
  }
  const path = u.pathname.toLowerCase();
  if (FILES.test(path)) return false;
  if (NOT_PRODUCT.some((p) => path.includes(p))) return false;
  const parts = path.split("/").filter(Boolean);
  if (parts.length === 0) return false;
  // one short word ("/sofas", "/lighting") is a listing, not a product
  if (parts.length === 1 && !/\d/.test(parts[0]) && !parts[0].includes("-")) return false;
  return true;
}

/** How likely a product address is a product (higher first): a product path part, then an id in it, then depth. */
export function productScore(url: string): number {
  const path = (() => {
    try {
      return new URL(url).pathname;
    } catch {
      return url;
    }
  })();
  return (PRODUCT_HINT.test(path) ? 4 : 0) + (/\d{4,}/.test(path) ? 2 : 0) + (path.split("/").filter(Boolean).length >= 2 ? 1 : 0) + (/-/.test(path) ? 1 : 0);
}

/** The shop's product pages, each once (no query or #), most product-like first. */
export function productUrls(urls: string[], site?: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of urls) {
    if (!isProductUrl(raw, site)) continue;
    const u = new URL(raw);
    u.search = "";
    u.hash = "";
    const key = u.href.replace(/\/$/, "");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out.map((u, i) => ({ u, i, s: productScore(u) })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.u);
}

/** A website address as typed ("myshop.com") made whole ("https://myshop.com"). */
export function siteUrl(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
    return u.hostname.includes(".") ? u.origin + (u.pathname === "/" ? "" : u.pathname.replace(/\/$/, "")) : null;
  } catch {
    return null;
  }
}
