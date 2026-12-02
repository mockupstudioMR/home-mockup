# Leaving Lovable

Status, December 2026: Lovable's AI credits ran out. The app's AI no longer needs Lovable; the backend still does.

## Where the AI credits went

There is no usage log, so this is counted from the code (calls per person, per room):

| What | AI calls | Model | Cost |
|---|---|---|---|
| Wall pictures (`wallScenes/runner.ts` → `generate-wall-scene`), 5 pictures (walls A–D + whole room) | per picture: 1 photo + 1 empty room + 2 alternatives for every piece, floor and rug (≈ 12–16 image calls), each up to 3 attempts on errors and 2 if the alternative drifts; plus segmentation of every image | photo `gpt-image-2.5-sunburst`, edits `gpt-image-2.5-flare`, segmentation `gemini-3.8-flash` | by far the largest: ≈ 60–80 image calls a room |
| Remakes | every outdated picture was remade automatically when the walls step opened: a room change or a raised `PICTURE_VERSION` remade every room that was opened | as above | doubled or tripled the above (PICTURE_VERSION went 19 → 21 in late November) |
| Room preview, refinements (`generate-design`) | 1 per preview / change | `gpt-image-2.5-sunburst` | medium |
| Reading plans, styles, walls, items, moodboards, layouts | several per journey | `gemini-3.8-flash` (layouts that fail checks: `gemini-4-argon`) | small per call |
| Shop and retailer posts, scenes, cut-outs | per post / product | posts `gemini-3-pro-image`, cut-outs `gpt-image-2.5-flare` | per retailer use |

Changes (Dec 2026):
- **No more silent remakes.** The walls step makes only pictures that were never finished. Outdated and failed ones are remade when the person presses "Make it again".
- **No Lovable fallback.** Before, every call that failed directly (a missing key, an OpenAI organisation not verified for GPT Image, a quota error) was sent again through Lovable, spending Lovable credits. A call can no longer reach Lovable unless the secret `ALLOW_LOVABLE_AI=1` is set.

## AI: done in code (`supabase/functions/_shared/aiModels.ts`)

- Every model is a Google or OpenAI model, called directly. The shop-post pictures moved from `bytedance/seedream-5-pro` (Lovable-only) to `gemini-3-pro-image` (Nano Banana Pro).
- A call whose provider has no key answers 503: "AI is not set up: the function secret … is missing".
- WhatsApp quiz: Twilio is called directly (`twilioFetch` in `_shared/whatsappQuiz.ts`), not through Lovable's Twilio connector.

## To do by hand (needs access to the backend)

1. **Function secrets** (Lovable Cloud → Secrets, later your own Supabase → Edge Functions → Secrets):
   - `GEMINI_API_KEY`: from Google AI Studio, with billing on.
   - `OPENAI_API_KEY`: from platform.openai.com. The organisation must be verified for GPT Image models.
   - `TWILIO_ACCOUNT_SID`: from the Twilio console. `TWILIO_AUTH_TOKEN` is already used to check Twilio's signatures.
2. **Deploy the edge functions** once (they are not deployed by GitHub): in Lovable, ask "Deploy all edge functions from main. Do not change any code."
3. **Check:** make one room preview and one wall picture. Function logs must show calls to `api.openai.com` / `generativelanguage.googleapis.com` and no `[aiModels] … via Lovable`.

## Still on Lovable: the backend (Lovable Cloud)

The database, sign-in, file storage, edge-function hosting and their secrets live in Lovable Cloud's Supabase project (`bofbkmgsefjnfbtvjgdz`). Shutting Lovable before moving them takes the app down, the GitHub Pages copy included. Moving means:

1. Create your own Supabase project (EU region).
2. Export the database (schema from `supabase/migrations`, plus the data) and import it.
3. Copy the storage buckets (`design-images`, `room-photos`, …) and set up sign-in (email, Google), including users.
4. Deploy the edge functions with the Supabase CLI and set the secrets above.
5. Point the app's `.env` (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`) and the GitHub Pages build at the new project.
6. Host the site on GitHub Pages (already running) or another host, and move the domain.
7. Turn off Lovable.
