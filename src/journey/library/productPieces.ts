/**
 * Shop products as piece-library pieces: a product picked in step 5 shows on the walls as a layer made exactly like
 * the library's own pieces (stretched to its outline box, its shadow drawn from its outline, Generator PRO's format),
 * only it is the real product in its own colours (never recoloured). Made once per product, library category and
 * side by `make-product-piece` (one billed picture, from the 3D sketch at the room piece's size and the product's
 * photos). A new piece waits for an admin ("product:<id>:<category>:<view>:<their id>", unapproved): until then the wall
 * shows the library's own piece and says the product is being prepared, also to the person who picked it. Approved, it is
 * the shared piece ("product:<id>:<category>:<view>") everyone who picks the product gets at no cost.
 */
import { supabase } from "@/lib/looseDb";
import { invokeAi } from "@/lib/invokeAi";
import type { PieceModel } from "../showroom3d/model";
import { LIB_CAMERA, signAssets, storedUrl, type LibAsset, type LibKey } from "./pieceLibrary";

/** A shop product's piece, ready to place (its URLs signed). */
export type ProductPiece = { productId: string; key: LibKey; pieceUrl: string; referenceUrl: string; name: string };

/** Reasons make-product-piece gives that trying again can't change. */
export const PERMANENT = /withdrew|isn't available|photos couldn't be loaded|no photo/i;

/** Why a piece that is made isn't on the wall yet: an admin hasn't approved it. */
export const WAITING = "being prepared";

export const productKeyOf = (productId: string, k: Pick<LibKey, "category" | "view">) => `product:${productId}:${k.category}:${k.view}`;
/** A product piece's key: shared (approved by an admin), or one person's own (`by`: their id). */
export function parseProductKey(s: string): { productId: string; category: string; view: number; by?: string } | null {
  const m = /^product:([0-9a-f-]{36}):([a-z]+):(0|90|180|270)(?::([0-9a-f-]{36}))?$/i.exec(s);
  return m ? { productId: m[1], category: m[2], view: Number(m[3]), ...(m[4] ? { by: m[4] } : {}) } : null;
}

/** The product picked for each piece of a wall (layout piece id → product), from the wall items' alternatives. */
export function pickedProducts(items: { id: string; alts: { name: string; productId?: string }[] }[]): Map<string, { productId: string; name: string }> {
  const out = new Map<string, { productId: string; name: string }>();
  for (const it of items) {
    const a = it.alts.find((x) => x.productId && /^[0-9a-f-]{36}$/i.test(x.productId));
    if (a?.productId) out.set(it.id, { productId: a.productId, name: a.name });
  }
  return out;
}

/** The product pieces made already for these keys (approved rows only), by product key, URLs signed. */
export async function loadProductPieces(keys: string[]): Promise<Map<string, { pieceUrl: string; referenceUrl: string }>> {
  const out = new Map<string, { pieceUrl: string; referenceUrl: string }>();
  if (!keys.length) return out;
  const { data, error } = await supabase.from("showroom_asset_library").select("asset_key, image_paths").eq("camera_key", LIB_CAMERA.key).eq("approved", true).in("asset_key", keys);
  if (error) return out;
  const rows = ((data ?? []) as { asset_key: string; image_paths: string[] }[]).filter((r) => (r.image_paths ?? []).length >= 2);
  // signAssets works on library assets: borrow its shape for the two URLs
  const signed = await signAssets(supabase as never, rows.map((r) => ({ key: { category: "sofa", shape: r.asset_key, view: 0 }, pieceUrl: r.image_paths[0], referenceUrl: r.image_paths[1], width: 1024, height: 1024, approved: true }) as LibAsset));
  signed.forEach((a, i) => out.set(rows[i].asset_key, { pieceUrl: a.pieceUrl, referenceUrl: a.referenceUrl }));
  return out;
}

/**
 * Makes the piece of a product for a piece of the room (one billed picture; the function returns a piece made
 * already without making it again). The sketch is the room's own piece at the library's camera, at its size (the
 * product's real size when its page gave one: the 3D room took it). Throws with the function's own reason.
 */
export async function makeProductPiece(productId: string, k: LibKey, p: Pick<PieceModel, "w" | "d" | "h">): Promise<{ pieceUrl: string; referenceUrl: string; /** Approved by an admin: only then may a wall show it. */ shared: boolean }> {
  type Answer = { asset?: { pieceUrl: string; referenceUrl: string; shared?: boolean }; needsSketch?: boolean; error?: string };
  const call = (reference?: string) => invokeAi<Answer>("make-product-piece", { body: { productId, category: k.category, view: k.view, ...(reference ? { reference } : {}) }, timeoutMs: 150_000 });
  // first without the sketch: a piece made already (shared, or this person's own) comes back at no cost
  let { data, error } = await call();
  if (!error && data?.needsSketch) {
    const { renderReference } = await import("./reference");
    const { image } = await renderReference(k, 1024, { w: p.w, d: p.d, h: p.h });
    ({ data, error } = await call(image));
  }
  if (error || !data?.asset) throw error ?? new Error(data?.error ?? "The shop piece couldn't be made.");
  const [signed] = await signAssets(supabase as never, [{ key: k, pieceUrl: storedUrl(data.asset.pieceUrl), referenceUrl: storedUrl(data.asset.referenceUrl), width: 1024, height: 1024, approved: true }]);
  return { pieceUrl: signed.pieceUrl, referenceUrl: signed.referenceUrl, shared: data.asset.shared === true };
}

/**
 * The pieces of the products picked on a wall, made where missing, one at a time (each new one is a billed picture,
 * never retried by itself). A product whose piece can't be made, or waits for an admin's approval (WAITING), is left to
 * the library (`failed`, with the reason): only approved pieces are ever drawn on a wall.
 */
export async function productPiecesFor(
  picked: Map<string, { productId: string; name: string }>,
  keyOf: (pieceId: string) => LibKey | null,
  pieceOf: (pieceId: string) => Pick<PieceModel, "w" | "d" | "h"> | undefined,
  onMake?: (name: string) => void,
): Promise<{ pieces: Map<string, ProductPiece>; failed: { name: string; reason: string; permanent?: boolean }[] }> {
  const want = [...picked.entries()].map(([id, pr]) => ({ id, pr, k: keyOf(id) })).filter((x): x is { id: string; pr: { productId: string; name: string }; k: LibKey } => !!x.k);
  const have = await loadProductPieces(want.map((x) => productKeyOf(x.pr.productId, x.k)));
  const pieces = new Map<string, ProductPiece>(), failed: { name: string; reason: string; permanent?: boolean }[] = [];
  let stop = "";
  for (const { id, pr, k } of want) {
    const key = productKeyOf(pr.productId, k);
    let got = have.get(key);
    if (!got && !stop) {
      const p = pieceOf(id);
      try {
        onMake?.(pr.name);
        if (!p) throw new Error("its piece isn't in the room");
        const made = await makeProductPiece(pr.productId, k, p);
        if (!made.shared) { failed.push({ name: pr.name, reason: WAITING }); continue; }
        got = { pieceUrl: made.pieceUrl, referenceUrl: made.referenceUrl };
      } catch (e) {
        const reason = (e as Error).message || "it couldn't be made";
        // what trying again can't change: withdrawn by an admin, the product gone, no photo to make it from
        failed.push({ name: pr.name, reason, ...(PERMANENT.test(reason) ? { permanent: true } : {}) });
        // the next ones would fail the same way: out of credit, the daily limit, not deployed, a missing key
        if (/credit|limit|isn't deployed|not set up|_API_KEY|sign in/i.test(reason)) stop = reason;
        continue;
      }
    } else if (!got) {
      failed.push({ name: pr.name, reason: stop });
      continue;
    }
    pieces.set(id, { productId: pr.productId, key: k, name: pr.name, ...got });
  }
  return { pieces, failed };
}
