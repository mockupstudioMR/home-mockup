import "../_shared/language.ts";
// Admin · the piece library (src/journey/library): one ready-made piece, made once.
//
// Takes a render of one simple 3D piece seen by the library's fixed camera and asks the picture model for the real
// piece in exactly that pose and size, photographed in neutral light grey (so the app can recolour it to anyone's
// moodboard), alone on a transparent background. The admin page shows it next to the render to approve or remake.
import { requireAdmin } from "../_shared/auth.ts";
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

type Body = {
  /** The 3D render of the piece (PNG data URL, square). */
  reference: string;
  /** What the piece is: "Curved sofa (Organic · armless)". */
  piece: string;
  /** Which side shows: "front", "left side", "right side", "back". */
  side?: string;
  /** Legs and frame: "light oak", "black metal" … */
  frame?: string;
  /** Extra words from the admin. */
  note?: string;
  /** A surface instead of furniture (src/journey/library/surfaceLibrary.ts): a floor or wall texture, or a door or
   *  window seen straight on. */
  kind?: "texture" | "opening";
};

// a floor or wall finish: the sketch is the app's drawn pattern of it, made a real, seamless photograph
const texturePrompt = (b: Body) => `This image is a simple grey drawing of a surface pattern: ${b.piece}.
Make it a real, high-resolution photograph of that material seen exactly straight on (no perspective, no angle), filling the whole square: EXACTLY the same pattern, layout and scale as the drawing (the same number of planks, blocks or tiles, in the same places), only real material, real grain and real texture.
It must tile seamlessly: its left edge continues into its right edge and its top into its bottom, with no seam, border, vignette or frame. Even, soft, shadowless light across the whole square, no reflections, no objects, no furniture, no people, no text, no watermark.${b.note ? `\n${b.note}` : ""}`;
// a door or window: the sketch is the 3D room's own, straight on
const openingPrompt = (b: Body) => `This image is a simple 3D sketch of ${b.piece}, seen exactly straight on.
Make it the real one, as a professional architectural photograph: EXACTLY the same shape, proportions, size and position in the frame as the sketch (it must line up with the sketch when laid over it), with its frame or casing, real materials and real detail. Painted parts: plain, even, warm white satin paint, so it can be recoloured. Glass: clear, showing soft bright daylight and a gentle green garden view.
Only the door or window itself, with its frame, on a fully transparent background: no wall, no floor, no curtains, no shadow, no other objects, nothing cut off by the frame. Soft even daylight. No text, no watermark.${b.note ? `\n${b.note}` : ""}`;

const prompt = (b: Body) => b.kind === "texture" ? texturePrompt(b) : b.kind === "opening" ? openingPrompt(b) : `This image is a simple grey 3D sketch of one piece of furniture: ${b.piece}, its ${b.side ?? "front"} towards the camera, seen from slightly above by a fixed orthographic camera.
Make it the real piece, as a professional studio product photograph: EXACTLY the same pose, angle, proportions, size and position in the frame as the sketch (it must line up with the sketch when laid over it), only real materials, real stitching and real form.
Upholstery and any fabric: light warm grey (about #D9D7D2), no pattern, no colour, so it can be recoloured, but a real fabric, not a smooth plastic surface: its fine natural weave visible up close, real seams, piping and stitching, soft folds and creases where cushions meet and where it is sat on, a little fullness and slump in the cushions. Legs, base and frame: ${b.frame ?? "light natural oak"}, with their real grain or finish.
Light: soft directional daylight from the upper left with natural falloff across the piece, gentle shade in folds, seams and under cushions, deeper shade where parts meet; no hard highlights, nothing clipped to white or black.
Only the piece itself on a fully transparent background: no floor, no studio backdrop, no wall, no rug, no shadow on the ground, no reflection, no other objects, nothing cut off by the frame. No text, no watermark.${b.note ? `\n${b.note}` : ""}`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "POST required" }, 405);
  const caller = await requireAdmin(req, corsHeaders);
  if (caller instanceof Response) return caller;
  try {
    const key = Deno.env.get("LOVABLE_API_KEY");
    if (!key) throw new Error("Missing LOVABLE_API_KEY");
    const b = (await req.json()) as Body;
    if (!b.reference?.startsWith("data:image/") || !b.piece) return json({ error: "reference (data URL) and piece are required" }, 400);
    const res = await fetchWithTimeout("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash-image",
        messages: [{ role: "user", content: [{ type: "text", text: prompt(b) }, { type: "image_url", image_url: { url: b.reference } }] }],
        modalities: ["image", "text"],
        hm: { background: b.kind === "texture" ? "opaque" : "transparent", size: "1024x1024", quality: "high" },
      }),
    }, 140_000);
    const detail = res.headers.get("x-hm-ai-detail") ?? undefined;
    if (res.status === 402 || /insufficient_quota|no credits/i.test(detail ?? "")) return json({ error: "The image AI account (OpenAI) is out of credits. Add credits to the OpenAI account, then try again.", detail }, 402);
    if (res.status === 429) return json({ error: "Rate limits exceeded, please try again later.", detail }, 429);
    if (!res.ok) return json({ error: `The image service answered ${res.status}.`, detail }, 502);
    const data = await res.json();
    const url: string | undefined = data?.choices?.[0]?.message?.images?.[0]?.image_url?.url;
    if (!url?.startsWith("data:image/")) return json({ error: "No picture came back. Try again." }, 503);
    return json({ imageUrl: url });
  } catch (e) {
    if (e instanceof UpstreamTimeoutError) return json({ error: e.message, retryable: true }, 504);
    console.error("[make-library-piece]", e);
    return json({ error: e instanceof Error ? e.message : "The piece could not be made." }, 500);
  }
});
