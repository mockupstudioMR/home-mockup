/**
 * What the journey screens ask of the backend: photo uploads and the AI functions that already exist
 * (analyze-style, generate-design, read-design …). Each returns plain data the screens put in the journey state.
 */
import { currentSessionUser } from "@/lib/currentSession";
import { supabase } from "@/integrations/supabase/client";
import { ensureShopper, NEEDS_EMAIL } from "@/embed/shopper";
import { invokeAi } from "@/lib/invokeAi";
import { getAiErrorMessage } from "@/lib/aiErrorMessage";
import { getAiOptimizedImageUrl, optimizeImageFileSafe } from "@/lib/imageOptimization";
import { getStyleMoodboardUrls } from "@/lib/styleMoodboards";
import { trackEvent } from "@/lib/analytics";
import { mergeSize, parseArea, parseLength, readWritten, type PrintedRoom, type Written, type WrittenText } from "../../supabase/functions/_shared/dimensions";
import { curRoom, uid, type JourneyState, type Layout, type Piece, type StyleMatch, type Swatch } from "./state";
import { fallbackLayout, footprint, loadRules, placeLayout, requestsFromItems, roomGroupings } from "./plan/arrangeLayout";
import type { GroupRequest } from "../../supabase/functions/_shared/arrange";

const userId = async () => (await currentSessionUser()).data.user?.id ?? null;

/** Upload one photo to the room-photos bucket and return its public address. */
export async function uploadPhoto(file: File, bucket = "room-photos"): Promise<string> {
  if (!(await ensureShopper("Tell us where to save your photos."))) throw new Error(NEEDS_EMAIL);
  const id = await userId();
  if (!id) throw new Error("Sign in to upload photos.");
  const optimized = await optimizeImageFileSafe(file, { maxDimension: 2048 });
  if (optimized.size > 25 * 1024 * 1024) throw new Error(`"${file.name}" is too large (over 25 MB).`);
  const ext = (optimized.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
  const path = `${id}/${Date.now()}-${uid()}.${ext}`;
  let last: unknown = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const { error } = await supabase.storage.from(bucket).upload(path, optimized, { contentType: optimized.type || "image/jpeg", upsert: true });
    if (!error) return supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;
    last = error;
    await new Promise((r) => setTimeout(r, 700 * attempt));
  }
  throw new Error((last as { message?: string })?.message || "The upload service is busy. Try again in a moment.");
}

/** A generated image comes back as a data address; keep it in design-images so it has a lasting link. */
export async function storeDesignImage(dataUri: string): Promise<string> {
  if (!dataUri.startsWith("data:")) return dataUri;
  const id = await userId();
  if (!id) return dataUri;
  const mime = /^data:(image\/\w+);base64,/.exec(dataUri)?.[1] || "image/png";
  const bytes = Uint8Array.from(atob(dataUri.replace(/^data:image\/\w+;base64,/, "")), (c) => c.charCodeAt(0));
  const path = `${id}/journey-${Date.now()}-${uid()}.${mime === "image/jpeg" ? "jpg" : "png"}`;
  const { error } = await supabase.storage.from("design-images").upload(path, new Blob([bytes], { type: mime }), { contentType: mime });
  if (error) return dataUri;
  return supabase.storage.from("design-images").getPublicUrl(path).data.publicUrl;
}

type AnalyzedStyle = { styleName: string; confidence: number; description?: string; keywords?: string[]; iconicItem?: string };
type Analysis = { styles?: AnalyzedStyle[]; moodboardDescription?: string; dominantColors?: string[]; materials?: string[] };

/** Read the inspiration photos (or a written description) into style matches, colours and cues. */
export async function analyzeStyles(s: JourneyState, opts: { exclude?: string[] } = {}) {
  trackEvent("ai_call", "journey", { fn: "analyze-style" });
  const words = [s.note?.trim(), s.quickNotes.join(", ")].filter(Boolean).join(". ") || undefined;
  // Uploading photos: the words go along as notes. A backend from before `notes` existed ignores them; sent as
  // `prompt` it would tell the AI there are no photos.
  const asNotes = s.photos.length > 0 && s.visionMode !== "describe";
  const { data, error } = await invokeAi<Analysis>("analyze-style", {
    body: {
      images: s.photos.map(getAiOptimizedImageUrl),
      mode: "room",
      prompt: asNotes ? undefined : words,
      notes: asNotes ? words : undefined,
      excludeStyles: opts.exclude,
      onlyOneStyle: opts.exclude ? true : undefined,
    },
    timeoutMs: 90_000,
  });
  if (error || !data) throw new Error(getAiErrorMessage(error, "We couldn't read your photos. Try again."));
  const styles: StyleMatch[] = (data.styles ?? []).map((st) => {
    const words = st.keywords ?? [];
    return {
      name: st.styleName,
      score: Math.round((st.confidence > 1 ? st.confidence / 100 : st.confidence) * 100),
      description: st.description,
      keywords: words.map((w, i) => ({ word: w, on: i < Math.min(3, words.length) })),
      pieces: [],
    };
  });
  const cues = [
    data.dominantColors?.length ? describeColours(data.dominantColors) : null,
    ...(data.materials ?? []).slice(0, 2).map((m) => m[0].toUpperCase() + m.slice(1)),
    ...styles.slice(0, 2).map((st) => st.keywords.slice(0, 2).map((k) => k.word).join(" and ")),
  ].filter(Boolean) as string[];
  return { styles, colors: data.dominantColors ?? [], materials: data.materials ?? [], description: data.moodboardDescription, cues };
}

/** Pieces from the product library that carry a style's words, for "Add to moodboard". */
export async function findStylePieces(style: StyleMatch, limit = 4): Promise<Piece[]> {
  const words = style.keywords.map((k) => k.word.toLowerCase());
  try {
    const { data } = await supabase
      .from("shop_products")
      .select("id, name, image_urls, ai_style_tags")
      .eq("is_active", true)
      .overlaps("ai_style_tags", [...words, style.name.toLowerCase()])
      .limit(limit);
    return (data ?? [])
      .filter((p) => (p.image_urls as string[] | null)?.length)
      .map((p) => ({ id: p.id, label: p.name, image: (p.image_urls as string[])[0], added: false, source: "library" }));
  } catch {
    return [];
  }
}

const NAMED: [string, [number, number, number]][] = [
  ["Plum", [91, 46, 69]], ["Emerald green", [47, 91, 74]], ["Dark walnut", [74, 48, 34]], ["Brushed brass", [180, 151, 90]], ["Grey plaster", [107, 104, 98]],
  ["Warm white", [244, 238, 228]], ["Linen", [224, 214, 196]], ["Sand", [201, 180, 148]], ["Terracotta", [181, 98, 66]], ["Rust", [164, 70, 47]],
  ["Ochre", [196, 148, 58]], ["Sage", [158, 170, 140]], ["Olive", [110, 112, 66]], ["Forest green", [46, 72, 52]], ["Navy", [38, 48, 78]],
  ["Dusty blue", [124, 146, 170]], ["Charcoal", [54, 54, 58]], ["Black", [20, 20, 22]], ["Oak", [176, 138, 96]], ["Blush", [222, 184, 176]],
  ["Burgundy", [104, 32, 44]], ["Mustard", [206, 168, 62]], ["Stone", [168, 160, 148]], ["Greige", [182, 172, 158]], ["Lavender", [170, 156, 190]],
];
const rgb = (hex: string) => {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as [number, number, number];
};
export function colourName(hex: string) {
  const [r, g, b] = rgb(hex);
  let best = NAMED[0][0], d = Infinity;
  for (const [name, [R, G, B]] of NAMED) {
    const dd = (R - r) ** 2 + (G - g) ** 2 + (B - b) ** 2;
    if (dd < d) {
      d = dd;
      best = name;
    }
  }
  return best;
}
function describeColours(hexes: string[]) {
  const names = Array.from(new Set(hexes.slice(0, 4).map((h) => colourName(h).toLowerCase())));
  const s = names.slice(0, 3);
  const t = s.length > 1 ? `${s.slice(0, -1).join(", ")} and ${s[s.length - 1]}` : s[0];
  return t ? t[0].toUpperCase() + t.slice(1) : "Colours";
}
const USES = ["Seating, curtains", "Accents", "Wood, floor", "Metal, lighting", "Walls"];
export const paletteFrom = (hexes: string[]): Swatch[] => hexes.slice(0, 5).map((hex, i) => ({ name: colourName(hex), hex, use: USES[i] }));

/** The moodboard's name: the two strongest styles blended ("Eclectic" + "Modern"). */
export function blendName(styles: StyleMatch[]) {
  const top = [...styles].sort((a, b) => b.score - a.score);
  if (!top.length) return "Your direction";
  if (top.length === 1) return top[0].name;
  const a = top[0].name.split(/[\s&]+/).filter(Boolean)[0];
  const words = top[1].name.split(/[\s&]+/).filter(Boolean);
  const b = words[words.length - 1];
  return a.toLowerCase() === b.toLowerCase() ? top[0].name : `${a} ${b === "Contemporary" ? "Modern" : b}`;
}

/** The one inspired preview of step 2 (or a new version from a change request). */
export async function generatePreview(s: JourneyState, opts: { sourceImage?: string; change?: string } = {}) {
  const mb = s.moodboard;
  const words = s.styles.flatMap((st) => st.keywords.filter((k) => k.on).map((k) => k.word));
  const added = s.styles.flatMap((st) => st.pieces.filter((p) => p.added));
  trackEvent("ai_call", "journey", { fn: "generate-design" });
  const { data, error } = await invokeAi<{ imageUrl?: string; error?: string }>("generate-design", {
    body: {
      stylePreference: (mb?.name ?? s.styles[0]?.name ?? "").toLowerCase().replace(/[&\s]+/g, "-"),
      colorPalette: (mb?.palette ?? []).map((p) => p.name).join(", "),
      roomType: curRoom(s) ?? "living-room",
      budgetFeel: "mid",
      mustHaveElements: [],
      detectedColors: (mb?.palette ?? []).map((p) => p.hex),
      detectedKeywords: words,
      moodboardDescription: mb?.description,
      furnitureReferences: added.map((p) => ({ label: p.label, imageUrl: p.image })),
      moodboardReferences: s.photos.map((src, i) => ({ label: `Inspiration ${i + 1}`, imageUrl: src })),
      styleImageUrls: [...s.photos, ...getStyleMoodboardUrls(s.styles.map((st) => st.name).join(","))],
      sourceImageUrl: opts.sourceImage,
      modificationPrompt: opts.change,
    },
  });
  if (error || !data?.imageUrl) throw new Error(getAiErrorMessage(error ?? data, "The preview could not be made. Try again."));
  return storeDesignImage(data.imageUrl);
}

/**
 * "Make it photoreal": one AI picture from a confirmed wall. The layered wall goes in as the picture to keep; the
 * AI only redoes light, materials and shadows, so every piece stays where it is, its size and its colour.
 */
export async function photorealWall(s: JourneyState, wallUrl: string, light = "one soft daylight from the upper left", wall?: string) {
  const mb = s.moodboard;
  trackEvent("ai_call", "journey", { fn: "generate-design", what: "photoreal" });
  const { data, error } = await invokeAi<{ imageUrl?: string; error?: string }>("generate-design", {
    body: {
      stylePreference: (mb?.name ?? s.styles[0]?.name ?? "").toLowerCase().replace(/[&\s]+/g, "-"),
      colorPalette: (mb?.palette ?? []).map((p) => p.name).join(", "),
      roomType: curRoom(s) ?? "living-room",
      budgetFeel: "mid",
      mustHaveElements: [],
      detectedColors: (mb?.palette ?? []).map((p) => p.hex),
      sourceImageUrl: wallUrl,
      // in a shop: once per wall, at its own price
      ...(wall ? { photorealWall: wall } : {}),
      modificationPrompt: `Turn this picture into a real photograph taken by an interior photographer with a full-frame camera. Keep EVERYTHING exactly as it is: every piece of furniture, rug, lamp, door and window in the same place, the same size, the same shape and the same colour; the same walls, floor, camera and framing. Add nothing and remove nothing. Only make it real: the room's light as it is in the picture (${light}), soft natural contact shadows under and behind each piece, real fabric weave, wood grain and stone, gentle light falloff across the wall, slight natural imperfections. No CGI look, no text, no watermark.`,
    },
    timeoutMs: 150_000,
  });
  if (error || !data?.imageUrl) throw new Error(getAiErrorMessage(error ?? data, "The photograph could not be made. Try again."));
  return storeDesignImage(data.imageUrl);
}

/**
 * "3D walk": one photoreal video clip per turn between neighbouring confirmed walls (A→B, B→C, C→D, D→A), made by
 * Google's video model in make-room-tour. The clips are started together and checked every 10 s (a clip takes
 * about 1–4 minutes); `onClip` reports each one as it is ready.
 */
export async function makeRoomTour(
  s: JourneyState,
  stops: { wall: string; url: string }[],
  onClip: (done: number, of: number) => void,
): Promise<string[]> {
  const room = { w: s.room.widthM, l: s.room.lengthM, h: s.room.ceilingM };
  const style = s.moodboard?.name ?? s.styles[0]?.name;
  const pairs = stops.map((a, i) => [a, stops[(i + 1) % stops.length]] as const).slice(0, stops.length > 2 ? stops.length : 1);
  trackEvent("ai_call", "journey", { fn: "make-room-tour", clips: pairs.length });
  let done = 0;
  const one = async ([a, b]: readonly [{ wall: string; url: string }, { wall: string; url: string }]) => {
    // the video model may make the clip right away (Gemini Omni answers with it): up to a few minutes
    const st = await invokeAi<{ operation?: string; url?: string; error?: string }>("make-room-tour", { body: { action: "start", from: a.url, to: b.url, fromWall: a.wall, toWall: b.wall, room, style }, timeoutMs: 300_000 });
    if (st.data?.url) {
      onClip(++done, pairs.length);
      return st.data.url;
    }
    if (!st.data?.operation) throw new Error(getAiErrorMessage(st.error ?? st.data, "The 3D walk could not be started."));
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 10_000));
      const pl = await invokeAi<{ done?: boolean; url?: string; error?: string }>("make-room-tour", { body: { action: "poll", operation: st.data.operation }, timeoutMs: 120_000 });
      if (pl.data?.done) {
        if (!pl.data.url) throw new Error(pl.data.error || "The video AI gave no video.");
        onClip(++done, pairs.length);
        return pl.data.url;
      }
      if (pl.error && i > 3) throw new Error(getAiErrorMessage(pl.error, "The 3D walk could not be checked."));
    }
    throw new Error("The 3D walk took too long. Try again.");
  };
  return Promise.all(pairs.map(one));
}

export type ReadPart = { key: "finishes" | "furniture" | "colours" | "decor" | "lighting"; text: string; keywords: string[]; x: number; y: number };
/** Sum a design image up in five parts (step 2.7). */
export async function readDesign(imageUrl: string, style?: string): Promise<ReadPart[]> {
  const { data, error } = await invokeAi<{ parts?: ReadPart[]; error?: string }>("read-design", { body: { imageUrl, style }, timeoutMs: 60_000 });
  if (error || !data?.parts) throw new Error(getAiErrorMessage(error ?? data, "We couldn't read the preview. Try again."));
  return data.parts;
}

/**
 * Read an uploaded floor plan: the room's two side lengths, in metres. `focus` is the room's outline on the plan
 * (0–1), so the sizes printed for that room are used; printedRooms has every room's printed sizes, to pick from
 * again when the person chooses another room.
 */
export async function analyzePlan(imageUrl: string, focus?: readonly number[]): Promise<{ widthM: number; lengthM: number; shape?: string; written?: Written; printedRooms?: PrintedRoom[] } | null> {
  const { data, error } = await invokeAi<{
    floorplan?: {
      walls?: { length_m: number }[];
      shape_description?: string;
      written_dimensions?: { width_m?: number; length_m?: number; area_sqm?: number } | null;
      /** What the model copied from the plan, as printed. */
      printed_text?: WrittenText | null;
      /** Every room's printed sizes and position (functions deployed after 2 Nov). */
      printed_rooms?: PrintedRoom[] | null;
    };
  }>("analyze-floorplan", { body: { imageUrl, focus }, timeoutMs: 120_000 });
  if (error) throw new Error(getAiErrorMessage(error, "We couldn't read the plan. Try a clearer image."));
  const round = (n: number) => Math.round(n * 100) / 100;
  const fp = data?.floorplan;
  // Printed numbers, read again here from the copied text so a function that hasn't been redeployed still works.
  const fromText = readWritten(fp?.printed_text);
  const wd = fp?.written_dimensions;
  const written: Written = {
    width: fromText.width ?? parseLength(wd?.width_m),
    length: fromText.length ?? parseLength(wd?.length_m),
    area: fromText.area ?? parseArea(wd?.area_sqm),
  };
  for (const k of Object.keys(written) as (keyof Written)[]) if (written[k] == null) delete written[k];
  const walls = fp?.walls ?? [];
  const hasWritten = Object.keys(written).length > 0;
  if (walls.length < 2 && !hasWritten) return null;
  const est = walls.length >= 2 ? { width: round(walls[0].length_m), length: round(walls[1].length_m) } : { width: 3.75, length: 4.9 };
  const size = mergeSize(written, est);
  const printedRooms = Array.isArray(fp?.printed_rooms) && fp.printed_rooms.length ? fp.printed_rooms : undefined;
  return { widthM: size.width, lengthM: size.length, shape: fp?.shape_description, written: hasWritten ? written : undefined, printedRooms };
}

/**
 * One layout for the room (step 4.3). The AI (generate-layout) picks which furniture groupings suit the room and the
 * person and where they go; the size and grouping tables then place every piece at its real size, facing the right
 * way (plan/arrangeLayout). Without an answer from the AI the groupings for the room's activities are placed alone.
 */
export async function makeLayout(s: JourneyState, opts: { emphasis?: number; avoid?: string[] } = {}): Promise<Layout> {
  const rules = await loadRules();
  const options = roomGroupings(s, rules);
  const { data, error } = await invokeAi<{ layout?: Omit<Layout, "id"> & { plan?: { groups?: GroupRequest[] } }; error?: string }>("generate-layout", {
    body: {
      journey: true,
      roomType: curRoom(s) ?? "living-room",
      widthM: s.room.widthM ?? 3.75,
      lengthM: s.room.lengthM ?? 4.9,
      activities: s.activities,
      priorities: s.priorities,
      style: s.moodboard?.name,
      keep: s.keeping.map((k) => ({ name: k.name, w: k.w ?? 100, d: k.d ?? 50, wall: k.wall, fixedSpot: k.fixedSpot })),
      fixed: s.placements.map((p) => ({ kind: p.kind, wall: p.wall, pos: p.pos })),
      // the groupings it may choose from, with the space each needs
      groupings: options.map((g) => ({ key: g.key, name: g.name, place: g.anchor_place, activities: g.activities, ...footprint(g, rules) })),
      emphasis: opts.emphasis,
      avoid: opts.avoid,
    },
    timeoutMs: 90_000,
  });
  const l = data?.layout;
  if (error || !l) console.warn("[layout] no AI layout, placing from the rules alone", error ?? data);
  const meta = { name: l?.name, notes: (l?.notes ?? []).slice(0, 3) };
  // the AI chose groupings and walls: the rules place them
  const known = (g: GroupRequest) => rules.groupings.some((x) => x.key === g.key);
  const asked = (l?.plan?.groups ?? []).filter(known);
  if (asked.length) return placeLayout(s, rules, asked, meta);
  // an older AI answer with positioned pieces: its main pieces become groupings on the walls it chose
  const fromItems = l?.items?.length ? requestsFromItems(l.items, s, rules) : [];
  if (fromItems.length) return placeLayout(s, rules, fromItems, meta);
  return fallbackLayout(s, rules, opts.avoid);
}

/** A product-style picture of one piece (generate-highlight-visuals, editable prompt "highlight_accent_furniture"). */
export async function pieceVisual(s: JourneyState, name: string, description: string) {
  const { data, error } = await invokeAi<{ imageUrl?: string }>("generate-highlight-visuals", {
    body: { type: "accentFurniture", style: s.moodboard?.name ?? "", room: (curRoom(s) ?? "living-room").replace(/-/g, " "), furnitureName: name, furnitureDescription: description, colors: s.moodboard?.palette.map((p) => p.name) },
    timeoutMs: 120_000,
  });
  if (error || !data?.imageUrl) throw new Error(getAiErrorMessage(error, "The picture couldn't be made."));
  return storeDesignImage(data.imageUrl);
}

/** A flat-lay of the palette's materials (generate-highlight-visuals "colorPalette"). */
export async function paletteVisual(s: JourneyState) {
  const { data, error } = await invokeAi<{ imageUrl?: string }>("generate-highlight-visuals", {
    body: { type: "colorPalette", style: s.moodboard?.name ?? "", room: (curRoom(s) ?? "living-room").replace(/-/g, " "), colors: s.moodboard?.palette.map((p) => p.name), materials: s.analysis?.materials },
    timeoutMs: 120_000,
  });
  if (error || !data?.imageUrl) throw new Error(getAiErrorMessage(error, "The picture couldn't be made."));
  return storeDesignImage(data.imageUrl);
}
