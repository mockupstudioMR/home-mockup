/**
 * What shoppers choose in a shop, recorded to learn which furniture people combine. Only when the shop's owner agreed
 * (`learning` on the shop) AND the shopper pressed "Yes, share" (LearnAsk). No name, email, photo or free text leaves
 * the browser: fixed words, a size band and product numbers, under a random code made here. The server checks it all
 * again (record_store_choices) and doesn't store who sent it.
 */
import { useSyncExternalStore } from "react";
import { supabase } from "@/lib/looseDb";
import { curRoom, type JourneyState, type WallItem } from "@/journey/state";
import { kindOf } from "../../supabase/functions/_shared/storeCatalog";
import { storeInfo, storeSuffix } from "./store";

const NAME = "hm_store_learn";
const changed = new Set<() => void>();
/** The shopper's answer: their code (yes), "no", or null when not asked yet. */
export function answer(): string | null {
  try { return localStorage.getItem(NAME + storeSuffix()); } catch { return "no"; }
}
function keep(v: string) {
  try { localStorage.setItem(NAME + storeSuffix(), v); } catch { /* not kept: nothing is recorded either */ }
  changed.forEach((f) => f());
}
export const useAnswer = () => useSyncExternalStore((f) => { changed.add(f); return () => { changed.delete(f); }; }, answer);
export const shopLearns = () => storeInfo()?.learning === true;
const code = () => { const a = shopLearns() ? answer() : null; return a && a !== "no" ? a : null; };

export type ChoiceEvent = { event: "suggested" | "missing" | "chosen" | "removed" | "cart"; piece: string; product?: string; shown?: string[] };

/** The style words that may be recorded. The same list is in record_store_choices, which drops any other. */
export const STYLE_WORDS = ["modern", "contemporary", "minimalist", "scandinavian", "japandi", "industrial", "rustic", "farmhouse", "bohemian", "classic",
  "traditional", "mid-century", "art deco", "coastal", "mediterranean", "vintage", "glam", "eclectic", "organic", "transitional"];

/** The room in fixed words: its type, how big it is in four steps (never the measurements), its styles. Pure. */
export function contextOf(s: Pick<JourneyState, "room" | "styles" | "current" | "startRoom" | "rooms">) {
  const m2 = s.room.widthM && s.room.lengthM ? s.room.widthM * s.room.lengthM : null;
  const names = s.styles.map((x) => x.name.toLowerCase()).join(" | ");
  return {
    room: curRoom(s as JourneyState) ?? null,
    size: m2 === null ? null : m2 < 12 ? "S" : m2 < 20 ? "M" : m2 < 35 ? "L" : "XL",
    styles: STYLE_WORDS.filter((w) => names.includes(w)),
  };
}
export const pieceWord = (name: string) => kindOf(name) ?? "other";

/** What is on the walls when a shopper agrees: the shop's suggestions, what it doesn't sell, and their own picks. Pure. */
export const onWalls = (items: WallItem[]): ChoiceEvent[] => items.filter((i) => i.storePick && i.action === "Buy").flatMap((i): ChoiceEvent[] => {
  const piece = pieceWord(i.name), product = i.choice?.productId;
  if (product) return [{ event: i.picked ? "chosen" : "suggested", piece, product }];
  return i.picked ? [] : [{ event: "missing", piece }]; // empty because they took it off isn't missing
});

/** The shop's products that went into the cart, each once, by the cart numbers the shop took. Pure. */
export function inCart(items: WallItem[], cartIds: (string | undefined)[]): ChoiceEvent[] {
  const seen = new Set<string>();
  return items.flatMap((i) => {
    const p = i.choice?.productId;
    if (!p || !i.choice?.cartId || !cartIds.includes(i.choice.cartId) || seen.has(p)) return [];
    seen.add(p);
    return [{ event: "cart" as const, piece: pieceWord(i.name), product: p }];
  });
}

let last: Promise<unknown> = Promise.resolve();
/** Sends choices when both have said yes; otherwise does nothing. Never in the shopper's way, never throws. */
export function recordChoices(s: Parameters<typeof contextOf>[0], events: ChoiceEvent[]) {
  if (!code() || !events.length) return;
  last = last.then(async () => {
    const room = code(); // asked again: they may have said no meanwhile
    if (room) await supabase.rpc("record_store_choices", { _room: room, _context: contextOf(s), _events: events });
  }).catch(() => undefined);
}

export function shareChoices(s: Parameters<typeof contextOf>[0], items: WallItem[]) {
  keep(crypto.randomUUID());
  recordChoices(s, onWalls(items));
}
/** No, or no longer. What was recorded is deleted first; when that fails the code is kept, so it can be tried again. */
export async function stopSharing(): Promise<void> {
  const room = answer();
  if (room && room !== "no") {
    await last;
    const { error } = await supabase.rpc("forget_store_choices", { _room: room });
    if (error) throw new Error("Your choices couldn't be deleted. Try again in a moment.");
  }
  keep("no");
}
