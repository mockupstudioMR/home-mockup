/** /embed/<shop key>: the address a shop's plugin puts in its frame. Checks the shop, then opens the journey. */
import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { supabase } from "@/lib/looseDb";
import { isShopPage, parentOrigin, rememberStore } from "./store";

export default function EmbedEntry() {
  const { key = "" } = useParams();
  const [problem, setProblem] = useState<{ text: string; shop?: string } | null>(null);
  useEffect(() => {
    let live = true;
    void (async () => {
      const { data, error } = await supabase.rpc("store_by_key", { _key: key });
      if (!live) return;
      const shop = (data as { id: string; name: string; domain: string; platform: string; stale: boolean; video?: boolean; learning?: boolean }[] | null)?.[0];
      if (error) return setProblem({ text: "The room planner couldn't be opened. Please try again in a moment." });
      if (!shop) return setProblem({ text: "The room planner isn't switched on for this shop yet." });
      const origin = parentOrigin();
      if (!origin || !isShopPage(origin, shop)) return setProblem({ text: `This room planner belongs to ${shop.name}. Open it in the shop.`, shop: `https://${shop.domain}` });
      // the shop's products and prices are read again when over 6 hours old; the shopper doesn't wait for it
      if (shop.stale) void supabase.functions.invoke("store-sync", { body: { key } }).catch(() => undefined);
      rememberStore({ key, id: shop.id, name: shop.name, domain: shop.domain, platform: shop.platform, video: shop.video === true, learning: shop.learning === true, origin });
      // a real page load, so every part of the app starts in store mode
      window.location.replace(`${import.meta.env.BASE_URL}journey/1/why`);
    })();
    return () => { live = false; };
  }, [key]);
  return (
    <main className="flex min-h-screen items-center justify-center p-6 text-center">
      {problem ? (
        <div role="alert">
          <p>{problem.text}</p>
          {problem.shop && <p className="mt-3"><a className="underline" href={problem.shop} target="_top" rel="noreferrer">Go to the shop</a></p>}
        </div>
      ) : <p role="status" className="animate-pulse text-muted-foreground">Opening your room planner…</p>}
    </main>
  );
}
