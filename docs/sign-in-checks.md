# Consistent sign-in checks

Rule: a person whose sign-in is valid must not be told to sign in again by another tool in the app. Server permissions remain authoritative.

## Reviewed and corrected

These browser identity lookups were read and changed to the shared browser-session helper, which refreshes near expiry. No existing database records or permissions were changed.

| Place | Screen or flow |
| --- | --- |
| `journey/wallScenes/runner.ts` | Making wall and whole-room pictures; guide/layer uploads |
| `journey/wallScenes/composition.ts` | Saving wall compositions and confirmed options |
| `journey/wallScenes/downloadLayers.ts` | Listing saved layers and publishing ZIP downloads |
| `journey/services.ts` | Journey room-photo uploads and storing design images |
| `journey/accountState.ts` | Background account restore/save |
| `journey/cloudSyncDb.ts` | Background per-step progress reads/writes |
| `journey/sync.ts` | Saving initial project and rooms |
| `lib/projectStore.ts` | Project creation/resume and reading shops |
| `lib/journeyPersistence.ts` | Journey snapshots and moodboard storage |
| `services/roomSpec.ts` | Saving the floor plan/room specification |
| `components/floorplan/BuyListStep.tsx` | Saving/restoring buying lists and hosted downloads |
| `components/analyze/ConclusionVisuals.tsx` | Must-include products and photo uploads |
| `components/generate/MoodboardElementsPanel.tsx` | Moodboard element uploads |
| `components/generate/MoodboardRefinePanel.tsx` | Moodboard refinement uploads |
| `components/generate/WallExtractionPanel.tsx` | Real wall-photo uploads |
| `components/generate/ShopExistingProducts.tsx` | Adding shop products |
| `lib/analytics.ts`, `components/analytics/AnalyticsDashboard.tsx` | Recording and reading personal analytics |
| `admin/scanStore.ts` | Background catalogue scanning |
| `admin/sections/Products.tsx` | Adding/reviewing/scraping shops |
| `admin/sections/Projects.tsx` | Support-view audit identity |
| `admin/sections/Review.tsx` | Detection correction/review identity |
| `admin/sections/Schemes.tsx` | Creating schemes and combinations |
| `admin/sections/Settings.tsx` | Settings-history current-user identity |
| `journey/wallScenes/useRoomPictures.tsx`, `journey/screens/Step5Walls.tsx` | All-walls and individual-wall failures: a historical sign-in failure displays a retry prompt once signed in; saved failure data stays unchanged and no paid work automatically replays |

## Reviewed; already consistent

- `contexts/AuthContext.tsx`: initializes from `getSession` and listens for sign-in changes.
- `pages/Gallery.tsx`: its REST fallback uses the current session token, not a separate user lookup.
- `components/analyze/ConclusionVisuals.tsx`: visual-cache saving already reads the current session.
- `components/admin/PieceLibraryManager.tsx`: checks the current session and renews it before a paid request.
- `lib/sessionRetry.ts`: retries a backend 401 once after successful session renewal; no other failure is replayed.
- `_shared/auth.ts`: backend user/admin guards verify signed claims, with ownership and admin checks retained. Guard imports/call sites were checked across the functions; no backend changes were needed.
- `whatsapp-quiz-start`, `whatsapp-quiz-claim`, `create-user`: separate sign-in checks also use signed claims.
- Showroom storage read policy in `drizzle/migrations/0023_showroom_assets_scoped_read.sql`: relies on the authenticated role and project-access helper, not a separate Auth user lookup. Left unchanged.

## Verification

- Targeted tests cover valid sessions, signed-out visitors, renewal, renewal failure, no automatic replay after sign-in, saved progress, room specs, cached designs and layer ZIPs.
- Signed-in browser regression: with the user-lookup endpoint deliberately returning 401, an old wall failure showed retry instead of sign-in. A manual remake uploaded a real guide to storage successfully. The paid AI request was intercepted, and the temporary guide was removed. No page errors occurred.
- This browser had no saved furnished room, so complete real-image generation was not exercised. Other screens were code-reviewed and covered by applicable tests, not individually exercised in the browser.