# Architecture rules

- Photo segmentation uses small sequential batches and never automatically replays failed or empty requests; timeout outcomes may be billed, and the wall builder must fall back to cut-outs over the retained photo.

- The six-step journey retains legacy stored progress IDs (final step 9, finished room 10) and maps them for display; removed-step URLs continue to the final step so existing accounts and bookmarks remain usable.

- Layout generation appends options to current state and ignores results after leaving the screen; late plan readers must not clear displayed layouts, so selection and edits survive background work.

- Project SELECT policies must check row ownership directly before membership helpers so INSERT RETURNING can read newly created owner rows within the same statement snapshot.

- Keep furniture groupings, plan symbols, side clearances, and wall-gap rules in database reference tables; publish only active groupings and preserve customized reference values when seeding defaults.

- Assemble generation moodboard references with the shared moodboard context helper, preserving role labels; attach images in priority order up to a memory-safe cap and name any remaining references in prompt text, because too many inline images exceed edge worker memory.
- Prefix non-surgical generation prompts with the shared moodboard brief independently of editable prompt templates; this keeps user selections authoritative even when templates omit placeholders.- Translate UI by English source text: `src/i18n` applies the `ar.json` dictionary to rendered text and attributes and sets `dir`, and adds `uiLanguage` to function calls. Edge functions import `_shared/language.ts` first so chat answers follow it. This way every screen is covered without wiring each component; add new English strings to the dictionary.
- Wall layered-picture rules live in `src/journey/wallScenes/AGENTS.md`.
- Compose wall pictures from the database: the canvas comes from `showroom_canvas_presets` (closest shape, one scale per wall), each piece's drawing order, cut padding and hotspot from `showroom_item_specs` (one per `furniture_specs` box, added by trigger), and every made wall is stored in `wall_compositions` and `wall_composition_items`; keep the defaults in `wallScenes/composition.ts` in step with the seed.
- Draw the 3D showroom only from journey state (moodboard palette, preview read-out, room size, placements, chosen layout, kept pieces, wall items) through `showroom3d/model.ts`; never hard-code a room, piece or colour in the scene, and add no piece the person does not have.
- The app also runs from a sub-path (GitHub Pages at `/home-mockup/`): load public files through `asset()` from `src/lib/asset.ts` and build in-app links from `import.meta.env.BASE_URL`, never a path starting with "/".
- Choose AI models in `supabase/functions/_shared/aiModels.ts` only: each function maps its model ids to a job there with `useModels`; every model is a Google or OpenAI model, called directly with GEMINI_API_KEY / OPENAI_API_KEY (the new model, then the model the function names), never through the Lovable gateway unless the secret ALLOW_LOVABLE_AI=1 is set; a provider without a key answers 503 naming the missing secret. Add no model without a direct route. Pass GPT Image extras (mask, size, background) as the request's `hm` field. Twilio goes direct too (`twilioFetch`). The walls step remakes outdated or failed pictures only when the person asks (each remake is ~15 image calls a wall). See docs/leaving-lovable.md.
- Layer quality is measured by `npm run quality` (`quality/`): the app's own 3D model ray-traced as ground truth, the app's own layer code (`notPieceMask`, `proPiece`, `composeWall`) on it; it fails when quality drops below `quality/baseline.json`, so keep it passing. Improve layers in the app's code, never by changing how the benchmark measures; the layer quality agent's rules are in `quality/README.md`.
- Photo cleanup for listings uses `enhance-listing-photo` (GPT Image via aiModels `edit`, direct to OpenAI); the page sends one photo at a time and resends a failed photo only when the person taps Try again, because image edits are billed.

- Edge functions verify callers with `auth.getClaims` (signed token) in `_shared/auth.ts`, not `getUser`: getUser rejects valid signing-key tokens with "Auth session missing".
- Browser identity lookups use `currentSessionUser` / `currentSessionUserId`, refreshing near expiry; database/storage policies remain authoritative, avoiding a separate user lookup that can reject the UI's valid sign-in.
