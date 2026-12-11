# Rendering realism: audit and plan

Measured against the "Hyperrealistic Modular Interior Rendering Engine" brief (10 Dec 2026), with Monica's
screenshot (plum sofa, two rust wingbacks, pedestal table, beige rug, garden door) as the reference scene and the
hyperrealistic image as the quality target only (its flowers, books and candle are not part of the scene).

## 1. What the app already has

| Brief asks for | Already in the app | Where |
|---|---|---|
| One shared scene (room, camera, light) for every layer | The 3D room built from journey state is the single source: every wall's camera (angle and floor depth per layout box), every piece's box, outline and depth come from it; the AI never reinterprets the camera on library walls | `showroom3d/model.ts`, `scene.ts` (`renderGuide`, `elevationCamera`, `VIEW_FOR`) |
| Independently editable layers | Generator PRO layers: empty room + each item as shadow image (multiply) + item on black (lighten); every option of a piece is its own pair; changing one piece never touches another | `wallScenes/proLayers.ts`, `LayeredWall.tsx` |
| Reusable asset library | Piece library made once per kind/style/view at one camera, approved by an admin; surface library (floors, wall finishes, doors, windows); shop products made once as library pieces | `library/`, `make-library-piece`, `make-product-piece` |
| Physical scale | Pieces stretched to their 3D box at real size; shop products take their real size | `placePiece`, `exactBox`, `productSize` |
| Depth-aware occlusion | A piece is kept off the pieces in front of it using the 3D room's id render; drawing order by real depth | `keepOffOthers`, `composeWall` |
| Contact + directional shadows, inter-object rules | Contact shadow from each outline (`castShadow`) plus each piece's real shadow from one key light, rendered by the 3D room, kept off other pieces | `renderPieceShadows`, `withRoomShadow` |
| Relighting | Each piece brightened or shaded to the 3D light where it stands; surfaces lit by the 3D light pass | `relit`, `renderLightPass`, `lightOn` |
| Material-aware recolour | Upholstery and rugs only; shading spread and weave kept | `recolour`, `RECOLOURED` |
| Live mode vs hyperreal mode | Layered walls are deterministic, no AI per change; "Make it photoreal" is a separate, button-only AI pass that keeps the layout | `photorealWall` (`generate-design`) |
| Quality validation | Layer benchmark: 3D ground truth, 8 layer metrics, 3 methods, fails CI-style when layers get worse | `quality/` |

So the brief's architecture (a scene configuration all layers share, a reusable library, deterministic live mode, an
optional AI pass) is largely in place. The gap is mostly in how the pixels look, not in the structure.

## 2. Why the reference wall looks composited (root causes)

Measured on the screenshot, then traced in the code:

1. **Darks crushed to black.** The photo finish's S-curve had a slope of 0.5 near black
   (`x − 0.08·sin(2πx)·(1−x)`), so every dark value was halved: the floor came out at 8/255 with no grain (std 1.5),
   and the gaps between the sofa's cushions became black wedges (14/255). *Fixed in this PR.*
2. **Near-black floor colour dyed multiplicatively.** `dyeSurface` scales the texture's light by the colour, so at a
   luminance of ~15 the planks' grain is ±3 levels: a flat black floor. No real photograph shows a floor like that.
   *Fixed in this PR.*
3. **Visible tile seams on the plaster wall.** Library textures aren't seamless; tiled as they are, they leave a
   line every tile (a measured 4-level step across the whole wall at row 461 of the screenshot). *Fixed in this PR
   (wall and floor).*
4. **Shadows invisible on a black floor.** Contact and cast shadows multiply the floor; on 8/255 they can't show, so
   the chairs and sofa float. Items 1–2 make them visible again; no separate change needed.
5. **Flat, even light.** One soft key light shades each piece as a whole (`relit`), not by surface direction: no
   light falloff across the sofa, no window light on the floor, no sun patch. Needs normals (Phase 3).
6. **Pieces are one flat material.** Library pieces come from the AI with fairly low contrast; recolour keeps the
   weave but velvet sheen and wood pores aren't modelled. Needs material masks (Phase 3).
7. **Hard 1-bit edges.** A piece is opaque from half alpha on; with lighten-over-black there is no partial pixel.
   Fine at 1792 px, but edges read as cut-outs on a phone zoom. Needs a soft-edge variant of the PRO format (Phase 2).
8. **Stair-step edges on stretched pieces** (the coffee table's foot). The shape-fit warp (`alignProfiles`) moves in
   flat steps. Straightening the steps was tried today and *reverted*: it cost the library benchmark 0.09
   (dining chairs' thin posts land a pixel off at the benchmark's 240 px). It needs a full-resolution benchmark case
   first.
9. **UI in the picture.** The hotspots and "Project preview" chip are overlays of the editor; exports should leave
   them out (check `downloadLayers.ts` and the share image).

## 3. Phase 1 in this PR (no AI calls, no PICTURE_VERSION change)

- `compose.ts` `toneCurve`: the photo finish's S-curve keeps 88% of a dark value (was 50%), same mid-tone
  contrast. Applies to the empty room, every piece and every floor option.
- `roomFrom3D.ts` `seamless`: wall and floor textures blended with their half-tile shift towards the tile edges
  before tiling, so no seam lines.
- `roomFrom3D.ts` `inColour`: a surface colour darker than luminance 34 is laid as the same hue at 34 (a
  black-stained floor photographed in daylight), and on dark colours the texture's own grain is added back.
- Benchmark: the reference scene is now a benchmark room (`quality/cases.ts`, "reference"), so its layers (wingbacks
  over the sofa's arms, table in front of the seat) are measured for all three methods every day.
- Tests: `src/test/realismPhase1.test.ts`; before/after picture: `quality/realism/before-after.png`
  (`npx vite-node quality/realism/demo.ts`).

Existing walls keep their saved pictures until they are made again. The fix applies to walls made from now on; on
the walls screen, "Remake all walls with the newest look (no AI)" applies it to walls already made. Raising
`PICTURE_VERSION` is not needed.

## 4. Next phases, highest visual impact first

**Phase 2: spatial (mostly extends what exists)**
1. Scene configuration as one stored object per wall in the manifest (camera matrix, light direction and
   colour, floor plane, exposure), written by the runner and read by the viewer and the photoreal pass. Today
   it is implicit in the 3D room's code; making it data lets exports and the AI pass use the same values.
2. Soft edges: store a real alpha (PNG/WebP with alpha, or an alpha in the shadow image's unused channel) and
   draw premultiplied, keeping lighten-on-black as the fallback for older walls.
3. Ambient occlusion pass from the 3D room (one SSAO render per wall, multiplied into each piece's shadow
   image, off other pieces as today).
4. Window light: a sun patch on floor and wall through the door/window openings from the same key light.

**Phase 3: materials and light**
1. Per-pixel normals and depth for library pieces, rendered from the 3D piece when the piece is made (stored with
   the piece, reused everywhere); relight by surface direction instead of one factor per piece.
2. Material masks at piece-making time (fabric / wood / metal / glass), so recolour and material swaps touch
   only their part, with per-material response (velvet sheen, leather grain, wood pores).
3. Floor reflection of the window light, scaled by the floor's roughness.

**Phase 4: AI photoreal pass, controlled**
1. Use the scene configuration and object masks in the "Make it photoreal" request; protect product regions
   with a mask (GPT Image edits take one), keep the layered wall as the source of truth and mark the photoreal
   picture outdated when any choice changes.
2. Product fidelity check after the pass: silhouette overlap per piece (from the id render) and colour distance;
   reject and fall back to the deterministic picture when a piece moved or changed.

**Phase 5: assets at scale**: views per camera angle made ahead (already partly: "Fill the library"), content
hashes and versions per asset, cost per asset and per wall in the timings already kept with each wall.

## 5. Testing

The layer benchmark (`npm run quality`) guards layers every day. Phase 1's realism changes are colour only and are
covered by unit tests plus the before/after picture. A visual regression set from the reference scene (before/after
per change: sofa colour, armchair swap and removal, floor swap, light direction) needs WebGL and the library's
pictures, so it belongs in a browser test (Playwright against a seeded journey) — proposed for Phase 2.

## 6. Phase 2, first part (branch `rendering/phase2-light`)

- **Sun through the openings** (`scene.ts renderSunPass`): one sun for the room, low (22°), in through the first
  window towards the room's middle; the other walls stay in the scene as shadow casters that draw nothing, glass
  lets it through. Its patch brightens the wall and floor (soft shoulder, never clipped flat), rugs and the parts of
  pieces it reaches; the wall is exposed down a little for it. Each piece's shadow inside the patch is in that piece's
  own shadow image (dependency kept: remove the piece, its sun shadow goes). A room with no window gets no patch.
- **Ambient occlusion** (`renderPieceShadows`): a dome of 8 soft shadow-casting lights; what a piece hides of it
  darkens the floor under it and the wall close behind it, multiplied into its shadow image with the key light's
  shadow.
- **Soft edges** (`featherEdge`, layer `blend: "pro-soft"`): 1 px in and out of a piece's edge are partly the piece,
  drawn exactly (shadow multiply, colour added); never against another piece. Old walls keep "pro".
- Checked in Chromium (WebGL) on the reference room with a window on the left wall: `quality/realism/light.ts`,
  `light-before-after.png` (before | after | the light alone). The library's own pictures weren't reachable from
  here, so the 3D room's drawing stands in for them.
- Cost: on a GPU a few hundred ms more per wall (two renders per piece for the occlusion, two plus one per piece
  for the sun); no AI.

Still open from Phase 2: the scene configuration stored as data in the manifest; light falling on pieces by surface
direction (needs normals, Phase 3); the window's own light spill on the wall next to it.

## 7. Phase 2 completed and phase 3 (branch `rendering/phase3-materials`)

- **Scene configuration as data** (`wallScenes/sceneConfig.ts`): every wall's manifest carries `scene`: the room,
  openings and pieces (metres, rotation), the camera (wall, orthographic, pitch, floor depth, size, px/cm), the light
  (main light direction, the sun and the opening it comes through, exposure, occlusion) and the rendering (sRGB, the
  tone curve, the finish, soft or hard edges). "Make it photoreal" now describes the wall's own light from it
  (`lightInWords`) instead of always "soft daylight from the upper left".
- **Surface pass** (`scene.ts renderSurfacePass`): per wall, every piece's normals and materials at the wall's
  camera. The 3D room's materials are tagged (velvet, leather, fabric, wood, metal, glass, paint).
- **Light by surface** (`library/materials.ts shadeBySurface`): a library piece is lit by the room's main light on
  each of its surfaces, as a ratio to the library's own photographed light (no double lighting, 0.75–1.3).
- **Material response**: velvet sheens towards its grazing edges, leather and metal catch a highlight, wood keeps a
  faint sheen and crisper grain, fabric a crisper weave.
- **Material masks for recolour** (`fabricOnly`): a grey part the 3D room says is metal, wood, glass or paint is never
  dyed the fabric's colour.
- **Floor reflection** (`floorReflection`): standing pieces mirrored faintly in the polished floor, in their own
  layer (it goes with the piece).
- Checked in Chromium on the reference room: `quality/realism/materials-before-after.png` (main before phase 2 |
  now | the light alone).

Not done, and why: per-piece normal maps from the library pictures themselves (the AI's piece differs a little from
its 3D sketch; the 3D room's normals are used, lined up by the same outline); real delighting of the library pictures
(needs inverse rendering; the ratio method above stands in); glass transparency (no glass pieces in the library yet).
