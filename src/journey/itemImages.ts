/**
 * Each buying-list item's picture (step 6): the real product's photo when one was picked, else the piece as it
 * looks in the person's own design — the thumbnail of the option they chose on its wall's layered picture
 * (manifest.json, the layer named after the 3D piece's id).
 */
import { useEffect, useMemo, useState } from "react";
import type { JourneyState, Wall } from "./state";
import type { BuyRow } from "./buylist";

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
    if (r.image || !r.ref) continue;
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

/** The rows with their picture filled in where the design has one (loaded in the background). */
export function useItemImages(s: JourneyState, rows: BuyRow[]): BuyRow[] {
  const sources = useMemo(() => imageSources(s, rows), [s, rows]);
  const [found, setFound] = useState<Record<string, string>>({});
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
  return useMemo(() => rows.map((r) => (r.image || !found[r.id] ? r : { ...r, image: found[r.id] })), [rows, found]);
}
