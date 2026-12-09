// "3D walk": a photoreal video walk through the room, made by Google's video model (Veo, through the Gemini API)
// from the confirmed wall pictures. One clip per turn between two neighbouring walls: the first wall's picture is
// the clip's first frame, the next wall's picture its last frame, so the camera turns from one to the other and
// every piece stays where (and how big) the confirmed pictures show it.
//
// Two actions, so no call runs longer than a few seconds:
//   { action: "start", from, to, fromWall, toWall, room: { w, l, h }, style? } → { operation }
//   { action: "poll", operation }                                             → { done, url? }
// The finished clip is copied into design-images (the caller's folder), because Google's link needs the API key.
//
// Secrets: GEMINI_API_KEY (required). TOUR_VIDEO_MODEL picks another Veo model without a redeploy
// (default veo-3.1-generate-preview; veo-3.1-fast-generate-preview is cheaper).
import { createClient } from "npm:@supabase/supabase-js@2";
import { requireUser } from "../_shared/auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const API = "https://generativelanguage.googleapis.com/v1beta";

/** A picture as the video model takes it: its bytes in base64, with its type. */
async function frame(url: string) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`picture ${r.status}`);
  const mimeType = (r.headers.get("content-type") ?? "image/jpeg").split(";")[0];
  const bytes = new Uint8Array(await r.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { bytesBase64Encoded: btoa(bin), mimeType };
}

const promptFor = (b: { fromWall?: string; toWall?: string; room?: { w?: number; l?: number; h?: number }; style?: string }) => {
  const r = b.room ?? {};
  const size = r.w && r.l ? ` The room is ${r.w.toFixed(2)} m by ${r.l.toFixed(2)} m${r.h ? ` with a ${r.h.toFixed(2)} m ceiling` : ""}: keep that real scale, furniture at its true size against it.` : "";
  return `A real, photorealistic walkthrough video of this ${b.style ? `${b.style} ` : ""}room, filmed on a cinema camera on a gimbal at eye height (1.5 m). The camera turns slowly and smoothly from wall ${b.fromWall ?? "A"} (the first picture) to wall ${b.toWall ?? "B"} (the last picture), like an interior photographer's walkthrough.${size} Keep every piece of furniture, rug, lamp, door and window exactly as in the pictures: the same place, size, shape, material and colour. Add nothing, remove nothing. Natural soft daylight, real soft shadows, real fabric, wood and stone, gentle lens depth of field. No people, no text, no music, only quiet room sound.`;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const caller = await requireUser(req, corsHeaders);
  if (caller instanceof Response) return caller;
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  const key = Deno.env.get("GEMINI_API_KEY");
  if (!key) return json({ error: "The 3D walk needs the GEMINI_API_KEY secret (Google AI Studio) on the functions." }, 503);
  const model = Deno.env.get("TOUR_VIDEO_MODEL") || "veo-3.1-generate-preview";

  try {
    const body = await req.json();
    if (body.action === "start") {
      if (!body.from || !body.to) return json({ error: "from and to pictures are required" }, 400);
      const [first, last] = await Promise.all([frame(body.from), frame(body.to)]);
      const r = await fetch(`${API}/models/${model}:predictLongRunning`, {
        method: "POST",
        headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
        body: JSON.stringify({
          instances: [{ prompt: promptFor(body), image: first, lastFrame: last }],
          parameters: { aspectRatio: "16:9", durationSeconds: 8, resolution: "1080p", personGeneration: "allow_adult" },
        }),
      });
      const data = await r.json().catch(() => ({}));
      if (r.status === 429) return json({ error: "The video AI is busy. Try again in a minute." }, 429);
      if (!r.ok || !data.name) return json({ error: `The video could not be started (${r.status}): ${data.error?.message ?? "no answer"}` }, 502);
      return json({ operation: data.name });
    }

    if (body.action === "poll") {
      const op = String(body.operation ?? "");
      if (!/^models\/[\w.-]+\/operations\/[\w-]+$/.test(op)) return json({ error: "operation is required" }, 400);
      const r = await fetch(`${API}/${op}`, { headers: { "x-goog-api-key": key } });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) return json({ error: `The video could not be checked (${r.status})` }, 502);
      if (!data.done) return json({ done: false });
      if (data.error) return json({ done: true, error: data.error.message ?? "The video could not be made." });
      const res = data.response?.generateVideoResponse;
      const uri: string | undefined = res?.generatedSamples?.[0]?.video?.uri;
      if (!uri) return json({ done: true, error: res?.raiMediaFilteredReasons?.[0] ?? "The video AI gave no video." });
      const v = await fetch(uri, { headers: { "x-goog-api-key": key }, redirect: "follow" });
      if (!v.ok) return json({ done: true, error: `The video could not be downloaded (${v.status})` }, 502);
      const bytes = new Uint8Array(await v.arrayBuffer());
      const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
      const folder = caller.kind === "user" ? caller.userId : "service";
      const path = `${folder}/tour-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.mp4`;
      const up = await sb.storage.from("design-images").upload(path, bytes, { contentType: "video/mp4", upsert: false });
      if (up.error) return json({ done: true, error: `The video could not be saved: ${up.error.message}` }, 500);
      return json({ done: true, url: sb.storage.from("design-images").getPublicUrl(path).data.publicUrl });
    }

    return json({ error: "action must be start or poll" }, 400);
  } catch (e) {
    return json({ error: (e as Error).message || "The 3D walk failed." }, 500);
  }
});
