import "../_shared/language.ts";
// A shop product made into a piece-library piece (src/journey/library/productPieces.ts), once per product and side,
// so the walls show the real product as a layer exactly like the library's own pieces: sized by its 3D box, its
// shadow drawn from its outline, Generator PRO's format. No AI per wall.
//
// Takes the 3D sketch of the piece at the library's fixed camera (made in the browser at the product's real size)
// and the product's own photos, and asks the picture model for THIS product in exactly the sketch's pose, in its own
// colours and materials, alone on a transparent background. Stored in showroom_asset_library (asset_key
// "product:<id>:<category>:<view>") and the showroom-scene-assets bucket, approved at once so the walls can use it;
// admins see every product piece in Admin › Sizes › Piece library and can withdraw or remake one.
// A piece already made is returned as it is (never billed twice). Each signed-in person can have at most
// DAILY_LIMIT new pieces made a day (admins: no limit).
import { createClient } from "npm:@supabase/supabase-js@2";
import { isAdmin, requireUser } from "../_shared/auth.ts";
import { fetchWithTimeout, UpstreamTimeoutError } from "../_shared/http.ts";
import { MODELS, useModels } from "../_shared/aiModels.ts";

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

/** Keep in step with LIB_CAMERA and LIB_BUCKET in src/journey/library/pieceLibrary.ts. */
const CAMERA = "ortho-p20", BUCKET = "showroom-scene-assets";
const DAILY_LIMIT = 40;
const ROW_CATEGORY: Record<string, string> = { lamp: "lighting", plant: "decor", rug: "floor" };
const SIDES: Record<number, string> = { 0: "front", 90: "left side", 180: "back", 270: "right side" };

type Body = {
  productId: string;
  /** The library category of the piece it stands for ("sofa", "dchair" …) and its side (0, 90, 180, 270). */
  category: string;
  view: number;
  /** The 3D sketch at the library's camera, at the product's size (PNG data URL, square). */
  reference: string;
  /** What the piece is in the room: "Curved sofa (Organic · armless)". */
  piece?: string;
};

const prompt = (b: Body, name: string, about: string, photos: number) => `The FIRST image is a simple grey 3D sketch of one piece of furniture (${b.piece ?? b.category}), its ${SIDES[b.view] ?? "front"} towards the camera, seen from slightly above by a fixed orthographic camera.
The other ${photos} image${photos === 1 ? " is a photo" : "s are photos"} of the real product to show: "${name}"${about ? ` (${about})` : ""}.
Make a professional studio product photograph of THIS EXACT PRODUCT from the photos: its own shape details, colours, fabric, wood, metal, legs, cushions and proportions as the photos show them, nothing invented, nothing restyled.
Place it in EXACTLY the pose, angle, size and position of the sketch (it must line up with the sketch when laid over it): the sketch gives the camera and the outline, the photos give everything about how the product looks.
Only the product itself on a fully transparent background: no floor, no wall, no rug, no shadow, no reflection, no props, no other objects, nothing cut off by the frame. Soft even daylight from the upper left. No text, no watermark.`;

const bytesOf = (dataUrl: string) => {
  const b64 = dataUrl.split(",")[1] ?? "";
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

/** A photo as a data URL, or null when it can't be loaded (or isn't an image, or is too big). */
async function inlined(url: string): Promise<string | null> {
  try {
    const r = await fetchWithTimeout(url, { headers: { "User-Agent": "Mozilla/5.0" } });
    const type = (r.headers.get("content-type") ?? "").split(";")[0];
    if (!r.ok || !/^image\/(jpeg|png|webp)$/.test(type)) return null;
    const buf = new Uint8Array(await r.arrayBuffer());
    if (buf.length > 6_000_000) return null;
    let bin = "";
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return `data:${type};base64,${btoa(bin)}`;
  } catch {
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "POST required" }, 405);
  const caller = await requireUser(req, corsHeaders);
  if (caller instanceof Response) return caller;
  try {
    const b = (await req.json()) as Body;
    if (!b?.productId || !/^[0-9a-f-]{36}$/i.test(b.productId) || !b.category || !/^[a-z]+$/.test(b.category) || !(b.view in SIDES)) {
      return json({ error: "productId, category and view (0, 90, 180 or 270) are required" }, 400);
    }
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const assetKey = `product:${b.productId}:${b.category}:${b.view}`;

    // made already: returned as it is, never billed twice
    const { data: have } = await db.from("showroom_asset_library").select("id, image_paths, approved").eq("camera_key", CAMERA).eq("asset_key", assetKey).maybeSingle();
    if (have && (have.image_paths ?? []).length >= 2) {
      if (!have.approved) return json({ error: "This product's piece was withdrawn by an admin.", withdrawn: true }, 409);
      return json({ asset: { id: have.id, pieceUrl: have.image_paths[0], referenceUrl: have.image_paths[1] }, made: false });
    }
    if (!b.reference?.startsWith("data:image/")) return json({ error: "reference (data URL) is required to make a new piece" }, 400);

    // the product: in the shared catalogue, or the caller's own (a pasted link)
    const { data: product } = await db.from("shop_products").select("id, name, shop_id, is_active, image_urls, ai_image_description, metadata").eq("id", b.productId).maybeSingle();
    const admin = await isAdmin(caller);
    const uid = caller.kind === "user" ? caller.userId : null;
    if (!product || (!product.is_active && product.shop_id !== uid && !admin)) return json({ error: "That product isn't available." }, 404);
    // its photos, sent inline (some shops' image servers refuse other fetchers); up to 3, at most 6 MB each
    const photos = (await Promise.all(((product.image_urls ?? []) as string[]).filter((u) => /^https:\/\//.test(u)).slice(0, 3).map(inlined))).filter((x): x is string => !!x);
    if (!photos.length) return json({ error: "That product's photos couldn't be loaded, so its piece can't be made." }, 422);

    // at most DAILY_LIMIT new pieces a day per person (each is a billed picture)
    if (!admin && uid) {
      const since = new Date(Date.now() - 24 * 3600_000).toISOString();
      const { count } = await db.from("showroom_asset_library").select("id", { count: "exact", head: true }).contains("style_tags", [`by:${uid}`]).gte("created_at", since);
      if ((count ?? 0) >= DAILY_LIMIT) return json({ error: `You've had ${DAILY_LIMIT} shop pieces made today. More can be made tomorrow.`, limit: true }, 429);
    }

    const meta = (product.metadata ?? {}) as Record<string, unknown>;
    const about = [typeof meta.kind === "string" ? meta.kind : "", Array.isArray(meta.materials) ? meta.materials.join(", ") : "", product.ai_image_description ?? ""].filter(Boolean).join("; ").slice(0, 300);
    const res = await fetchWithTimeout("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${Deno.env.get("LOVABLE_API_KEY") ?? "direct"}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash-image",
        messages: [{ role: "user", content: [{ type: "text", text: prompt(b, product.name, about, photos.length) }, { type: "image_url", image_url: { url: b.reference } }, ...photos.map((url) => ({ type: "image_url", image_url: { url } }))] }],
        modalities: ["image", "text"],
        hm: { background: "transparent", size: "1024x1024", quality: "high" },
      }),
    }, 140_000);
    const detail = res.headers.get("x-hm-ai-detail") ?? undefined;
    if (res.status === 402) return json({ error: "The AI account is out of credits.", detail }, 402);
    if (res.status === 429) return json({ error: "Rate limits exceeded, please try again later.", detail }, 429);
    if (res.status === 503) return json({ error: "The picture service isn't set up (a provider key is missing).", detail }, 503);
    if (!res.ok) return json({ error: `The image service answered ${res.status}.`, detail }, 502);
    const data = await res.json();
    const made: string | undefined = data?.choices?.[0]?.message?.images?.[0]?.image_url?.url;
    if (!made?.startsWith("data:image/")) return json({ error: "No picture came back. Try again." }, 503);

    // stored like the library's own pieces: the piece and its sketch, then its row (approved: the walls use it)
    const dir = `library/${CAMERA}/product-${b.productId}-${b.category}-${b.view}`, stamp = Date.now().toString(36);
    const put = async (name: string, dataUrl: string) => {
      const path = `${dir}/${name}-${stamp}.png`;
      const { error } = await db.storage.from(BUCKET).upload(path, bytesOf(dataUrl), { contentType: "image/png", upsert: true });
      if (error) throw new Error(`The piece couldn't be stored: ${error.message}`);
      return db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl as string;
    };
    const pieceUrl = await put("piece", made), referenceUrl = await put("sketch", b.reference);
    const row = {
      category: ROW_CATEGORY[b.category] ?? "furniture", room_type: "any", camera_key: CAMERA, asset_key: assetKey, width: 1024, height: 1024,
      image_paths: [pieceUrl, referenceUrl], shadow_path: null, style_tags: ["product", b.category, ...(uid ? [`by:${uid}`] : [])],
      license_scope: "commercial", approved: true,
    };
    const { data: saved, error } = await db.from("showroom_asset_library").upsert(row, { onConflict: "room_type,camera_key,asset_key,width,height" }).select("id").single();
    if (error || !saved) return json({ error: `The piece couldn't be saved: ${error?.message ?? "no row came back"}` }, 500);
    return json({ asset: { id: saved.id, pieceUrl, referenceUrl }, made: true });
  } catch (e) {
    if (e instanceof UpstreamTimeoutError) return json({ error: e.message, retryable: true }, 504);
    console.error("[make-product-piece]", e);
    return json({ error: e instanceof Error ? e.message : "The piece couldn't be made." }, 500);
  }
});
