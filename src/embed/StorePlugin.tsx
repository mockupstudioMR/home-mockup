/** The shop owner's side of the plugin: connect the shop, see its credits, and approve how products look on walls. */
import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { asset } from "@/lib/asset";
import { invokeAi } from "@/lib/invokeAi";
import { supabase } from "@/lib/looseDb";
import { LIB_CATEGORIES, SAMPLE, signAssets, type LibKey, type View } from "@/journey/library/pieceLibrary";
import { makeProductPiece } from "@/journey/library/productPieces";
import { categoryOf, LIBRARY, matchShape } from "@/journey/showroom3d/library";

type Connection = { id: string; embed_key: string; platform: string; name: string; domain: string; design_path: string; status: string; credits: number; verified_at: string | null; last_sync_at: string | null; last_sync_error: string | null; product_count: number; video_enabled: boolean; learning_since?: string | null };
type Product = { id: string; name: string; image_urls: string[] | null; metadata: { kind?: string; size_cm?: { w: number; d: number; h: number | null } | null; gone?: boolean } };
type PieceRow = { product_id: string; category: string; view: number; approved: boolean; image_url: string };

export const PLATFORMS: { id: string; name: string; file?: string; steps: string[] }[] = [
  { id: "shopify", name: "Shopify", steps: ["Install the app with the link we send you.", "In your theme editor, open the page for the planner and add the block \"Room planner\".", "Paste your key in the block and save.", "Press \"Read my shop\"."] },
  { id: "woocommerce", name: "WooCommerce", file: "mockup-studio-woocommerce.zip", steps: ["In WordPress, go to Plugins, Add New, Upload Plugin, and choose the file.", "Paste your key under WooCommerce, Room planner.", "Put [mockup_studio] on a page.", "Press \"Read my shop\"."] },
  { id: "shopware", name: "Shopware 6", file: "mockup-studio-shopware.zip", steps: ["In Shopware, go to Extensions, My extensions, Upload, then install and activate it.", "Paste your key in the extension's settings.", "The planner is at /mockup-studio. Link it in your navigation.", "Press \"Read my shop\"."] },
  { id: "magento", name: "Magento 2", file: "mockup-studio-magento.zip", steps: ["Unpack the file into app/code of your Magento.", "Run bin/magento setup:upgrade, setup:di:compile and setup:static-content:deploy.", "Paste your key under Stores, Configuration, Catalog, Room planner.", "The planner is at /mockupstudio/design. Press \"Read my shop\"."] },
];
/** Sides a wall can show a piece from, front first. */
const SIDES: [View, string][] = [[0, "Front"], [90, "Left side"], [180, "Back"], [270, "Right side"]];

/** The library's place for a product and the size its sketch is drawn at (its own, or the piece's typical size). Pure. */
export function pieceOf(p: Pick<Product, "name" | "metadata">, view: View): { key: LibKey; size: { w: number; d: number; h: number } } | null {
  const z = p.metadata.size_cm;
  const category = categoryOf(p.metadata.kind ?? "", p.name, z ? z.w / 100 : 1, z ? z.d / 100 : 1);
  if (!LIB_CATEGORIES.includes(category) || !LIBRARY[category]?.length) return null;
  const typical: Record<string, number> = { sofa: 0.8, chair: 0.85, table: 0.4, side: 0.5, shelf: 1.9, console: 0.8, bed: 1.1, dining: 0.75, dchair: 0.85, desk: 0.75, media: 0.5, wardrobe: 2.1, bench: 0.45, lamp: 1.6, plant: 1.2, rug: 0.02 };
  const sample = SAMPLE[category];
  return {
    key: { category, shape: matchShape(category, p.name).shape.id, view },
    size: { w: z ? z.w / 100 : sample.w * 0.06, d: z ? z.d / 100 : sample.h * 0.06, h: z?.h ? z.h / 100 : typical[category] ?? 0.8 },
  };
}

export function StorePlugin() {
  const qc = useQueryClient();
  const { data: stores = [], isLoading, isError } = useQuery({
    queryKey: ["store-connections"],
    queryFn: async () => {
      const { data: auth } = await supabase.auth.getSession();
      const { data, error } = await supabase.from("store_connections").select("*").eq("owner_user_id", auth.session?.user.id).order("created_at");
      if (error) throw error;
      return data as Connection[];
    },
  });
  if (isLoading) return <p role="status">Loading your shop…</p>;
  if (isError) return <p role="alert">Shop plugins aren't available yet.</p>;
  return (
    <div className="grid gap-6">
      {stores.map((c) => <Store key={c.id} c={c} />)}
      <Connect first={!stores.length} onDone={() => qc.invalidateQueries({ queryKey: ["store-connections"] })} />
    </div>
  );
}

function Connect({ first, onDone }: { first: boolean; onDone: () => void }) {
  const [f, setF] = useState({ platform: "shopify", domain: "", name: "", path: "/pages/room-planner" });
  const { toast } = useToast();
  const add = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("connect_store", { _platform: f.platform, _domain: f.domain, _name: f.name, _path: f.platform === "shopify" ? f.path : "/" });
      if (error) throw new Error(/check constraint/.test(error.message) ? "Check the shop address, for example yourshop.com." : error.message);
    },
    onSuccess: () => { setF({ ...f, domain: "", name: "" }); onDone(); },
    onError: (e: Error) => toast({ title: "Couldn't add the shop", description: e.message, variant: "destructive" }),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>{first ? "Put the room planner in your shop" : "Add another shop"}</CardTitle>
        <CardDescription>Your customers design their room with your products and add them to your cart.</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="grid gap-4 md:grid-cols-2" onSubmit={(e: FormEvent) => { e.preventDefault(); add.mutate(); }}>
          <div className="grid gap-1">
            <Label htmlFor="sp-platform">Shop system</Label>
            <select id="sp-platform" className="h-10 rounded-md border bg-background px-3" value={f.platform} onChange={(e) => setF({ ...f, platform: e.target.value })}>
              {PLATFORMS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div className="grid gap-1"><Label htmlFor="sp-name">Shop name, as customers know it</Label><Input id="sp-name" required maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div className="grid gap-1"><Label htmlFor="sp-domain">Shop address</Label><Input id="sp-domain" required placeholder="yourshop.com" value={f.domain} onChange={(e) => setF({ ...f, domain: e.target.value })} /></div>
          {f.platform === "shopify" && <div className="grid gap-1"><Label htmlFor="sp-path">Page with the planner</Label><Input id="sp-path" required pattern="/.*" value={f.path} onChange={(e) => setF({ ...f, path: e.target.value })} /></div>}
          <div className="md:col-span-2"><Button type="submit" disabled={add.isPending}>{add.isPending ? "Adding…" : "Get my key"}</Button></div>
        </form>
      </CardContent>
    </Card>
  );
}

function Store({ c }: { c: Connection }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const p = PLATFORMS.find((x) => x.id === c.platform)!;
  const read = useMutation({
    mutationFn: async () => {
      const { data, error } = await invokeAi<{ skipped?: boolean; products?: number; skippedProducts?: number; withoutSize?: number }>("store-sync", { body: { connectionId: c.id }, timeoutMs: 150_000 });
      if (error) throw error;
      return data!;
    },
    onSuccess: (r) => toast(r.skipped ? { title: "Your shop was read a moment ago", description: "Wait a minute, then try again." } : {
      title: `${r.products} pieces of furniture ready`,
      description: [r.skippedProducts ? `${r.skippedProducts} products are not furniture we can place.` : "", r.withoutSize ? `${r.withoutSize} have no size: add width, depth and height so they fit rooms correctly.` : ""].filter(Boolean).join(" "),
    }),
    onError: (e: Error) => toast({ title: "Your shop couldn't be read", description: e.message, variant: "destructive" }),
    onSettled: () => { void qc.invalidateQueries({ queryKey: ["store-connections"] }); void qc.invalidateQueries({ queryKey: ["store-products", c.id] }); },
  });
  const video = useMutation({
    mutationFn: async (on: boolean) => {
      const { error } = await supabase.rpc("set_store_video", { _connection: c.id, _on: on });
      if (error) throw new Error("The setting couldn't be saved. Try again.");
    },
    onError: (e: Error) => toast({ title: "That didn't work", description: e.message, variant: "destructive" }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["store-connections"] }),
  });
  const live = c.status === "active" && !!c.verified_at;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{c.name}</CardTitle>
        <CardDescription>{p.name} · {c.domain} · {live ? `live, ${c.product_count} pieces` : c.status === "paused" ? "paused by MockUp Studio" : c.status === "uninstalled" ? "uninstalled" : "not live yet"}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <code className="rounded bg-muted px-3 py-2 text-sm">{c.embed_key}</code>
          <Button variant="outline" size="sm" onClick={() => void navigator.clipboard.writeText(c.embed_key).then(() => toast({ title: "Key copied" }))}>Copy key</Button>
          {p.file && <Button variant="outline" size="sm" asChild><a href={asset(`/plugins/${p.file}`)} download>Download plugin</a></Button>}
          <Button size="sm" disabled={read.isPending} onClick={() => read.mutate()}>{read.isPending ? "Reading your shop…" : "Read my shop"}</Button>
        </div>
        {c.last_sync_error && <p role="alert" className="text-sm text-destructive">{c.last_sync_error}</p>}
        {!live && <ol className="list-decimal pl-5 text-sm">{p.steps.map((s) => <li key={s}>{s}</li>)}</ol>}
        <Credits c={c} />
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-1" checked={c.video_enabled} disabled={video.isPending} onChange={(e) => video.mutate(e.target.checked)} />
          <span><b>Let customers make a video walk of their room.</b> One per customer, 210 credits each. A video that can't be made at all is paid back.</span>
        </label>
        <Learning c={c} />
        {live && <Pieces c={c} />}
      </CardContent>
    </Card>
  );
}

/** The shop's yes to its shoppers' choices being recorded for training. Shown once an admin offers the terms. */
function Learning({ c }: { c: Connection }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data: terms } = useQuery({ queryKey: ["learning-terms"], queryFn: async () => ((await supabase.from("store_learning_terms").select("version, body").eq("offered", true).maybeSingle()).data ?? null) as { version: string; body: string } | null });
  const { data: got } = useQuery({
    queryKey: ["store-connections", "learning", c.id], enabled: !!c.learning_since,
    queryFn: async () => (((await supabase.rpc("store_learning", { _connection: c.id })).data ?? []) as { rooms: number; choices: number }[])[0] ?? null,
  });
  const say = useMutation({
    mutationFn: async (version: string | null) => {
      const { error } = await supabase.rpc("set_store_learning", { _connection: c.id, _version: version });
      if (error) throw new Error("Your answer couldn't be saved. Try again.");
    },
    onError: (e: Error) => toast({ title: "That didn't work", description: e.message, variant: "destructive" }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["store-connections"] }),
  });
  if (c.learning_since) return (
    <section aria-label="Learning from choices" className="rounded-lg border p-4 text-sm">
      <p><b>You take part in learning from customers' choices</b> since {new Date(c.learning_since).toLocaleDateString()}{got ? `: ${got.choices.toLocaleString()} choices in ${got.rooms.toLocaleString()} rooms so far` : ""}.</p>
      <Button size="sm" variant="outline" className="mt-2" disabled={say.isPending} onClick={() => { if (window.confirm("Stop taking part? Your shop's recorded choices are deleted now. This can't be undone.")) say.mutate(null); }}>Stop and delete my shop's records</Button>
    </section>
  );
  if (!terms) return null;
  return (
    <section aria-label="Learning from choices" className="rounded-lg border p-4 text-sm">
      <p><b>Help improve furniture suggestions?</b> This is your choice: the planner works the same without it.</p>
      <p className="mt-1">{terms.body}</p>
      <Button size="sm" variant="outline" className="mt-2" disabled={say.isPending} onClick={() => say.mutate(terms.version)}>I agree for {c.name}</Button>
    </section>
  );
}

type Balance = { plan_name: string | null; plan_until: string | null; plan_left: number | null; extra: number };
export type Tier = { id: string; name: string; kind: "pack" | "monthly"; credits: number; price_cents: number; currency: string };
/** A package in one line, as shops see it. */
export const tierText = (t: Tier) => `${t.name}: ${t.credits.toLocaleString("en")} credits for ${new Intl.NumberFormat("en", { style: "currency", currency: t.currency }).format(t.price_cents / 100)}${t.kind === "monthly" ? " a month" : ""}`;

function Credits({ c }: { c: Connection }) {
  const { data: b } = useQuery({
    queryKey: ["store-connections", "balance", c.id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("store_balance", { _connection: c.id });
      if (error) throw error;
      return (data as Balance[])[0] ?? null;
    },
  });
  const { data: tiers = [] } = useQuery({ queryKey: ["store-tiers"], queryFn: async () => ((await supabase.from("store_credit_tiers").select("*").eq("active", true).order("sort")).data ?? []) as Tier[] });
  const left = b ? (b.plan_left ?? 0) + b.extra : null;
  return (
    <section aria-label="Design credits" className="rounded-lg border p-4">
      {b && <p><b>{left!.toLocaleString()} design credits left.</b> {left === 0 && "Customers can plan a room, but not make pictures until you add credits."}</p>}
      {b?.plan_name && <p className="text-sm">{b.plan_name} until {new Date(b.plan_until!).toLocaleDateString()}{`: ${(b.plan_left ?? 0).toLocaleString()} left this month, plus ${b.extra.toLocaleString()} that don't expire`}</p>}
      {tiers.length > 0 && <ul className="mt-2 text-sm">{tiers.map((t) => <li key={t.id}>{tierText(t)}</li>)}</ul>}
      {tiers.length > 0 && <p className="mt-1 text-xs text-muted-foreground">Prices plus VAT. Monthly credits start fresh each month. Free and extra credits don't expire. One customer can use up to 35 credits a day, plus one video if you allow it.</p>}
      <p className="mt-2 text-sm">To add credits, write to <a className="underline" href={`mailto:monica@mockupstudio.io?subject=${encodeURIComponent(`Design credits for ${c.domain}`)}`}>monica@mockupstudio.io</a>.</p>
    </section>
  );
}

/** How products look on walls: made with the shop's credits, shown to customers only once the owner approves. */
function Pieces({ c }: { c: Connection }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const SIZE = 12;
  const { data: cost } = useQuery({ queryKey: ["store-cost"], queryFn: async () => ((await supabase.from("store_credit_costs").select("credits").eq("fn", "make-product-piece").maybeSingle()).data?.credits ?? null) as number | null });
  const { data } = useQuery({
    queryKey: ["store-products", c.id, page],
    queryFn: async () => {
      const [list, made] = await Promise.all([
        supabase.from("shop_products").select("id, name, image_urls, metadata", { count: "exact" }).eq("connection_id", c.id).neq("metadata->>gone", "true").order("name").range(page * SIZE, page * SIZE + SIZE - 1),
        supabase.rpc("my_store_pieces", { _connection: c.id }),
      ]);
      if (list.error || made.error) throw list.error ?? made.error;
      const rows = made.data as PieceRow[];
      const signed = await signAssets(supabase, rows.map((r) => ({ key: { category: "sofa", shape: "x", view: 0 }, pieceUrl: r.image_url, referenceUrl: r.image_url, width: 1024, height: 1024, approved: true })));
      return { products: list.data as Product[], total: list.count ?? 0, pieces: rows.map((r, i) => ({ ...r, image_url: signed[i].pieceUrl })) };
    },
  });
  const run = async (id: string, work: () => Promise<void>) => {
    setBusy(id);
    try { await work(); } catch (e) { toast({ title: "That didn't work", description: (e as Error).message, variant: "destructive" }); }
    setBusy(null);
    void qc.invalidateQueries({ queryKey: ["store-products", c.id] });
    void qc.invalidateQueries({ queryKey: ["store-connections"] });
  };
  const decide = (fn: "approve_store_piece" | "reject_store_piece", r: PieceRow) => run(`${r.product_id}:${r.view}`, async () => {
    const { error } = await supabase.rpc(fn, { _product: r.product_id, _category: r.category, _view: r.view });
    if (error) throw new Error(error.message);
  });
  if (!data) return null;
  const pages = Math.ceil(data.total / SIZE);
  return (
    <section aria-label="Your products on walls">
      <h3 className="font-semibold">Your products on walls</h3>
      <p className="text-sm text-muted-foreground">Until you approve a product's picture, customers see a similar piece in its place. Each picture costs {cost ?? "some"} credits. The front is enough for most walls.</p>
      <ul className="mt-3 grid gap-3 md:grid-cols-2">
        {data.products.map((p) => (
          <li key={p.id} className="rounded-lg border p-3">
            <div className="flex items-center gap-3">
              {p.image_urls?.[0] && <img src={p.image_urls[0]} alt="" className="h-14 w-14 rounded object-cover" />}
              <div><b className="text-sm">{p.name}</b><p className="text-xs text-muted-foreground">{p.metadata.kind}{p.metadata.size_cm ? ` · ${p.metadata.size_cm.w} × ${p.metadata.size_cm.d}${p.metadata.size_cm.h ? ` × ${p.metadata.size_cm.h}` : ""} cm` : " · no size"}</p></div>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {SIDES.map(([view, label]) => {
                const spec = pieceOf(p, view);
                const row = data.pieces.find((r) => r.product_id === p.id && r.view === view && r.category === spec?.key.category);
                const id = `${p.id}:${view}`;
                if (!spec || !p.image_urls?.length) return view === 0 ? <span key={view} className="text-xs">{spec ? "Needs a photo first" : "Shown as a similar piece"}</span> : null;
                if (row) return (
                  <figure key={view} className="w-28 text-center text-xs">
                    <img src={row.image_url} alt={`${p.name}, ${label.toLowerCase()}`} className="h-28 w-28 rounded bg-muted object-contain" />
                    <figcaption>{label} · {row.approved ? "live" : "waiting for you"}</figcaption>
                    {!row.approved && <Button size="sm" className="mt-1 h-7 w-full" disabled={!!busy} onClick={() => void decide("approve_store_piece", row)}>Approve</Button>}
                    <button type="button" className="mt-1 underline" disabled={!!busy} onClick={() => void decide("reject_store_piece", row)}>Remove</button>
                  </figure>
                );
                return <Button key={view} size="sm" variant="outline" disabled={!!busy} onClick={() => void run(id, async () => { await makeProductPiece(p.id, spec.key, spec.size); })}>{busy === id ? "Making…" : `Make ${label.toLowerCase()}`}</Button>;
              })}
            </div>
          </li>
        ))}
      </ul>
      {pages > 1 && <div className="mt-3 flex items-center gap-3 text-sm"><Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>{page + 1} of {pages}<Button size="sm" variant="outline" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</Button></div>}
    </section>
  );
}
