/**
 * Each buying-list item's picture (step 6), the first there is of:
 *   1. the real product's photo, when one was picked (or the person's own photo of a piece they keep);
 *   2. the piece as it looks in the person's own design: the thumbnail of the option they chose on its wall's
 *      layered picture (manifest.json, the layer named after the 3D piece's id) — only once that wall is made;
 *   3. the piece library's picture of that kind of piece in its shape (the same pieces the walls are made from), so
 *      an item has a real picture before any wall is made, and items that aren't on a wall (a rug, plants) too;
 *   4. its colour swatch.
 */
import { useEffect, useMemo, useState } from "react";
import type { JourneyState, Wall } from "./state";
import type { BuyRow } from "./buylist";
import { buildModel } from "./showroom3d/model";
import { categoryOf, type Category } from "./showroom3d/library";
import { loadLibrary } from "./library/loadLibrary";
import type { LibAsset } from "./library/pieceLibrary";

type Manifest = { layers?: Record<string, { thumbnails?: string[] }>; hotspots?: Record<string, { thumbnails?: string[] }> };

const cache = new Map<string, Promise<Manifest>>();
function loadManifest(url: string): Promise<Manifest> {
  let p = cache.get(url);
  if (!p) {
    p = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`manifest ${r.status}`);
      return r.json() as Promise<Manifest>;
    });
    p.catch(() => cache.delete(url));
    cache.set(url, p);
  }
  return p;
}

/** A layer's name in the manifest: the piece's id with anything but letters, digits, _ and - made "-" (runner.ts). */
export const layerName = (ref: string) => ref.replace(/[^a-zA-Z0-9_-]/g, "-");

/** Where a row's picture comes from: its wall's picture (or the whole-room one) and the option picked there. */
export function imageSources(s: JourneyState, rows: BuyRow[]): { id: string; manifestUrl: string; layer: string; pick: number }[] {
  const scenes = s.showroom?.scenes ?? {};
  const out: { id: string; manifestUrl: string; layer: string; pick: number }[] = [];
  for (const r of rows) {
    if ((r.image && !r.swatch) || !r.ref) continue;
    const layer = layerName(r.ref);
    const walls = (["A", "B", "C", "D"] as Wall[]).includes(r.wall as Wall) ? [r.wall as Wall, "room" as const] : (["room"] as const);
    for (const w of walls) {
      const sc = scenes[w];
      if (sc?.status !== "ready" || !sc.manifestUrl) continue;
      const pick = s.showroom?.final?.[w]?.picks?.[layer] ?? s.showroom?.picks?.[w]?.[layer] ?? 0;
      out.push({ id: r.id, manifestUrl: sc.manifestUrl, layer, pick });
    }
  }
  return out;
}

/** What kind of piece (and shape) a row is, from the 3D room's piece it stands for or else from its name. */
export function pieceKinds(s: JourneyState, rows: BuyRow[]): Record<string, { category: Category; shape?: string }> {
  let pieces: { id: string; category: Category; shape: string }[] = [];
  try {
    pieces = buildModel(s, s.showroom?.edits ?? {}).pieces;
  } catch {
    /* no room yet: names only */
  }
  const out: Record<string, { category: Category; shape?: string }> = {};
  for (const r of rows) {
    if (r.tab !== "furniture" && !r.ref) continue; // paint, floor, sockets: their swatch is the picture
    const p = r.ref ? pieces.find((x) => x.id === r.ref) : undefined;
    const category = p?.category ?? categoryOf("", r.name);
    if (category === "other" || category === "piano") continue;
    out[r.id] = { category, shape: p?.shape ?? pieces.find((x) => x.category === category)?.shape };
  }
  return out;
}

/** The library's picture of a kind of piece: its shape seen from the front first, then any side, then any shape. */
export function libraryPicture(lib: Map<string, LibAsset>, kind: { category: Category; shape?: string }): string | undefined {
  const all = [...lib.values()].filter((a) => a.key.category === kind.category);
  const pick = (a?: LibAsset) => a?.pieceUrl;
  return (
    pick(lib.get(`${kind.category}:${kind.shape}:0`)) ??
    pick(all.find((a) => a.key.shape === kind.shape)) ??
    pick(all.find((a) => a.key.view === 0)) ??
    pick(all[0])
  );
}

/** A kept piece's own photo (the person's), for rows standing for it. */
const keptPhoto = (s: JourneyState, r: BuyRow) => (r.ref?.startsWith("keep-") ? s.keeping.find((k) => `keep-${k.id}` === r.ref)?.photos[0] : undefined);

/** The rows with their picture filled in where the design has one (loaded in the background). */
export function useItemImages(s: JourneyState, rows: BuyRow[]): BuyRow[] {
  const sources = useMemo(() => imageSources(s, rows), [s, rows]);
  const kinds = useMemo(() => pieceKinds(s, rows), [s, rows]);
  const [found, setFound] = useState<Record<string, string>>({});
  const [fromLib, setFromLib] = useState<Record<string, string>>({});
  useEffect(() => {
    let live = true;
    if (!Object.keys(kinds).length) return;
    loadLibrary().then(
      (lib) => {
        if (!live) return;
        const got: Record<string, string> = {};
        for (const [id, k] of Object.entries(kinds)) {
          const u = libraryPicture(lib, k);
          if (u) got[id] = u;
        }
        setFromLib(got);
      },
      () => undefined, // not signed in, or the library can't be read: walls and swatches only
    );
    return () => {
      live = false;
    };
  }, [kinds]);
  useEffect(() => {
    let live = true;
    void (async () => {
      const got: Record<string, string> = {};
      for (const src of sources) {
        if (got[src.id]) continue; // its own wall first, then the whole-room picture
        try {
          const m = await loadManifest(src.manifestUrl);
          const l = m.layers?.[src.layer] ?? m.hotspots?.[src.layer];
          const th = l?.thumbnails?.[src.pick] ?? l?.thumbnails?.[0];
          if (th) got[src.id] = th;
        } catch {
          /* no picture: the swatch stays */
        }
      }
      if (live) setFound(got);
    })();
    return () => {
      live = false;
    };
  }, [sources]);
  return useMemo(
    () =>
      rows.map((r) => {
        // a palette swatch (the material's sample picture) is only a stand-in: a picture of the piece comes first
        const own = r.swatch ? undefined : r.image;
        const image = own ?? keptPhoto(s, r) ?? found[r.id] ?? fromLib[r.id] ?? r.image;
        return image && image !== r.image ? { ...r, image, swatch: false } : r;
      }),
    [s, rows, found, fromLib],
  );
}
