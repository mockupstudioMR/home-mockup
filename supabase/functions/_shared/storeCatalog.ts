/**
 * A connected store's catalogue, read into the shape `shop_products` keeps (store-sync). Two sources only:
 *   - Shopify's public product list (/products.json)
 *   - MockUp's own feed ("mockup-feed/1"), which the WooCommerce, Shopware and Magento plugins all answer with
 * Plain TS, no Deno APIs: used by the edge function and by the app's tests. No AI: reading a catalogue costs nothing.
 */
import { imageLinks, sizeOf, type SizeCm } from "./productFields.ts";

export const FEED_FORMAT = "mockup-feed/1";

export type StoreProduct = {
  externalId: string;
  /** What goes in the shop's cart: a Shopify variant, a WooCommerce product, a Shopware product, a Magento SKU. */
  cartId: string;
  name: string; description: string; url: string; price: number | null; currency: string | null;
  images: string[]; kind: string; sizeCm: SizeCm | null; inStock: boolean;
};

/** Words shops use → the piece the journey looks for. English, German, French, Italian, Spanish, Dutch. Order matters:
 *  the more exact piece first ("Couchtisch" is a table, not a couch; "Bettbank" a bench, not a bed). */
const KINDS: [string, RegExp][] = [
  ["coffee table", /coffee table|cocktail table|couchtisch|table basse|tavolino|mesa de centro|salontafel/],
  ["side table", /side table|end table|nightstand|bedside|beistelltisch|nachttisch|nachtkonsole|table d'appoint|table de chevet|comodino|mesita|mesilla|bijzettafel|nachtkast/],
  ["dining table", /dining table|esstisch|table à manger|table de repas|tavolo da pranzo|mesa de comedor|eettafel/],
  ["dining chair", /dining chair|esszimmerstuhl|esszimmerstühle|bar ?stool|barhocker|\bstool\b|chaise|silla\b|sillas\b|\bsedia|\bsedie|eetkamerstoel|\bstuhl|\bstühle/],
  ["armchair", /arm ?chair|lounge chair|accent chair|wing ?back|\bsessel|ohrensessel|fauteuil|poltron|sillón|butaca/],
  ["bench", /\bbench|ottoman|pouf|sitzbank|bettbank|hocker\b|banquette|panca|banco\b|\bbankje/],
  ["tv unit", /\btv\b.*(unit|stand|bench|cabinet|board|möbel)|tv[- ]?(lowboard|möbel|bank|schrank)|lowboard|meuble tv|porta ?tv|mueble tv|tv-meubel/],
  ["wardrobe", /wardrobe|armoire|kleiderschrank|armadio|armario|kledingkast/],
  ["sideboard", /sideboard|console|credenza|dresser|chest of drawers|kommode|konsole|anrichte|buffet|commode|cassettiera|aparador|cómoda|dressoir/],
  ["bookcase", /book ?case|book ?shel|shelv|shelf|\bregal|bücherregal|wandregal|bibliothèque|étagère|libreria|scaffale|estantería|boekenkast/],
  ["desk", /\bdesk\b|schreibtisch|bureau\b|scrivania|escritorio/],
  ["sofa bed", /sofa ?bed|schlafsofa|canapé[- ]lit|divano letto|sofá cama|slaapbank/],
  ["sofa", /sofa|sofá|couch|settee|loveseat|sectional|canapé|divano|\bbank\b/],
  ["bed", /\bbed\b|bed ?frame|\bbett\b|boxspring|polsterbett|holzbett|\blit\b|\bletto\b|\bcama\b/],
  ["floor lamp", /floor lamp|stehlampe|stehleuchte|lampadaire|piantana|lámpara de pie|vloerlamp/],
  ["pendant", /pendant|chandelier|hängeleuchte|hängelampe|pendelleuchte|suspension|sospensione|hanglamp/],
  ["sconce", /sconce|wall (lamp|light)|wandleuchte|wandlampe|applique/],
  ["lamp", /lamp|leuchte|lampe|lampada|lámpara/],
  ["mirror", /mirror|spiegel|miroir|specchio|espejo/],
  ["rug", /\brugs?\b|carpet|teppich|\btapis\b|tappeto|alfombra|vloerkleed/],
  ["curtain", /curtain|drape|vorhang|gardine|rideau|tenda\b|cortina|gordijn/],
  ["table", /\btables?\b|\btisch|tavolo|\bmesa\b|\btafel\b/],
  ["chair", /\bchairs?\b|stoel/],
];
/** Things that name a piece but aren't one: covers, spare parts, care products, samples. */
const NOT_A_PIECE = /\b(cover|slipcover|sample|swatch|spare|replacement|cleaner|polish|gift ?card|cushion|pillow|mattress|topper|bulb|voucher)\b|bezug|husse|ersatz|muster|gutschein|kissen|matratze|glühbirne|leuchtmittel|pflege|housse|échantillon|coussin|matelas/i;

/** The piece a product is, or null when it isn't furniture the journey can place. Its name decides before its category. */
export function kindOf(name: string, category = ""): string | null {
  if (NOT_A_PIECE.test(name)) return null;
  for (const text of [name, category]) {
    const t = text.toLowerCase();
    const hit = KINDS.find(([, re]) => re.test(t));
    if (hit) return hit[0];
  }
  return null;
}

const plain = (html: string) => html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/&times;|&#215;/g, "×").replace(/&quot;|&#34;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

/** A real size written in a product's text ("220 x 95 x 80 cm", "Breite: 220 cm, Tiefe 95 cm"), or null. Never guessed:
 *  numbers without a unit are ignored. */
export function sizeFromText(html: string): SizeCm | null {
  const t = plain(html);
  const N = "(\\d{1,4}(?:[.,]\\d{1,2})?)", U = '(mm|cm|m|inches|inch|in|")(?![a-z])';
  const toCm = (v: string, u: string) => Number(v.replace(",", ".")) * (u === "mm" ? 0.1 : u === "cm" ? 1 : u === "m" ? 100 : 2.54);
  const labelled = (words: string) => {
    const m = new RegExp(`(?:^|[^\\p{L}])(?:${words})\\s*[:=]?\\s*(?:ca\\.?\\s*)?${N}\\s*${U}`, "iu").exec(t);
    return m ? toCm(m[1], m[2].toLowerCase()) : null;
  };
  const w = labelled("total width|overall width|width|gesamtbreite|breite|largeur|larghezza|ancho|breedte|W|B");
  const d = labelled("total depth|overall depth|depth|gesamttiefe|tiefe|profondeur|profondità|fondo|profundidad|diepte|D|T");
  const h = labelled("total height|overall height|height|gesamthöhe|höhe|hauteur|altezza|alto|altura|hoogte|H");
  if (w && d) return sizeOf({ w, d, h });
  const L = "(?:[a-zäöü]{1,7}[:.]?\\s*)?", X = "\\s*[a-z]?\\s*[x×]\\s*";
  const tri = new RegExp(`${L}${N}\\s*(mm|cm|")?${X}${L}${N}\\s*(?:mm|cm|")?${X}${L}${N}\\s*(?:[a-z]\\s+)?${U}`, "iu").exec(t);
  if (tri) return sizeOf({ w: toCm(tri[1], tri[5].toLowerCase()), d: toCm(tri[3], tri[5].toLowerCase()), h: toCm(tri[4], tri[5].toLowerCase()) });
  const two = new RegExp(`${N}\\s*(?:mm|cm|")?\\s*[x×]\\s*${N}\\s*${U}`, "iu").exec(t);
  return two ? sizeOf({ w: toCm(two[1], two[3].toLowerCase()), d: toCm(two[2], two[3].toLowerCase()), h: null }) : null;
}

const str = (v: unknown, max = 300) => (typeof v === "string" ? v.trim().slice(0, max) : typeof v === "number" ? String(v) : "");
const money = (v: unknown) => { const n = Number(v); return v !== null && v !== "" && v !== undefined && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null; };
const code = (v: unknown) => (typeof v === "string" && /^[A-Z]{3}$/.test(v) ? v : null);

/** Shopify's /products.json, one page. The first variant that can be bought goes in the cart. */
export function fromShopify(body: unknown, domain: string, currency: string | null): { products: StoreProduct[]; seen: number } {
  const list = Array.isArray((body as { products?: unknown[] })?.products) ? (body as { products: Record<string, unknown>[] }).products : [];
  const products = list.flatMap((p): StoreProduct[] => {
    const name = str(p.title), kind = kindOf(name, `${str(p.product_type)}`);
    const variants = (Array.isArray(p.variants) ? p.variants : []) as Record<string, unknown>[];
    const v = variants.find((x) => x.available !== false) ?? variants[0];
    if (!name || !kind || !v?.id || !str(p.handle)) return [];
    const html = typeof p.body_html === "string" ? p.body_html : "";
    return [{
      externalId: str(p.id), cartId: str(v.id), name, description: plain(html).slice(0, 1000), url: `https://${domain}/products/${encodeURIComponent(str(p.handle))}`,
      price: money(v.price), currency, images: imageLinks((Array.isArray(p.images) ? p.images : []).map((i) => (i as { src?: string }).src)), kind,
      sizeCm: sizeFromText(`${str(v.title)} ${html}`), inStock: variants.some((x) => x.available !== false),
    }];
  });
  return { products, seen: list.length };
}

/** MockUp's own feed. `key` is the shop's embed key: a feed without it is not this owner's shop. */
export function fromFeed(body: unknown, domain: string, key: string): { products: StoreProduct[]; seen: number; next: number | null; error?: string } {
  const b = (body ?? {}) as { format?: string; key?: string; products?: Record<string, unknown>[]; next?: unknown };
  const none = { products: [], seen: 0, next: null };
  if (b.format !== FEED_FORMAT) return { ...none, error: "The plugin's product feed couldn't be read. Is the newest plugin version installed?" };
  if (b.key !== key) return { ...none, error: "The key saved in the plugin is not this shop's key." };
  const list = Array.isArray(b.products) ? b.products : [];
  const bare = (h: string) => h.toLowerCase().replace(/^www\./, "");
  const products = list.flatMap((p): StoreProduct[] => {
    const name = str(p.name), kind = kindOf(name, str(p.category)), html = typeof p.description === "string" ? p.description : "";
    let url = "";
    try { const u = new URL(str(p.url, 1000)); if (u.protocol === "https:" && bare(u.hostname) === bare(domain)) url = u.href; } catch { /* no link */ }
    if (!name || !kind || !str(p.id) || !str(p.cart_id) || !url) return [];
    const size = (p.size_cm ?? null) as Record<string, unknown> | null;
    return [{
      externalId: str(p.id), cartId: str(p.cart_id), name, description: plain(html).slice(0, 1000), url, price: money(p.price), currency: code(p.currency),
      images: imageLinks(p.images), kind, sizeCm: sizeOf(size) ?? sizeFromText(html), inStock: p.in_stock !== false,
    }];
  });
  return { products, seen: list.length, next: typeof b.next === "number" && b.next > 0 ? b.next : null };
}

/** Where each platform's plugin answers with its feed. */
export const FEED_PATHS: Record<string, (page: number) => string> = {
  woocommerce: (n) => `/?rest_route=/mockup-studio/v1/feed&page=${n}`,
  shopware: (n) => `/mockup-studio/feed?page=${n}`,
  magento: (n) => `/mockupstudio/feed/index?page=${n}`,
};

/** The embed key written on the shop's design page (Shopify, whose plugin has no feed of its own). */
export const pageHasKey = (html: string, key: string) => new RegExp(`data-mockup-key=["']${key}["']`).test(html);

/** The row kept in shop_products. Always inactive: it belongs to this store's plugin only. */
export const rowOf = (p: StoreProduct, owner: string, connection: string) => ({
  shop_id: owner, connection_id: connection, is_active: false, name: p.name, description: p.description, type: p.kind, price: p.price, currency: p.currency,
  image_urls: p.images, source_url: p.url,
  metadata: { kind: p.kind, size_cm: p.sizeCm, external_id: p.externalId, cart_id: p.cartId, in_stock: p.inStock, gone: false, source: "store" },
});
