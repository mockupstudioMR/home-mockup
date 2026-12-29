/**
 * Real pieces from shops for step 5: products from the shop catalogue (shop_products) that match the main piece,
 * filtered and ordered by the shop choice made on 5.0 (own shops first, own shops only, shops this user may see).
 */
import { inStore } from "@/embed/store";
import { findStorePieces } from "@/embed/storeProducts";
import type { WallItem } from "./state";
import { loadShopPreferences, projectDb, type ShopPreferences } from "@/lib/projectStore";

export type ShopPiece = {
  id: string; name: string; price?: number; currency?: string; image?: string; url?: string; own: boolean; score: number;
  /** Its real size and kind, when its shop page gave them (scrape-shop, import-product-link). */
  sizeCm?: { w: number; d: number; h: number | null }; kind?: string;
  /** Store mode: what goes in the shop's cart. */
  cartId?: string;
};

/** A shop's piece as the choice kept on a wall item. */
export const choiceOf = (p: ShopPiece): NonNullable<WallItem["choice"]> => ({
  name: p.name, image: p.image, url: p.url, productId: p.id, price: p.price, currency: p.currency,
  ...(p.sizeCm ? { sizeCm: p.sizeCm } : {}), ...(p.kind ? { kind: p.kind } : {}), ...(p.cartId ? { cartId: p.cartId } : {}),
});

/** The size (cm) and kind stored in a product's metadata, checked. */
export function factsOf(metadata: unknown): { sizeCm?: ShopPiece["sizeCm"]; kind?: string } {
  const m = metadata && typeof metadata === "object" ? (metadata as Record<string, unknown>) : {};
  const z = m.size_cm as Record<string, unknown> | null | undefined;
  const ok = (v: unknown, lo: number, hi: number) => typeof v === "number" && v >= lo && v <= hi;
  const sizeCm = z && ok(z.w, 10, 600) && ok(z.d, 10, 600) ? { w: z.w as number, d: z.d as number, h: ok(z.h, 1, 300) ? (z.h as number) : null } : undefined;
  return { ...(sizeCm ? { sizeCm } : {}), ...(typeof m.kind === "string" && m.kind ? { kind: m.kind } : {}) };
}

type Row = { id: string; name: string; type: string | null; description: string | null; ai_image_description?: string | null; price: number | null; currency: string | null; image_urls: string[] | null; source_url: string | null; shop_ref?: string | null; style?: string | null; metadata?: unknown };

/** Words to look for per kind of main piece (the catalogue's `type` varies between shops). */
const KIND_WORDS: Record<string, string[]> = {
  sofa: ["sofa", "couch", "settee"],
  bed: ["bed"],
  table: ["dining table", "table"],
  desk: ["desk"],
};

/** Ranks and filters catalogue rows for a piece. Pure, so it can be tested. */
export function rankPieces(rows: Row[], kind: string, words: string[], prefs: ShopPreferences | null, limit = 4): ShopPiece[] {
  const kinds = KIND_WORDS[kind] ?? [kind];
  const want = words.map((w) => w.toLowerCase()).filter((w) => w.length > 2);
  let out = rows
    .filter((r) => {
      const t = `${r.type ?? ""} ${r.name}`.toLowerCase();
      return kinds.some((k) => t.includes(k));
    })
    .map((r) => {
      const text = `${r.name} ${r.type ?? ""} ${r.description ?? ""} ${r.ai_image_description ?? ""} ${r.style ?? ""}`.toLowerCase();
      const own = !!r.shop_ref && !!prefs?.ownShopIds.has(r.shop_ref);
      return {
        id: r.id,
        name: r.name,
        price: r.price ?? undefined,
        currency: r.currency ?? undefined,
        image: r.image_urls?.[0],
        url: r.source_url ?? undefined,
        ...factsOf(r.metadata),
        own,
        shop: r.shop_ref ?? undefined,
        score: want.filter((w) => text.includes(w)).length,
      };
    });
  if (prefs?.visibleShopIds) out = out.filter((p) => !p.shop || prefs.visibleShopIds!.has(p.shop) || p.own);
  if (prefs && !prefs.choice.use_suggested && prefs.choice.use_own_shops) out = out.filter((p) => p.own);
  out.sort((a, b) => (prefs?.choice.use_own_shops && prefs.choice.own_shops_first ? Number(b.own) - Number(a.own) : 0) || b.score - a.score);
  const seen = new Set<string>();
  return out
    .filter((p) => {
      const k = p.name.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, limit)
    .map(({ shop: _shop, ...p }) => p);
}

/** Catalogue pieces for the main piece, best first. Empty when the catalogue can't be reached. */
export async function findShopPieces(kind: string, words: string[]): Promise<ShopPiece[]> {
  if (inStore()) return findStorePieces(kind, words);
  const kinds = KIND_WORDS[kind] ?? [kind];
  const or = kinds.flatMap((k) => [`type.ilike.%${k}%`, `name.ilike.%${k}%`]).join(",");
  const [res, prefs] = await Promise.all([
    projectDb.from("shop_products").select("*").eq("is_active", true).or(or).limit(60),
    loadShopPreferences(),
  ]);
  if (res.error) return [];
  return rankPieces((res.data ?? []) as Row[], kind, words, prefs);
}
