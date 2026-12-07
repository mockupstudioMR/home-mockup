import { describe, expect, it } from "vitest";
import { fetchImage, privateHost, publicHttps } from "../../supabase/functions/_shared/safeImage.ts";

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
/** A fake web: url → answer. */
const web = (pages: Record<string, () => Response>) => {
  const asked: string[] = [];
  const f = (async (u: string) => { asked.push(u); const p = pages[u]; return p ? p() : new Response("no", { status: 404 }); }) as unknown as typeof fetch;
  return { f, asked };
};
const image = (type = "image/png", body: Uint8Array = png, length?: number) => () => new Response(body as BodyInit, { status: 200, headers: { "content-type": type, ...(length ? { "content-length": String(length) } : {}) } });
const redirect = (to: string) => () => new Response(null, { status: 302, headers: { location: to } });

describe("product photos fetched on the server, safely", () => {
  it("knows private, loopback, link-local and metadata hosts", () => {
    for (const h of ["localhost", "127.0.0.1", "10.2.3.4", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "[::1]", "fd00::1", "metadata.google.internal", "db.internal", "2130706433", "0x7f000001"]) expect(privateHost(h), h).toBe(true);
    for (const h of ["localhost.", "metadata.google.internal.", "[::a9fe:a9fe]", "[::169.254.169.254]", "[::ffff:a9fe:a9fe]", "[64:ff9b::a9fe:a9fe]", "[2002:a9fe:a9fe::1]", "[fec0::1]", "[ff02::1]", "017700000001"]) expect(privateHost(h), h).toBe(true);
    for (const h of ["shop.example", "8.8.8.8", "cdn.shop.ch", "172.32.0.1", "[2a00:1450:4001:80b::2004]", "[2002:808:808::1]"]) expect(privateHost(h), h).toBe(false);
  });
  it("takes only public https links, without credentials", () => {
    expect(publicHttps("https://shop.example/a.jpg")?.hostname).toBe("shop.example");
    expect(publicHttps("http://shop.example/a.jpg")).toBeNull();
    expect(publicHttps("https://user:pw@shop.example/a.jpg")).toBeNull();
    expect(publicHttps("https://169.254.169.254/latest")).toBeNull();
  });
  it("fetches a JPEG, PNG or WebP photo", async () => {
    const w = web({ "https://shop.example/a.png": image() });
    expect(await fetchImage("https://shop.example/a.png", 1000, w.f)).toEqual({ bytes: png, type: "image/png" });
  });
  it("follows a redirect to another public host, never to a private one", async () => {
    const ok = web({ "https://shop.example/a": redirect("https://cdn.example/a.png"), "https://cdn.example/a.png": image() });
    expect((await fetchImage("https://shop.example/a", 1000, ok.f))?.type).toBe("image/png");
    const bad = web({ "https://shop.example/a": redirect("http://169.254.169.254/latest/meta-data") });
    expect(await fetchImage("https://shop.example/a", 1000, bad.f)).toBeNull();
    expect(bad.asked).toEqual(["https://shop.example/a"]);
  });
  it("refuses SVG and anything not a photo", async () => {
    const w = web({ "https://shop.example/x": image("image/svg+xml"), "https://shop.example/y": image("text/html") });
    expect(await fetchImage("https://shop.example/x", 1000, w.f)).toBeNull();
    expect(await fetchImage("https://shop.example/y", 1000, w.f)).toBeNull();
  });
  it("never reads more than the limit, whatever the answer says its length is", async () => {
    const big = new Uint8Array(5000);
    const w = web({ "https://shop.example/said": image("image/jpeg", big, 5000), "https://shop.example/lied": image("image/jpeg", big) });
    expect(await fetchImage("https://shop.example/said", 1000, w.f)).toBeNull();
    expect(await fetchImage("https://shop.example/lied", 1000, w.f)).toBeNull();
  });
  it("refuses a public name that points at a private address", async () => {
    const g = globalThis as unknown as { Deno?: { resolveDns?: (n: string, t: string) => Promise<string[]> } };
    const before = g.Deno;
    g.Deno = { resolveDns: async (n: string, t: string) => (t === "A" ? (n === "evil.example" ? ["169.254.169.254"] : ["93.184.216.34"]) : []) };
    try {
      const w = web({ "https://evil.example/a.png": image(), "https://shop.example/a.png": image() });
      expect(await fetchImage("https://evil.example/a.png", 1000, w.f)).toBeNull();
      expect(w.asked).toEqual([]);
      expect((await fetchImage("https://shop.example/a.png", 1000, w.f))?.type).toBe("image/png");
    } finally { g.Deno = before; }
  });
  it("when names can't be looked up at all, the host checks alone decide", async () => {
    const g = globalThis as unknown as { Deno?: { resolveDns?: (n: string, t: string) => Promise<string[]> } };
    const before = g.Deno;
    g.Deno = { resolveDns: async () => { throw Object.assign(new Error("Requires net access"), { name: "PermissionDenied" }); } };
    try {
      const w = web({ "https://shop.example/a.png": image() });
      expect((await fetchImage("https://shop.example/a.png", 1000, w.f))?.type).toBe("image/png");
    } finally { g.Deno = before; }
  });
  it("stops after 3 redirects", async () => {
    const w = web({ "https://a.example/0": redirect("https://a.example/1"), "https://a.example/1": redirect("https://a.example/2"), "https://a.example/2": redirect("https://a.example/3"), "https://a.example/3": redirect("https://a.example/4"), "https://a.example/4": image() });
    expect(await fetchImage("https://a.example/0", 1000, w.f)).toBeNull();
  });
});
