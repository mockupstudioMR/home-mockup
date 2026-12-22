/**
 * Which library piece every piece of a wall gets (the "library" method in wallScenes/runner.ts). The pictures show
 * only the library's own pieces, resized and recoloured: a piece whose kind has no approved library piece yet, and
 * anything hung on the wall (art, curtains, mirrors, and the painting or shelves offered for a bare wall: not in the
 * library), is left out, never made by the AI.
 *
 * Each piece's options: the library piece of its own style (that side of it, or else its front), then up to two of
 * the library's other styles, then up to two of the moodboard's other colours. A real product picked for the piece
 * in step 5 (`products`: its piece made from the product's photos, see productPieces.ts) comes first, in its own
 * colours, followed by the library's own style and one other style and colour; it shows even where the library has
 * no piece of its kind yet.
 */
import type { WallItem } from "../wallScenes/items";
import type { ShowroomModel } from "../showroom3d/model";
import { LIBRARY } from "../showroom3d/library";
import type { Wall } from "../state";
import { LIB_CATEGORIES, keyFor, keyOf, rotForView, type LibAsset, type LibKey, type View } from "./pieceLibrary";
import { RECOLOURED } from "./compose";
import type { ProductPiece } from "./productPieces";

/**
 * The room as a library wall draws it: every library piece turned to exactly the view its picture shows (front, left
 * side, right side or back), never at an angle between them. The library's pictures are made straight on from those
 * four sides only, so a piece standing at an angle (an armchair turned towards the sofa) had its straight picture
 * stretched and warped onto a turned 3D outline: tilted, skewed pieces with their shadow and the pieces round them
 * cut to the wrong shape. Turned here, the 3D room the wall is made from (outlines, order, shadows, light) has each
 * piece as its picture has it. A side the library hasn't made yet (nor the other side, mirrored) is drawn by the
 * piece's front, so the piece is turned to face front. Rugs keep their place. Pieces already square to the wall are
 * left exactly as they are.
 */
export function strictViews<M extends Pick<ShowroomModel, "pieces">>(m: M, wall: Wall, lib: Map<string, LibAsset>): M {
  const has = (category: string, v: number) => [...lib.values()].some((a) => a.key.category === category && a.key.view === v);
  let changed = false;
  const pieces = m.pieces.map((p) => {
    if (p.category === "rug" || !LIB_CATEGORIES.includes(p.category)) return p;
    const want = keyFor(p, wall);
    const mirror = want.view === 90 ? 270 : want.view === 270 ? 90 : -1;
    const view: View = has(want.category, want.view) || (mirror >= 0 && has(want.category, mirror)) ? want.view : 0;
    const rot = rotForView(p.rot, wall, view);
    if (rot === p.rot) return p;
    changed = true;
    return { ...p, rot };
  });
  return changed ? { ...m, pieces } : m;
}

/** One option for a piece: a library piece in a colour, or a shop product's own piece (never recoloured). */
export type LibOption = { key: LibKey; colour: string; product?: ProductPiece; /** Drawn mirrored: its other side, for the side the wall sees (left ↔ right). */ flip?: boolean };

/**
 * Picks the options for every piece in `items` and sets their names (`mainName`, `alts`). `items` is changed in
 * place: what the library can't show is taken out of it. Returns the options by item id, and the titles left out.
 */
export function libraryChoices(items: WallItem[], m: Pick<ShowroomModel, "pieces" | "extras" | "palette">, wall: Wall, lib: Map<string, LibAsset>, products: Map<string, ProductPiece> = new Map()) {
  const leftOut: string[] = [], choice = new Map<string, LibOption[]>(), facingWrong: string[] = [];
  const pieceModels = new Map(m.pieces.map((p) => [p.id, p]));
  const drop = (id: string) => { const i = items.findIndex((x) => x.id === id); if (i >= 0) { leftOut.push(items[i].title); items.splice(i, 1); } };
  for (const e of m.extras) drop(e.id);
  // the empty wall above a low piece offers a painting or shelves made by the image AI: not library pieces either
  for (const it of items.filter((x) => x.id.startsWith("decor-"))) drop(it.id);
  for (const it of items.filter((x) => pieceModels.has(x.id))) {
    const p = pieceModels.get(it.id)!;
    const want = keyFor(p, wall);
    const sideOf = (v: number) => [...lib.values()].filter((a) => a.key.category === want.category && a.key.view === v).map((a) => a.key);
    // the side the wall sees: that side's pieces, else the other side mirrored (a piece's left side is its right
    // side mirrored), and only when neither exists its front, which then faces the wrong way (listed under the wall)
    const mirror = want.view === 90 ? 270 : want.view === 270 ? 90 : -1;
    const flip = !sideOf(want.view).length && mirror >= 0 && sideOf(mirror).length > 0;
    const styles = sideOf(want.view).length ? sideOf(want.view) : flip ? sideOf(mirror) : sideOf(0);
    if (!sideOf(want.view).length && !flip && want.view !== 0 && styles.length) facingWrong.push(it.title);
    const main = styles.find((k) => k.shape === want.shape) ?? styles[0];
    const product = products.get(it.id);
    if (!main && !product) { drop(it.id); continue; }
    const colours = m.palette.map((x) => x.hex).filter((h) => h.toLowerCase() !== p.color.toLowerCase()).slice(0, 2);
    const f = flip ? { flip: true } : {};
    const others: LibOption[] = main ? styles.filter((k) => k.shape !== main.shape).slice(0, 2).map((k) => ({ key: k, colour: p.color, ...f })) : [];
    // colour options only for what takes the person's colours (upholstery, rugs): a table stays its own material
    const recoloured: LibOption[] = main && RECOLOURED.has(want.category) ? colours.map((c) => ({ key: main, colour: c, ...f })) : [];
    const own: LibOption[] = main ? [{ key: main, colour: p.color, ...f }] : [];
    // a picked product first, then the library's own style, one other style and one other colour
    const opts: LibOption[] = product ? [{ key: product.key, colour: p.color, product }, ...own, ...others.slice(0, 1), ...recoloured.slice(0, 1)] : [...own, ...others, ...recoloured];
    choice.set(it.id, opts);
    const nameOf = (o: LibOption) => o.product ? o.product.name : `${LIBRARY[o.key.category]?.find((x) => x.id === o.key.shape)?.name ?? o.key.shape}${o.colour !== p.color ? ` in ${m.palette.find((x) => x.hex === o.colour)?.name ?? o.colour}` : ""}`;
    it.mainName = nameOf(opts[0]);
    it.alts = opts.slice(1).map((o) => ({ name: nameOf(o), target: o.product ? `product ${o.product.productId}` : `library ${keyOf(o.key)}`, ...(o.product ? { productId: o.product.productId } : {}) }));
  }
  return { choice, leftOut, facingWrong };
}
