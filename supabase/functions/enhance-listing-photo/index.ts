import "../_shared/language.ts";
import { z } from "npm:zod@3";
import { requireUser } from "../_shared/auth.ts";
import { MODELS, useModels } from "../_shared/aiModels.ts";

// which model does this function's work (see _shared/aiModels.ts): GPT Image, direct to OpenAI
useModels({ "listing-photo": MODELS.edit });

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const Body = z.object({
  image: z.string().regex(/^data:image\/(png|jpe?g|webp);base64,/).max(14_000_000),
  room: z.string().max(60).optional(),
});

const PROMPT = (room?: string) => `Retouch this real estate listing photo${room ? ` of a ${room}` : ""} into a bright, professional showroom-quality shot.
Keep the room exactly as it is: same layout, walls, windows, floor, furniture, fixtures and camera angle. Do not add, remove or move anything structural or any furniture.
Do: balance the lighting (soft, even, natural daylight; lift dark corners; tame blown-out windows), correct white balance and colours to look true and warm-neutral, straighten verticals slightly if tilted, remove clutter and small loose objects (cables, bags, papers, bins, personal items, stains, marks), clean and tidy visible surfaces, and make any view through windows clean and bright.
The result must look like a real photograph, not a rendering.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const caller = await requireUser(req, corsHeaders);
  if (caller instanceof Response) return caller;

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Please upload a JPG, PNG or WebP photo under 10 MB." }, 400);
  const { image, room } = parsed.data;

  // routed directly to OpenAI by aiModels.ts; no Lovable credits are used
  const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${Deno.env.get("LOVABLE_API_KEY") ?? ""}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "listing-photo",
      messages: [{ role: "user", content: [{ type: "text", text: PROMPT(room) }, { type: "image_url", image_url: { url: image } }] }],
      modalities: ["image", "text"],
      hm: { quality: "high" },
    }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    console.error("[enhance-listing-photo]", res.status, detail.slice(0, 500));
    if (res.status === 402) return json({ error: "The AI account is out of credit. Add credit to your OpenAI account and try again." }, 402);
    if (res.status === 429) return json({ error: "Too many photos at once. Wait a minute and try again." }, 429);
    if (res.status === 503) return json({ error: "Photo cleanup isn't set up: the OpenAI key is missing." }, 503);
    return json({ error: "We couldn't clean up this photo. Try again or use another photo." }, 502);
  }
  const data = await res.json();
  const url: string | undefined = data?.choices?.[0]?.message?.images?.[0]?.image_url?.url
    ?? (data?.data?.[0]?.b64_json ? `data:image/jpeg;base64,${data.data[0].b64_json}` : undefined);
  if (!url) return json({ error: "We couldn't clean up this photo. Try again or use another photo." }, 502);
  return json({ image: url });
});
