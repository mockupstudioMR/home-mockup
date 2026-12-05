import { createClient } from "npm:@supabase/supabase-js@2";
import { requireAdmin } from "../_shared/auth.ts";

/**
 * Publishes a prepared Generator PRO scene, not an AI segmentation service.
 * Every overlay MUST already be aligned, transparent and reviewed.
 * Inputs are storage object paths, never arbitrary remote URLs.
 */
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...headers, "Content-Type": "application/json" },
});
const BUCKET = "showroom-scene-assets";
const SIGN_SECONDS = 365 * 24 * 3600;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE = /^[a-zA-Z0-9/_-]+\.(?:png|webp|jpg|jpeg)$/;
const VIEWS = ["room", "wall_a", "wall_b", "wall_c", "wall_d"];

type LayerInput = {
  name: string;
  group: "furniture" | "walls" | "floor" | "lighting" | "decor";
  order: number;
  variations: string[];
  shadow?: string;
  /** Shown on the tab and the hotspot, e.g. "Sofa". Defaults to the name. */
  title?: string;
  /** Small previews, one per variation (full-canvas transparent layers make poor thumbnails). */
  thumbnails?: string[];
  /** Where the hotspot sits, in pixels of the scene image. Without it the layer has a tab only. */
  hotspot?: { x: number; y: number };
  /** A piece drawn at this box (scene pixels) instead of full-canvas images: its shadow and colours are cut to the box. */
  box?: { x: number; y: number; w: number; h: number };
};
/** The scene's own grade. Prepared walls are already graded, so they publish 100/100/100 (the renderer's default boosts saturation). */
type Grade = { brightness: number; contrast: number; saturation: number };
type RequestBody = {
  projectId: string; roomId: string; layoutId: string; view: string;
  backgroundPath: string; width: number; height: number; layers: LayerInput[];
  enhancements?: Grade;
};

/** A box must overlap the scene and have a real size; pieces may run off an edge (a curtain at the side). */
const validBox = (b: LayerInput["box"], width: number, height: number) =>
  !!b && [b.x, b.y, b.w, b.h].every(Number.isInteger) && b.w > 0 && b.h > 0 &&
  b.w <= width * 2 && b.h <= height * 2 && b.x < width && b.y < height && b.x + b.w > 0 && b.y + b.h > 0;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return json({ error: "POST required" }, 405);
  const caller = await requireAdmin(req, headers);
  if (caller instanceof Response) return caller;
  try {
    const body = await req.json() as RequestBody;
    if (!ID.test(body.projectId ?? "") || !ID.test(body.roomId ?? "") ||
      !body.layoutId || body.layoutId.length > 128 || !VIEWS.includes(body.view) ||
      !Number.isInteger(body.width) || !Number.isInteger(body.height) ||
      body.width < 128 || body.height < 128 || body.width > 4096 || body.height > 4096 ||
      !Array.isArray(body.layers) || body.layers.length < 1 || body.layers.length > 24) {
      return json({ error: "Invalid scene metadata; at least one real layer is required" }, 400);
    }
    const grade = body.enhancements;
    if (grade !== undefined && !(["brightness", "contrast", "saturation"] as const)
      .every(k => Number.isFinite(grade?.[k]) && grade[k] >= 50 && grade[k] <= 200)) {
      return json({ error: "Invalid enhancements: brightness, contrast and saturation between 50 and 200" }, 400);
    }
    const paths = [body.backgroundPath];
    const layers: Record<string, unknown> = {};
    for (const layer of body.layers) {
      if (!layer.name || !/^[a-zA-Z0-9_-]{1,64}$/.test(layer.name) ||
        layers[layer.name] || !Number.isFinite(layer.order) ||
        !Array.isArray(layer.variations) || layer.variations.length < 2 ||
        layer.variations.length > 20 ||
        !["furniture", "walls", "floor", "lighting", "decor"].includes(layer.group) ||
        (layer.title !== undefined && (typeof layer.title !== "string" || layer.title.length > 64)) ||
        (layer.thumbnails !== undefined && (!Array.isArray(layer.thumbnails) || layer.thumbnails.length !== layer.variations.length)) ||
        (layer.hotspot !== undefined && !(Number.isFinite(layer.hotspot?.x) && Number.isFinite(layer.hotspot?.y) &&
          layer.hotspot.x >= 0 && layer.hotspot.y >= 0 && layer.hotspot.x <= body.width && layer.hotspot.y <= body.height)) ||
        (layer.box !== undefined && !validBox(layer.box, body.width, body.height))) {
        return json({ error: "Invalid layer definition or duplicate layer name" }, 400);
      }
      paths.push(...layer.variations);
      if (layer.thumbnails) paths.push(...layer.thumbnails);
      if (layer.shadow) paths.push(layer.shadow);
    }
    if (paths.some(path => typeof path !== "string" || !SAFE.test(path) ||
      path.startsWith("/") || path.includes("..") || path.includes("//"))) {
      return json({ error: "Only relative PNG/WebP/JPEG storage paths are allowed" }, 400);
    }
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: room } = await db.from("rooms").select("id,project_id")
      .eq("id", body.roomId).eq("project_id", body.projectId).maybeSingle();
    if (!room) return json({ error: "Room does not belong to project" }, 404);

    // Validate the actual stored files before publishing. Do not publish a
    // manifest that points to nonexistent assets or an arbitrary external host.
    for (const path of new Set(paths)) {
      const index = path.lastIndexOf("/");
      const folder = index < 0 ? "" : path.slice(0, index);
      const name = path.slice(index + 1);
      const { data, error } = await db.storage.from(BUCKET).list(folder, { search: name, limit: 100 });
      if (error || !data?.some(item => item.name === name)) {
        return json({ error: `Missing prepared asset: ${path}` }, 422);
      }
    }
    // The bucket is private: the showroom viewer loads the manifest and its pictures by link, so hand it
    // long-lived signed links (a year) instead of public ones.
    const allPaths = [...new Set([body.backgroundPath, ...body.layers.flatMap((l) => [...l.variations, ...(l.thumbnails ?? []), ...(l.shadow ? [l.shadow] : [])])])];
    const { data: signedList, error: signError } = await db.storage.from(BUCKET).createSignedUrls(allPaths, SIGN_SECONDS);
    if (signError) throw signError;
    const signed = new Map((signedList ?? []).map((d) => [d.path, d.signedUrl]));
    const publicUrl = (path: string) => signed.get(path) ?? db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
    for (const layer of body.layers) {
      // Generator PRO supports direct URL variations in array mode.
      // The shadow is optional; all assets share the scene's pixel dimensions.
      const title = layer.title?.trim() || layer.name;
      layers[layer.name] = {
        title,
        group: layer.group,
        order: layer.order,
        visible: true,
        variations: layer.variations.map(publicUrl),
        ...(layer.thumbnails ? { thumbnails: layer.thumbnails.map(publicUrl) } : {}),
        ...(layer.shadow ? { shadow: publicUrl(layer.shadow) } : {}),
        ...(layer.box ? { box: { x: layer.box.x, y: layer.box.y, w: layer.box.w, h: layer.box.h } } : {}),
        // Generator PRO keys hotspots by id: every hotspot needs a unique one.
        ...(layer.hotspot ? { hotspot: { id: layer.name, title, visible: true, position: { x: Math.round(layer.hotspot.x), y: Math.round(layer.hotspot.y) } } } : {}),
      };
    }
    const manifest = {
      background: publicUrl(body.backgroundPath),
      imageSize: { width: body.width, height: body.height },
      layers,
      ...(grade ? { enhancements: { brightness: grade.brightness, contrast: grade.contrast, saturation: grade.saturation } } : {}),
    };
    const { data: latest, error: versionError } = await db.from("showroom_scenes")
      .select("version").eq("project_id", body.projectId).eq("room_id", body.roomId)
      .eq("layout_id", body.layoutId).eq("view", body.view)
      .order("version", { ascending: false }).limit(1);
    if (versionError) throw versionError;
    const version = (latest?.[0]?.version ?? 0) + 1;
    const manifestPath = `manifests/${body.projectId}/${body.roomId}/${encodeURIComponent(body.layoutId)}/${body.view}-v${version}.json`;
    const { error: uploadError } = await db.storage.from(BUCKET).upload(
      manifestPath, new Blob([JSON.stringify(manifest)], { type: "application/json" }),
      { contentType: "application/json", upsert: false },
    );
    if (uploadError) throw uploadError;
    const { data: saved, error: saveError } = await db.from("showroom_scenes").insert({
      project_id: body.projectId, room_id: body.roomId, layout_id: body.layoutId,
      view: body.view, manifest_url: (await db.storage.from(BUCKET).createSignedUrl(manifestPath, SIGN_SECONDS)).data?.signedUrl ?? publicUrl(manifestPath),
      assets_url: publicUrl(""), status: "ready", version,
    }).select("id,version,manifest_url").single();
    if (saveError) throw saveError;
    return json({ scene: saved, layerCount: body.layers.length });
  } catch (error) {
    console.error("[publish-showroom-scene]", error);
    return json({ error: error instanceof Error ? error.message : "Scene publish failed" }, 500);
  }
});
