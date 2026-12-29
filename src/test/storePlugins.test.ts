import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cartItems, isShopPage, PROTOCOL } from "@/embed/store";
import { kindsFor, rankStore, type StoreRow } from "@/embed/storeProducts";
import { pieceOf, tierText } from "@/embed/StorePlugin";
import { FEED_FORMAT, fromFeed, fromShopify, kindOf, pageHasKey, sizeFromText } from "../../supabase/functions/_shared/storeCatalog";

const KEY = "ms_" + "a".repeat(32);

describe("what a shop's product is", () => {
  it("reads the piece from its name, in the languages shops use", () => {
    const cases: [string, string | null][] = [
      ["Oslo 3-Sitzer Sofa", "sofa"], ["Couchtisch Eiche", "coffee table"], ["Esstisch ausziehbar", "dining table"], ["Nachttisch Lina", "side table"],
      ["Ohrensessel Samt", "armchair"], ["Canapé d'angle", "sofa"], ["Table basse ronde", "coffee table"], ["Letto matrimoniale", "bed"], ["Boxspringbett", "bed"],
      ["Bettbank gepolstert", "bench"], ["TV-Lowboard Nora", "tv unit"], ["Kleiderschrank weiß", "wardrobe"], ["Teppich Wolle 200x300", "rug"], ["Schlafsofa Kim", "sofa bed"],
      ["Sofa cover grey", null], ["Husse für Sofa", null], ["Matratze 160", null], ["Gift card", null], ["Coffee mug", null],
    ];
    for (const [name, kind] of cases) expect([name, kindOf(name)]).toEqual([name, kind]);
    expect(kindOf("Modell Anna", "Stühle")).toBe("dining chair");
  });
  it("reads a size only when it is written with a unit", () => {
    expect(sizeFromText("<p>Maße: 220 x 95 x 80 cm</p>")).toEqual({ w: 220, d: 95, h: 80 });
    expect(sizeFromText("Breite: 2200 mm, Tiefe: 950 mm, Höhe: 800 mm")).toEqual({ w: 220, d: 95, h: 80 });
    expect(sizeFromText('Width 84" Depth 36" Height 32"')).toEqual({ w: 213.4, d: 91.4, h: 81.3 });
    expect(sizeFromText("B 180 cm × T 90 cm × H 75 cm")).toEqual({ w: 180, d: 90, h: 75 });
    expect(sizeFromText("Rug 200 x 300 cm")).toEqual({ w: 200, d: 300, h: null });
    expect(sizeFromText("Model 220 x 95 x 80")).toBeNull();
    expect(sizeFromText("Delivery in 14 days")).toBeNull();
  });
});

describe("catalogues", () => {
  it("Shopify: furniture only, first variant that can be bought, link on the shop", () => {
    const { products, seen } = fromShopify({ products: [
      { id: 1, title: "Oslo Sofa", handle: "oslo", body_html: "220 x 95 x 80 cm", product_type: "", images: [{ src: "https://cdn.shopify.com/a.jpg" }], variants: [{ id: 10, price: "999.00", available: false }, { id: 11, price: "899.00", available: true }] },
      { id: 2, title: "Candle", handle: "candle", variants: [{ id: 20, price: "9" }] },
    ] }, "shop.example", "EUR");
    expect(seen).toBe(2);
    expect(products).toHaveLength(1);
    expect(products[0]).toMatchObject({ externalId: "1", cartId: "11", price: 899, currency: "EUR", url: "https://shop.example/products/oslo", kind: "sofa", sizeCm: { w: 220, d: 95, h: 80 }, inStock: true });
  });
  it("our feed: refused with another shop's key, and never a link to another shop", () => {
    const p = { id: 5, cart_id: 6, name: "Desk", url: "https://www.shop.example/desk", price: 0, currency: "EUR", images: [], size_cm: { w: 120, d: 60, h: 75 } };
    expect(fromFeed({ format: FEED_FORMAT, key: "ms_other", products: [p] }, "shop.example", KEY).error).toBeTruthy();
    const ok = fromFeed({ format: FEED_FORMAT, key: KEY, products: [p, { ...p, id: 7, url: "https://else.example/desk" }], next: 2 }, "shop.example", KEY);
    expect(ok.products.map((x) => x.cartId)).toEqual(["6"]);
    expect(ok.next).toBe(2);
  });
  it("finds the key on a Shopify page only as our block writes it", () => {
    expect(pageHasKey(`<div data-mockup-key="${KEY}">`, KEY)).toBe(true);
    expect(pageHasKey(`a comment with ${KEY}`, KEY)).toBe(false);
  });
});

describe("picking the shop's products", () => {
  const row = (id: string, kind: string, w: number | null, more: Partial<StoreRow> = {}): StoreRow => ({ id, name: id, type: kind, description: "", price: 1, currency: "EUR", image_urls: [], source_url: null, metadata: { kind, cart_id: `c-${id}`, size_cm: w ? { w, d: 90, h: 80 } : null }, ...more });
  it("prefers what fits, then the style, and leaves out what is far too big", () => {
    const got = rankStore([row("huge", "sofa", 400), row("big", "sofa", 270), row("plain", "sofa", 220), row("boucle", "sofa", 215, { description: "warm boucle" }), row("chair", "armchair", 80)], ["sofa"], ["boucle"], { w: 220, d: 95 });
    expect(got.map((p) => p.id)).toEqual(["boucle", "plain", "big"]);
    expect(got[0].cartId).toBe("c-boucle");
  });
  it("never offers an armchair for a dining chair, or anything for a piece it doesn't know", () => {
    expect(kindsFor("Dining chair")).toEqual(["dining chair", "chair"]);
    expect(kindsFor("Wall art")).toEqual([]);
  });
  it("puts each product in the cart once, with how many", () => {
    expect(cartItems([{ cartId: "a" }, { cartId: "b" }, { cartId: "a" }, {}])).toEqual([{ cartId: "a", quantity: 2 }, { cartId: "b", quantity: 1 }]);
  });
  it("draws a product's picture at its own size", () => {
    expect(pieceOf({ name: "Oslo Sofa", metadata: { kind: "sofa", size_cm: { w: 220, d: 95, h: 80 } } }, 0)).toMatchObject({ key: { category: "sofa", view: 0 }, size: { w: 2.2, d: 0.95, h: 0.8 } });
  });
});

describe("packages", () => {
  it("read as a shop owner expects", () => {
    expect(tierText({ id: "a", name: "Extra 1,200", kind: "pack", credits: 1200, price_cents: 3499, currency: "EUR" })).toBe("Extra 1,200: 1,200 credits for €34.99");
    expect(tierText({ id: "b", name: "Unlimited", kind: "monthly", credits: null, price_cents: 49900, currency: "EUR" })).toBe("Unlimited: unlimited credits for €499.00 a month");
  });
});

describe("the shop's page", () => {
  it("only the shop's own https address may hold the planner", () => {
    const shop = { domain: "shop.example", platform: "shopify" };
    expect(isShopPage("https://www.shop.example", shop)).toBe(true);
    expect(isShopPage("http://shop.example", shop)).toBe(false);
    expect(isShopPage("https://shop.example.evil.com", shop)).toBe(false);
    expect(isShopPage(null, shop)).toBe(false);
  });
});

describe("plugins and app agree (plugins/contract.json)", () => {
  const c = JSON.parse(readFileSync("plugins/contract.json", "utf8"));
  it("same protocol, feed and messages on both sides", () => {
    expect(c.protocol).toBe(PROTOCOL);
    expect(c.feed).toBe(FEED_FORMAT);
    const app = readFileSync("src/embed/store.ts", "utf8"), page = readFileSync("plugins/shared/mockup-embed.js", "utf8");
    for (const m of c.appToPage) expect(app).toContain(`"${m}"`);
    for (const m of c.appToPage.filter((x: string) => x !== "ready")) expect(page).toContain(`'${m}'`);
    for (const m of c.pageToApp) { expect(app).toContain(`"${m}"`); expect(page).toContain(`'${m}'`); }
  });
  it("every plugin carries the newest shared script", () => {
    expect(execFileSync("node", ["scripts/build-plugins.mjs", "--check"], { encoding: "utf8" })).toContain("match");
  });
});
