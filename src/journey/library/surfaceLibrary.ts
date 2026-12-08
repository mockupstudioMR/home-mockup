/**
 * The surface library: the room itself as ready-made, scalable layers, like the furniture pieces (pieceLibrary.ts),
 * so no wall needs an AI-made empty room. Made once in Admin › Piece library › Surfaces (the same flow: a sketch,
 * one AI picture, approve), stored in the same table (`showroom_asset_library`, asset key `surface:<kind>:<style>`)
 * and files (`showroom-scene-assets`, `library/<camera>/surface-<kind>-<style>/`).
 *   - floor and wall finishes are textures: a square, seamless photograph of the material seen straight on, which
 *     covers `tileCm` × `tileCm` of the real surface. The floor is laid through the wall's own 3D camera (its planks
 *     run and shrink with the room), the wall tiled across it at the wall's scale; both take the 3D room's light;
 *   - doors and windows are pieces: the real door or window seen straight on, on a transparent background, scaled
 *     into the door's or window's box of the 3D view like a furniture piece.
 * A kind with no approved style yet falls back to the app's own drawn textures (and the 3D room's door and window).
 */
import { supabase } from "@/lib/looseDb";
import { LIB_CAMERA, signAssets, type LibAsset } from "./pieceLibrary";

export type SurfaceKind = "floor" | "wall" | "door" | "window";
export type SurfaceStyle = { id: string; name: string; note: string; /** Textures: how much real surface one picture covers (cm). */ tileCm?: number };

export const SURFACES: Record<SurfaceKind, SurfaceStyle[]> = {
  floor: [
    { id: "oak-planks", name: "Oak planks", note: "Natural oak, wide planks, matt oiled", tileCm: 150 },
    { id: "light-oak", name: "Light oak planks", note: "Pale whitewashed oak, wide planks", tileCm: 150 },
    { id: "herringbone", name: "Herringbone parquet", note: "Oak herringbone, 7 × 40 cm blocks", tileCm: 120 },
    { id: "walnut-planks", name: "Walnut planks", note: "Dark walnut, narrow planks", tileCm: 150 },
    { id: "stone-tiles", name: "Stone tiles", note: "Warm limestone, 60 × 60 cm tiles", tileCm: 180 },
    { id: "concrete", name: "Polished concrete", note: "Soft grey, subtle cloud", tileCm: 200 },
  ],
  wall: [
    { id: "matt-paint", name: "Smooth matt paint", note: "Plain, even, smooth plaster painted in flat matt white", tileCm: 150 },
    { id: "limewash", name: "Limewash", note: "Soft, cloudy limewash in warm white", tileCm: 200 },
  ],
  door: [
    { id: "panel", name: "Panel door", note: "Classic two-panel door with frame and a round knob" },
    { id: "flush", name: "Flush door", note: "Plain flat modern door with a slim handle" },
    { id: "glazed", name: "Glazed door", note: "Door with a large glass panel" },
  ],
  window: [
    { id: "casement", name: "Casement window", note: "Two-casement window, slim frames, a sill, daylight and a soft garden view" },
    { id: "single", name: "Single pane window", note: "One large pane, slim frame, a sill, daylight and a soft garden view" },
  ],
};
export const SURFACE_KINDS = Object.keys(SURFACES) as SurfaceKind[];
export const isTexture = (k: SurfaceKind) => k === "floor" || k === "wall";

export const surfaceKey = (kind: SurfaceKind, style: string) => `surface:${kind}:${style}`;
export function parseSurfaceKey(key: string): { kind: SurfaceKind; style: string } | null {
  const [p, kind, style] = key.split(":");
  return p === "surface" && kind in SURFACES && style && SURFACES[kind as SurfaceKind].some((s) => s.id === style) ? { kind: kind as SurfaceKind, style } : null;
}

/** One surface asset: its picture, the sketch it was made from, approved or not. */
export type SurfaceAsset = { id?: string; kind: SurfaceKind; style: string; pieceUrl: string; referenceUrl: string; approved: boolean };

type Row = { id?: string; asset_key: string; image_paths: string[]; approved: boolean; camera_key: string };
/** The surfaces in the table (`approvedOnly`: what walls may use), URLs signed. */
export async function loadSurfaces(approvedOnly = true): Promise<SurfaceAsset[]> {
  let q = supabase.from("showroom_asset_library").select("id,asset_key,image_paths,approved,camera_key").eq("camera_key", LIB_CAMERA.key).like("asset_key", "surface:%");
  if (approvedOnly) q = q.eq("approved", true);
  const { data, error } = await q;
  if (error) return [];
  const rows = ((data ?? []) as Row[]).flatMap((r) => { const k = parseSurfaceKey(r.asset_key); return k && (r.image_paths ?? []).length >= 2 ? [{ r, k }] : []; });
  // signAssets works on library assets: borrow its shape for the two URLs
  const signed = await signAssets(supabase as never, rows.map(({ r }) => ({ key: { category: "sofa", shape: r.asset_key, view: 0 }, pieceUrl: r.image_paths[0], referenceUrl: r.image_paths[1], width: 1024, height: 1024, approved: r.approved }) as LibAsset));
  return rows.map(({ r, k }, i) => ({ id: r.id, kind: k.kind, style: k.style, pieceUrl: signed[i].pieceUrl, referenceUrl: signed[i].referenceUrl, approved: r.approved }));
}

/** The style to use for a kind: the wanted one if approved, else the first approved one; null when none is. */
export function pickSurface(all: SurfaceAsset[], kind: SurfaceKind, want?: string): SurfaceAsset | null {
  const ok = all.filter((a) => a.kind === kind && a.approved);
  return ok.find((a) => a.style === want) ?? ok[0] ?? null;
}
