/** The shop's own products for the pieces of a room (store mode). Never another shop's. */
import { supabase } from "@/lib/looseDb";
import { kindOf } from "../../supabase/functions/_shared/storeCatalog";
import { factsOf, type ShopPiece } from "@/journey/shopPieces";
import { storeInfo } from "./store";

/** Pieces that may stand in for one another, best first. Anything else is "not sold in this shop". */
const ALSO: Record<string, string[]> = {
  sofa: ["sofa", "sofa bed"], "sofa bed": ["sofa bed", "sofa"], armchair: ["armchair"], chair: ["chair", "dining chair", "armchair"],
  "dining chair": ["dining chair", "chair"], table: ["table", "dining table"], "dining table": ["dining table", "table"],
  lamp: ["lamp", "floor lamp"], "floor lamp": ["floor lamp"], sideboard: ["sideboard"], "tv unit": ["tv unit", "sideboard"],
};
export const kindsFor = (name: string): string[] => {
  const k = kindOf(name) ?? (/shelv/i.test(name) ? "bookcase" : null);
  return k ? ALSO[k] ?? [k] : [];
};

export type StoreRow = { id: string; name: string; type: string | null; description: string | null; price: number | null; currency: string | null; image_urls: string[] | null; source_url: string | null; metadata?: unknown };
/** How much wider or deeper than planned a product may be before it is left out (the room was measured for the plan). */
const TOO_BIG = 1.35, FITS = 1.1;

/** Ranks the shop's products for one piece: the right kind, then what fits the plan, then the person's style. Pure. */
export function rankStore(rows: StoreRow[], kinds: string[], words: string[], plan?: { w: number; d: number }, limit = 5): ShopPiece[] {
  const want = words.map((w) => w.toLowerCase()).filter((w) => w.length > 2);
  return rows.flatMap((r) => {
    const m = (r.metadata ?? {}) as { cart_id?: unknown }, facts = factsOf(r.metadata), k = kinds.indexOf(facts.kind ?? "");
    if (k < 0 || typeof m.cart_id !== "string") return [];
    const z = facts.sizeCm;
    const over = plan && z ? Math.max(z.w / plan.w, z.d / plan.d) : null;
    if (over !== null && over > TOO_BIG) return [];
    const text = `${r.name} ${r.type ?? ""} ${r.description ?? ""}`.toLowerCase();
    const p: ShopPiece = { id: r.id, name: r.name, price: r.price ?? undefined, currency: r.currency ?? undefined, image: r.image_urls?.[0], url: r.source_url ?? undefined, ...facts, own: false, cartId: m.cart_id, score: want.filter((w) => text.includes(w)).length };
    return [{ p, k, fit: over === null ? 1 : over <= FITS ? 0 : 2 }];
  }).sort((a, b) => a.k - b.k || a.fit - b.fit || b.p.score - a.p.score || a.p.name.localeCompare(b.p.name) || a.p.id.localeCompare(b.p.id)).slice(0, limit).map((x) => x.p);
}

/** Throws when the shop can't be asked, so a failed request is never shown as "not sold here". */
export async function findStorePieces(name: string, words: string[], plan?: { w: number; d: number }): Promise<ShopPiece[]> {
  const kinds = kindsFor(name);
  if (!kinds.length) return [];
  const { data, error } = await supabase.rpc("store_products", { _key: storeInfo()!.key, _words: kinds });
  if (error) throw new Error("The shop's products couldn't be loaded.");
  return rankStore((data ?? []) as StoreRow[], kinds, words, plan);
}
