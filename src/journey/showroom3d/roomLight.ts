/**
 * Step 1 of the layer algorithm: the room's light sources, configurable. The room has one main light, its daylight
 * (the sun), and soft fill from the sky. The person picks how it falls on the walls screen:
 *   window   daylight in through the first window, as the 3D room has always lit it (the default: walls made before
 *            this keep their pictures)
 *   morning  low, warm sun through the first window
 *   midday   high, neutral sun through the first window
 *   evening  very low, orange sun through the first window, the sky's fill dimmer
 *   custom   any direction (`fromDeg`: 0 from wall A's side, 90 wall B's, 180 wall C's, 270 wall D's), height and
 *            strength
 * Every later step follows it: the empty room's light and sun patch (step 1), each piece's shadow (step 5), each
 * piece relit surface by surface (step 6) and the words the AI finish is given (step 7).
 */
export type LightPreset = "window" | "sunny" | "morning" | "midday" | "evening" | "custom";
export type RoomLightChoice = { preset: LightPreset; fromDeg?: number; heightDeg?: number; strength?: number };
export type ResolvedLight = {
  preset: LightPreset;
  /** Where the light comes from, seen on the plan: unit x (towards wall B) and z (towards wall C). */
  from: [number, number];
  /** How high the sun stands, degrees above the horizon. */
  heightDeg: number;
  /** 1 = the 3D room's usual daylight. */
  strength: number;
  /** The sun's colour. */
  colour: string;
  /** The sky's fill, 1 = usual. */
  fill: number;
  /**
   * How much of the sun's patch shows (0–1) and how soft its edge is (share of the picture's width): soft window
   * light (the default since 14 Dec 2026) keeps a gentle glow where the light falls, a sunny day a bright patch.
   */
  sun: number; softness: number;
};

export const LIGHT_PRESETS: { preset: LightPreset; label: string }[] = [
  { preset: "window", label: "Soft window light" },
  { preset: "sunny", label: "Sunny" },
  { preset: "morning", label: "Morning sun" },
  { preset: "midday", label: "Midday" },
  { preset: "evening", label: "Evening sun" },
  { preset: "custom", label: "My own" },
];

/** The sun's height the 3D room uses by default (late afternoon), as renderSunPass has it. */
export const DEFAULT_SUN_HEIGHT = 22;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The direction (on the plan) from the room's middle towards the side `deg` names (0 = wall A … 270 = wall D). */
export function fromDegrees(deg: number): [number, number] {
  const r = (deg * Math.PI) / 180;
  const round = (v: number) => Math.round(v * 1e6) / 1e6 + 0; // + 0: no −0
  return [round(Math.sin(r)), round(-Math.cos(r))];
}

/** Warm when the sun is low, neutral when it is high. */
export function sunColour(heightDeg: number): string {
  const t = clamp((heightDeg - 5) / 50, 0, 1);
  const mix = (a: number, b: number) => Math.round(a + (b - a) * t).toString(16).padStart(2, "0");
  return `#${mix(0xff, 0xff)}${mix(0xb4, 0xf6)}${mix(0x78, 0xea)}`.toUpperCase();
}

/**
 * The light the person chose, made concrete. `towardWindow`: from the room's middle towards its first window (unit,
 * on the plan), or null when it has none (then daylight comes from wall C's side, as buildScene has it).
 */
export function resolveLight(choice: RoomLightChoice | undefined, towardWindow: [number, number] | null): ResolvedLight {
  const win = towardWindow ?? [0, 1];
  const p = choice?.preset ?? "window";
  switch (p) {
    case "sunny": return { preset: p, from: win, heightDeg: DEFAULT_SUN_HEIGHT, strength: 1.15, colour: "#FFF1DC", fill: 1, sun: 1, softness: 0.004 };
    case "morning": return { preset: p, from: win, heightDeg: 14, strength: 1.1, colour: sunColour(14), fill: 0.95, sun: 0.8, softness: 0.008 };
    case "midday": return { preset: p, from: win, heightDeg: 58, strength: 1.35, colour: sunColour(58), fill: 1.1, sun: 0.7, softness: 0.006 };
    case "evening": return { preset: p, from: win, heightDeg: 7, strength: 0.85, colour: sunColour(7), fill: 0.7, sun: 0.8, softness: 0.008 };
    case "custom": {
      const h = clamp(choice?.heightDeg ?? 30, 3, 80);
      return { preset: p, from: fromDegrees(((choice?.fromDeg ?? 0) % 360 + 360) % 360), heightDeg: h, strength: clamp(choice?.strength ?? 1, 0.4, 1.8), colour: sunColour(h), fill: 1, sun: 0.8, softness: 0.006 };
    }
    default: return { preset: "window", from: win, heightDeg: DEFAULT_SUN_HEIGHT, strength: 1, colour: "#FFF1DC", fill: 1, sun: 0.4, softness: 0.02 };
  }
}

/** The light's colour as a multiplier, its brightness kept (luminance 1): what a surface in the sun takes on. */
export function lightTint(l: ResolvedLight): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(l.colour.slice(i, i + 2), 16) / 255);
  const y = 0.299 * r + 0.587 * g + 0.114 * b || 1;
  return [r / y, g / y, b / y];
}
/**
 * How bright the room is overall against the usual daylight (1): the sky's fill reaches every surface, the sun's
 * strength only what it falls on (the 3D room's share: 0.62 and 0.38). A piece follows it, as the empty room does.
 */
export const lightLevel = (l: ResolvedLight) => 0.62 * l.fill + 0.38 * l.strength;

/** Whether the person changed the light from the default (walls made with the default keep their key). */
export const isCustomLight = (c: RoomLightChoice | undefined) => !!c && c.preset !== "window";

/** The light's direction in the world (towards the light), unit x, y, z. */
export function lightVector(l: ResolvedLight): [number, number, number] {
  const h = (l.heightDeg * Math.PI) / 180, c = Math.cos(h);
  return [l.from[0] * c, Math.sin(h), l.from[1] * c];
}

/**
 * The sun patch as the chosen light shows it: scaled (`sun`) and its edge softened (`softness`, a blur of that share of
 * the picture's width). On pieces it is softer still and weaker (×0.6, twice the blur): the patch is cast on the 3D
 * room's simple stand-in, not on the real piece, and as it was (sharp, full) its window-pane rectangles landed on a
 * real chair as hard bright blocks.
 */
export function softSun(patch: Float32Array, W: number, H: number, l: ResolvedLight, onPiece = false, blur: (m: Float32Array, W: number, H: number, r: number) => Float32Array): Float32Array {
  const r = Math.max(1, Math.round(W * l.softness * (onPiece ? 2 : 1))), k = l.sun * (onPiece ? 0.6 : 1);
  const b = blur(patch, W, H, r);
  const out = new Float32Array(b.length);
  for (let p = 0; p < b.length; p++) out[p] = b[p] * k;
  return out;
}

/**
 * The light in words for the AI finish (step 7), as a wall's camera sees it: `inCamera` is the light's direction
 * there (x right, y up, z towards the camera).
 */
export function lightInWords(l: ResolvedLight, inCamera: readonly [number, number, number]): string {
  const [x, , z] = inCamera;
  const side = Math.abs(x) < 0.25 ? (z > 0 ? "from in front" : "from behind, against the wall") : x < 0 ? "from the left" : "from the right";
  const when = l.preset === "window" ? "soft diffused window light" : l.preset === "morning" ? "low warm morning sun" : l.preset === "midday" ? "bright high midday daylight" : l.preset === "evening" ? "very low orange evening sun" : l.heightDeg < 15 ? "low warm sunlight" : l.heightDeg > 50 ? "high daylight" : "soft daylight";
  return `${when} ${side}`;
}
