import "../_shared/language.ts";
// A shop product made into a piece-library piece (src/journey/library/productPieces.ts), so the walls show the real
// product as a layer exactly like the library's own pieces: sized by its outline box, its shadow drawn from its
// outline, Generator PRO's format. No AI per wall.
//
// Takes the 3D sketch of the piece at the library's fixed camera (made in the browser at the room piece's size) and
// the product's own photos, and asks the picture model for THIS product in exactly the sketch's pose, in its own
// colours and materials, alone on a transparent background. Stored in showroom_asset_library and the
// showroom-scene-assets bucket.
//
// Who sees it: a piece is made for the person whose wall needed it, under their own key
// ("product:<id>:<category>:<view>:<their id>", not approved: no one else can read it, the function hands them its
// links). Only an admin approving it (Admin › Piece library › Shop pieces) makes it the shared piece
// ("product:<id>:<category>:<view>", approved), which everyone then gets without a new picture. So no one can
// change what others see, and every product piece others see was checked by an admin.
//
// Cost: a piece made already (shared, or the person's own) is returned as it is, never billed twice. Each new
// picture first reserves a row (counted at once, so parallel calls can't slip past the limit); an attempt that fails
// keeps its row as "failed", so it still counts. At most DAILY_LIMIT attempts a person a day (admins: no limit);
// the count failing refuses (never fails open).
import { createClient } from "npm:@supabase/supabase-js@2";
import { isAdmin, requireUser } from "../_shared/auth.ts";
import { fetchWithTimeout, UpstreamTimeoutError } from "../_shared/http.ts";
import { MODELS, useModels } from "../_shared/aiModels.ts";
import { dataUrlOf, fetchImage } from "../_shared/safeImage.ts";

// a cut-out on a transparent background: GPT Image (see _shared/aiModels.ts)
// eslint-disable-next-line react-hooks/rules-of-hooks -- not a React hook: it maps model ids (see aiModels.ts)
useModels({ "google/gemini-2.5-flash-image": MODELS.cutout });

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

/** Keep in step with LIB_CAMERA and LIB_BUCKET in src/journey/library/pieceLibrary.ts and Category in showroom3d/library.ts. */
const CAMERA = "ortho-p20", BUCKET = "showroom-scene-assets";
const CATEGORIES = new Set(["sofa", "chair", "table", "side", "shelf", "console", "bed", "dining", "dchair", "desk", "media", "wardrobe", "bench", "lamp", "plant", "rug", "piano", "other"]);
const NAMES: Record<string, string> = { sofa: "sofa", chair: "armchair", table: "coffee table", side: "side table", shelf: "bookcase or shelf", console: "sideboard or console", bed: "bed", dining: "dining table", dchair: "dining chair", desk: "desk", media: "TV unit", wardrobe: "wardrobe", bench: "bench", lamp: "floor lamp", plant: "plant", rug: "rug", piano: "piano", other: "piece of furniture" };
const SIDES = new Map([[0, "front"], [90, "left side"], [180, "back"], [270, "right side"]]);
const ROW_CATEGORY: Record<string, string> = { lamp: "lighting", plant: "decor", rug: "floor" };
const DAILY_LIMIT = 40;
const MAX_SKETCH = 3_000_000;

type Body = { productId: string; category: string; view: number; reference?: string };

const prompt = (b: Body, name: string, about: string, photos: number) => `The FIRST image is a simple grey 3D sketch of one ${NAMES[b.category]}, its ${SIDES.get(b.view)} towards the camera, seen from slightly above by a fixed orthographic camera.
The other ${photos} image${photos === 1 ? " is a photo" : "s are photos"} of the real product to show: "${name}"${about ? ` (${about})` : ""}.
Make a professional studio product photograph of THIS EXACT PRODUCT from the photos: its own shape details, colours, fabric, wood, metal, legs, cushions and proportions as the photos show them, nothing invented, nothing restyled.
Place it in EXACTLY the pose, angle, size and position of the sketch (it must line up with the sketch when laid over it): the sketch gives the camera and the outline, the photos give everything about how the product looks.
Only the product itself on a fully transparent background: no floor, no wall, no rug, no shadow, no reflection, no props, no other objects, nothing cut off by the frame. Soft even daylight from the upper left. No text, no watermark.`;

/** A data URL's bytes, if it is a PNG of believable size (the app's own 1024 px sketch), else null. */
function sketchBytes(dataUrl: unknown): Uint8Array | null {
  if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/png;base64,") || dataUrl.length > MAX_SKETCH * 1.4) return null;
  try {
    const bin = atob(dataUrl.slice("data:image/png;base64,".length));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => out[i] === v);
    const w = (out[16] << 24) | (out[17] << 16) | (out[18] << 8) | out[19], h = (out[20] << 24) | (out[21] << 16) | (out[22] << 8) | out[23];
    return png && w >= 256 && w <= 2048 && h >= 256 && h <= 2048 ? out : null;
  } catch {
    return null;
  }
}
const bytesOfDataUrl = (u: string) => { const bin = atob(u.split(",")[1] ?? ""); const o = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) o[i] = bin.charCodeAt(i); return o; };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "POST required" }, 405);
  const caller = await requireUser(req, corsHeaders);
  if (caller instanceof Response) return caller;
  if (caller.kind !== "user") return json({ error: "Sign in to have a shop piece made." }, 401);
  let reserved: string | null = null;
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  try {
    const b = (await req.json()) as Body;
    if (!b || typeof b.productId !== "string" || !/^[0-9a-f-]{36}$/i.test(b.productId) || !CATEGORIES.has(b.category) || !SIDES.has(b.view)) {
      return json({ error: "productId, category and view (0, 90, 180 or 270) are required" }, 400);
    }
    const uid = caller.userId;
    const shared = `product:${b.productId}:${b.category}:${b.view}`, own = `${shared}:${uid}`;
    const found = async (key: string) => (await db.from("showroom_asset_library").select("id, image_paths, approved, style_tags, created_at").eq("camera_key", CAMERA).eq("asset_key", key).maybeSingle()).data;

    // made already: the shared piece (approved by an admin), or the person's own; never billed twice
    const sharedRow = await found(shared);
    if (sharedRow?.approved && (sharedRow.image_paths ?? []).length >= 2) return json({ asset: { pieceUrl: sharedRow.image_paths[0], referenceUrl: sharedRow.image_paths[1], shared: true }, made: false });
    if (sharedRow && !sharedRow.approved) return json({ error: "An admin withdrew this product's wall piece.", withdrawn: true }, 409);
    const ownRow = await found(own);
    if (ownRow && (ownRow.style_tags ?? []).includes("ready")) return json({ asset: { pieceUrl: ownRow.image_paths[0], referenceUrl: ownRow.image_paths[1], shared: false }, made: false });
    // an attempt still running; one older than 5 minutes was cut off (the function stopped): counted, key freed
    if (ownRow && Date.now() - Date.parse(ownRow.created_at) < 5 * 60_000) return json({ error: "This piece is being made already. Try again in a few minutes.", busy: true }, 409);
    if (ownRow) await db.from("showroom_asset_library").update({ asset_key: `failed:${ownRow.id}`, style_tags: ["product", `by:${uid}`, "failed"] }).eq("id", ownRow.id);

    // nothing made yet: the app draws the sketch only now (so a piece made already costs it nothing)
    if (b.reference === undefined) return json({ needsSketch: true });
    const sketch = sketchBytes(b.reference);
    if (!sketch) return json({ error: "reference must be the app's PNG sketch (256–2048 px)" }, 400);

    // the product: in the shared catalogue, or the caller's own (a pasted link)
    const { data: product } = await db.from("shop_products").select("id, name, shop_id, is_active, image_urls, ai_image_description, metadata, connection_id").eq("id", b.productId).maybeSingle();
    const admin = await isAdmin(caller);
    if (!product || (!product.is_active && product.shop_id !== uid && !admin)) return json({ error: "That product isn't available." }, 404);

    // reserve this attempt first (counted at once), then check the day's count including it
    const { data: slot, error: slotError } = await db.from("showroom_asset_library").insert({
      category: ROW_CATEGORY[b.category] ?? "furniture", room_type: "any", camera_key: CAMERA, asset_key: own, width: 1024, height: 1024,
      image_paths: ["pending", "pending"], shadow_path: null, style_tags: ["product", b.category, `by:${uid}`, "pending"], license_scope: "commercial", approved: false,
    }).select("id").single();
    if (slotError || !slot) return json({ error: "This piece is being made already. Try again in a few minutes.", busy: true }, 409);
    reserved = slot.id;
    if (!admin) {
      const since = new Date(Date.now() - 24 * 3600_000).toISOString();
      const { count, error } = await db.from("showroom_asset_library").select("id", { count: "exact", head: true }).contains("style_tags", [`by:${uid}`]).gte("created_at", since);
      if (error || count == null) { await db.from("showroom_asset_library").delete().eq("id", reserved); reserved = null; return json({ error: "Shop pieces can't be made just now. Please try again later." }, 503); }
      if (count > DAILY_LIMIT) { await db.from("showroom_asset_library").delete().eq("id", reserved); reserved = null; return json({ error: `You've had ${DAILY_LIMIT} shop pieces made today. More can be made tomorrow.`, limit: true }, 429); }
    }

    // a shop preparing its own products for its plugin pays with its own credits
    if (product.connection_id && product.shop_id === uid) {
      const { data: paid, error: payError } = await db.rpc("spend_connection_credits", { _connection: product.connection_id, _user: uid, _fn: "make-product-piece" });
      if (payError || paid !== "ok") {
        await db.from("showroom_asset_library").delete().eq("id", reserved);
        reserved = null;
        return json({ error: payError ? "Your credits couldn't be checked. Try again." : "Your shop has no design credits left." }, payError ? 503 : 402);
      }
    }

    // its photos, fetched safely and sent inline (some shops' image servers refuse other fetchers); up to 3
    const photos = (await Promise.all(((product.image_urls ?? []) as string[]).slice(0, 3).map(async (u) => { const im = await fetchImage(u, 6_000_000); return im ? dataUrlOf(im.bytes, im.type) : null; }))).filter((x): x is string => !!x);
    if (!photos.length) { await fail(); return json({ error: "That product's photos couldn't be loaded, so its piece can't be made." }, 422); }

    const meta = (product.metadata ?? {}) as Record<string, unknown>;
    const about = [typeof meta.kind === "string" ? meta.kind : "", Array.isArray(meta.materials) ? meta.materials.join(", ") : "", product.ai_image_description ?? ""].filter(Boolean).join("; ").replace(/[\r\n"]/g, " ").slice(0, 300);
    const res = await fetchWithTimeout("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${Deno.env.get("LOVABLE_API_KEY") ?? "direct"}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash-image",
        messages: [{ role: "user", content: [{ type: "text", text: prompt(b, String(product.name).replace(/[\r\n"]/g, " ").slice(0, 120), about, photos.length) }, { type: "image_url", image_url: { url: b.reference } }, ...photos.map((url) => ({ type: "image_url", image_url: { url } }))] }],
        modalities: ["image", "text"],
        hm: { background: "transparent", size: "1024x1024", quality: "high" },
      }),
    }, 110_000);
    const detail = res.headers.get("x-hm-ai-detail") ?? undefined;
    if (!res.ok) {
      await fail();
      if (res.status === 402) return json({ error: "The AI account is out of credits.", detail }, 402);
      if (res.status === 429) return json({ error: "Rate limits exceeded, please try again later.", detail }, 429);
      if (res.status === 503) return json({ error: "The picture service isn't set up (a provider key is missing).", detail }, 503);
      return json({ error: `The image service answered ${res.status}.`, detail }, 502);
    }
    const data = await res.json();
    const made: string | undefined = data?.choices?.[0]?.message?.images?.[0]?.image_url?.url;
    if (!made?.startsWith("data:image/")) { await fail(); return json({ error: "No picture came back. Try again." }, 503); }

    // stored like the library's own pieces: the piece and its sketch, then the person's row marked ready
    const dir = `library/${CAMERA}/product-${b.productId}-${b.category}-${b.view}`, stamp = `${uid.slice(0, 8)}-${Date.now().toString(36)}`;
    const put = async (name: string, bytes: Uint8Array) => {
      const path = `${dir}/${name}-${stamp}.png`;
      const { error } = await db.storage.from(BUCKET).upload(path, bytes, { contentType: "image/png", upsert: false });
      if (error) throw new Error(`The piece couldn't be stored: ${error.message}`);
      return db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl as string;
    };
    const pieceUrl = await put("piece", bytesOfDataUrl(made)), referenceUrl = await put("sketch", sketch);
    // only while the reservation is still this attempt's (one cut off as stuck meanwhile was renamed "failed:")
    const { data: saved, error } = await db.from("showroom_asset_library").update({ image_paths: [pieceUrl, referenceUrl], style_tags: ["product", b.category, `by:${uid}`, "ready"] }).eq("id", reserved).eq("asset_key", own).select("id");
    if (error) { await fail(); return json({ error: `The piece couldn't be saved: ${error.message}` }, 500); }
    reserved = null;
    return json({ asset: { pieceUrl, referenceUrl, shared: false }, made: true, ...(saved?.length ? {} : { unsaved: true }) });
  } catch (e) {
    await fail();
    if (e instanceof UpstreamTimeoutError) return json({ error: e.message, retryable: true }, 504);
    console.error("[make-product-piece]", e);
    return json({ error: e instanceof Error ? e.message : "The piece couldn't be made." }, 500);
  }

  /** The reserved attempt kept as failed (it still counts against the day's limit), freeing the key for a retry. */
  async function fail() {
    if (!reserved) return;
    const id = reserved;
    reserved = null;
    await db.from("showroom_asset_library").update({ asset_key: `failed:${id}`, style_tags: ["product", `by:${caller instanceof Response || caller.kind !== "user" ? "" : caller.userId}`, "failed"] }).eq("id", id);
  }
});
