/**
 * Store mode: every piece of the room starts as the shop's best match, so the walls and the cart hold real products
 * from the first look. Done once per piece (`storePick`): what the person changes or clears afterwards stays theirs.
 * A piece the shop doesn't sell keeps the library's piece and is marked "Not sold in this shop".
 */
import { useEffect, useRef, useState } from "react";
import { buildModel } from "@/journey/showroom3d/model";
import { useWalls, WALLS } from "@/journey/screens/Step8";
import { useJourney, type WallItem } from "@/journey/state";
import { choiceOf } from "@/journey/shopPieces";
import { pieceWord, recordChoices } from "./choices";
import { inStore } from "./store";
import { findStorePieces } from "./storeProducts";

/** Whether the shop should be asked for this item: furniture and light fittings to buy, not sockets or kept pieces. */
export const wantsProduct = (i: WallItem) => !i.choice && !i.storePick && i.action === "Buy" && (i.group === "furniture" || (i.group === "lighting" && !/socket|switch|dimmer|blind/i.test(i.name)));

/** False until the first picks are in (or the shop couldn't be asked): the walls' pictures are only started after that,
 *  or each would be out of date at once. */
export function useStorePicks(): boolean {
  const { s, set } = useJourney();
  const { walls } = useWalls();
  const [ready, setReady] = useState(false);
  const tried = useRef(new Set<string>());
  useEffect(() => {
    if (!inStore() || !s.layouts.length) return setReady(true);
    const todo = WALLS.flatMap((w) => walls[w].items.filter(wantsProduct).map((it) => ({ w, it, id: `${w}:${it.ref ?? it.name}` }))).filter((x) => !tried.current.has(x.id));
    if (!todo.length) return setReady(true);
    todo.forEach((x) => tried.current.add(x.id));
    let pieces = new Map<string, { w: number; d: number }>();
    try { pieces = new Map(buildModel(s, s.showroom?.edits ?? {}).pieces.map((p) => [p.id, { w: p.w * 100, d: p.d * 100 }])); } catch { /* no plan sizes yet */ }
    const words = [...(s.moodboard?.feels ?? []), ...s.styles.flatMap((x) => x.keywords.filter((k) => k.on).map((k) => k.word))];
    const base = walls;
    void Promise.all(todo.map(async (x) => ({ ...x, best: (await findStorePieces(x.it.name, words, x.it.ref ? pieces.get(x.it.ref) : undefined))[0] })))
      .then((found) => {
        // only when shop and shopper agreed before (choices.ts); a shopper who agrees later sends these then
        recordChoices(s, found.map(({ it, best }) => (best ? { event: "suggested", piece: pieceWord(it.name), product: best.id } : { event: "missing", piece: pieceWord(it.name) })));
        set((cur) => {
          const next = { ...cur.walls };
          for (const { w, it, best } of found) {
            const plan = next[w]?.items ? next[w]! : base[w];
            next[w] = { ...plan, items: plan.items.map((i) => ((it.ref ? i.ref === it.ref : !i.ref && i.name === it.name) && wantsProduct(i) ? { ...i, storePick: true, ...(best ? { choice: choiceOf(best) } : {}) } : i)) };
          }
          return { walls: next, wallFlow: true };
        });
      })
      // the shop couldn't be asked: nothing is marked as missing, the next visit to the walls asks again
      .catch(() => todo.forEach((x) => tried.current.delete(x.id)))
      .finally(() => setReady(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.layouts, s.chosenLayout, s.keeping]);
  return ready;
}
