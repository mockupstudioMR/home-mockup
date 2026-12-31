import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WallItem } from "@/journey/state";

const rpc = vi.fn(async (..._a: unknown[]) => ({ data: 1, error: null as null | { message: string } }));
vi.mock("@/lib/looseDb", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
const shop = { key: "k", id: "shop-1", name: "Oak", domain: "shop.example", platform: "shopify", origin: "https://shop.example" };
const load = async (learning: boolean) => {
  sessionStorage.setItem("hm_store", JSON.stringify({ ...shop, learning }));
  vi.resetModules();
  return import("@/embed/choices");
};
const item = (n: number, name: string, more: Partial<WallItem> = {}): WallItem => ({ n, group: "furniture", name, note: "", action: "Buy", x: 0, y: 0, storePick: true, ...more });
const room = { rooms: ["living-room"], startRoom: "living-room", current: undefined, room: { wallPhotos: [], widthM: 4.2, lengthM: 5 }, styles: [{ name: "Warm Japandi for Monica", score: 1, keywords: [], pieces: [] }] };
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("recording choices in a shop", () => {
  beforeEach(() => { rpc.mockClear(); localStorage.clear(); });
  afterEach(() => sessionStorage.clear());

  it("sends nothing before the shopper agrees, after a no, or when the shop doesn't take part", async () => {
    const c = await load(true);
    c.recordChoices(room, [{ event: "chosen", piece: "sofa", product: "p1" }]);
    await c.stopSharing();
    c.recordChoices(room, [{ event: "chosen", piece: "sofa", product: "p1" }]);
    await settle();
    const off = await load(false);
    localStorage.setItem("hm_store_learn:shop-1", "10000000-0000-4000-8000-000000000001");
    off.recordChoices(room, [{ event: "chosen", piece: "sofa", product: "p1" }]);
    await settle();
    expect(rpc).not.toHaveBeenCalled();
  });
  it("after a yes sends the picks already on the walls, in fixed words only", async () => {
    const c = await load(true);
    c.shareChoices(room, [item(1, "Curved sofa", { choice: { name: "Oslo", productId: "p1", cartId: "41" } }), item(2, "Armchair"), item(3, "Upright piano", { action: "Keep", storePick: undefined }),
      item(4, "Rug", { picked: true, choice: { name: "Wool", productId: "p4" } }), item(5, "Floor lamp", { picked: true })]);
    await settle();
    const [fn, sent] = rpc.mock.calls[0] as unknown as [string, { _room: string; _context: unknown; _events: unknown[] }];
    expect(fn).toBe("record_store_choices");
    expect(sent._room).toMatch(/^[0-9a-f-]{36}$/);
    expect(sent._events).toEqual([{ event: "suggested", piece: "sofa", product: "p1" }, { event: "missing", piece: "armchair" }, { event: "chosen", piece: "rug", product: "p4" }]);
    expect(sent._context).toEqual({ room: "living-room", size: "L", styles: ["japandi"] });
    expect(JSON.stringify(sent)).not.toMatch(/monica|oslo|4\.2/i);
  });
  it("taking it back deletes under the code, and keeps the code when that fails", async () => {
    const c = await load(true);
    c.shareChoices(room, []);
    const code = c.answer();
    rpc.mockResolvedValueOnce({ data: 0, error: { message: "offline" } });
    await expect(c.stopSharing()).rejects.toThrow();
    expect(c.answer()).toBe(code);
    await c.stopSharing();
    expect(rpc).toHaveBeenLastCalledWith("forget_store_choices", { _room: code });
    expect(c.answer()).toBe("no");
  });
  it("counts a product in the cart once, and only what the shop took", async () => {
    const c = await load(true);
    const chair = { choice: { name: "Fjord", productId: "p3", cartId: "43" } };
    expect(c.inCart([item(1, "Armchair", chair), item(2, "Armchair", chair), item(3, "Sofa", { choice: { name: "Oslo", productId: "p1", cartId: "41" } })], ["43"])).toEqual([{ event: "cart", piece: "armchair", product: "p3" }]);
  });
  it("the database accepts the same style words, rooms and pieces as the app sends", async () => {
    const c = await load(true);
    const sql = readFileSync("supabase/migrations/20261229190000_store_choices.sql", "utf8");
    const { ROOMS } = await import("@/journey/data");
    const kinds = [...readFileSync("supabase/functions/_shared/storeCatalog.ts", "utf8").matchAll(/^ {2}\["([a-z ]+)", \//gm)].map((m) => m[1]);
    expect(kinds.length).toBeGreaterThan(15);
    for (const w of [...c.STYLE_WORDS, ...ROOMS.map((r) => r.id), ...kinds, "other"]) expect(sql).toContain(`'${w}'`);
  });
});
