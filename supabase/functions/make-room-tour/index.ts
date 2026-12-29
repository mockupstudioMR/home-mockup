// "3D walk": a photoreal video walk through the room, made by Google's video model (Veo, through the Gemini API)
// from the confirmed wall pictures. One clip per turn between two neighbouring walls: the first wall's picture is
// the clip's first frame, the next wall's picture its last frame, so the camera turns from one to the other and
// every piece stays where (and how big) the confirmed pictures show it.
//
// Two actions, so no call runs long:
//   { action: "start", from, to, fromWall, toWall, room: { w, l, h }, style? } → { operation } (or { url })
//   { action: "poll", operation }                                             → { done, url? }
// The finished clip is copied into design-images (the caller's folder), because Google's link needs the API key.
//
// Which model: Google retires video model ids (veo-3.1-generate-preview was shut down on 22 Oct 2026), so the
// function asks the API which video models this key can use and takes the best (_shared/videoModel.ts): Veo 3.1+
// through predictLongRunning, else Gemini Omni Flash through the Interactions API, else an older Veo. A model that
// answers "not found" is skipped for the next one.
//
// Secrets: GEMINI_API_KEY (required). TOUR_VIDEO_MODEL puts one listed model first without a redeploy.
import { createClient } from "npm:@supabase/supabase-js@2";
import { requireUser, type AuthedCaller } from "../_shared/auth.ts";
import { claimOnce, clipsOf, isShopper } from "../_shared/storeOnce.ts";
import { MODELS } from "../_shared/aiModels.ts";
import { fileIdOf, modelGone, omniVideo, pickVideoModels, type ListedModel, type VideoModel } from "../_shared/videoModel.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const API = "https://generativelanguage.googleapis.com/v1beta";

/** Every model this key can use (ListModels, all pages). */
async function listModels(key: string): Promise<ListedModel[]> {
  const out: ListedModel[] = [];
  let page = "";
  for (let i = 0; i < 10; i++) {
    const r = await fetch(`${API}/models?pageSize=1000${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`, { headers: { "x-goog-api-key": key } });
    if (!r.ok) break;
    const d = await r.json().catch(() => ({}));
    out.push(...((d.models ?? []) as ListedModel[]));
    if (!d.nextPageToken) break;
    page = d.nextPageToken;
  }
  return out;
}

/** The clip saved in design-images, in the caller's folder; its public address. */
async function saveClip(bytes: Uint8Array, caller: { kind: string; userId?: string }) {
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const folder = caller.kind === "user" ? caller.userId : "service";
  const path = `${folder}/tour-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.mp4`;
  const up = await sb.storage.from("design-images").upload(path, bytes, { contentType: "video/mp4", upsert: false });
  if (up.error) throw new Error(`The video could not be saved: ${up.error.message}`);
  return sb.storage.from("design-images").getPublicUrl(path).data.publicUrl;
}

const fromBase64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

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

/** One turn of the walk, from one wall's picture to the next's. */
type Turn = { from: string; to: string } & Parameters<typeof promptFor>[0];

const promptFor = (b: { fromWall?: string; toWall?: string; room?: { w?: number; l?: number; h?: number }; style?: string }) => {
  const r = b.room ?? {};
  const size = r.w && r.l ? ` The room is ${r.w.toFixed(2)} m by ${r.l.toFixed(2)} m${r.h ? ` with a ${r.h.toFixed(2)} m ceiling` : ""}: keep that real scale, furniture at its true size against it.` : "";
  return `A real, photorealistic walkthrough video of this ${b.style ? `${b.style} ` : ""}room, filmed on a cinema camera on a gimbal at eye height (1.5 m). The camera turns slowly and smoothly from wall ${b.fromWall ?? "A"} (the first picture) to wall ${b.toWall ?? "B"} (the last picture), like an interior photographer's walkthrough.${size} Keep every piece of furniture, rug, lamp, door and window exactly as in the pictures: the same place, size, shape, material and colour. Add nothing, remove nothing. Natural soft daylight, real soft shadows, real fabric, wood and stone, gentle lens depth of field. No people, no text, no music, only quiet room sound.`;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const auth = await requireUser(req, corsHeaders, { charge: "self" });
  if (auth instanceof Response) return auth;
  const caller: AuthedCaller = auth;
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  const secret = Deno.env.get("GEMINI_API_KEY");
  if (!secret) return json({ error: "The 3D walk needs the GEMINI_API_KEY secret (Google AI Studio) on the functions." }, 503);
  const key: string = secret;
  const wanted = Deno.env.get("TOUR_VIDEO_MODEL") || undefined;

  try {
    const body = await req.json();
    // in a shop: the whole walk is paid once per shopper, a clip made already comes back as it is, and one that fails
    // may be tried once more. `go` makes the clip; on the main site that is all there is
    if (body.action === "start") {
      if (!body.from || !body.to) return json({ error: "from and to pictures are required" }, 400);
      const turn = `${body.fromWall ?? ""}${body.toWall ?? ""}`;
      if (!/^(AB|BC|CD|DA)$/.test(turn) && (await isShopper(caller))) return json({ error: "The walk goes from one wall to the next." }, 400);
      const once = await claimOnce(caller, "video", "make-room-tour", corsHeaders);
      if (once.refused) return once.refused;
      if (!once.inStore) return await start(body);
      const clips = clipsOf(caller);
      const had = await clips.start(turn);
      if (had.url) return json({ url: had.url });
      if (had.operation) return json({ operation: had.operation });
      if (had.busy) return json({ error: "This part of the video is being made already. Look again in a few minutes.", busy: true }, 409);
      if (!had.go) return json({ error: "This part of the video couldn't be made." }, 409);
      let res: Response | null = null;
      try {
        res = await start(body);
        return res;
      } finally {
        const d = res?.ok ? await res.clone().json() as { url?: string; operation?: string } : {};
        await clips.set({ turn, state: d.url ? "done" : d.operation ? "running" : "failed", value: d.url ?? d.operation });
      }
    }
    if (body.action === "poll") {
      if (!(await isShopper(caller))) return await poll(body);
      const clips = clipsOf(caller), operation = String(body.operation ?? "");
      if (!(await clips.set({ operation, state: "check" }))) return json({ error: "That video isn't yours." }, 404);
      const res = await poll(body);
      const d = await res.clone().json().catch(() => ({})) as { done?: boolean; url?: string };
      if (d.done) await clips.set({ operation, state: d.url ? "done" : "failed", value: d.url });
      return res;
    }
    return json({ error: "action must be start or poll" }, 400);
  } catch (e) {
    return json({ error: (e as Error).message || "The 3D walk failed." }, 500);
  }

  async function start(body: Turn): Promise<Response> {
    const [first, last] = await Promise.all([frame(body.from), frame(body.to)]);
    const listed = await listModels(key);
    // ListModels unreadable: the default video model (aiModels.ts) is tried as it is
    const models: VideoModel[] = listed.length ? pickVideoModels(listed, wanted) : [{ id: MODELS.video.replace(/^google\//, ""), api: "omni" }];
    if (!models.length) return json({ error: "No video model is available to this Gemini API key (ListModels lists no Veo or Omni model)." }, 502);
    const tried: string[] = [];
    for (const m of models) {
      if (m.api === "veo") {
        const r = await fetch(`${API}/models/${m.id}:predictLongRunning`, {
          method: "POST",
          headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
          body: JSON.stringify({
            instances: [{ prompt: promptFor(body), image: first, lastFrame: last }],
            parameters: { aspectRatio: "16:9", durationSeconds: 8, resolution: "1080p", personGeneration: "allow_adult" },
          }),
        });
        const data = await r.json().catch(() => ({}));
        if (r.status === 429) return json({ error: "The video AI is busy. Try again in a minute." }, 429);
        if (modelGone(r.status, data.error?.message)) { tried.push(m.id); continue; }
        if (!r.ok || !data.name) return json({ error: `The video could not be started (${m.id}, ${r.status}): ${data.error?.message ?? "no answer"}` }, 502);
        return json({ operation: data.name, model: m.id });
      }
      // Gemini Omni Flash: both pictures as the first and last frame, the video as a Google-hosted file
      const r = await fetch(`${API}/interactions`, {
        method: "POST",
        headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: m.id,
          input: [
            { type: "image", data: first.bytesBase64Encoded, mime_type: first.mimeType },
            { type: "image", data: last.bytesBase64Encoded, mime_type: last.mimeType },
            { type: "text", text: `[# Sources <FIRST_FRAME>@Image1 <LAST_FRAME>@Image2] ${promptFor(body)} The video starts exactly on <FIRST_FRAME> and ends exactly on <LAST_FRAME>.` },
          ],
          response_format: { type: "video", aspect_ratio: "16:9", resolution: "1080p", delivery: "uri" },
          // a video sent back as a Google-hosted link must be stored (Google answers 400 "store=true is required" otherwise)
          background: false, store: true, stream: false,
        }),
      });
      const data = await r.json().catch(() => ({}));
      if (r.status === 429) return json({ error: "The video AI is busy. Try again in a minute." }, 429);
      if (modelGone(r.status, data.error?.message)) { tried.push(m.id); continue; }
      if (!r.ok) return json({ error: `The video could not be started (${m.id}, ${r.status}): ${data.error?.message ?? "no answer"}` }, 502);
      const v = omniVideo(data);
      if (v?.data) return json({ url: await saveClip(fromBase64(v.data), caller), model: m.id });
      const id = v?.uri ? fileIdOf(v.uri) : null;
      if (!id) return json({ error: `The video AI (${m.id}) gave no video.` }, 502);
      return json({ operation: `files/${id}`, model: m.id });
    }
    return json({ error: `The video could not be started: Google no longer offers ${tried.join(", ")}.` }, 502);
  }

  async function poll(body: { operation?: string }): Promise<Response> {
    const op = String(body.operation ?? "");
    // an Omni clip: a Google-hosted file, ready once ACTIVE
    if (/^files\/[\w-]+$/.test(op)) {
      const r = await fetch(`${API}/${op}`, { headers: { "x-goog-api-key": key } });
      const f = await r.json().catch(() => ({}));
      if (!r.ok) return json({ error: `The video could not be checked (${r.status})` }, 502);
      if (f.state === "FAILED") return json({ done: true, error: f.error?.message ?? "The video could not be made." });
      if (f.state && f.state !== "ACTIVE") return json({ done: false });
      const v = await fetch(`${API}/${op}:download?alt=media`, { headers: { "x-goog-api-key": key }, redirect: "follow" });
      if (!v.ok) return json({ done: true, error: `The video could not be downloaded (${v.status})` }, 502);
      return json({ done: true, url: await saveClip(new Uint8Array(await v.arrayBuffer()), caller) });
    }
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
    return json({ done: true, url: await saveClip(new Uint8Array(await v.arrayBuffer()), caller) });
  }
});
