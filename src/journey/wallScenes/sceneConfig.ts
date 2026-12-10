/**
 * The scene configuration of a wall picture: the one record of the room, camera, light and rendering that every layer
 * of that wall was made with (docs/rendering-engine-plan.md, phase 2). It is written into the wall's manifest
 * (`scene`), so anything made later from the wall — a remake, an export, the "Make it photoreal" picture — reads the
 * same camera and light instead of guessing them. Built from the 3D room (showroom3d/model.ts), never from a picture.
 */
import type { ShowroomModel } from "../showroom3d/model";

export const SCENE_CONFIG_VERSION = 1;

export type SceneConfig = {
  version: number;
  /** Metres, plan axes: x along wall A (0 at wall D), z from wall A (0) towards wall C, y up from the floor. */
  space: {
    room: { widthM: number; lengthM: number; heightM: number };
    openings: { id: string; wall: string; kind: string; atM: number; widthM: number; sillM: number; headM: number }[];
    pieces: { id: string; name: string; category: string; centre: [number, number]; size: [number, number, number]; rotationDeg: number; onFloor: boolean }[];
  };
  camera: { wall: string; projection: "orthographic"; pitchDeg: number; floorDepthM: number; width: number; height: number; pxPerCm?: number };
  light: {
    /** The main light, towards it, in the camera's frame (x right, y up, z towards the viewer). */
    main: { from: "sun" | "key"; dir: [number, number, number] };
    sun?: { elevationDeg: number; through: string };
    exposure: number;
    ambientOcclusion: { lights: number };
  };
  render: { colourSpace: "sRGB"; toneCurve: string; finish: string; edges: "soft" | "hard" };
};

/** The scene configuration of one wall. */
export function sceneConfig(a: {
  m: ShowroomModel; wall: string; width: number; height: number; floorM: number; pitch: number; pxPerCm?: number;
  light?: { dir: [number, number, number]; from: "sun" | "key"; exposure: number; sun: boolean; sunElevationDeg: number };
  softEdges: boolean;
}): SceneConfig {
  const { m } = a, r3 = (v: number) => Math.round(v * 1000) / 1000;
  const win = m.openings.find((o) => o.kind === "window") ?? m.openings.find((o) => o.kind === "door" && o.wall !== a.wall);
  return {
    version: SCENE_CONFIG_VERSION,
    space: {
      room: { widthM: r3(m.room.w), lengthM: r3(m.room.l), heightM: r3(m.room.h) },
      openings: m.openings.map((o) => ({ id: o.id, wall: o.wall, kind: o.kind, atM: r3(o.at), widthM: r3(o.width), sillM: r3(o.sill), headM: r3(o.head) })),
      pieces: m.pieces.map((p) => ({ id: p.id, name: p.name, category: p.category, centre: [r3(p.cx), r3(p.cz)], size: [r3(p.w), r3(p.d), r3(p.h)], rotationDeg: Math.round((p.rot * 180) / Math.PI), onFloor: true })),
    },
    camera: { wall: a.wall, projection: "orthographic", pitchDeg: Math.round((a.pitch * 180) / Math.PI * 10) / 10, floorDepthM: r3(a.floorM), width: a.width, height: a.height, ...(a.pxPerCm ? { pxPerCm: a.pxPerCm } : {}) },
    light: {
      main: { from: a.light?.from ?? "key", dir: (a.light?.dir ?? [-0.55, 0.65, 0.55]).map(r3) as [number, number, number] },
      ...(a.light?.sun && win ? { sun: { elevationDeg: a.light.sunElevationDeg, through: `${win.kind} ${win.id} on wall ${win.wall}` } } : {}),
      exposure: a.light?.exposure ?? 1,
      ambientOcclusion: { lights: 8 },
    },
    render: { colourSpace: "sRGB", toneCurve: "x − 0.12·sin(2πx)/2π", finish: "warm white balance, soft vignette, fine grain", edges: a.softEdges ? "soft" : "hard" },
  };
}

/** The light of a scene in words, for an AI prompt that must keep it (the "Make it photoreal" picture). */
export function lightInWords(c: SceneConfig | undefined): string {
  if (!c) return "one soft daylight from the upper left";
  const [x, y] = c.light.main.dir;
  const side = x < -0.25 ? "left" : x > 0.25 ? "right" : "front";
  if (c.light.main.from === "sun" && c.light.sun) return `low afternoon sun coming in from the ${side} through the ${c.light.sun.through.split(" ")[0]}, with soft daylight filling the room`;
  return `soft daylight from the ${y > 0.3 ? "upper " : ""}${side}`;
}
