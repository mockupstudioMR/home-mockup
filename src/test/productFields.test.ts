import { describe, expect, it } from "vitest";
import { firstJson, imageLinks, metadataOf, pageImages, productFacts, sizeOf } from "../../supabase/functions/_shared/productFields";

describe("scraped product facts (what the walls need to show a product)", () => {
  it("keeps a believable size in cm, drops what can't be furniture", () => {
    expect(sizeOf({ w: 220, d: 95, h: 82 })).toEqual({ w: 220, d: 95, h: 82 });
    expect(sizeOf({ width: "220,5", depth: "95 cm", height: null })).toEqual({ w: 220.5, d: 95, h: null });
    expect(sizeOf({ w: 2.2, d: 0.95, h: 0.8 })).toBeNull(); // metres, not converted: not trusted
    expect(sizeOf({ w: 2200, d: 950, h: 800 })).toBeNull(); // millimetres
    expect(sizeOf({ w: 200, d: 140, h: 1 })).toEqual({ w: 200, d: 140, h: 1 }); // a rug's pile
    expect(sizeOf(null)).toBeNull();
  });
  it("keeps up to 4 real product photos, no logos, icons, SVGs or duplicates", () => {
    const links = imageLinks(["https://s.ex/a.jpg", "https://s.ex/logo.png", "http://s.ex/b.jpg", "//s.ex/c.webp", "https://s.ex/a.jpg", "https://s.ex/x.svg", "https://s.ex/d.jpg", "https://s.ex/e.jpg"]);
    expect(links).toEqual(["https://s.ex/a.jpg", "https://s.ex/c.webp", "https://s.ex/d.jpg", "https://s.ex/e.jpg"]);
  });
  it("turns an extracted product into checked facts, the old single image_url included", () => {
    const f = productFacts({ kind: " 3-Seat Sofa ", size_cm: { w: 220, d: 95, h: 82 }, materials: ["Linen", "", "oak", 3], colour: { name: "Sage", hex: "#9baa8f" }, image_url: "https://s.ex/main.jpg", image_urls: ["https://s.ex/side.jpg"], currency: "chf" });
    expect(f).toEqual({ kind: "3-seat sofa", size_cm: { w: 220, d: 95, h: 82 }, materials: ["linen", "oak"], colour: { name: "Sage", hex: "#9BAA8F" }, image_urls: ["https://s.ex/side.jpg", "https://s.ex/main.jpg"], currency: "CHF" });
    expect(productFacts({ colour: { hex: "green" } }).colour).toBeNull();
  });
  it("merges the facts over the row's metadata", () => {
    const m = metadataOf(productFacts({ kind: "desk" }), { note: "kept" }, "link");
    expect(m).toMatchObject({ note: "kept", kind: "desk", source: "link", size_cm: null });
    // a reading that missed a fact keeps the one found before
    const again = metadataOf(productFacts({ kind: "desk" }), { size_cm: { w: 120, d: 60, h: 75 }, materials: ["oak"] });
    expect(again).toMatchObject({ size_cm: { w: 120, d: 60, h: 75 }, materials: ["oak"] });
  });
  it("reads the JSON out of a model's answer, braces inside strings included", () => {
    expect(firstJson('Here: ```json\n{"name":"A {curly} sofa","n":{"a":1}}\n``` done')).toEqual({ name: "A {curly} sofa", n: { a: 1 } });
    expect(firstJson("no json")).toBeNull();
  });
  it("finds a page's images: og:image first, then the markdown's", () => {
    expect(pageImages("x ![a](https://s.ex/1.jpg) ![b](https://s.ex/icon.png) ![c](https://s.ex/2.jpg \"t\")", { ogImage: "https://s.ex/og.jpg" })).toEqual(["https://s.ex/og.jpg", "https://s.ex/1.jpg", "https://s.ex/2.jpg"]);
  });
});
