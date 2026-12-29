/**
 * Fetching a product photo from a link someone else wrote (a shop page, the AI's reading of it, a pasted link) on
 * the server, safely: https only, never a private, loopback, link-local or cloud-metadata address (each redirect is
 * checked again, at most 3), only JPEG, PNG or WebP (never SVG, which can carry script), and never more than
 * `maxBytes` read (the body is streamed and cut off). Returns null for anything else.
 * Plain TS + fetch, no Deno APIs: used by the edge functions and by the app's tests.
 */
import { fetchWithTimeout } from "./http.ts";

export const IMAGE_TYPES = /^image\/(jpeg|png|webp)$/;
const MAX_BYTES = 8_000_000;

/** A host that must never be fetched from the server: names and IP literals of private networks. */
export function privateHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (!h || h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal") || h === "metadata" || h === "metadata.google.internal") return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (v4) return privateV4([1, 2, 3, 4].map((i) => Number(v4[i])));
  if (h.includes(":")) return privateV6(h);
  // decimal / hex / octal IP forms ("2130706433", "0x7f000001", "017700000001") are not hostnames
  return /^(0x[0-9a-f]+|\d+)$/.test(h) || /^[\d.x]+$/.test(h);
}
function privateV4([a, b]: number[]): boolean {
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
}
/** An IPv6 address: loopback, unspecified, unique-local, link- or site-local, multicast, or an IPv4 inside it
 *  (mapped ::ffff:, compatible ::a.b.c.d / ::x:y, NAT64 64:ff9b::, 6to4 2002::) judged by that IPv4. */
function privateV6(h: string): boolean {
  if (h === "::" || h === "::1") return true;
  if (/^(fc|fd|fe[89ab]|fe[c-f]|ff)/.test(h)) return true;
  const dotted = /(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (dotted) return true; // any IPv4 written inside an IPv6 address: never a shop's image server
  const groups = expandV6(h);
  if (!groups) return true;
  const v4of = (hi: number, lo: number) => [hi >> 8, hi & 255, lo >> 8, lo & 255];
  if (groups.slice(0, 5).every((g) => g === 0) && (groups[5] === 0 || groups[5] === 0xffff)) return privateV4(v4of(groups[6], groups[7]));
  if (groups[0] === 0x64 && groups[1] === 0xff9b) return privateV4(v4of(groups[6], groups[7]));
  if (groups[0] === 0x2002) return privateV4(v4of(groups[1], groups[2]));
  return false;
}
function expandV6(h: string): number[] | null {
  const [head, tail] = h.split("::");
  if (h.split("::").length > 2) return null;
  const parse = (x: string) => (x ? x.split(":").map((g) => parseInt(g, 16)) : []);
  const a = parse(head), b = tail !== undefined ? parse(tail) : [];
  const groups = tail !== undefined ? [...a, ...Array(8 - a.length - b.length).fill(0), ...b] : a;
  return groups.length === 8 && groups.every((g) => Number.isInteger(g) && g >= 0 && g <= 0xffff) ? groups : null;
}

/** Whether a public-looking name resolves only to public addresses (checked when the runtime can resolve names). */
async function resolvesPublic(host: string): Promise<boolean> {
  const dns = (globalThis as unknown as { Deno?: { resolveDns?: (n: string, t: "A" | "AAAA") => Promise<string[]> } }).Deno?.resolveDns;
  if (!dns || /^[\d.]+$/.test(host) || host.includes(":")) return true;
  const name = host.replace(/\.+$/, "");
  let unable = 0;
  const found = (await Promise.all((["A", "AAAA"] as const).map((t) => dns(name, t).catch((e: unknown) => {
    // "no such name / no such record" is an answer; anything else (lookups not allowed here) is not
    if (!/NotFound|no data|NXDOMAIN|not found/i.test(`${(e as Error)?.name} ${(e as Error)?.message}`)) unable++;
    return [] as string[];
  })))).flat();
  if (!found.length) return unable === 2; // can't look names up in this runtime: the host checks above stand
  return found.every((ip) => !privateHost(ip));
}

/** An https URL on a public host, or null. */
export function publicHttps(raw: string): URL | null {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && !u.username && !u.password && !privateHost(u.hostname) ? u : null;
  } catch {
    return null;
  }
}

/** The photo's bytes and type, or null (not public https, not JPEG/PNG/WebP, too big, or not reachable). */
export async function fetchImage(url: string, maxBytes = MAX_BYTES, fetcher: typeof fetch = fetchWithTimeout as typeof fetch): Promise<{ bytes: Uint8Array; type: string } | null> {
  let at = publicHttps(url);
  try {
    for (let hop = 0; at && hop <= 3; hop++) {
      // the name must not lead to a private address either (a public name can point anywhere)
      if (!(await resolvesPublic(at.hostname))) return null;
      const r = await fetcher(at.href, { redirect: "manual", headers: { "User-Agent": "Mozilla/5.0", Accept: "image/jpeg,image/png,image/webp" } });
      if (r.status >= 300 && r.status < 400) {
        const next = r.headers.get("location");
        await r.body?.cancel().catch(() => undefined);
        at = next ? publicHttps(new URL(next, at).href) : null;
        continue;
      }
      const type = (r.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
      if (!r.ok || !IMAGE_TYPES.test(type) || Number(r.headers.get("content-length") ?? 0) > maxBytes || !r.body) { await r.body?.cancel().catch(() => undefined); return null; }
      const reader = r.body.getReader(), chunks: Uint8Array[] = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > maxBytes) { await reader.cancel().catch(() => undefined); return null; }
        chunks.push(value);
      }
      const bytes = new Uint8Array(size);
      let o = 0;
      for (const c of chunks) { bytes.set(c, o); o += c.length; }
      return { bytes, type };
    }
  } catch {
    return null;
  }
  return null;
}

/** A public https page or JSON answer as text (a shop's catalogue), with the same address checks as photos. Null when
 *  it isn't reachable, isn't on `host` (redirects may only move between the name with and without "www."), or is too big. */
export async function fetchPublicText(url: string, host: string, maxBytes = 12_000_000, fetcher: typeof fetch = fetchWithTimeout as typeof fetch, headers: Record<string, string> = {}): Promise<string | null> {
  const bare = (h: string) => h.toLowerCase().replace(/^www\./, "");
  let at = publicHttps(url);
  try {
    for (let hop = 0; at && hop <= 3; hop++) {
      if (bare(at.hostname) !== bare(host) || !(await resolvesPublic(at.hostname))) return null;
      const r = await fetcher(at.href, { redirect: "manual", headers: { "User-Agent": "MockUpStudio-StoreSync/1", ...headers } });
      if (r.status >= 300 && r.status < 400) {
        const next = r.headers.get("location");
        await r.body?.cancel().catch(() => undefined);
        at = next ? publicHttps(new URL(next, at).href) : null;
        continue;
      }
      if (!r.ok || !r.body || Number(r.headers.get("content-length") ?? 0) > maxBytes) { await r.body?.cancel().catch(() => undefined); return null; }
      const reader = r.body.getReader(), dec = new TextDecoder();
      let size = 0, out = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return out + dec.decode();
        size += value.length;
        if (size > maxBytes) { await reader.cancel().catch(() => undefined); return null; }
        out += dec.decode(value, { stream: true });
      }
    }
  } catch {
    return null;
  }
  return null;
}

export const extOf = (type: string) => (type.includes("png") ? "png" : type.includes("webp") ? "webp" : "jpg");

/** Bytes as a data URL (for an AI call that takes images inline). */
export function dataUrlOf(bytes: Uint8Array, type: string): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${type};base64,${btoa(bin)}`;
}

type Bucket = { upload(path: string, body: Uint8Array, o: { contentType: string; upsert: boolean }): Promise<{ error: { message: string } | null }>; getPublicUrl(path: string): { data: { publicUrl: string } } };
/**
 * A product photo copied to our `bucket` under `dir` (safely, see fetchImage). A photo that can't be copied keeps its
 * own link if that is public https (the app loads it in the browser); anything else is dropped (null).
 */
export async function rehostImage(bucket: Bucket, dir: string, url: string): Promise<string | null> {
  const img = await fetchImage(url);
  if (img) {
    const path = `${dir}/${crypto.randomUUID()}.${extOf(img.type)}`;
    const { error } = await bucket.upload(path, img.bytes, { contentType: img.type, upsert: false });
    if (!error) return bucket.getPublicUrl(path).data.publicUrl;
  }
  return publicHttps(url) ? url : null;
}
