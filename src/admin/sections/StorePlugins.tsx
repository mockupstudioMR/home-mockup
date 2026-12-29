/** Admin › Shop plugins: every connected shop, booking credits it bought, and the credit tiers shops can buy. */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AdminShell } from "@/admin/ui";
import { useToast } from "@/hooks/use-toast";
import { tierText, type Tier as Offer } from "@/embed/StorePlugin";
import { supabase } from "@/lib/looseDb";

type Store = { id: string; name: string; domain: string; platform: string; status: string; credits: number; product_count: number; last_sync_error: string | null; plan: string | null; plan_until: string | null; plan_credits: number };
type Tier = Omit<Offer, "price_cents"> & { price_cents: number | null; active: boolean; sort: number };

export function StorePlugins() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data, isError } = useQuery({
    queryKey: ["admin-stores"],
    queryFn: async () => {
      const [stores, tiers] = await Promise.all([supabase.from("store_connections").select("*").order("created_at", { ascending: false }), supabase.from("store_credit_tiers").select("*").order("sort")]);
      if (stores.error || tiers.error) throw stores.error ?? tiers.error;
      return { stores: stores.data as Store[], tiers: tiers.data as Tier[] };
    },
  });
  const { data: terms } = useQuery({ queryKey: ["admin-learning-terms"], queryFn: async () => ((await supabase.from("store_learning_terms").select("*").order("created_at")).data ?? []) as { version: string; body: string; offered: boolean }[] });
  const [amount, setAmount] = useState<Record<string, string>>({});
  const [sold, setSold] = useState<Record<string, string>>({});
  const [t, setT] = useState({ name: "", credits: "", price: "" });
  const done = (error: { message: string } | null, title: string) => {
    toast(error ? { title: "That didn't work", description: error.message, variant: "destructive" } : { title });
    void qc.invalidateQueries({ queryKey: ["admin-stores"] });
  };
  const sell = async (s: Store) => {
    const tier = data?.tiers.find((x) => x.id === sold[s.id]);
    if (!tier) return toast({ title: "Choose what the shop paid for" });
    const { error } = await supabase.rpc("sell_store_tier", { _connection: s.id, _tier: tier.id });
    if (!error) setSold({ ...sold, [s.id]: "" });
    done(error, `${tier.name} booked for ${s.name}`);
  };
  const gift = async (s: Store) => {
    const n = Number(amount[s.id]);
    if (!Number.isInteger(n) || n <= 0) return toast({ title: "Enter how many credits" });
    const { error } = await supabase.rpc("add_store_credits", { _connection: s.id, _credits: n, _reason: "gift" });
    if (!error) setAmount({ ...amount, [s.id]: "" });
    done(error, `${n} credits added to ${s.name}`);
  };
  return (
    <AdminShell board="Stores" section="stores">
      <h1 className="ah1">Shop plugins</h1>
      {isError && <p role="alert">The shop plugin tables aren't in the database yet.</p>}
      <table className="tbl" style={{ width: "100%" }}>
        <thead><tr><th>Shop</th><th>System</th><th>Status</th><th>Pieces</th><th>Credits</th><th>Add credits</th></tr></thead>
        <tbody>
          {data?.stores.map((s) => (
            <tr key={s.id}>
              <td><b>{s.name}</b><br /><small>{s.domain}</small></td><td>{s.platform}</td>
              <td>{s.status}{s.last_sync_error && <><br /><small>{s.last_sync_error}</small></>}<br />
                {(s.status === "active" || s.status === "paused") && <button type="button" className="link-btn" onClick={async () => done((await supabase.from("store_connections").update({ status: s.status === "active" ? "paused" : "active" }).eq("id", s.id)).error, "Changed")}>{s.status === "active" ? "Pause" : "Switch on"}</button>}</td>
              <td>{s.product_count}</td><td>{s.credits}{s.plan && s.plan_until && Date.parse(s.plan_until) > Date.now() && <><br /><small>{data?.tiers.find((x) => x.id === s.plan)?.name} until {new Date(s.plan_until).toLocaleDateString()}</small></>}</td>
              <td><select aria-label={`What ${s.name} paid for`} value={sold[s.id] ?? ""} onChange={(e) => setSold({ ...sold, [s.id]: e.target.value })}><option value="">Paid for…</option>{data?.tiers.filter((x) => x.price_cents != null).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>{" "}
                <button type="button" className="link-btn" onClick={() => void sell(s)}>Book</button><br />
                <input aria-label={`Credits for ${s.name}`} inputMode="numeric" size={6} value={amount[s.id] ?? ""} onChange={(e) => setAmount({ ...amount, [s.id]: e.target.value })} />{" "}
                <button type="button" className="link-btn" onClick={() => void gift(s)}>Gift credits</button></td>
            </tr>
          ))}
          {data && !data.stores.length && <tr><td colSpan={6}>No shop is connected yet.</td></tr>}
        </tbody>
      </table>
      <h2 className="h3" style={{ marginTop: 32 }}>Credit tiers</h2>
      <ul>
        {data?.tiers.map((x) => <li key={x.id}>{x.price_cents == null ? `${x.name}: no price` : tierText({ ...x, price_cents: x.price_cents })} <button type="button" className="link-btn" onClick={async () => done((await supabase.from("store_credit_tiers").update({ active: !x.active }).eq("id", x.id)).error, "Changed")}>{x.active ? "Offered · hide" : "Hidden · offer"}</button></li>)}
      </ul>
      <form onSubmit={async (e) => {
        e.preventDefault();
        const credits = Number(t.credits), price = Number(t.price.replace(",", "."));
        if (!t.name.trim() || !Number.isInteger(credits) || credits <= 0 || !(price >= 0) || !t.price) return toast({ title: "Fill in name, credits and price" });
        const { error } = await supabase.from("store_credit_tiers").insert({ id: `${t.name.trim().toLowerCase().replace(/\W+/g, "-")}-${Date.now().toString(36)}`, name: t.name.trim(), credits, price_cents: Math.round(price * 100), sort: credits });
        if (!error) setT({ name: "", credits: "", price: "" });
        done(error, "Tier added, hidden until you offer it");
      }}>
        <input aria-label="Tier name" placeholder="Name" value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} />{" "}
        <input aria-label="Credits in the tier" placeholder="Credits" inputMode="numeric" size={8} value={t.credits} onChange={(e) => setT({ ...t, credits: e.target.value })} />{" "}
        <input aria-label="Price in EUR" placeholder="EUR plus VAT" inputMode="decimal" size={10} value={t.price} onChange={(e) => setT({ ...t, price: e.target.value })} />{" "}
        <button type="submit" className="link-btn">Add tier</button>
      </form>
      {!!terms?.length && <h2 className="h3" style={{ marginTop: 32 }}>Learning from choices: terms for shops</h2>}
      {terms?.map((x) => (
        <section key={x.version} style={{ marginTop: 12, maxWidth: 720 }}>
          <b>{x.version}</b> · {x.offered ? "offered to shops" : "not offered"}
          <p>{x.body}</p>
          <button type="button" className="link-btn" onClick={async () => {
            if (!x.offered && !window.confirm("Offer these terms to every shop? Have them checked by a lawyer first.")) return;
            done((await supabase.from("store_learning_terms").update({ offered: !x.offered }).eq("version", x.version)).error, "Changed");
            void qc.invalidateQueries({ queryKey: ["admin-learning-terms"] });
          }}>{x.offered ? "Stop offering" : "Offer to shops"}</button>
        </section>
      ))}
    </AdminShell>
  );
}
