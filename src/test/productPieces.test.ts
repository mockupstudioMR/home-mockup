import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LibKey } from "@/journey/library/pieceLibrary";

// the library table and the make-product-piece function, faked
const rows: { asset_key: string; image_paths: string[] }[] = [];
const invokeAi = vi.fn();
vi.mock("@/lib/looseDb", () => ({
  supabase: {
    from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ in: (_c: string, keys: string[]) => Promise.resolve({ data: rows.filter((r) => keys.includes(r.asset_key)), error: null }) }) }) }) }),
    storage: { from: () => ({ createSignedUrls: (paths: string[]) => Promise.resolve({ data: paths.map((p) => ({ path: p, signedUrl: `signed:${p}` })) }) }) },
  },
}));
vi.mock("@/lib/invokeAi", () => ({ invokeAi: (...a: unknown[]) => invokeAi(...a) }));
vi.mock("@/journey/library/reference", () => ({ renderReference: vi.fn(async () => ({ image: "data:image/png;base64,AAAA", box: { x0: 0, y0: 0, x1: 1, y1: 1 } })) }));

const { libraryChoices } = await import("@/journey/library/choose");
const { WAITING, parseProductKey, pickedProducts, productKeyOf, productPiecesFor } = await import("@/journey/library/productPieces");
const { keyOf } = await import("@/journey/library/pieceLibrary");

const P1 = "11111111-1111-1111-1111-111111111111", P2 = "22222222-2222-2222-2222-222222222222";
const sofaKey: LibKey = { category: "sofa", shape: "curved", view: 0 };
const lampKey: LibKey = { category: "lamp", shape: "arc", view: 0 };
const pub = (path: string) => `https://x.supabase.co/storage/v1/object/public/showroom-scene-assets/${path}`;

describe("product piece keys", () => {
  it("one per product, library category and side", () => {
    expect(productKeyOf(P1, sofaKey)).toBe(`product:${P1}:sofa:0`);
    expect(parseProductKey(`product:${P1}:dchair:270`)).toEqual({ productId: P1, category: "dchair", view: 270 });
    expect(parseProductKey(`product:${P1}:sofa:90:${P2}`)).toEqual({ productId: P1, category: "sofa", view: 90, by: P2 });
    expect(parseProductKey("sofa:curved:0")).toBeNull();
    expect(parseProductKey(`failed:${P1}`)).toBeNull();
  });
  it("finds the product picked for each piece among its options", () => {
    const m = pickedProducts([
      { id: "lay-0", alts: [{ name: "Velluto", productId: P1 }, { name: "AI one" }] },
      { id: "lay-1", alts: [{ name: "Pasted link", productId: "not-a-uuid" }] },
      { id: "lay-2", alts: [] },
    ]);
    expect([...m.entries()]).toEqual([["lay-0", { productId: P1, name: "Velluto" }]]);
  });
});

describe("making the pieces of a wall's picked products", () => {
  beforeEach(() => { rows.length = 0; invokeAi.mockReset(); });
  const keyFor = (id: string) => (id === "lay-0" ? sofaKey : id === "lay-1" ? lampKey : null);
  const size = () => ({ w: 2.2, d: 0.95, h: 0.8 });

  it("uses a piece made already, without a new (billed) picture", async () => {
    rows.push({ asset_key: `product:${P1}:sofa:0`, image_paths: [pub("a/piece.png"), pub("a/sketch.png")] });
    const r = await productPiecesFor(new Map([["lay-0", { productId: P1, name: "Velluto" }]]), keyFor, size);
    expect(invokeAi).not.toHaveBeenCalled();
    expect(r.pieces.get("lay-0")).toMatchObject({ productId: P1, key: sofaKey, name: "Velluto", pieceUrl: "signed:a/piece.png" });
    expect(r.failed).toEqual([]);
  });
  it("asks first without a sketch (a piece made already costs nothing), draws the sketch only when asked to", async () => {
    invokeAi.mockResolvedValueOnce({ data: { asset: { pieceUrl: pub("own/piece.png"), referenceUrl: pub("own/sketch.png"), shared: true } }, error: null });
    const r = await productPiecesFor(new Map([["lay-0", { productId: P1, name: "Velluto" }]]), keyFor, size);
    expect(invokeAi).toHaveBeenCalledTimes(1);
    expect(invokeAi.mock.calls[0][1].body).toEqual({ productId: P1, category: "sofa", view: 0 });
    expect(r.pieces.get("lay-0")?.pieceUrl).toBe("signed:own/piece.png");
  });
  it("never puts a piece on the wall before an admin approved it, not even for the person who picked it", async () => {
    invokeAi.mockResolvedValueOnce({ data: { asset: { pieceUrl: pub("own/piece.png"), referenceUrl: pub("own/sketch.png"), shared: false }, made: true }, error: null });
    const r = await productPiecesFor(new Map([["lay-0", { productId: P1, name: "Velluto" }]]), keyFor, size);
    expect(r.pieces.size).toBe(0);
    // not permanent: once approved, making the wall again shows it
    expect(r.failed).toEqual([{ name: "Velluto", reason: WAITING }]);
  });
  it("makes a missing one from the 3D sketch at the piece's size, and stops after an answer that would repeat", async () => {
    invokeAi.mockResolvedValueOnce({ data: { needsSketch: true }, error: null });
    invokeAi.mockResolvedValueOnce({ data: { asset: { pieceUrl: pub("b/piece.png"), referenceUrl: pub("b/sketch.png"), shared: true } }, error: null });
    invokeAi.mockResolvedValueOnce({ data: { needsSketch: true }, error: null });
    invokeAi.mockResolvedValueOnce({ data: null, error: new Error("The AI account is out of credits.") });
    const picked = new Map([["lay-0", { productId: P1, name: "Velluto" }], ["lay-1", { productId: P2, name: "Arco lamp" }], ["lay-2", { productId: P2, name: "Not on this wall" }]]);
    const made: string[] = [];
    const r = await productPiecesFor(picked, keyFor, size, (n) => made.push(n));
    expect(invokeAi).toHaveBeenCalledTimes(4);
    expect(invokeAi.mock.calls.map((c) => c[0])).toEqual(["make-product-piece", "make-product-piece", "make-product-piece", "make-product-piece"]);
    expect(invokeAi.mock.calls[1][1].body).toMatchObject({ productId: P1, category: "sofa", view: 0, reference: "data:image/png;base64,AAAA" });
    expect(made).toEqual(["Velluto", "Arco lamp"]);
    expect(r.pieces.get("lay-0")?.pieceUrl).toBe("signed:b/piece.png");
    expect(r.failed).toEqual([{ name: "Arco lamp", reason: "The AI account is out of credits." }]);
  });
});

describe("a product whose piece can never be made", () => {
  beforeEach(() => { rows.length = 0; invokeAi.mockReset(); });
  it("is marked permanent (withdrawn, gone, no photo), so its wall isn't offered to be made again for it", async () => {
    invokeAi.mockResolvedValueOnce({ data: null, error: new Error("An admin withdrew this product's wall piece.") });
    invokeAi.mockResolvedValueOnce({ data: null, error: new Error("The image service answered 502.") });
    const r = await productPiecesFor(new Map([["lay-0", { productId: P1, name: "Velluto" }], ["lay-1", { productId: P2, name: "Arco" }]]), (id) => (id === "lay-0" ? sofaKey : lampKey), () => ({ w: 1, d: 1, h: 1 }));
    expect(r.failed).toEqual([{ name: "Velluto", reason: "An admin withdrew this product's wall piece.", permanent: true }, { name: "Arco", reason: "The image service answered 502." }]);
  });
});

describe("a picked product on a wall made from the piece library", () => {
  const asset = (k: LibKey) => ({ key: k, pieceUrl: `p/${keyOf(k)}`, referenceUrl: `r/${keyOf(k)}`, width: 1024, height: 1024, approved: true });
  const lib = new Map([asset(sofaKey), asset({ category: "sofa", shape: "straight", view: 0 }), asset({ category: "sofa", shape: "corner", view: 0 })].map((a) => [keyOf(a.key), a]));
  const piece = (id: string, category: string, shape: string) => ({ id, category, shape, rot: 0, color: "#9BAA8F" });
  const model = { pieces: [piece("s", "sofa", "curved"), piece("b", "bed", "panel")], extras: [], palette: [{ name: "Sage", hex: "#9BAA8F" }, { name: "Oak", hex: "#A07850" }, { name: "Linen", hex: "#E9E2D6" }] } as never;
  const items = () => ["s", "b"].map((id) => ({ id, title: id.toUpperCase(), group: "furniture", current: id, mainName: id, alts: [] }));
  const velluto = { productId: P1, key: sofaKey, name: "Velluto sofa", pieceUrl: "signed:v", referenceUrl: "signed:r" };
  const bed = { productId: P2, key: { category: "bed", shape: "panel", view: 0 } as LibKey, name: "Oslo bed", pieceUrl: "signed:o", referenceUrl: "signed:or" };

  it("comes first, in its own colours, followed by the library's style, one other style and one other colour", () => {
    const its = items();
    const { choice } = libraryChoices(its as never, model, "A", lib, new Map([["s", velluto]]));
    expect(choice.get("s")!.map((o) => (o.product ? o.product.name : `${o.key.shape} ${o.colour}`))).toEqual(["Velluto sofa", "curved #9BAA8F", "straight #9BAA8F", "curved #A07850"]);
    const s = its.find((i) => i.id === "s")!;
    expect(s.mainName).toBe("Velluto sofa");
    expect(s.alts.map((a) => (a as { target: string }).target)).toEqual(["library sofa:curved:0", "library sofa:straight:0", "library sofa:curved:0"]);
  });
  it("shows even where the library has no piece of its kind yet (a bed), alone", () => {
    const its = items();
    const { choice, leftOut } = libraryChoices(its as never, model, "A", lib, new Map([["b", bed]]));
    expect(choice.get("b")!.map((o) => o.product?.name)).toEqual(["Oslo bed"]);
    expect(leftOut).toEqual([]);
  });
  it("without picks nothing changes", () => {
    const { choice, leftOut } = libraryChoices(items() as never, model, "A", lib);
    expect(choice.get("s")!.length).toBe(5);
    expect(leftOut).toEqual(["B"]);
  });
});
