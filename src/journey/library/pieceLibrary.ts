/**
 * The piece library: ready-made layers, made once, only recoloured and sized per person.
 *
 * Every wall is seen by one fixed camera (LIB_CAMERA): orthographic, looking down LIB_CAMERA.pitchDeg. Through an
 * orthographic camera a piece looks the same wherever it stands, so a piece made once at that angle fits any wall:
 * only its size (from the room's measurements) and its place change. A library piece is one furniture type in one
 * style (`LIBRARY` in showroom3d/library.ts) seen from one side (`view`: 0 = its front faces the camera, 90/270 its
 * side, 180 its back), photographed in neutral light grey on a transparent background (the AI turns a render of the
 * 3D piece into a real one, once; an admin approves it). Its shadow is drawn from its own outline (compose.ts).
 *
 * Stored in `showroom_asset_library` (approved rows only are read by everyone), files in the private (signed-in read)
 * `showroom-scene-assets` bucket under `library/<camera>/<key>/`.
 */
import type { Category } from "../showroom3d/library";
import { LIBRARY } from "../showroom3d/library";
import type { PieceModel, ShowroomModel } from "../showroom3d/model";
import type { Wall } from "../state";

export const LIB_CAMERA = { key: "ortho-p20", pitchDeg: 20, floorM: 2.4 } as const;
/**
 * The light a library piece is photographed in, as make-library-piece asks for it ("soft even daylight from the upper
 * left"): its direction in the library camera's space (x right, y up, z towards the camera), unit length.
 */
export const LIB_LIGHT: readonly [number, number, number] = (() => { const v = [-0.45, 0.6, 0.66], n = Math.hypot(...v); return [v[0] / n, v[1] / n, v[2] / n] as const; })();
export const LIB_BUCKET = "showroom-scene-assets";
export type View = 0 | 90 | 180 | 270;
export type LibKey = { category: Category; shape: string; view: View };
export const keyOf = (k: LibKey) => `${k.category}:${k.shape}:${k.view}`;
export function parseKey(s: string): LibKey | null {
  const [category, shape, view] = s.split(":");
  const v = Number(view);
  if (!category || !shape || ![0, 90, 180, 270].includes(v) || !(category in LIBRARY)) return null;
  return { category: category as Category, shape, view: v as View };
}

/** The furniture types the library covers (pieces that stand or lie in the room). */
export const LIB_CATEGORIES: Category[] = ["sofa", "chair", "table", "side", "shelf", "console", "bed", "dining", "dchair", "desk", "media", "wardrobe", "bench", "lamp", "plant", "rug"];

/** A layout word for each type, so the 3D room builds that type (categoryOf), with a typical size (% of a 6 × 6 m room). */
export const SAMPLE: Record<string, { kind: string; w: number; h: number }> = {
  sofa: { kind: "sofa", w: 37, h: 16 }, chair: { kind: "armchair", w: 14, h: 14 }, table: { kind: "coffee table", w: 20, h: 10 },
  side: { kind: "side table", w: 8, h: 8 }, shelf: { kind: "bookcase", w: 15, h: 6 }, console: { kind: "sideboard", w: 30, h: 8 },
  bed: { kind: "bed", w: 30, h: 35 }, dining: { kind: "dining table", w: 30, h: 15 }, dchair: { kind: "dining chair", w: 8, h: 8 },
  desk: { kind: "desk", w: 22, h: 10 }, media: { kind: "tv unit", w: 30, h: 7 }, wardrobe: { kind: "wardrobe", w: 30, h: 10 },
  bench: { kind: "bench", w: 22, h: 7 }, lamp: { kind: "floor lamp", w: 7, h: 7 }, plant: { kind: "plant", w: 9, h: 9 }, rug: { kind: "rug", w: 45, h: 30 },
};

/** Which way a piece faces in a wall's picture: its rotation against the rotation that faces that wall's camera. */
const FACING: Record<Wall, number> = { A: 0, B: -Math.PI / 2, C: Math.PI, D: Math.PI / 2 };
/**
 * The piece turned to exactly `view` on `wall` (0 front, 90 / 270 a side, 180 its back), by the smallest turn from
 * where it stands: the same piece, never at an angle between two of the library's views.
 */
export function rotForView(rot: number, wall: Wall, view: View): number {
  const target = FACING[wall] + (view * Math.PI) / 180;
  const d = Math.atan2(Math.sin(target - rot), Math.cos(target - rot));
  return Math.abs(d) < 1e-9 ? rot : rot + d;
}
export function viewOf(p: Pick<PieceModel, "rot">, wall: Wall): View {
  const t = Math.round(((p.rot - FACING[wall]) * 180) / Math.PI / 90) * 90;
  return ((((t % 360) + 360) % 360) as View);
}
/** The library piece for a piece on a wall (a flat rug, or a round piece, looks the same from every side). */
export function keyFor(p: Pick<PieceModel, "category" | "shape" | "rot">, wall: Wall): LibKey {
  const same = p.category === "rug" || p.category === "plant" || p.category === "lamp";
  return { category: p.category, shape: p.shape, view: same ? 0 : viewOf(p, wall) };
}

/** One library piece, as read from its row. */
export type LibAsset = {
  id?: string;
  key: LibKey;
  /** The piece itself, photographed, on a transparent background. */
  pieceUrl: string;
  /** The 3D render it was made from (the same crop). */
  referenceUrl: string;
  width: number; height: number;
  approved: boolean;
};
type Row = { id?: string; category: string; room_type: string; camera_key: string; asset_key: string; width: number; height: number; image_paths: string[]; shadow_path: string | null; style_tags: string[]; license_scope: string; approved: boolean };
const ROW_CATEGORY = (c: Category) => (c === "lamp" ? "lighting" : c === "plant" ? "decor" : c === "rug" ? "floor" : "furniture");
export function toRow(a: LibAsset): Row {
  return {
    ...(a.id ? { id: a.id } : {}), category: ROW_CATEGORY(a.key.category), room_type: "any", camera_key: LIB_CAMERA.key, asset_key: keyOf(a.key),
    width: a.width, height: a.height, image_paths: [a.pieceUrl, a.referenceUrl], shadow_path: null, style_tags: [a.key.category, a.key.shape], license_scope: "commercial", approved: a.approved,
  };
}
export function fromRow(r: Row): LibAsset | null {
  const key = parseKey(r.asset_key);
  if (!key || r.camera_key !== LIB_CAMERA.key || (r.image_paths ?? []).length < 2) return null;
  return { id: r.id, key, pieceUrl: r.image_paths[0], referenceUrl: r.image_paths[1], width: r.width, height: r.height, approved: r.approved };
}

/**
 * Which library pictures a wall is made from: a fingerprint of the approved picture (its stored address: a remake in
 * Admin › Piece library saves it under a new name) for every key the wall's pieces need, or none yet. Stored with the
 * wall when it is made; a different fingerprint later means a piece was remade, approved or unapproved since, so the
 * wall shows as outdated (it is not remade by itself: the person asks).
 */
export function libraryStamp(m: ShowroomModel, wall: Wall, seen: (p: PieceModel) => boolean, lib: Map<string, LibAsset>): string {
  const keys = [...new Set([...keysForWall(m, wall, seen).values()].map(keyOf))].sort();
  const raw = keys.map((k) => { const a = lib.get(k); return `${k}=${a ? storedUrl(a.pieceUrl) : "-"}`; }).join("|");
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) h = Math.imul(h ^ raw.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

/** What a wall needs from the library: one key per piece seen on it. */
export function keysForWall(m: ShowroomModel, wall: Wall, seen: (p: PieceModel) => boolean): Map<string, LibKey> {
  const out = new Map<string, LibKey>();
  for (const p of m.pieces) if (seen(p) && LIB_CATEGORIES.includes(p.category)) out.set(p.id, keyFor(p, wall));
  return out;
}

/**
 * The bucket is private (signed-in people only), so stored public-style URLs are swapped for short-lived signed
 * ones before pictures are shown or read; `storedUrl` turns a signed one back into the stored form before saving.
 */
const PUBLIC_MARK = `/object/public/${LIB_BUCKET}/`, SIGN_MARK = `/object/sign/${LIB_BUCKET}/`;
export const pathOf = (url: string) => (url.includes(PUBLIC_MARK) ? decodeURIComponent(url.split(PUBLIC_MARK)[1].split("?")[0]) : null);
export const storedUrl = (url: string) => (url.includes(SIGN_MARK) ? url.split("?")[0].replace(SIGN_MARK, PUBLIC_MARK) : url);
type Signer = { storage: { from(b: string): { createSignedUrls(p: string[], s: number): Promise<{ data: { path: string | null; signedUrl: string }[] | null }> } } };
export async function signAssets(db: Signer, assets: LibAsset[]): Promise<LibAsset[]> {
  const paths = [...new Set(assets.flatMap((a) => [pathOf(a.pieceUrl), pathOf(a.referenceUrl)]).filter((p): p is string => !!p))];
  if (!paths.length) return assets;
  const { data } = await db.storage.from(LIB_BUCKET).createSignedUrls(paths, 6 * 3600);
  const signed = new Map((data ?? []).filter((d) => d.path && d.signedUrl).map((d) => [d.path as string, d.signedUrl]));
  const sign = (u: string) => { const p = pathOf(u); return (p && signed.get(p)) || u; };
  return assets.map((a) => ({ ...a, pieceUrl: sign(a.pieceUrl), referenceUrl: sign(a.referenceUrl) }));
}
