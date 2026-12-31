/**
 * Store mode: "I'm designing my home" running inside a furniture shop's own site (plugins/, one per shop system).
 * The plugin puts this app in a frame at /embed/<shop key>; from then on this browser tab is in store mode:
 * only that shop's products, the shop's name on top, "Add to cart" at the end. Everything else is the same journey,
 * so a change to the journey reaches every shop at once.
 *
 * How the frame and the shop's page talk (plugins/shared/mockup-embed.js is the other side; both sides carry
 * PROTOCOL, and plugins/contract.json pins it for the plugin update agent):
 *   app → page   ready · add-to-cart {id, items:[{cartId, quantity}]} · open-cart
 *   page → app   cart-result {id, ok, error?}
 */
export const PROTOCOL = 1;
export const SOURCE = "mockup-studio";
const KEY = "hm_store";

export type StoreInfo = { key: string; id: string; name: string; domain: string; platform: string; /** The shop lets shoppers make the video walk. */ video?: boolean; /** The shop agreed to its shoppers' choices being recorded, for shoppers who agree too (choices.ts). */ learning?: boolean; /** The shop page's own origin: the only place messages go to and are taken from. */ origin: string };

function read(): StoreInfo | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as StoreInfo | null;
    return v?.key && v.origin ? v : null;
  } catch {
    return null;
  }
}
// decided once per page load: a tab never changes from shop to main site half way (EmbedEntry reloads after setting it)
const current = typeof window === "undefined" ? null : read();

export const storeInfo = () => current;
export const inStore = () => current !== null;
/** Added to this browser's storage names, so a shop's room never mixes with another shop's or with the main site's. */
export const storeSuffix = () => (current ? `:${current.id}` : "");
export const rememberStore = (s: StoreInfo) => sessionStorage.setItem(KEY, JSON.stringify(s));

const bare = (h: string) => h.toLowerCase().replace(/^www\./, "");

/** The page this app is framed in, or null when it isn't in a frame (or the browser won't say). */
export function parentOrigin(w: Window = window): string | null {
  if (w.parent === w) return null;
  const up = w.location.ancestorOrigins?.[0] ?? w.document.referrer;
  try {
    return up ? new URL(up).origin : null;
  } catch {
    return null;
  }
}
/** Whether the page around us is really the shop's (its address, with or without "www."; Shopify's own preview too). */
export function isShopPage(origin: string | null, shop: { domain: string; platform: string }): boolean {
  if (!origin) return false;
  try {
    const u = new URL(origin);
    if (u.protocol !== "https:") return false;
    return bare(u.hostname) === bare(shop.domain);
  } catch {
    return false;
  }
}

export type CartItem = { cartId: string; quantity: number };
let n = 0;
/** Puts the pieces in the shop's own cart, through the shop's page. Resolves when the shop answered. */
export function addToCart(items: CartItem[], timeoutMs = 30_000): Promise<{ ok: boolean; error?: string }> {
  if (!current) return Promise.resolve({ ok: false, error: "Not in a shop." });
  const id = `c${Date.now()}-${++n}`;
  return new Promise((resolve) => {
    const done = (r: { ok: boolean; error?: string }) => {
      window.removeEventListener("message", on);
      clearTimeout(t);
      resolve(r);
    };
    const on = (e: MessageEvent) => {
      if (e.origin !== current.origin || e.source !== window.parent) return;
      const d = e.data as { source?: string; type?: string; id?: string; ok?: boolean; error?: string };
      if (d?.source === SOURCE && d.type === "cart-result" && d.id === id) done({ ok: d.ok === true, error: typeof d.error === "string" ? d.error.slice(0, 200) : undefined });
    };
    // no answer is not a "no": the shop may have added them, so the person is told to look before trying again
    const t = setTimeout(() => done({ ok: false, error: "The shop didn't answer. Look in your cart before trying again." }), timeoutMs);
    window.addEventListener("message", on);
    tellShop("add-to-cart", { id, items });
  });
}
export function tellShop(type: "ready" | "add-to-cart" | "open-cart", more: Record<string, unknown> = {}) {
  if (current) window.parent.postMessage({ source: SOURCE, v: PROTOCOL, type, ...more }, current.origin);
}

/** The cart of a room: each product once, with how many. */
export function cartItems(rows: { cartId?: string }[]): CartItem[] {
  const q = new Map<string, number>();
  for (const r of rows) if (r.cartId) q.set(r.cartId, (q.get(r.cartId) ?? 0) + 1);
  return [...q].map(([cartId, quantity]) => ({ cartId, quantity }));
}
