/** Store mode's end of the journey: the room's products into the shop's own cart. */
import { useState } from "react";
import type { BuyRow } from "@/journey/buylist";
import { useJourney } from "@/journey/state";
import { useWalls, WALLS } from "@/journey/screens/Step8";
import { inCart, recordChoices } from "./choices";
import { addToCart, cartItems, storeInfo, tellShop } from "./store";

export function StoreCart({ rows }: { rows: BuyRow[] }) {
  const { s } = useJourney();
  const { walls } = useWalls();
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState("");
  const sold = rows.filter((r) => r.cartId && r.action === "Buy");
  const one = new Set(sold.map((r) => r.currency)).size === 1 ? sold[0]?.currency : undefined;
  const total = one && sold.every((r) => r.price != null) ? new Intl.NumberFormat(undefined, { style: "currency", currency: one }).format(sold.reduce((a, r) => a + r.price!, 0)) : null;
  const add = async () => {
    setState("busy");
    setError("");
    const r = await addToCart(cartItems(sold));
    setState(r.ok ? "done" : "idle");
    if (r.ok) recordChoices(s, inCart(WALLS.flatMap((w) => walls[w].items), sold.map((x) => x.cartId)));
    if (!r.ok) setError(r.error ?? "The shop couldn't add everything. Look in your cart before trying again.");
  };
  if (!sold.length) return <section className="panel lav" style={{ marginTop: 20 }}><p className="p">No product from {storeInfo()!.name} is in your room yet. Pick some on your walls.</p></section>;
  return (
    <section className="panel lav" style={{ marginTop: 20 }} aria-label="Cart">
      <div className="row between">
        <div>
          <h2 className="h3">{sold.length} {sold.length === 1 ? "piece" : "pieces"} from {storeInfo()!.name}{total ? ` · ${total}` : ""}</h2>
          <p className="small">The shop's cart shows the final price, delivery and availability.</p>
        </div>
        {state === "done" ? (
          <button type="button" className="btn auto" onClick={() => tellShop("open-cart")}>Added · go to cart</button>
        ) : (
          <button type="button" className="btn auto" disabled={state === "busy"} onClick={() => void add()}>{state === "busy" ? "Adding…" : "Add all to cart"}</button>
        )}
      </div>
      {error && <p role="alert" className="small" style={{ marginTop: 8 }}>{error}</p>}
    </section>
  );
}
