/**
 * The 3D room. Everything is drawn from a ShowroomModel (see model.ts): the room's real size, its doors and
 * windows, each layout piece at its place and footprint, in the moodboard's colours and the matched shape.
 * No part of the scene is fixed to one example room.
 *
 * Shapes are built at a typical size facing +z, then fitted to the piece's footprint from the layout.
 */
import * as THREE from "three";
import type { Wall } from "../state";
import { seenOn, type Extra, type Opening, type PieceModel, type ShowroomModel } from "./model";
import { MATERIAL_KINDS, type MaterialKind } from "../library/materials";
import { isCustomLight, lightInWords, lightLevel, lightTint, lightVector, resolveLight, type ResolvedLight } from "./roomLight";

export type View = "room" | "A" | "B" | "C" | "D" | "doll" | "plan" | "walk";
type G = THREE.Group;
type Mat = THREE.Material;
const PI = Math.PI;

/* ---------- small helpers ---------- */

function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}
const col = (c: string) => new THREE.Color(c);
const tint = (c: string) => col(c).multiplyScalar(1.22);
const lighter = (c: string, t: number) => "#" + col(c).lerp(col("#ffffff"), t).getHexString();
const darker = (c: string, t: number) => "#" + col(c).lerp(col("#000000"), t).getHexString();

type Ctx2D = CanvasRenderingContext2D;
const texCache = new Map<string, THREE.CanvasTexture>();
function ctex(key: string, w: number, h: number, draw: (g: Ctx2D, w: number, h: number) => void, srgb = true) {
  const hit = texCache.get(key);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d");
  if (g) draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  texCache.set(key, t);
  return t;
}
function blot(g: Ctx2D, x: number, y: number, r: number, c: string) {
  const gr = g.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, c); gr.addColorStop(1, "rgba(128,128,128,0)");
  g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
}
function mottle(g: Ctx2D, w: number, h: number, seed: number, n: number, rmin: number, rmax: number, dark: string, light: string) {
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    const x = r() * w, y = r() * h, rad = rmin + r() * (rmax - rmin), c = r() < 0.5 ? dark : light;
    for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
      if (x + ox * w + rad < 0 || x + ox * w - rad > w || y + oy * h + rad < 0 || y + oy * h - rad > h) continue;
      blot(g, x + ox * w, y + oy * h, rad, c);
    }
  }
}
function grain(g: Ctx2D, w: number, h: number, seed: number, n: number, amax: number) {
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    const y = r() * h, a = 0.04 + r() * amax, amp = 1 + r() * 5, k = 1 + Math.floor(r() * 3), ph = r() * 6.283;
    g.strokeStyle = `rgba(${r() < 0.8 ? "70,70,70" : "0,0,0"},${a})`;
    g.lineWidth = 0.6 + r() * 1.8;
    g.beginPath();
    for (let x = 0; x <= w; x += 16) {
      const yy = y + amp * Math.sin((x / w) * 6.283 * k + ph);
      if (x === 0) g.moveTo(x, yy); else g.lineTo(x, yy);
    }
    g.stroke();
  }
}
/* Textures are grey so one image serves every colour: the material's colour tints it. */
const plasterTex = () => {
  const t = ctex("plaster", 512, 512, (g, w, h) => {
    g.fillStyle = "#ECECEC"; g.fillRect(0, 0, w, h);
    mottle(g, w, h, 11, 260, 30, 120, "rgba(60,55,50,0.07)", "rgba(255,255,255,0.09)");
    mottle(g, w, h, 23, 900, 3, 14, "rgba(40,36,32,0.05)", "rgba(255,255,255,0.06)");
  });
  t.repeat.set(0.5, 0.5);
  return t;
};
const woodTex = () => ctex("wood", 512, 512, (g, w, h) => {
  g.fillStyle = "#D6D6D6"; g.fillRect(0, 0, w, h);
  mottle(g, w, h, 5, 40, 40, 160, "rgba(90,90,90,0.25)", "rgba(255,255,255,0.08)");
  grain(g, w, h, 17, 240, 0.2);
});
const plankTex = () => ctex("planks", 1024, 1024, (g, w, h) => {
  const r = rng(107), rows = 16, ph = h / rows;
  for (let j = 0; j < rows; j++) {
    const n = 2 + (r() < 0.5 ? 1 : 0), off = r() * w, cuts: number[] = [];
    for (let i = 0; i < n; i++) cuts.push((off + (i * w) / n + ((r() - 0.5) * w) / n * 0.5 + w) % w);
    cuts.sort((a, b) => a - b);
    for (let i = 0; i < n; i++) {
      const x0 = cuts[i], x1 = i < n - 1 ? cuts[i + 1] : cuts[0] + w, v = Math.round(220 - r() * 60);
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(x0, j * ph, x1 - x0, ph);
      if (x1 > w) g.fillRect(x0 - w, j * ph, x1 - x0, ph);
      g.fillStyle = "rgba(0,0,0,0.55)"; g.fillRect(x0 - 1, j * ph, 2, ph);
    }
  }
  grain(g, w, h, 33, 1500, 0.16);
  g.fillStyle = "rgba(0,0,0,0.5)";
  for (let j = 0; j <= rows; j++) g.fillRect(0, j * ph - 1, w, 2);
});
/** Herringbone parquet, grey (tinted by the material): planks 1 × 5 cells in a staircase, tiling seamlessly. */
const herringboneTex = () => ctex("herringbone", 1200, 1200, (g, w) => {
  const k = 5, N = 40, U = w / N; // planks k cells long; the pattern repeats every 2k cells, so N = 40 tiles
  const shade = (ox: number, oy: number, kind: number) => { const r = rng(((((ox % N) + N) % N) * 97 + ((((oy % N) + N) % N) * 13) + kind * 7) + 1); r(); return Math.round(222 - r() * 64); };
  for (let a = -N; a < 2 * N; a++) for (let b = -N; b < N; b++) {
    const ox = a + b * k, oy = a - b * k;
    for (const kind of [0, 1]) {
      // 0: lying along x at (ox, oy); 1: along y, one cell below
      const x = ox * U, y = (kind ? oy + 1 : oy) * U, pw = (kind ? 1 : k) * U, ph = (kind ? k : 1) * U;
      if (x > w || y > w || x + pw < 0 || y + ph < 0) continue;
      const v = shade(ox, oy, kind);
      g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x, y, pw, ph);
      g.strokeStyle = "rgba(0,0,0,0.5)"; g.lineWidth = 2; g.strokeRect(x, y, pw, ph);
    }
  }
  grain(g, w, w, 51, 1400, 0.12);
});

const weaveTex = () => ctex("weave", 256, 256, (g, w, h) => {
  g.fillStyle = "#808080"; g.fillRect(0, 0, w, h);
  const r = rng(4);
  for (let i = 0; i < 5000; i++) { g.fillStyle = r() < 0.5 ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.12)"; g.fillRect(r() * w, r() * h, 1.5, 1.5); }
}, false);
const rugTex = () => ctex("rug", 1024, 724, (g, w, h) => {
  g.fillStyle = "#E2E2E2"; g.fillRect(0, 0, w, h);
  g.strokeStyle = "#F4F4F4"; g.lineWidth = 10; g.strokeRect(46, 46, w - 92, h - 92);
  g.strokeStyle = "rgba(90,90,90,0.45)"; g.lineWidth = 3; g.strokeRect(70, 70, w - 140, h - 140);
  const r = rng(40);
  for (let i = 0; i < 26000; i++) { g.fillStyle = r() < 0.5 ? "rgba(0,0,0,0.07)" : "rgba(255,255,255,0.08)"; g.fillRect(r() * w, r() * h, 2, 2); }
});
const skyTex = (eve: boolean) => ctex(`sky${eve ? 1 : 0}`, 256, 256, (g, w, h) => {
  const gr = g.createLinearGradient(0, 0, 0, h);
  if (eve) { gr.addColorStop(0, "#141A33"); gr.addColorStop(0.6, "#2B2A4A"); gr.addColorStop(1, "#141A22"); }
  else { gr.addColorStop(0, "#CFE3F2"); gr.addColorStop(0.55, "#F1F3EA"); gr.addColorStop(0.62, "#9DB790"); gr.addColorStop(1, "#6F9068"); }
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  const r = rng(12);
  for (let i = 0; i < 26; i++) blot(g, r() * w, h * 0.5 + r() * h * 0.5, 20 + r() * 40, eve ? "rgba(10,20,18,0.5)" : "rgba(74,120,80,0.5)");
});
function artTex(colors: string[], n: number) {
  return ctex(`art${colors.join("")}${n}`, 512, 360, (g, w, h) => {
    const r = rng(60 + n * 3);
    g.fillStyle = colors[2]; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9; i++) { g.fillStyle = colors[Math.floor(r() * colors.length)]; g.globalAlpha = 0.82; g.fillRect(r() * w * 0.8, r() * h * 0.8, 60 + r() * 200, 50 + r() * 150); }
    g.globalAlpha = 1;
    g.strokeStyle = colors[3]; g.lineWidth = 5; g.beginPath(); g.arc(w * (0.3 + r() * 0.4), h * 0.5, 70, 0, 6.283); g.stroke();
  });
}

/* ---------- materials ---------- */

/** Each material says what it is (Guide.materials: the material pass), so a library piece can respond like it. */
const tagged = <M extends THREE.Material>(m: M, kind: MaterialKind): M => { m.userData.material = kind; return m; };
const std = (c: string, rough: number, metal = 0) => tagged(new THREE.MeshStandardMaterial({ color: col(c), roughness: rough, metalness: metal }), metal ? "metal" : "paint");
const paint = (c: string, rough = 0.5) => std(c, rough, 0);
const metalM = (c: string) => std(c, 0.34, 1);
const woodM = (c: string, rough = 0.42) => tagged(new THREE.MeshStandardMaterial({ map: woodTex(), color: tint(c), roughness: rough }), "wood");
function velvet(c: string) {
  const k = col(c);
  return tagged(new THREE.MeshPhysicalMaterial({ color: k, roughness: 0.92, sheen: 1, sheenRoughness: 0.42, sheenColor: k.clone().lerp(col("#ffffff"), 0.5), bumpMap: weaveTex(), bumpScale: 0.0015 }), "velvet");
}
const leather = (c: string) => tagged(new THREE.MeshPhysicalMaterial({ color: col(c), roughness: 0.48, clearcoat: 0.3, clearcoatRoughness: 0.55, bumpMap: weaveTex(), bumpScale: 0.0008 }), "leather");
const linen = (c: string) => tagged(new THREE.MeshStandardMaterial({ color: col(c), roughness: 0.95, bumpMap: weaveTex(), bumpScale: 0.002 }), "linen");
const boucle = (c: string) => tagged(new THREE.MeshStandardMaterial({ color: col(c), roughness: 1, bumpMap: weaveTex(), bumpScale: 0.007 }), "boucle");
const fab = (kind: string | undefined, c: string): Mat => (kind === "boucle" ? boucle(c) : kind === "leather" ? leather(c) : kind === "velvet" ? velvet(c) : linen(c));
const glass = (c: string, op: number) => tagged(new THREE.MeshPhysicalMaterial({ color: col(c), roughness: 0.04, transparent: true, opacity: op, depthWrite: false }), "glass");
function glow(eve: boolean, k = 1) {
  const v = (eve ? 2.4 : 1.25) * k, m = new THREE.MeshBasicMaterial();
  m.color.setRGB(v, v * 0.84, v * 0.58);
  return m;
}

/* ---------- geometry ---------- */

function add(g: THREE.Object3D, geo: THREE.BufferGeometry, mat: Mat, x = 0, y = 0, z = 0, noShadow = false) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = !noShadow; m.receiveShadow = true;
  g.add(m);
  return m;
}
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cyl = (r1: number, r2: number, h: number, seg = 32) => new THREE.CylinderGeometry(r1, r2, h, seg);
function rrect(w: number, d: number, r: number) {
  const s = new THREE.Shape(), x = -w / 2, y = -d / 2;
  r = Math.max(0.001, Math.min(r, w / 2 - 0.001, d / 2 - 0.001));
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -PI / 2, 0, false);
  s.lineTo(x + w, y + d - r); s.absarc(x + w - r, y + d - r, r, 0, PI / 2, false);
  s.lineTo(x + r, y + d); s.absarc(x + r, y + d - r, r, PI / 2, PI, false);
  s.lineTo(x, y + r); s.absarc(x + r, y + r, r, PI, PI * 1.5, false);
  return s;
}
function extr(shape: THREE.Shape, h: number, b = 0, seg = 14) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.001, h - 2 * b), bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelSegments: 4, curveSegments: seg });
  g.rotateX(-PI / 2); g.translate(0, b, 0);
  return g;
}
const slab = (w: number, d: number, h: number, r: number, b = 0) => extr(rrect(w - 2 * b, d - 2 * b, Math.max(0.002, r - b)), h, b);
function sector(rin: number, rout: number, a0: number, a1: number, h: number, b = 0) {
  rin += b; rout -= b; a0 += b / rout; a1 -= b / rout;
  const s = new THREE.Shape();
  s.moveTo(rout * Math.cos(a0), rout * Math.sin(a0));
  s.absarc(0, 0, rout, a0, a1, false);
  s.lineTo(rin * Math.cos(a1), rin * Math.sin(a1));
  s.absarc(0, 0, rin, a1, a0, true);
  s.closePath();
  return extr(s, h, b, 40);
}
const lathe = (pts: number[][], seg = 40) => new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(p[0], p[1])), seg);
function archShape(w: number, straight: number, x0 = 0) {
  const s = new THREE.Shape(), r = w / 2;
  s.moveTo(x0, 0); s.lineTo(x0, straight); s.absarc(x0 + r, straight, r, PI, 0, true); s.lineTo(x0 + w, 0); s.closePath();
  return s;
}
function rectShape(x0: number, y0: number, w: number, h: number) {
  const s = new THREE.Shape();
  s.moveTo(x0, y0); s.lineTo(x0 + w, y0); s.lineTo(x0 + w, y0 + h); s.lineTo(x0, y0 + h); s.closePath();
  return s;
}
function legs4(g: G, m: Mat, hw: number, hd: number, h: number, zc = 0) {
  for (const [x, z] of [[hw, hd], [-hw, hd], [hw, -hd], [-hw, -hd]]) add(g, cyl(0.02, 0.015, h, 12), m, x, h / 2, zc + z);
}
function pillow(g: G, mat: Mat, x: number, y: number, z: number, ry = 0, rx = 0, s = 1) {
  const pm = add(g, new THREE.SphereGeometry(0.2, 28, 20), mat, x, y, z);
  pm.scale.set(s, s * 0.95, s * 0.4); pm.rotation.order = "YXZ"; pm.rotation.y = ry; pm.rotation.x = rx;
  return pm;
}
const leafM = (i: number) => new THREE.MeshStandardMaterial({ color: col(i % 3 === 0 ? "#3C6B4A" : i % 3 === 1 ? "#2F5A3D" : "#28503A"), roughness: 0.4 });

/* ---------- furniture shapes (typical size, front towards +z) ---------- */

type Style = { wood: string; metal: string; accent: string; light: string; seating: string };
type Build = (g: G, p: PieceModel, st: Style, eve: boolean) => void;

const sofa: Build = (g, p, st) => {
  const sh = p.shape, mat = fab(p.fabric, p.color), br = metalM(st.metal), pm1 = fab("linen", st.accent), pm2 = fab("linen", st.light);
  if (sh === "curved" || sh === "channel") {
    const R = 2.6, th = Math.asin(1.2 / R), a0 = PI / 2 - th, a1 = PI / 2 + th;
    const c = new THREE.Group(); c.position.set(0, 0, R); g.add(c);
    add(c, sector(R - 0.84, R - 0.06, a0 + 0.02, a1 - 0.02, 0.07), std("#1E1512", 0.6));
    add(c, sector(R - 0.9, R, a0, a1, 0.3, 0.035), mat, 0, 0.07, 0);
    for (let i = 0; i < 3; i++) add(c, sector(R - 0.93, R - 0.25, a0 + ((a1 - a0) * i) / 3 + 0.006, a0 + ((a1 - a0) * (i + 1)) / 3 - 0.006, 0.16, 0.045), mat, 0, 0.33, 0);
    if (sh === "channel") {
      add(c, sector(R - 0.07, R, a0, a1, 0.44, 0.02), mat, 0, 0.35, 0);
      for (let i = 0; i < 13; i++) { const a = a0 + ((i + 0.5) / 13) * (a1 - a0); add(c, new THREE.CapsuleGeometry(0.088, 0.36, 8, 18), mat, (R - 0.15) * Math.cos(a), 0.628, -(R - 0.15) * Math.sin(a)); }
    } else add(c, sector(R - 0.27, R, a0, a1, 0.48, 0.06), mat, 0, 0.35, 0);
    for (const [a, m, t] of [[a0 + 0.17, pm1, 0.12], [a1 - 0.2, pm2, -0.1]] as [number, Mat, number][]) pillow(c, m, (R - 0.4) * Math.cos(a), 0.66, -(R - 0.4) * Math.sin(a), a + PI / 2 + t, 0.28);
    return;
  }
  if (sh === "modular") {
    for (const x of [-0.8, 0, 0.8]) { add(g, slab(0.79, 0.95, 0.38, 0.09, 0.06), mat, x, 0, 0.475); add(g, slab(0.79, 0.3, 0.36, 0.11, 0.08), mat, x, 0.36, 0.16); }
    pillow(g, pm1, -0.75, 0.58, 0.48, 0.3, -0.2, 0.9); pillow(g, pm2, 0.85, 0.58, 0.48, -0.2, -0.2, 0.9);
    return;
  }
  if (sh === "daybed") {
    const wd = woodM(st.wood, 0.45);
    add(g, slab(2.4, 0.95, 0.06, 0.02, 0.01), wd, 0, 0.2, 0.475);
    for (const [x, z] of [[1.12, 0.08], [-1.12, 0.08], [1.12, 0.87], [-1.12, 0.87]]) add(g, box(0.06, 0.2, 0.06), wd, x, 0.1, z);
    add(g, slab(2.34, 0.9, 0.2, 0.07, 0.05), mat, 0, 0.26, 0.475);
    for (const x of [-1.02, 1.02]) add(g, new THREE.CapsuleGeometry(0.1, 0.62, 8, 18), mat, x, 0.56, 0.475).rotation.x = PI / 2;
    [-0.6, 0, 0.6].forEach((x, j) => { add(g, slab(0.52, 0.16, 0.4, 0.07, 0.055), j === 1 ? pm1 : mat, x, 0.46, 0.12).rotation.x = -0.16; });
    return;
  }
  const tux = sh === "tuxedo", armH = tux ? 0.46 : 0.3, backH = tux ? 0.46 : 0.5;
  legs4(g, br, 1.1, 0.375, 0.11, 0.475);
  add(g, slab(2.4, 0.95, 0.25, 0.05, 0.03), mat, 0, 0.11, 0.475);
  add(g, slab(2.4, 0.2, backH, 0.06, 0.04), mat, 0, 0.33, 0.1);
  if (sh === "rolled") {
    for (const x of [-1.08, 1.08]) { add(g, cyl(0.16, 0.16, 0.93, 28), mat, x, 0.5, 0.475).rotation.x = PI / 2; add(g, slab(0.26, 0.93, 0.2, 0.04, 0.03), mat, x, 0.33, 0.475); }
    add(g, cyl(0.11, 0.11, 2.36, 28), mat, 0, 0.83, 0.1).rotation.z = PI / 2;
  } else for (const x of [-1.1, 1.1]) add(g, slab(0.2, 0.95, armH, 0.06, 0.04), mat, x, 0.33, 0.475);
  if (tux) {
    add(g, slab(1.98, 0.72, 0.16, 0.05, 0.04), mat, 0, 0.34, 0.57);
    for (const x of [-0.74, -0.25, 0.25, 0.74]) add(g, slab(0.46, 0.14, 0.3, 0.06, 0.05), mat, x, 0.49, 0.28).rotation.x = -0.1;
  } else {
    for (const x of [-0.66, 0, 0.66]) { add(g, slab(0.65, 0.7, 0.16, 0.05, 0.04), mat, x, 0.34, 0.58); add(g, slab(0.63, 0.17, 0.36, 0.07, 0.055), mat, x, 0.49, 0.3).rotation.x = -0.14; }
    pillow(g, pm1, -0.78, 0.7, 0.42, 0.25, -0.25); pillow(g, pm2, 0.8, 0.7, 0.42, -0.2, -0.25);
  }
  if (sh === "chaise") { add(g, slab(0.84, 0.66, 0.25, 0.05, 0.03), mat, 0.78, 0.11, 1.26); add(g, slab(0.8, 0.64, 0.16, 0.05, 0.04), mat, 0.78, 0.34, 1.25); }
};

const chair: Build = (g, p, st) => {
  const sh = p.shape, mat = fab(p.fabric, p.color), br = metalM(st.metal);
  if (sh === "tub" || sh === "channelt") {
    for (const [x, z] of [[0.22, 0.22], [-0.22, 0.22], [0.22, -0.22], [-0.22, -0.22]]) add(g, cyl(0.02, 0.014, 0.14, 14), br, x, 0.07, z);
    add(g, lathe([[0, 0], [0.33, 0], [0.365, 0.03], [0.375, 0.2], [0.36, 0.26], [0, 0.26]]), mat, 0, 0.14, 0);
    add(g, lathe([[0, 0], [0.26, 0], [0.3, 0.03], [0.305, 0.08], [0.27, 0.12], [0, 0.125]]), mat, 0, 0.37, 0.02);
    const b0 = -PI / 2 + 0.95, b1 = PI * 1.5 - 0.95;
    if (sh === "channelt") {
      add(g, sector(0.35, 0.385, b0, b1, 0.42, 0.015), mat, 0, 0.36, 0);
      for (let i = 0; i < 12; i++) { const a = b0 + ((i + 0.5) / 12) * (b1 - b0); add(g, new THREE.CapsuleGeometry(0.052, 0.3, 6, 14), mat, 0.315 * Math.cos(a), 0.57, -0.315 * Math.sin(a)); }
    } else add(g, sector(0.255, 0.385, b0, b1, 0.46, 0.05), mat, 0, 0.36, 0);
  } else if (sh === "club" || sh === "wing") {
    legs4(g, br, 0.3, 0.3, 0.1);
    add(g, slab(0.78, 0.78, 0.26, 0.06, 0.04), mat, 0, 0.1, 0);
    for (const x of [-0.31, 0.31]) add(g, slab(0.16, 0.78, 0.3, 0.06, 0.04), mat, x, 0.34, 0);
    add(g, slab(0.78, 0.18, sh === "wing" ? 0.68 : 0.44, 0.07, 0.05), mat, 0, 0.34, -0.3);
    add(g, slab(0.46, 0.56, 0.14, 0.05, 0.04), mat, 0, 0.35, 0.07);
    if (sh === "wing") for (const x of [-0.34, 0.34]) add(g, slab(0.1, 0.3, 0.38, 0.04, 0.03), mat, x, 0.64, -0.12);
  } else if (sh === "slipper") {
    legs4(g, br, 0.26, 0.28, 0.1);
    add(g, slab(0.64, 0.68, 0.26, 0.07, 0.05), mat, 0, 0.1, 0);
    add(g, slab(0.64, 0.16, 0.48, 0.07, 0.05), mat, 0, 0.3, -0.27).rotation.x = -0.15;
  } else {
    for (const x of [-0.31, 0.31]) {
      add(g, box(0.02, 0.02, 0.72), br, x, 0.01, 0); add(g, box(0.02, 0.58, 0.02), br, x, 0.29, 0.35);
      add(g, box(0.02, 0.82, 0.02), br, x, 0.41, -0.35); add(g, box(0.02, 0.02, 0.72), br, x, 0.58, 0);
    }
    add(g, slab(0.6, 0.62, 0.05, 0.02, 0.015), mat, 0, 0.33, 0.02).rotation.x = 0.12;
    add(g, slab(0.6, 0.05, 0.5, 0.02, 0.015), mat, 0, 0.36, -0.3).rotation.x = -0.2;
  }
};

const table: Build = (g, p, st) => {
  const sh = p.shape, wd = () => woodM(p.color, 0.35), br = metalM(st.metal);
  const disc = (r: number, y: number, sx: number, sz: number, th: number, x = 0, z = 0, m: Mat = wd()) => { const d = add(g, lathe([[0, 0], [r - 0.02, 0], [r, 0.012], [r, th - 0.012], [r - 0.02, th], [0, th]], 64), m, x, y, z); d.scale.set(sx, 1, sz); };
  const drum = (r: number, h: number, x: number, z: number) => add(g, lathe([[0, 0], [r - 0.015, 0], [r, 0.015], [r, h - 0.015], [r - 0.015, h], [0, h]], 56), tagged(paint(p.color, 0.3), "stone"), x, 0, z);
  if (sh === "oval") { disc(0.52, 0.354, 1.06, 0.6, 0.046); add(g, cyl(0.1, 0.12, 0.355, 32), wd(), -0.26, 0.1775, 0); add(g, cyl(0.1, 0.12, 0.355, 32), wd(), 0.26, 0.1775, 0); }
  else if (sh === "ovalframe") {
    disc(0.5, 0.382, 1.08, 0.6, 0.02, 0, 0, glass("#4A3F38", 0.5));
    for (const [r, y, t] of [[0.5, 0.38, 0.013], [0.36, 0.12, 0.009]]) { const m = add(g, new THREE.TorusGeometry(r, t, 12, 80), br, 0, y, 0); m.rotation.x = PI / 2; m.scale.set(1.08, 0.6, 1); }
    for (const [x, z] of [[0.4, 0.14], [-0.4, 0.14], [0.4, -0.14], [-0.4, -0.14]]) add(g, cyl(0.011, 0.011, 0.38, 12), br, x, 0.19, z);
  } else if (sh === "drums") { drum(0.345, 0.38, -0.2, 0); drum(0.235, 0.3, 0.36, 0.08); }
  else if (sh === "round") { disc(0.44, 0.36, 1, 1, 0.045); add(g, lathe([[0, 0], [0.26, 0], [0.27, 0.02], [0.1, 0.08], [0.08, 0.3], [0.14, 0.36], [0, 0.36]], 40), wd(), 0, 0, 0); }
  else if (sh === "rect") { add(g, slab(1.1, 0.6, 0.05, 0.03, 0.01), wd(), 0, 0.35, 0); for (const [x, z] of [[0.5, 0.25], [-0.5, 0.25], [0.5, -0.25], [-0.5, -0.25]]) add(g, box(0.05, 0.35, 0.05), wd(), x, 0.175, z); add(g, slab(1.0, 0.5, 0.02, 0.02, 0.005), wd(), 0, 0.1, 0); }
  else if (sh === "plinth") { add(g, slab(0.96, 0.56, 0.05, 0.02, 0.005), std("#1E1512", 0.6)); add(g, slab(1.04, 0.62, 0.31, 0.03, 0.015), wd(), 0, 0.05, 0); }
  else if (sh === "nest") {
    disc(0.36, 0.385, 1, 1, 0.025, -0.18, 0); disc(0.26, 0.295, 1, 1, 0.025, 0.36, 0.1);
    for (let i = 0; i < 3; i++) { const a = i * 2.094; add(g, cyl(0.009, 0.009, 0.385, 10), br, -0.18 + Math.cos(a) * 0.3, 0.1925, Math.sin(a) * 0.3); add(g, cyl(0.009, 0.009, 0.295, 10), br, 0.36 + Math.cos(a + 1) * 0.21, 0.1475, 0.1 + Math.sin(a + 1) * 0.21); }
  } else {
    disc(0.42, 0.36, 1.1, 0.62, 0.04, -0.16, 0); disc(0.33, 0.36, 1, 0.72, 0.04, 0.26, 0.08);
    for (const [x, z] of [[-0.42, 0], [0.38, 0.1], [0, -0.12]]) add(g, cyl(0.03, 0.02, 0.36, 16), wd(), x, 0.18, z);
  }
};

const side: Build = (g, p, st) => {
  const sh = p.shape, top = () => woodM(p.color, 0.38), br = metalM(st.metal);
  const tdisc = (r: number, y: number, th: number) => add(g, lathe([[0, 0], [r - 0.01, 0], [r, 0.01], [r, th - 0.008], [r - 0.01, th], [0, th]], 48), top(), 0, y, 0);
  if (sh === "tripod") { tdisc(0.22, 0.466, 0.034); for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.5, lg = add(g, cyl(0.011, 0.009, 0.5, 12), br, Math.cos(a) * 0.12, 0.235, Math.sin(a) * 0.12); lg.rotation.order = "YXZ"; lg.rotation.y = -a; lg.rotation.z = -0.22; } }
  else if (sh === "drum") add(g, lathe([[0, 0], [0.185, 0], [0.2, 0.015], [0.2, 0.485], [0.185, 0.5], [0, 0.5]], 48), paint(p.color, 0.3));
  else if (sh === "ctable") { add(g, slab(0.38, 0.36, 0.03, 0.015, 0.005), top(), 0, 0.47, 0); for (const z of [-0.15, 0.15]) { add(g, box(0.02, 0.47, 0.02), br, 0.17, 0.235, z); add(g, box(0.34, 0.015, 0.02), br, 0.01, 0.0075, z); } }
  else if (sh === "cube") add(g, slab(0.38, 0.38, 0.5, 0.025, 0.012), top());
  else if (sh === "discs") for (const [r, y] of [[0.2, 0], [0.13, 0.17], [0.2, 0.33]]) add(g, lathe([[0, 0], [r - 0.02, 0], [r, 0.03], [r, 0.14], [r - 0.02, 0.17], [0, 0.17]], 44), top(), 0, y, 0);
  else { tdisc(0.21, 0.46, 0.04); add(g, cyl(0.016, 0.016, 0.45, 16), br, 0, 0.235, 0); add(g, cyl(0.15, 0.16, 0.014, 40), br, 0, 0.007, 0); }
};

const shelf: Build = (g, p, st) => {
  const sh = p.shape, wd = woodM(p.color, 0.45), br = metalM(st.metal), bw = 0.8, bh = 2.0, bd = 0.35, t = 0.026, r = rng(77);
  const back = paint(st.accent, 0.3), n = 4, gap = (bh - 0.063) / n;
  const lv = Array.from({ length: n }, (_, i) => 0.063 + i * gap);
  let ys: number[];
  if (sh === "credenza") {
    legs4(g, br, 0.34, 0.12, 0.08, 0.19);
    add(g, slab(0.8, 0.38, 0.68, 0.015, 0.006), wd, 0, 0.08, 0.19);
    add(g, box(0.004, 0.62, 0.004), std("#1E1512", 0.6), 0, 0.42, 0.382, true);
    for (const y of [1.2, 1.55, 1.9]) add(g, box(0.8, 0.03, 0.24), wd, 0, y, 0.12);
    ys = [0.762, 1.217, 1.567];
  } else {
    if (sh === "etagere") {
      for (const [x, z] of [[-0.39, 0.01], [0.39, 0.01], [-0.39, 0.34], [0.39, 0.34]]) add(g, box(0.02, bh, 0.02), br, x, bh / 2, z);
      for (const y of [...lv, bh - 0.015]) add(g, box(bw - 0.04, 0.03, bd - 0.02), wd, 0, y, bd / 2);
    } else {
      add(g, box(bw, bh, 0.014), wd, 0, bh / 2, 0.007);
      for (const x of [-bw / 2 + t / 2, bw / 2 - t / 2]) add(g, box(t, bh, bd), wd, x, bh / 2, bd / 2);
      for (const y of [...lv, bh - t / 2]) add(g, box(bw - 2 * t, t, bd - 0.01), wd, 0, y, bd / 2);
      if (sh === "arch") {
        const fs = rectShape(-bw / 2, 0, bw, bh), ah = new THREE.Path();
        ah.moveTo(-0.33, 0.1); ah.lineTo(-0.33, bh - 0.45); ah.absarc(0, bh - 0.45, 0.33, PI, 0, true); ah.lineTo(0.33, 0.1); ah.closePath(); fs.holes.push(ah);
        add(g, new THREE.ExtrudeGeometry(fs, { depth: 0.02, bevelEnabled: false, curveSegments: 28 }), wd, 0, 0, bd - 0.01);
        add(g, box(bw - 2 * t - 0.01, bh - 0.1, 0.006), back, 0, bh / 2, 0.018, true);
      } else add(g, box(bw - 2 * t - 0.01, gap - t - 0.01, 0.006), back, 0, lv[1] + gap / 2, 0.018, true);
    }
    ys = lv.map((y) => y + 0.015);
  }
  const bc = [st.accent, st.seating, st.light, darker(p.color, 0.3), st.metal], zc = sh === "credenza" ? 0.12 : 0.16, xs = sh === "arch" ? 0.78 : 1;
  ys.forEach((y, j) => {
    let x = -0.34 * xs;
    const count = j % 2 ? 5 : 8;
    for (let k = 0; k < count; k++) { const w = 0.026 + r() * 0.03, hh = Math.min(gap - 0.08, 0.2 + r() * 0.1); add(g, box(w, hh, 0.15 + r() * 0.04), paint(bc[Math.floor(r() * bc.length)], 0.7), x + w / 2, y + hh / 2, zc); x += w + 0.003; }
    if (j % 2) add(g, lathe([[0, 0], [0.045, 0], [0.075, 0.07], [0.07, 0.15], [0.03, 0.22], [0.038, 0.26], [0, 0.26]], 30), paint(j === 1 ? st.accent : st.light, 0.25), 0.2 * xs, y, zc).scale.setScalar(Math.min(1, (gap - 0.06) / 0.26));
  });
};

const consoleT: Build = (g, p, st) => {
  const sh = p.shape, br = metalM(st.metal), mat = () => woodM(p.color, 0.4);
  if (sh === "waterfall") { add(g, slab(0.95, 0.35, 0.045, 0.01, 0.004), mat(), 0, 0.805, 0); for (const x of [-0.4525, 0.4525]) add(g, slab(0.045, 0.35, 0.81, 0.01, 0.004), mat(), x, 0, 0); }
  else if (sh === "demilune") {
    const top = add(g, sector(0.001, 0.46, 0, PI, 0.04, 0.005), mat(), 0, 0.81, -0.175); top.rotation.y = PI;
    for (const [x, z] of [[-0.38, -0.15], [0.38, -0.15], [0, 0.2]]) add(g, cyl(0.016, 0.01, 0.81, 14), br, x, 0.405, z);
  } else if (sh === "plinth") { add(g, slab(0.89, 0.31, 0.06, 0.01, 0.003), std("#1E1512", 0.6)); add(g, slab(0.95, 0.35, 0.79, 0.02, 0.01), mat(), 0, 0.06, 0); add(g, box(0.004, 0.7, 0.004), std("#1E1512", 0.6), 0, 0.45, 0.176, true); }
  else if (sh === "trestle") {
    add(g, slab(0.95, 0.35, 0.04, 0.012, 0.006), mat(), 0, 0.81, 0);
    for (const x of [-0.33, 0.33]) { [-0.1, 0.1].forEach((z, j) => { add(g, cyl(0.012, 0.012, 0.83, 12), br, x, 0.405, z).rotation.x = j ? -0.07 : 0.07; }); add(g, box(0.014, 0.014, 0.22), br, x, 0.3, 0); }
  } else {
    add(g, slab(0.95, 0.35, 0.04, 0.012, 0.006), mat(), 0, 0.81, 0); add(g, slab(0.89, 0.31, 0.13, 0.008, 0.004), mat(), 0, 0.68, 0);
    for (const x of [-0.22, 0.22]) add(g, new THREE.SphereGeometry(0.014, 14, 10), br, x, 0.745, 0.165);
    for (const [x, z] of [[0.42, 0.13], [-0.42, 0.13], [0.42, -0.13], [-0.42, -0.13]]) add(g, cyl(0.014, 0.01, 0.68, 14), br, x, 0.34, z);
  }
};

const bed: Build = (g, p, st) => {
  const sh = p.shape, mat = fab(p.fabric, p.color), wd = woodM(st.wood, 0.45), W = 1.7, D = 2.1;
  // head against -z, foot towards +z
  if (sh === "platform") { add(g, slab(W + 0.2, D + 0.1, 0.18, 0.02, 0.008), wd, 0, 0.06, 0); add(g, slab(W + 0.2, 0.06, 0.7, 0.02, 0.008), wd, 0, 0.24, -D / 2); legs4(g, wd, W / 2, D / 2 - 0.05, 0.06); }
  else {
    add(g, slab(W + 0.08, D + 0.06, 0.3, 0.04, 0.02), mat, 0, 0.04, 0);
    if (sh === "curvedhead") { const hb = add(g, new THREE.ExtrudeGeometry(archShape(W + 0.1, 0.55, -(W + 0.1) / 2), { depth: 0.1, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 3, curveSegments: 28 }), mat, 0, 0.1, -D / 2 - 0.08); hb.scale.y = 0.75; }
    else if (sh === "channelhead") { add(g, slab(W + 0.1, 0.06, 1.0, 0.03, 0.015), mat, 0, 0.1, -D / 2 - 0.03); for (let i = 0; i < 9; i++) add(g, new THREE.CapsuleGeometry(0.085, 0.72, 6, 14), mat, -W / 2 + 0.1 + i * ((W - 0.2) / 8), 0.68, -D / 2 + 0.06); }
    else add(g, slab(W + 0.1, 0.12, 1.05, 0.06, 0.04), mat, 0, 0.1, -D / 2 - 0.04);
  }
  const top = sh === "platform" ? 0.24 : 0.34;
  add(g, slab(W, D - 0.06, 0.22, 0.08, 0.05), paint("#F3EEE6", 0.9), 0, top, 0.02);
  add(g, slab(W + 0.04, D * 0.62, 0.06, 0.06, 0.03), linen(st.light), 0, top + 0.2, D * 0.17);
  add(g, slab(W + 0.05, 0.55, 0.05, 0.05, 0.025), linen(st.accent), 0, top + 0.25, D / 2 - 0.36);
  for (const x of [-W / 4, W / 4]) add(g, slab(0.66, 0.42, 0.14, 0.09, 0.06), paint("#F6F2EA", 0.9), x, top + 0.2, -D / 2 + 0.32).rotation.x = 0.18;
};

const dining: Build = (g, p) => {
  const wd = () => woodM(p.color, 0.38);
  if (p.shape === "round") { add(g, lathe([[0, 0], [0.58, 0], [0.6, 0.012], [0.6, 0.038], [0.58, 0.05], [0, 0.05]], 64), wd(), 0, 0.7, 0); add(g, lathe([[0, 0], [0.34, 0], [0.35, 0.03], [0.09, 0.1], [0.07, 0.62], [0.16, 0.7], [0, 0.7]], 40), wd()); }
  else if (p.shape === "oval") { const d = add(g, lathe([[0, 0], [0.58, 0], [0.6, 0.012], [0.6, 0.038], [0.58, 0.05], [0, 0.05]], 64), wd(), 0, 0.7, 0); d.scale.set(1.6, 1, 0.8); for (const x of [-0.5, 0.5]) add(g, cyl(0.11, 0.16, 0.7, 32), wd(), x, 0.35, 0); }
  else { add(g, slab(1.8, 0.9, 0.05, 0.02, 0.008), wd(), 0, 0.7, 0); for (const [x, z] of [[0.82, 0.38], [-0.82, 0.38], [0.82, -0.38], [-0.82, -0.38]]) add(g, box(0.07, 0.7, 0.07), wd(), x, 0.35, z); }
};

const dchair: Build = (g, p, st) => {
  const wd = woodM(p.color, 0.45), seat = fab("linen", st.light);
  for (const [x, z] of [[0.19, 0.19], [-0.19, 0.19], [0.19, -0.19], [-0.19, -0.19]]) add(g, cyl(0.018, 0.014, 0.45, 12), wd, x, 0.225, z);
  add(g, slab(0.46, 0.46, 0.07, 0.06, 0.03), seat, 0, 0.44, 0);
  if (p.shape === "curvedback") add(g, sector(0.2, 0.235, 0.35, PI - 0.35, 0.36, 0.012), wd, 0, 0.5, 0.02);
  else { for (const x of [-0.19, 0.19]) add(g, cyl(0.016, 0.016, 0.42, 12), wd, x, 0.66, -0.2); add(g, slab(0.44, 0.03, 0.2, 0.012, 0.006), wd, 0, 0.68, -0.2); }
};

const desk: Build = (g, p, st) => {
  const wd = () => woodM(p.color, 0.4), br = metalM(st.metal);
  add(g, slab(1.4, 0.65, 0.04, 0.012, 0.006), wd(), 0, 0.71, 0);
  if (p.shape === "trestle") for (const x of [-0.5, 0.5]) { [-0.22, 0.22].forEach((z, j) => { add(g, cyl(0.014, 0.014, 0.73, 12), br, x, 0.355, z).rotation.x = j ? -0.1 : 0.1; }); add(g, box(0.014, 0.014, 0.4), br, x, 0.3, 0); }
  else { add(g, slab(1.3, 0.55, 0.1, 0.008, 0.004), wd(), 0, 0.61, 0); for (const [x, z] of [[0.64, 0.27], [-0.64, 0.27], [0.64, -0.27], [-0.64, -0.27]]) add(g, cyl(0.02, 0.014, 0.62, 14), br, x, 0.31, z); }
};

const media: Build = (g, p, st) => {
  add(g, slab(1.7, 0.4, 0.05, 0.01, 0.003), std("#1E1512", 0.6)); add(g, slab(1.8, 0.45, 0.45, 0.015, 0.006), woodM(p.color, 0.4), 0, 0.05, 0);
  for (const x of [-0.45, 0, 0.45]) add(g, box(0.004, 0.38, 0.004), std("#1E1512", 0.6), x, 0.28, 0.226, true);
  for (const x of [-0.5, 0.5]) add(g, new THREE.SphereGeometry(0.012, 12, 8), metalM(st.metal), x, 0.3, 0.232);
};

const wardrobe: Build = (g, p, st) => {
  add(g, slab(1.76, 0.56, 0.06, 0.01, 0.003), std("#1E1512", 0.6)); add(g, slab(1.8, 0.6, 2.14, 0.012, 0.006), woodM(p.color, 0.45), 0, 0.06, 0);
  for (const x of [-0.45, 0, 0.45]) add(g, box(0.004, 2.04, 0.004), std("#1E1512", 0.6), x, 1.13, 0.301, true);
  for (const x of [-0.5, -0.4, 0.4, 0.5]) add(g, cyl(0.008, 0.008, 0.3, 10), metalM(st.metal), x, 1.1, 0.315);
};

const bench: Build = (g, p, st) => {
  if (p.shape === "pouf") { add(g, lathe([[0, 0], [0.25, 0], [0.3, 0.06], [0.31, 0.3], [0.27, 0.38], [0, 0.4]], 48), fab(p.fabric ?? "boucle", p.color)); return; }
  legs4(g, metalM(st.metal), 0.52, 0.16, 0.3);
  add(g, slab(1.2, 0.42, 0.14, 0.06, 0.04), fab(p.fabric, p.color), 0, 0.3, 0);
};

const lamp: Build = (g, p, st, eve) => {
  const sh = p.shape, br = metalM(p.color), sc = st.light;
  const shadeM = () => new THREE.MeshStandardMaterial({ color: col(sc), roughness: 0.92, side: THREE.DoubleSide, emissive: col("#FFB978"), emissiveIntensity: eve ? 0.8 : 0.12, bumpMap: weaveTex(), bumpScale: 0.002 });
  const dome = () => new THREE.MeshStandardMaterial({ color: col(p.color), roughness: 0.34, metalness: 1, side: THREE.DoubleSide });
  if (sh === "column") { add(g, slab(0.3, 0.3, 0.04, 0.02, 0.008), br); add(g, cyl(0.125, 0.125, 1.2, 40), new THREE.MeshStandardMaterial({ color: col("#F4EBDB"), roughness: 0.95, emissive: col("#FFC98A"), emissiveIntensity: eve ? 0.9 : 0.25 }), 0, 0.64, 0, true); return; }
  if (sh === "tripod") {
    const wd = woodM(st.wood, 0.45);
    for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.4, lg = add(g, cyl(0.014, 0.018, 1.22, 12), wd, Math.cos(a) * 0.14, 0.59, Math.sin(a) * 0.14); lg.rotation.order = "YXZ"; lg.rotation.y = -a; lg.rotation.z = -0.23; }
    add(g, new THREE.CylinderGeometry(0.17, 0.22, 0.3, 44, 1, true), shadeM(), 0, 1.4, 0); add(g, new THREE.SphereGeometry(0.04, 14, 10), glow(eve), 0, 1.38, 0, true);
    return;
  }
  add(g, cyl(0.15, 0.16, 0.022, 40), br, 0, 0.011, 0);
  if (sh === "arc") {
    add(g, cyl(0.012, 0.012, 1.5, 14), br, 0, 0.75, 0);
    add(g, new THREE.TorusGeometry(0.55, 0.012, 10, 48, PI * 0.72), br, -0.55, 1.5, 0);
    const ex = -0.55 + 0.55 * Math.cos(PI * 0.72), ey = 1.5 + 0.55 * Math.sin(PI * 0.72);
    const dm = add(g, new THREE.SphereGeometry(0.17, 40, 20, 0, PI * 2, 0, PI / 2), dome(), ex - 0.03, ey - 0.2, 0);
    dm.receiveShadow = false;
    add(g, new THREE.SphereGeometry(0.045, 16, 12), glow(eve), ex - 0.03, ey - 0.16, 0, true);
    return;
  }
  add(g, cyl(0.011, 0.011, sh === "torch" ? 1.6 : 1.36, 14), br, 0, sh === "torch" ? 0.82 : 0.7, 0);
  if (sh === "torch") { add(g, new THREE.CylinderGeometry(0.17, 0.04, 0.16, 40, 1, true), dome(), 0, 1.68, 0); add(g, cyl(0.12, 0.12, 0.008, 30), glow(eve, 0.8), 0, 1.7, 0, true); }
  else if (sh === "globe") add(g, new THREE.SphereGeometry(0.14, 40, 28), new THREE.MeshStandardMaterial({ color: col("#FFF3DE"), roughness: 0.35, emissive: col("#FFC98A"), emissiveIntensity: eve ? 1.5 : 0.45 }), 0, 1.5, 0, true);
  else { add(g, new THREE.CylinderGeometry(0.14, 0.21, 0.28, 44, 1, true), shadeM(), 0, 1.47, 0); add(g, new THREE.SphereGeometry(0.04, 14, 10), glow(eve), 0, 1.44, 0, true); }
};

const plant: Build = (g, p) => {
  const sh = p.shape, r = rng(5), stem = std("#4A3A2A", 0.8);
  add(g, lathe([[0, 0], [0.13, 0], [0.17, 0.05], [0.19, 0.34], [0.175, 0.36], [0.165, 0.33], [0, 0.33]], 40), paint(p.color, 0.5));
  add(g, cyl(0.16, 0.16, 0.01, 30), paint("#2A1F18", 1), 0, 0.325, 0);
  if (sh === "snake") for (let i = 0; i < 16; i++) { const a = r() * 6.283, d = r() * 0.1, hh = 0.5 + r() * 0.55, lf = add(g, new THREE.SphereGeometry(0.5, 12, 14), leafM(i), Math.cos(a) * d, 0.33 + hh / 2, Math.sin(a) * d); lf.scale.set(0.085, hh, 0.02); lf.rotation.set((r() - 0.5) * 0.3, a, (r() - 0.5) * 0.3); }
  else if (sh === "palm") for (let i = 0; i < 9; i++) {
    const a = i * 0.7 + r() * 0.3, tilt = 0.25 + r() * 0.35, len = 0.9 + r() * 0.5, sx = Math.cos(a), sz = Math.sin(a);
    const s2 = add(g, cyl(0.006, 0.009, len, 6), std("#5C7A4A", 0.7), (sx * Math.sin(tilt) * len) / 2, 0.33 + (Math.cos(tilt) * len) / 2, (sz * Math.sin(tilt) * len) / 2); s2.rotation.order = "YXZ"; s2.rotation.y = -a; s2.rotation.z = -tilt;
    const lf = add(g, new THREE.SphereGeometry(0.5, 14, 10), leafM(i), sx * Math.sin(tilt) * (len + 0.12), 0.33 + Math.cos(tilt) * len + 0.02, sz * Math.sin(tilt) * (len + 0.12)); lf.scale.set(0.62, 0.03, 0.22); lf.rotation.order = "YXZ"; lf.rotation.y = -a; lf.rotation.z = -0.5 + tilt;
  } else if (sh === "olive") {
    add(g, cyl(0.014, 0.024, 1.15, 10), stem, 0, 0.905, 0);
    for (let i = 0; i < 90; i++) { const a = r() * 6.283, rr = Math.pow(r(), 0.6) * 0.34, yy = 1.3 + r() * 0.6, k = 1 - Math.abs(yy - 1.6) * 0.8, lf = add(g, new THREE.SphereGeometry(0.05, 8, 6), std(i % 2 ? "#7F8F72" : "#6B7C60", 0.6), Math.cos(a) * rr * k, yy, Math.sin(a) * rr * k); lf.scale.set(1, 0.22, 0.4); lf.rotation.set(r() * 3, r() * 6, r() * 3); }
  } else [[0, 0, 1.25, 0.02], [0.05, 0.04, 0.95, -0.12], [-0.05, -0.03, 0.8, 0.14]].forEach((s, si) => {
    add(g, cyl(0.011, 0.016, s[2], 8), stem, s[0], 0.33 + s[2] / 2, s[1]).rotation.z = s[3];
    const n = si === 0 ? 11 : 7;
    for (let i = 0; i < n; i++) { const hgt = 0.45 + (i / n) * (s[2] - 0.2) + 0.33, rad = 0.13 + r() * 0.05, a = i * 2.4 + si, lf = add(g, new THREE.SphereGeometry(0.12, 14, 10), leafM(i), s[0] - Math.sin(s[3]) * (hgt - 0.33) + Math.cos(a) * rad, hgt, s[1] + Math.sin(a) * rad); lf.scale.set(1.05, 0.07, 0.56); lf.rotation.order = "YXZ"; lf.rotation.y = -a; lf.rotation.z = 0.5 + r() * 0.3; }
  });
};

const piano: Build = (g, p, st) => {
  const wd = woodM(p.color, 0.28), br = metalM(st.metal);
  // back against -z, keys towards +z
  add(g, slab(1.5, 0.35, 1.25, 0.02, 0.008), wd, 0, 0, -0.125);
  add(g, slab(1.54, 0.39, 0.03, 0.01, 0.005), wd, 0, 1.25, -0.115);
  add(g, slab(1.46, 0.28, 0.1, 0.015, 0.006), wd, 0, 0.62, 0.17);
  add(g, box(1.24, 0.014, 0.15), paint("#F4EFE4", 0.25), 0, 0.726, 0.22);
  for (let i = 0; i < 51; i++) { const k = i % 7; if (k === 2 || k === 6) continue; add(g, box(0.012, 0.014, 0.09), paint("#17120F", 0.3), -0.608 + i * 0.0238, 0.738, 0.19, true); }
  for (const x of [-0.69, 0.69]) add(g, box(0.07, 0.62, 0.07), wd, x, 0.31, 0.26);
  for (const x of [-0.1, 0, 0.1]) add(g, box(0.03, 0.012, 0.09), br, x, 0.07, 0.1);
};

const other: Build = (g, p) => { add(g, slab(1, 1, 1, 0.03, 0.015), woodM(p.color, 0.5)); };

const BUILDERS: Record<string, Build> = { sofa, chair, table, side, shelf, console: consoleT, bed, dining, dchair, desk, media, wardrobe, bench, lamp, plant, piano, other };
/** Round or free-standing things keep their proportions; the rest stretch to the layout's footprint. */
const UNIFORM = new Set(["lamp", "plant", "side", "dchair", "chair"]);

/** One piece: its shape, moved and scaled onto its footprint from the layout. */
export function buildPiece(p: PieceModel, st: Style, eve: boolean): G {
  const outer = new THREE.Group();
  outer.userData.id = p.id;
  outer.position.set(p.cx, 0, p.cz);
  outer.rotation.y = p.rot;
  if (p.category === "rug") {
    const m = tagged(new THREE.MeshStandardMaterial({ map: rugTex(), color: tint(p.color), roughness: 1, bumpMap: weaveTex(), bumpScale: 0.004 }), "rug");
    if (p.shape === "rect") { const geo = new THREE.PlaneGeometry(p.w, p.d); geo.rotateX(-PI / 2); add(outer, geo, m, 0, 0.012, 0, true); }
    else { const geo = new THREE.CircleGeometry(0.5, 72); geo.rotateX(-PI / 2); const c = add(outer, geo, m, 0, 0.012, 0, true); const k = p.shape === "round" ? Math.min(p.w, p.d) : 0; c.scale.set(k || p.w, 1, k || p.d); }
    return outer;
  }
  const inner = new THREE.Group();
  (BUILDERS[p.category] ?? other)(inner, p, st, eve);
  const bb = new THREE.Box3().setFromObject(inner), size = bb.getSize(new THREE.Vector3()), mid = bb.getCenter(new THREE.Vector3());
  inner.position.set(-mid.x, -bb.min.y, -mid.z);
  const scale = new THREE.Group();
  let sx = p.w / Math.max(0.01, size.x), sz = p.d / Math.max(0.01, size.z);
  if (UNIFORM.has(p.category)) sx = sz = Math.min(sx, sz);
  const sy = p.category === "other" || p.category === "piano" || p.category === "shelf" || p.category === "wardrobe" ? p.h / Math.max(0.01, size.y) : Math.max(0.8, Math.min(1.25, Math.sqrt(sx * sz)));
  scale.scale.set(sx, sy, sz);
  scale.add(inner); outer.add(scale);
  return outer;
}

/* ---------- the room shell ---------- */

type Frame = { len: number; /** World position for a point `t` metres along the plan axis, `y` up, `n` into the room. */ at: (t: number, y: number, n: number) => THREE.Vector3; ry: number; /** +1 when the wall's own x runs with the plan axis. */ sign: 1 | -1 };
function frames(W: number, L: number): Record<Wall, Frame> {
  return {
    A: { len: W, at: (t, y, n) => new THREE.Vector3(t, y, n), ry: 0, sign: 1 },
    C: { len: W, at: (t, y, n) => new THREE.Vector3(t, y, L - n), ry: PI, sign: -1 },
    D: { len: L, at: (t, y, n) => new THREE.Vector3(n, y, t), ry: PI / 2, sign: -1 },
    B: { len: L, at: (t, y, n) => new THREE.Vector3(W - n, y, t), ry: -PI / 2, sign: 1 },
  };
}

function openingHole(o: Opening, x: number) {
  if (o.kind === "door" && o.arched) return archShape(o.width, o.head - o.width / 2, x - o.width / 2);
  return rectShape(x - o.width / 2, o.sill, o.width, o.head - o.sill);
}

function buildShell(scene: THREE.Scene, m: ShowroomModel, eve: boolean) {
  const { w: W, l: L, h: H } = m.room, F = frames(W, L), sf = m.surfaces;
  const white = paint("#EFEAE2", 0.5);
  const shell = new THREE.Group(); scene.add(shell);
  add(shell, box(W + 0.5, 0.14, L + 0.5), paint("#D8CEC6", 0.9), W / 2, -0.071, L / 2, true);
  const ceil = add(shell, new THREE.PlaneGeometry(W, L), paint("#F1ECE5", 0.95), W / 2, H, L / 2, true); ceil.rotation.x = PI / 2; ceil.userData.ceiling = true;
  const floorTex = plankTex(), fgeo = new THREE.PlaneGeometry(L, W); fgeo.rotateX(-PI / 2);
  const fmat = new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.42, color: tint(sf.floor) });
  const fl = add(shell, fgeo, fmat, W / 2, 0, L / 2, true); fl.rotation.y = PI / 2; fl.userData.id = "floor";
  // one texture object serves every room size: set its tiling for this floor
  floorTex.repeat.set(L / 2, W / 2);

  const skirt = paint(lighter(sf.wall, 0.35), 0.6);
  for (const wall of ["A", "B", "C", "D"] as Wall[]) {
    const f = F[wall], grp = new THREE.Group();
    grp.position.copy(f.at(f.len / 2, 0, 0)); grp.rotation.y = f.ry; grp.userData.wall = wall; grp.userData.id = "walls";
    shell.add(grp);
    const lx = (t: number) => f.sign * (t - f.len / 2); // plan position → the wall's own x
    const here = m.openings.filter((o) => o.wall === wall);
    const shape = rectShape(-f.len / 2, 0, f.len, H);
    for (const o of here) shape.holes.push(openingHole(o, lx(o.at)));
    add(grp, new THREE.ShapeGeometry(shape, 24), new THREE.MeshStandardMaterial({ color: col(sf.wall), map: plasterTex(), bumpMap: plasterTex(), bumpScale: 0.006, roughness: 0.93 }), 0, 0, 0, true);
    // skirting, broken at doors
    const doors = here.filter((o) => o.kind === "door").map((o) => [lx(o.at) - o.width / 2 - 0.1, lx(o.at) + o.width / 2 + 0.1]).sort((a, b) => a[0] - b[0]);
    let x0 = -f.len / 2;
    for (const [a, b] of [...doors, [f.len / 2, f.len / 2]]) { if (a - x0 > 0.05) add(grp, box(a - x0, 0.09, 0.016), skirt, (a + x0) / 2, 0.045, 0.008, true); x0 = Math.max(x0, b); }

    for (const o of here) {
      const x = lx(o.at), og = new THREE.Group(); og.position.set(x, 0, 0); grp.add(og);
      if (o.kind === "window") {
        const hgt = o.head - o.sill, ring = rectShape(-o.width / 2, 0, o.width, hgt), hole = new THREE.Path();
        hole.moveTo(-o.width / 2 + 0.055, 0.055); hole.lineTo(o.width / 2 - 0.055, 0.055); hole.lineTo(o.width / 2 - 0.055, hgt - 0.055); hole.lineTo(-o.width / 2 + 0.055, hgt - 0.055); hole.closePath(); ring.holes.push(hole);
        og.userData.pick = `window-${o.id}`; // its frame, glass and view all count as the window
        add(og, new THREE.ExtrudeGeometry(ring, { depth: 0.22, bevelEnabled: false }), white, 0, o.sill, -0.22).userData.id = `window-${o.id}`;
        add(og, box(0.05, hgt - 0.1, 0.05), white, 0, o.sill + hgt / 2, -0.12);
        add(og, new THREE.PlaneGeometry(o.width - 0.1, hgt - 0.1), glass("#DCEBF2", 0.12), 0, o.sill + hgt / 2, -0.13, true);
        add(og, box(o.width + 0.12, 0.035, 0.16), white, 0, o.sill - 0.015, 0.06);
        const sky = new THREE.MeshBasicMaterial({ map: skyTex(eve) }); sky.color.setRGB(eve ? 0.5 : 1.7, eve ? 0.5 : 1.7, eve ? 0.6 : 1.7);
        add(og, new THREE.PlaneGeometry(o.width + 1.6, hgt + 1.2), sky, 0, o.sill + hgt / 2, -0.75, true).userData.id = "sky";
      } else {
        const dm = paint(sf.door, 0.36); og.userData.id = "doors";
        if (o.arched) {
          const band = archShape(o.width + 0.18, o.head - o.width / 2, -o.width / 2 - 0.09); band.holes.push(archShape(o.width, o.head - o.width / 2, -o.width / 2));
          add(og, new THREE.ExtrudeGeometry(band, { depth: 0.13, bevelEnabled: false, curveSegments: 28 }), dm, 0, 0, -0.11);
          add(og, new THREE.ShapeGeometry(archShape(o.width, o.head - o.width / 2, -o.width / 2), 28), paint(sf.door, 0.32), 0, 0, -0.09, true);
        } else {
          const band = rectShape(-o.width / 2 - 0.07, 0, o.width + 0.14, o.head + 0.07); band.holes.push(rectShape(-o.width / 2, 0, o.width, o.head));
          add(og, new THREE.ExtrudeGeometry(band, { depth: 0.13, bevelEnabled: false }), white, 0, 0, -0.11);
          add(og, new THREE.PlaneGeometry(o.width, o.head), dm, 0, o.head / 2, -0.07, true);
        }
        const inset = paint(darker(sf.door, 0.2), 0.36), pw = o.width - 0.28;
        add(og, box(pw, 0.62, 0.012), inset, 0, 0.52, -0.064, true); add(og, box(pw, Math.max(0.3, o.head - (o.arched ? o.width / 2 : 0) - 1.1), 0.012), inset, 0, 0.98 + Math.max(0.3, o.head - (o.arched ? o.width / 2 : 0) - 1.1) / 2, -0.064, true);
        add(og, new THREE.SphereGeometry(0.03, 20, 14), metalM(sf.metal), o.width / 2 - 0.14, 1.02, -0.03);
      }
    }
    for (const r of m.radiators.filter((x) => x.wall === wall)) {
      const n = Math.round(r.width / 0.1);
      for (let i = 0; i < n; i++) add(grp, slab(0.075, 0.07, 0.4, 0.02, 0.008), white, lx(r.at) - r.width / 2 + 0.05 + i * 0.1, 0.2, 0.075);
    }
  }
  return F;
}

function buildExtras(scene: THREE.Scene, m: ShowroomModel, F: Record<Wall, Frame>, eve: boolean) {
  const sf = m.surfaces, H = m.room.h;
  for (const e of m.extras) {
    const f = F[e.wall], grp = new THREE.Group(); grp.userData.id = e.id; grp.userData.wall = e.wall; scene.add(grp);
    if (e.kind === "pendant") {
      grp.userData.wall = undefined;
      const over = m.pieces.find((p) => p.category === "dining") ?? m.pieces.find((p) => p.category === "table") ?? m.pieces.find((p) => p.category === "bed");
      const x = over?.cx ?? m.room.w / 2, z = over?.cz ?? m.room.l / 2, br = metalM(e.color), cord = std("#2A211C", 0.6);
      add(grp, cyl(0.16, 0.16, 0.02, 40), br, x, H - 0.01, z, true);
      for (const [dx, dz, y] of [[-0.3, 0.06, H - 0.72], [0.04, -0.12, H - 0.98], [0.31, 0.1, H - 0.6]]) {
        add(grp, cyl(0.004, 0.004, H - y - 0.14, 6), cord, x + dx, (H + y + 0.14) / 2, z + dz, true);
        add(grp, cyl(0.03, 0.036, 0.07, 20), br, x + dx, y + 0.135, z + dz);
        add(grp, new THREE.SphereGeometry(0.035, 16, 12), glow(eve), x + dx, y, z + dz, true);
        add(grp, new THREE.SphereGeometry(0.115, 40, 28), glass("#FFF4E0", 0.22), x + dx, y, z + dz, true);
      }
      continue;
    }
    grp.rotation.y = f.ry;
    if (e.kind === "curtains") {
      const mat = fab("linen", e.color); mat.side = THREE.DoubleSide;
      grp.position.copy(f.at(f.len / 2, 0, 0));
      const lx = (t: number) => f.sign * (t - f.len / 2);
      for (const o of m.openings.filter((x) => x.wall === e.wall && x.kind === "window")) {
        const top = Math.min(H - 0.12, o.head + 0.22), hgt = top - 0.03;
        for (const sgn of [-1, 1]) {
          const geo = new THREE.PlaneGeometry(0.56, hgt, 48, 10), pos = geo.attributes.position;
          for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), y = pos.getY(i), u = x / 0.56 + 0.5, pinch = 0.55 + 0.45 * ((y + hgt / 2) / hgt); pos.setZ(i, Math.sin(u * PI * 11) * 0.04 * (1.15 - pinch * 0.3)); pos.setX(i, x * (0.9 + 0.1 * pinch)); }
          geo.computeVertexNormals();
          add(grp, geo, mat, lx(o.at) + sgn * (o.width / 2 + 0.12), 0.03 + hgt / 2, 0.11);
        }
        add(grp, cyl(0.012, 0.012, o.width + 1.0, 14), metalM(sf.metal), lx(o.at), top + 0.02, 0.11).rotation.z = PI / 2;
      }
      continue;
    }
    grp.position.copy(f.at(Math.max(0.6, Math.min(f.len - 0.6, e.at)), e.y, 0));
    if (e.kind === "mirror") {
      add(grp, new THREE.CircleGeometry(0.39, 64), new THREE.MeshStandardMaterial({ color: col("#E4EAEE"), roughness: 0.03, metalness: 1 }), 0, 0, 0.016, true);
      add(grp, new THREE.TorusGeometry(0.395, 0.014, 16, 96), metalM(e.color), 0, 0, 0.02);
    } else {
      add(grp, box(1.0, 0.7, 0.03), metalM(sf.metal), 0, 0, 0.017);
      add(grp, new THREE.PlaneGeometry(0.94, 0.64), new THREE.MeshStandardMaterial({ map: artTex([e.color, sf.seating, sf.light, sf.metal], e.wall.charCodeAt(0)), roughness: 0.85 }), 0, 0, 0.034, true);
    }
  }
}

/** From the room's middle towards its first window, on the plan (unit x, z), or null when it has none. */
export function towardWindow(m: ShowroomModel): [number, number] | null {
  const win = m.openings.find((o) => o.kind === "window");
  if (!win) return null;
  const at = frames(m.room.w, m.room.l)[win.wall].at(win.at, 0, 0);
  const x = at.x - m.room.w / 2, z = at.z - m.room.l / 2, n = Math.hypot(x, z) || 1;
  return [x / n, z / n];
}
/** Step 1: the room's light as the person configured it (see roomLight.ts). */
export const lightOf = (m: ShowroomModel): ResolvedLight => resolveLight(m.light, towardWindow(m));
/** Step 7: the room's light in words, as a wall's camera sees it (for the AI finish). */
export function lightWordsFor(m: ShowroomModel, wall: Wall): string {
  const l = lightOf(m), camera = elevationCamera(m.room, wall);
  camera.updateMatrixWorld(true);
  const v = new THREE.Vector3(...lightVector(l)).transformDirection(camera.matrixWorldInverse);
  return lightInWords(l, [v.x, v.y, v.z]);
}

export type Built = { scene: THREE.Scene; envScene: THREE.Scene; sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight; points: THREE.PointLight[] };

/** The whole room for a model. Needs no renderer, so it can be checked without a screen. */
export function buildScene(m: ShowroomModel, eve: boolean): Built {
  const { w: W, l: L, h: H } = m.room, sf = m.surfaces;
  const scene = new THREE.Scene();
  scene.background = col("#EFE7E1");
  const F = buildShell(scene, m, eve);
  const st: Style = { wood: sf.wood, metal: sf.metal, accent: sf.accent, light: sf.light, seating: sf.seating };
  for (const p of m.pieces) scene.add(buildPiece(p, st, eve));
  buildExtras(scene, m, F, eve);

  const hemi = new THREE.HemisphereLight(col("#FFF4E4"), col("#5A4A3C"), eve ? 0.07 : 0.34); scene.add(hemi);
  // daylight comes in through the first window; without one, from the wall C side
  const win = m.openings.find((o) => o.kind === "window"), wf = F[win?.wall ?? "C"], out = wf.at(win?.at ?? wf.len / 2, 0, -3.2), inn = wf.at(win?.at ?? wf.len / 2, 0, Math.min(W, L) * 0.7);
  const sun = new THREE.DirectionalLight(col("#FFF1DC"), eve ? 0 : 1.55);
  sun.position.set(out.x, H + 1.7, out.z); sun.target.position.set(inn.x, 0, inn.z); scene.add(sun); scene.add(sun.target);
  // step 1: a light the person configured (the default stays as above: walls made before keep their look)
  if (isCustomLight(m.light)) {
    const l = lightOf(m), v = lightVector(l), dist = Math.max(W, L) * 2.2, mid = new THREE.Vector3(W / 2, 0, L / 2);
    sun.position.set(mid.x + v[0] * dist, v[1] * dist, mid.z + v[2] * dist); sun.target.position.copy(mid);
    sun.color = col(l.colour); sun.intensity *= l.strength; hemi.intensity *= l.fill;
  }
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  const span = Math.max(W, L) * 0.85 + 1;
  Object.assign(sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 0.5, far: span * 3 + 8 });
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
  const points: THREE.PointLight[] = [];
  const pt = (x: number, y: number, z: number, day: number, night: number, shadow = false) => {
    const p = new THREE.PointLight(col("#FFC98A"), eve ? night : day, Math.max(6.5, Math.max(W, L) * 1.3), 1.6);
    p.position.set(x, y, z);
    if (shadow) { p.castShadow = true; p.shadow.mapSize.set(1024, 1024); p.shadow.bias = -0.003; }
    scene.add(p); points.push(p);
  };
  pt(W / 2, H - 0.75, L / 2, 0.35, 2.3, true);
  for (const p of m.pieces.filter((x) => x.category === "lamp").slice(0, 2)) pt(p.cx, 1.42, p.cz, 0.22, 1.5);

  const envScene = new THREE.Scene();
  const eb = new THREE.Mesh(box(10, 6, 10), new THREE.MeshBasicMaterial({ side: THREE.BackSide })); (eb.material as THREE.MeshBasicMaterial).color.setRGB(0.42, 0.4, 0.37); envScene.add(eb);
  const panel = (w: number, h: number, x: number, y: number, z: number, ry: number, r: number, g2: number, b2: number) => { const pm = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })); (pm.material as THREE.MeshBasicMaterial).color.setRGB(r, g2, b2); pm.position.set(x, y, z); pm.rotation.y = ry; envScene.add(pm); };
  panel(2.6, 2.0, 0, 0.3, 4.9, PI, 5, 5.2, 5.6); panel(1.4, 1.4, -4.9, 0.6, 0, PI / 2, 2.2, 1.8, 1.3); panel(1.2, 1.2, 4.9, 0.8, -1, -PI / 2, 2.4, 2.0, 1.5);
  const envI = eve ? 0.22 : 1;
  scene.traverse((o) => { const mt = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined; if (mt && "envMapIntensity" in mt) mt.envMapIntensity = envI; });
  return { scene, envScene, sun, hemi, points };
}

/* ---------- camera views ---------- */

export function viewFor(v: View, room: ShowroomModel["room"], aspect = 1.5) {
  const { w: W, l: L, h: H } = room, deg = (r: number) => (r * 180) / PI;
  const fit = (len: number, dist: number) => Math.max(34, Math.min(78, deg(2 * Math.atan(Math.max(H / 2 + 0.15, len / 2 / aspect) / dist))));
  const big = Math.max(W, L);
  switch (v) {
    case "A": return { p: [W / 2, 1.4, L - 0.3], t: [W / 2, 1.28, 0], f: fit(W, L - 0.3), mode: "look" as const, hide: [] as Wall[] };
    case "C": return { p: [W / 2, 1.5, 0.3], t: [W / 2, 1.25, L], f: fit(W, L - 0.3), mode: "look" as const, hide: [] as Wall[] };
    case "B": return { p: [0.3, 1.4, L / 2], t: [W, 1.25, L / 2], f: fit(L, W - 0.3), mode: "look" as const, hide: [] as Wall[] };
    case "D": return { p: [W - 0.3, 1.4, L / 2], t: [0, 1.28, L / 2], f: fit(L, W - 0.3), mode: "look" as const, hide: [] as Wall[] };
    case "doll": return { p: [W / 2 + big * 1.25, big * 1.25, L / 2 + big * 1.35], t: [W / 2, 0.7, L / 2], f: 34, mode: "orbit" as const, hide: ["B", "C"] as Wall[] };
    case "plan": return { p: [W / 2, big * 2 + 1.5, L / 2 + 0.01], t: [W / 2, 0, L / 2], f: 36, mode: "fixed" as const, hide: ["B", "C"] as Wall[] };
    case "walk": return { p: [W / 2, 1.6, L - 0.5], t: [W / 2, 1.5, 0], f: 68, mode: "look" as const, hide: [] as Wall[] };
    default: return { p: [W - 0.6, 1.5, L - 0.4], t: [W * 0.38, 1.05, L * 0.2], f: 60, mode: "look" as const, hide: [] as Wall[] };
  }
}

/* ---------- the live showroom on a canvas ---------- */

export type Showroom = {
  update: (m: ShowroomModel, eve: boolean) => void; setView: (v: View, instant?: boolean) => void; dispose: () => void;
  /** Walking tour: step forward/back and sideways (metres) and turn (radians), staying inside the room at eye height. */
  walk: (forward: number, strafe: number, turn: number) => void;
};

/** Keeps a walking eye inside the room, a little off the walls. */
export function clampInside(x: number, z: number, room: ShowroomModel["room"], margin = 0.3) {
  return [Math.max(margin, Math.min(room.w - margin, x)), Math.max(margin, Math.min(room.l - margin, z))] as const;
}

export function createShowroom(canvas: HTMLCanvasElement, model: ShowroomModel, onSelect: (id: string) => void): Showroom {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.useLegacyLights = true;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const camera = new THREE.PerspectiveCamera(60, 1.5, 0.08, 80);
  const pos = new THREE.Vector3(), tgt = new THREE.Vector3();
  let built: Built | null = null, env: THREE.Texture | null = null, m = model, view: View = "room";
  let mode: "look" | "orbit" | "fixed" = "look", dirty = true, raf = 0, cw = 0, ch = 0, alive = true;
  let tween: { p0: THREE.Vector3; t0: THREE.Vector3; f0: number; p: THREE.Vector3; t: THREE.Vector3; f: number; s: number } | null = null;

  const disposeScene = (b: Built) => b.scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    mesh.geometry?.dispose?.();
    const mt = mesh.material as Mat | Mat[] | undefined;
    (Array.isArray(mt) ? mt : mt ? [mt] : []).forEach((x) => x.dispose());
  });
  const applyHide = () => {
    const hide = viewFor(view, m.room).hide;
    built?.scene.traverse((o) => { if (o.userData.wall) o.visible = !hide.includes(o.userData.wall); });
  };
  const update = (next: ShowroomModel, eve: boolean) => {
    const resized = next.room.w !== m.room.w || next.room.l !== m.room.l || next.room.h !== m.room.h;
    m = next;
    if (built) disposeScene(built);
    built = buildScene(m, eve);
    if (!env) { try { env = pmrem.fromScene(built.envScene, 0.03).texture; } catch { env = null; } }
    built.scene.environment = env;
    renderer.toneMappingExposure = eve ? 1.3 : 1;
    applyHide();
    if (resized) setView(view, true);
    dirty = true;
  };
  const setView = (v: View, instant = false) => {
    view = v;
    const c = viewFor(v, m.room, cw && ch ? cw / ch : 1.5);
    mode = c.mode;
    applyHide();
    const p = new THREE.Vector3(...(c.p as [number, number, number])), t = new THREE.Vector3(...(c.t as [number, number, number]));
    if (instant) { pos.copy(p); tgt.copy(t); camera.fov = c.f; camera.updateProjectionMatrix(); tween = null; }
    else tween = { p0: pos.clone(), t0: tgt.clone(), f0: camera.fov, p, t, f: c.f, s: performance.now() };
    dirty = true;
  };

  const tick = () => {
    if (!alive) return;
    raf = requestAnimationFrame(tick);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w && h && (w !== cw || h !== ch)) { cw = w; ch = h; renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); dirty = true; }
    if (tween) {
      const u = Math.min(1, (performance.now() - tween.s) / 800), e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
      pos.lerpVectors(tween.p0, tween.p, e); tgt.lerpVectors(tween.t0, tween.t, e);
      camera.fov = tween.f0 + (tween.f - tween.f0) * e; camera.updateProjectionMatrix();
      if (u >= 1) tween = null;
      dirty = true;
    }
    if (dirty && built && w && h) { camera.position.copy(pos); camera.lookAt(tgt); renderer.render(built.scene, camera); dirty = false; }
  };

  let drag: { x: number; y: number; sx: number; sy: number; moved: boolean } | null = null;
  const down = (e: PointerEvent) => { drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false }; try { canvas.setPointerCapture(e.pointerId); } catch { /* not capturable */ } };
  const move = (e: PointerEvent) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY;
    if (Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) > 5) drag.moved = true;
    if (!drag.moved || mode === "fixed" || tween) return;
    const look = mode === "look", v = look ? tgt.clone().sub(pos) : pos.clone().sub(tgt), len = v.length();
    let yaw = Math.atan2(v.x, v.z), pitch = Math.asin(Math.max(-1, Math.min(1, v.y / len)));
    if (look) { yaw += dx * 0.004; pitch = Math.max(-0.9, Math.min(0.75, pitch + dy * 0.003)); }
    else { yaw -= dx * 0.005; pitch = Math.max(0.18, Math.min(1.45, pitch + dy * 0.004)); }
    v.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(len);
    if (look) tgt.copy(pos).add(v); else pos.copy(tgt).add(v);
    dirty = true;
  };
  const up = (e: PointerEvent) => {
    const d = drag; drag = null;
    if (!d || d.moved || !built) return;
    const rc = canvas.getBoundingClientRect(), ray = new THREE.Raycaster();
    camera.position.copy(pos); camera.lookAt(tgt); camera.updateMatrixWorld();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - rc.left) / rc.width) * 2 - 1, -((e.clientY - rc.top) / rc.height) * 2 + 1), camera);
    for (const hit of ray.intersectObjects(built.scene.children, true)) {
      let vis = true, id: string | undefined;
      for (let o: THREE.Object3D | null = hit.object; o; o = o.parent) { if (!o.visible) vis = false; id ??= o.userData.id; }
      if (!vis) continue;
      if (id && id !== "sky") onSelect(id);
      return;
    }
  };
  canvas.addEventListener("pointerdown", down); canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);

  const walk = (forward: number, strafe: number, turn: number) => {
    if (tween) return;
    mode = "look";
    const v = tgt.clone().sub(pos), len = Math.max(0.5, v.length());
    let yaw = Math.atan2(v.x, v.z);
    const pitch = Math.asin(Math.max(-1, Math.min(1, v.y / len)));
    yaw += turn;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const [x, z] = clampInside(pos.x + fx * forward - fz * strafe, pos.z + fz * forward + fx * strafe, m.room);
    pos.set(x, 1.6, z);
    tgt.set(x + fx * Math.cos(pitch) * len, 1.6 + Math.sin(pitch) * len, z + fz * Math.cos(pitch) * len);
    dirty = true;
  };

  update(model, false);
  setView("room", true);
  raf = requestAnimationFrame(tick);
  return {
    update, setView, walk,
    dispose: () => {
      alive = false; cancelAnimationFrame(raf);
      canvas.removeEventListener("pointerdown", down); canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up); canvas.removeEventListener("pointercancel", up);
      if (built) disposeScene(built);
      env?.dispose(); pmrem.dispose(); renderer.dispose();
    },
  };
}

/* ---------- guide pictures for the hyper-realistic walls ---------- */

export type Guide = {
  /** The wall seen straight on, as a JPEG data address. */
  image: string;
  width: number; height: number;
  /** Where each item is in the picture, in percent: [x, y, w, h], clipped to the frame. Keyed by item id. */
  boxes: Record<string, [number, number, number, number]>;
  /** Which item each pixel shows (front-most): 0 is nothing, n is keys[n - 1]. Same size as the image. */
  ids?: { data: Uint16Array; keys: string[] };
  /**
   * Each piece's own outline box (its vertices seen by the camera, %, [x, y, w, h]), whole even where something stands
   * in front of it. Tighter than `boxes` (its 3D box's corners) for a rounded piece: what a ready-made piece is
   * stretched to (the piece library).
   */
  outlines?: Record<string, [number, number, number, number]>;
  /** Each standing piece's whole outline (1/0 per pixel, same size as the image), even where another stands in front. */
  alone?: Record<string, Uint8Array>;
  /**
   * The surface direction each pixel shows (front-most; x right, y up, z towards the camera, three numbers a pixel,
   * 0 0 0 where nothing is): what a piece is relit by (compose.ts relightBySurface).
   */
  normals?: Float32Array;
  /** Every pixel's material (front-most): an index into MATERIAL_KINDS (library/materials.ts), 255 where nothing is. */
  materials?: Uint8Array;
  /** Every pixel's place in the room, metres (x y z a pixel, NaN where nothing is): for materials' real textures. */
  positions?: Float32Array;
  /** The room's main light (its daylight, the sun through the first window) as this camera sees it: unit x, y, z. */
  light?: [number, number, number];
  /** A light the person configured (step 1): its colour (luminance 1) and overall brightness against the usual. */
  lightTint?: [number, number, number]; lightLevel?: number;
};

/** A camera looking straight at a wall from inside the room, framing exactly the wall: its length and its height. */
/** Looking down at a seating wall so the floor (and the rug) in front of it shows. */
const FLOOR_PITCH = (16 * Math.PI) / 180;

/**
 * The camera angle each kind of layout box needs to be shown whole (degrees looked down from straight on), and
 * how far into the room its floor view may reach (share of the room's depth). Pieces against the wall (shelves,
 * consoles, wardrobes, lamps…) need none: straight on shows them whole. A wall is seen at the steepest angle and
 * the deepest floor any of its boxes needs.
 *   seating and rugs: the seat, its legs and the rug in front              16°
 *   a coffee table: its top, so it doesn't hide the sofa's front            20°
 *   a desk: its top and the chair at it                                     22°
 *   a bed: the mattress and bedding, not just the headboard                 28°
 *   a dining table with its chairs: the whole top and every chair,
 *   the far ones above the table and the near ones in front of it           30°
 */
export const VIEW_FOR: Partial<Record<PieceModel["category"], { deg: number; reach: number }>> = {
  sofa: { deg: 16, reach: 0.6 }, chair: { deg: 16, reach: 0.6 }, bench: { deg: 16, reach: 0.6 }, side: { deg: 16, reach: 0.6 }, rug: { deg: 16, reach: 0.6 },
  table: { deg: 20, reach: 0.6 }, desk: { deg: 22, reach: 0.7 }, bed: { deg: 28, reach: 0.8 },
  dining: { deg: 30, reach: 0.85 }, dchair: { deg: 30, reach: 0.85 },
};

/** The boxes on a wall that need a view from above. */
const needsView = (m: ShowroomModel, wall: Wall) => m.pieces.filter((p) => seenOn(p, wall) && VIEW_FOR[p.category]);

/**
 * How much floor to show in front of a wall: enough to take in every box that needs a view from above (its far
 * edge plus 40 cm; at least 1.2 m, at most what the deepest-reaching box allows of the room's depth); none for a
 * wall with only pieces against it.
 */
export function floorDepthFor(m: ShowroomModel, wall: Wall): number {
  const depth = wall === "A" || wall === "C" ? m.room.l : m.room.w;
  const seat = needsView(m, wall);
  if (!seat.length) return 0;
  const far = (p: PieceModel) => ({ A: p.cz + p.d / 2, C: m.room.l - (p.cz - p.d / 2), D: p.cx + p.w / 2, B: m.room.w - (p.cx - p.w / 2) })[wall];
  const reach = Math.max(...seat.map((p) => VIEW_FOR[p.category]!.reach));
  return Math.max(1.2, Math.min(depth * reach, Math.max(...seat.map(far)) + 0.4));
}

/** The camera angle (radians looked down) a wall needs: the steepest its boxes need, or straight on. */
export function pitchFor(m: ShowroomModel, wall: Wall): number {
  const seat = needsView(m, wall);
  return seat.length ? (Math.max(...seat.map((p) => VIEW_FOR[p.category]!.deg)) * Math.PI) / 180 : 0;
}

/** A wall seen from slightly above, so `floorM` metres of floor in front of it show: the camera and the extent it covers. */
function floorCamera(room: ShowroomModel["room"], wall: Wall, floorM: number, aspect?: number, pitch = FLOOR_PITCH) {
  const { w: W, l: L, h: H } = room, depth = wall === "A" || wall === "C" ? L : W;
  const n = { A: [0, 0, -1], C: [0, 0, 1], B: [1, 0, 0], D: [-1, 0, 0] }[wall];
  const T = new THREE.Vector3(...({ A: [W / 2, H / 2, 0], C: [W / 2, H / 2, L], B: [W, H / 2, L / 2], D: [0, H / 2, L / 2] }[wall] as [number, number, number]));
  const N = new THREE.Vector3(n[0], n[1], n[2]), dist = depth + 3;
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, dist + depth + 6);
  cam.position.copy(T).addScaledVector(N, -dist).add(new THREE.Vector3(0, dist * Math.tan(pitch), 0));
  cam.lookAt(T);
  cam.updateMatrixWorld();
  // the wall's corners and the floor `floorM` out in front of it, in the camera's view
  const side = new THREE.Vector3().crossVectors(N, new THREE.Vector3(0, 1, 0)).normalize();
  const len = wall === "A" || wall === "C" ? W : L;
  const pts: THREE.Vector3[] = [];
  for (const s of [-len / 2, len / 2]) {
    const base = T.clone().addScaledVector(side, s).setY(0);
    pts.push(base.clone().setY(H), base.clone(), base.clone().addScaledVector(N, -floorM));
  }
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of pts) { const v = p.applyMatrix4(cam.matrixWorldInverse); x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); }
  const hw = (x1 - x0) / 2;
  let hh = (y1 - y0) / 2;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const extent = { w: hw * 2, h: hh * 2 };
  // fit the wall's width exactly (no empty strips at the sides for the picture model to fill with invented
  // furniture), keeping the ceiling line at the top: a wider canvas shows a little less floor, a taller one more
  let top = cy + hh;
  if (aspect && aspect > 0) { hh = hw / aspect; top = y1; }
  const mid = top - hh;
  cam.left = cx - hw; cam.right = cx + hw; cam.top = mid + hh; cam.bottom = mid - hh;
  cam.updateProjectionMatrix();
  return { cam, extent };
}

/** The size (metres) a wall's picture covers: its length × height, or with floor in front, the taller view. */
export function wallViewExtent(room: ShowroomModel["room"], wall: Wall, floorM = 0, pitch = FLOOR_PITCH) {
  if (floorM > 0) return floorCamera(room, wall, floorM, undefined, pitch).extent;
  return { w: wall === "A" || wall === "C" ? room.w : room.l, h: room.h };
}

export function elevationCamera(room: ShowroomModel["room"], wall: Wall, aspect?: number, floorM = 0, pitch = FLOOR_PITCH): THREE.OrthographicCamera {
  if (floorM > 0) return floorCamera(room, wall, floorM, aspect, pitch).cam;
  const { w: W, l: L, h: H } = room, len = wall === "A" || wall === "C" ? W : L, depth = wall === "A" || wall === "C" ? L : W;
  // on a canvas of another shape, the whole wall still fits (at one scale), centred, with a little of the room around it
  let hw = len / 2, hh = H / 2;
  if (aspect && aspect > 0) { if (aspect >= len / H) hw = (H * aspect) / 2; else hh = len / aspect / 2; }
  const cam = new THREE.OrthographicCamera(-hw, hw, hh, -hh, 0.01, depth + 1);
  const at = { A: [W / 2, H / 2, depth - 0.02, W / 2, H / 2, 0], C: [W / 2, H / 2, L - depth + 0.02, W / 2, H / 2, L], B: [W - depth + 0.02, H / 2, L / 2, W, H / 2, L / 2], D: [depth - 0.02, H / 2, L / 2, 0, H / 2, L / 2] }[wall];
  cam.position.set(at[0], at[1], at[2]);
  cam.lookAt(at[3], at[4], at[5]);
  cam.updateMatrixWorld();
  return cam;
}

/** The box round an object's vertices as the camera sees them (%, [x, y, w, h]): its outline's box, exactly. */
export function outlineBox(obj: THREE.Object3D, camera: THREE.Camera): [number, number, number, number] | null {
  obj.updateMatrixWorld(true);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const v = new THREE.Vector3();
  obj.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.visible) return;
    const pos = (mesh.geometry as THREE.BufferGeometry | undefined)?.getAttribute?.("position");
    if (!pos) return;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).project(camera);
      if (v.x < x0) x0 = v.x; if (v.x > x1) x1 = v.x; if (v.y < y0) y0 = v.y; if (v.y > y1) y1 = v.y;
    }
  });
  if (x1 < x0) return null;
  const px = (n: number) => Math.max(0, Math.min(100, ((n + 1) / 2) * 100));
  const py = (n: number) => Math.max(0, Math.min(100, ((1 - n) / 2) * 100));
  const L = px(x0), R = px(x1), T = py(y1), B = py(y0);
  return R - L > 0.5 && B - T > 0.5 ? [L, T, R - L, B - T] : null;
}
const SHELL_IDS = new Set(["walls", "floor", "doors"]);

/** Where an object lands in a camera's picture, in percent of the frame, or null when it is out of view. */
export function screenBox(obj: THREE.Object3D, camera: THREE.Camera): [number, number, number, number] | null {
  const bb = new THREE.Box3().setFromObject(obj);
  if (bb.isEmpty()) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, ahead = 0;
  const v = new THREE.Vector3();
  const camPos = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld), dir = new THREE.Vector3();
  camera.getWorldDirection(dir);
  for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) {
    v.set(x, y, z);
    if (v.clone().sub(camPos).dot(dir) <= 0.05) continue; // behind the camera
    ahead++;
    v.project(camera);
    x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
  }
  if (!ahead) return null;
  const px = (n: number) => Math.max(0, Math.min(100, ((n + 1) / 2) * 100));
  const py = (n: number) => Math.max(0, Math.min(100, ((1 - n) / 2) * 100));
  const L = px(x0), R = px(x1), T = py(y1), B = py(y0);
  return R - L > 0.5 && B - T > 0.5 ? [L, T, R - L, B - T] : null;
}

/**
 * Renders which item every pixel belongs to (its id as a flat colour, no light), so each layer of a wall
 * picture can be kept off the pixels of the other pieces. Windows count with their glass.
 */
function idPass(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, width: number, height: number) {
  try {
    const keys: string[] = [], index = new Map<string, number>(), mats = new Map<number, THREE.MeshBasicMaterial>();
    const idOf = (o: THREE.Object3D) => {
      for (let p: THREE.Object3D | null = o; p; p = p.parent) {
        const k = (p.userData.pick as string | undefined) ?? (p.userData.id !== "sky" ? (p.userData.id as string | undefined) : undefined);
        if (k) return k;
      }
      return undefined;
    };
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const k = idOf(mesh);
      let i = 0;
      if (k) { i = index.get(k) ?? 0; if (!i) { keys.push(k); i = keys.length; index.set(k, i); } }
      let mt = mats.get(i);
      if (!mt) { mt = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }); mt.color.setRGB((i & 255) / 255, ((i >> 8) & 255) / 255, 0, THREE.LinearSRGBColorSpace); mats.set(i, mt); }
      mesh.userData.orig = mesh.material;
      mesh.material = mt;
    });
    const bg = scene.background, env = scene.environment;
    scene.background = null; scene.environment = null;
    const rt = new THREE.WebGLRenderTarget(width, height);
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setClearColor(0x000000, 1);
    renderer.setRenderTarget(rt);
    renderer.render(scene, camera);
    const buf = new Uint8Array(width * height * 4);
    renderer.readRenderTargetPixels(rt, 0, 0, width, height, buf);
    renderer.setRenderTarget(null);
    rt.dispose();
    scene.background = bg; scene.environment = env;
    const data = new Uint16Array(width * height);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = ((height - 1 - y) * width + x) * 4; // the target's rows run bottom-up
      const n = buf[i] + (buf[i + 1] << 8);
      data[y * width + x] = n <= keys.length ? n : 0;
    }
    return { data, keys };
  } catch {
    return undefined;
  }
}

/**
 * The ceiling hidden while `pass` runs: the passes draw both sides of every surface, and the camera looks down, so the
 * ceiling's upper side stood in front of the top of the wall and the door (they were "nothing" there: the wall paint
 * took the door's top half, the door's options only its lower half). The picture itself never drew that side.
 */
function withoutCeiling<T>(scene: THREE.Scene, pass: () => T): T {
  const hidden: THREE.Object3D[] = [];
  scene.traverse((o) => { if (o.userData.ceiling && o.visible) { o.visible = false; hidden.push(o); } });
  try { return pass(); } finally { hidden.forEach((o) => { o.visible = true; }); }
}

/** Every pixel's surface direction in the camera's space (see Guide.normals). Run before idPass swaps materials. */
function normalPass(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, width: number, height: number): Float32Array | undefined {
  const swapped: [THREE.Mesh, THREE.Mesh["material"]][] = [];
  const bg = scene.background, env = scene.environment, tm = renderer.toneMapping;
  try {
    const mat = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
    scene.traverse((o) => { const mesh = o as THREE.Mesh; if (mesh.isMesh) { swapped.push([mesh, mesh.material]); mesh.material = mat; } });
    scene.background = null; scene.environment = null;
    const rt = new THREE.WebGLRenderTarget(width, height);
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(rt);
    renderer.render(scene, camera);
    const buf = new Uint8Array(width * height * 4);
    renderer.readRenderTargetPixels(rt, 0, 0, width, height, buf);
    renderer.setRenderTarget(null);
    rt.dispose(); mat.dispose();
    const out = new Float32Array(width * height * 3);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = ((height - 1 - y) * width + x) * 4; // the target's rows run bottom-up
      if (!buf[i + 3]) continue;
      out.set([buf[i] / 127.5 - 1, buf[i + 1] / 127.5 - 1, buf[i + 2] / 127.5 - 1], (y * width + x) * 3);
    }
    return out;
  } catch {
    return undefined;
  } finally {
    for (const [mesh, m] of swapped) mesh.material = m;
    scene.background = bg; scene.environment = env; renderer.toneMapping = tm;
  }
}

/**
 * Every pixel's place in the room (metres, x y z, three numbers a pixel; NaN where nothing is), front-most: where a
 * material's real texture is laid at its real size (library/materials.ts materialDetail). Run before idPass.
 */
function positionPass(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, width: number, height: number): Float32Array | undefined {
  const swapped: [THREE.Mesh, THREE.Mesh["material"]][] = [];
  const bg = scene.background, env = scene.environment, tm = renderer.toneMapping;
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    vertexShader: "varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: "varying vec3 vW; void main() { gl_FragColor = vec4(vW, 1.0); }",
  });
  try {
    scene.traverse((o) => { const mesh = o as THREE.Mesh; if (mesh.isMesh) { swapped.push([mesh, mesh.material]); mesh.material = mat; } });
    scene.background = null; scene.environment = null;
    const rt = new THREE.WebGLRenderTarget(width, height, { type: THREE.FloatType });
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(rt);
    renderer.render(scene, camera);
    const buf = new Float32Array(width * height * 4);
    renderer.readRenderTargetPixels(rt, 0, 0, width, height, buf);
    renderer.setRenderTarget(null);
    rt.dispose();
    const out = new Float32Array(width * height * 3).fill(NaN);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = ((height - 1 - y) * width + x) * 4;
      if (buf[i + 3] > 0.5) out.set([buf[i], buf[i + 1], buf[i + 2]], (y * width + x) * 3);
    }
    return out;
  } catch {
    return undefined;
  } finally {
    for (const [mesh, m] of swapped) mesh.material = m;
    mat.dispose();
    scene.background = bg; scene.environment = env; renderer.toneMapping = tm;
  }
}

/** Every pixel's material (see Guide.materials), front-most. Run before idPass swaps materials. */
function materialPass(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, width: number, height: number): Uint8Array | undefined {
  const swapped: [THREE.Mesh, THREE.Mesh["material"]][] = [];
  const bg = scene.background, env = scene.environment, tm = renderer.toneMapping;
  const flat = new Map<number, THREE.MeshBasicMaterial>();
  try {
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const m0 = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.Material | undefined;
      const k = Math.max(0, MATERIAL_KINDS.indexOf((m0?.userData?.material as MaterialKind) ?? "other"));
      let f = flat.get(k);
      if (!f) { f = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }); f.color.setRGB((k + 1) / 255, 0, 0, THREE.LinearSRGBColorSpace); flat.set(k, f); }
      swapped.push([mesh, mesh.material]); mesh.material = f;
    });
    scene.background = null; scene.environment = null;
    const rt = new THREE.WebGLRenderTarget(width, height);
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setClearColor(0x000000, 1);
    renderer.setRenderTarget(rt);
    renderer.render(scene, camera);
    const buf = new Uint8Array(width * height * 4);
    renderer.readRenderTargetPixels(rt, 0, 0, width, height, buf);
    renderer.setRenderTarget(null);
    rt.dispose();
    const out = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const v = buf[((height - 1 - y) * width + x) * 4]; out[y * width + x] = v > 0 && v <= MATERIAL_KINDS.length ? v - 1 : 255; }
    return out;
  } catch {
    return undefined;
  } finally {
    for (const [mesh, m] of swapped) mesh.material = m;
    flat.forEach((f) => f.dispose());
    scene.background = bg; scene.environment = env; renderer.toneMapping = tm;
  }
}

/** The room's main light (its sun) as `camera` sees it: unit x right, y up, z towards the camera. */
export function lightInCamera(built: Built, camera: THREE.Camera): [number, number, number] {
  camera.updateMatrixWorld(true);
  const v = new THREE.Vector3().subVectors(built.sun.position, built.sun.target.position).normalize().transformDirection(camera.matrixWorldInverse);
  return [v.x, v.y, v.z];
}

/**
 * Each piece's whole outline, every other item hidden (1 where it is, 0 elsewhere): what the id render can't say
 * where something stands in front of it. Run after idPass (the meshes carry its flat id materials then).
 */
function alonePass(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, width: number, height: number, pieceIds: string[]) {
  const out: Record<string, Uint8Array> = {};
  try {
    const top = scene.children.filter((o) => o.visible);
    // no background or environment: only the piece's own pixels may read as non-zero
    const bg = scene.background, env = scene.environment;
    scene.background = null; scene.environment = null;
    const rt = new THREE.WebGLRenderTarget(width, height), buf = new Uint8Array(width * height * 4);
    renderer.setClearColor(0x000000, 1);
    for (const id of pieceIds) {
      const self = top.find((o) => o.userData.id === id);
      if (!self) continue;
      top.forEach((o) => { o.visible = o === self; });
      renderer.setRenderTarget(rt);
      renderer.render(scene, camera);
      renderer.readRenderTargetPixels(rt, 0, 0, width, height, buf);
      const m = new Uint8Array(width * height);
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const i = ((height - 1 - y) * width + x) * 4; if (buf[i] || buf[i + 1]) m[y * width + x] = 1; }
      // a mask that covers (nearly) the whole picture means the pass didn't isolate the piece: not used
      let on = 0;
      for (let i = 0; i < m.length; i++) on += m[i];
      if (on > 0 && on < m.length * 0.9) out[id] = m;
    }
    top.forEach((o) => { o.visible = true; });
    scene.background = bg; scene.environment = env;
    renderer.setRenderTarget(null);
    rt.dispose();
  } catch { /* no outlines: pieces are then kept off others everywhere the id render shows them */ }
  return out;
}

/**
 * Slides any piece that runs past a corner back onto the wall, so the picture never shows half a sofa.
 * A piece wider than the wall itself is left centred on it.
 */
export function keepInFrame(scene: THREE.Object3D, camera: THREE.OrthographicCamera, wallHalf?: number) {
  camera.updateMatrixWorld();
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();
  const half = (camera.right - camera.left) / 2;
  const lim = Math.min(1, (wallHalf ?? half) / half); // the wall's ends, in screen units
  const v = new THREE.Vector3();
  for (const o of scene.children) {
    const id = o.userData.id as string | undefined;
    if (!id || id === "walls" || id === "floor" || id === "doors") continue;
    const bb = new THREE.Box3().setFromObject(o);
    if (bb.isEmpty()) continue;
    let x0 = Infinity, x1 = -Infinity;
    for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) {
      v.set(x, y, z).project(camera);
      x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x);
    }
    let shift = 0; // in screen units (-1…1 across the wall)
    if (x1 - x0 >= 2 * lim) shift = -(x0 + x1) / 2;
    else if (x0 < -lim) shift = -lim - x0;
    else if (x1 > lim) shift = lim - x1;
    if (Math.abs(shift) > 1e-4) o.position.addScaledVector(right, shift * half);
  }
}

/**
 * Draws one wall of the person's room as a guide for the image AI, as the same straight-on elevation as the
 * wall's outline in step 5: the wall fills the frame edge to edge and floor to ceiling, with its doors and
 * windows and only the pieces the outline shows on it, at their real size and place. Needs WebGL.
 */
/**
 * `empty`: the same view (same framing, as if every piece were there) with no piece or wall item drawn: the empty
 * room the layered pictures are built up from, one piece at a time.
 */
export function renderGuide(m: ShowroomModel, wall: Wall, width = 1536, canvasHeight?: number, floorM = 0, pitch = FLOOR_PITCH, empty = false): Guide {
  const len = wall === "A" || wall === "C" ? m.room.w : m.room.l, H = m.room.h;
  const height = canvasHeight ?? Math.max(256, Math.min(2048, Math.round((width * H) / len)));
  // only what the outline shows on this wall (rugs lie flat and can't be seen straight on)
  // (openings on the other walls are left out too: seen edge-on, their frames and handles poke in at the sides)
  // (a rug lies flat: it only shows when the view takes in the floor)
  const onWall: ShowroomModel = { ...m, openings: m.openings.filter((o) => o.wall === wall), pieces: m.pieces.filter((p) => seenOn(p, wall) && (p.category !== "rug" || floorM > 0)), extras: m.extras.filter((e) => e.wall === wall && e.kind !== "pendant") };
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  try {
    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.useLegacyLights = true;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const built = buildScene(onWall, false);
    const pm = new THREE.PMREMGenerator(renderer);
    try { built.scene.environment = pm.fromScene(built.envScene, 0.03).texture; } catch { /* no reflections */ }
    const camera = elevationCamera(m.room, wall, canvasHeight ? width / height : undefined, floorM, pitch);
    // seen from above, the other walls would stand in the way: only this wall is drawn
    if (floorM > 0) built.scene.traverse((o) => { if (o.userData.id === "walls" && o.userData.wall && o.userData.wall !== wall) o.visible = false; });
    keepInFrame(built.scene, camera, len / 2);
    const things = new Set([...onWall.pieces.map((p) => p.id), ...onWall.extras.map((e) => e.id)]);
    const hidden = empty ? built.scene.children.filter((o) => things.has(o.userData.id as string)) : [];
    hidden.forEach((o) => { o.visible = false; });
    renderer.render(built.scene, camera);
    const image = canvas.toDataURL("image/jpeg", 0.92);
    hidden.forEach((o) => { o.visible = true; });
    const boxes: Guide["boxes"] = {}, outlines: NonNullable<Guide["outlines"]> = {};
    for (const o of built.scene.children) {
      const id = o.userData.id as string | undefined;
      if (!id) continue;
      const b = screenBox(o, camera);
      if (b) boxes[id] = b;
      if (b && !SHELL_IDS.has(id) && !id.startsWith("window-")) { const ob = outlineBox(o, camera); if (ob) outlines[id] = ob; }
    }
    // walls, floor and doors are parts of the shell: find them inside it
    built.scene.traverse((o) => {
      const id = o.userData.id as string | undefined;
      if (!id || (id !== "walls" && id !== "floor" && id !== "doors" && !id.startsWith("window-"))) return;
      // only this wall's own surface and door
      let w: unknown;
      for (let p: THREE.Object3D | null = o; p && !w; p = p.parent) w = p.userData.wall;
      if (id !== "floor" && w !== wall) return;
      const b = screenBox(o, camera);
      if (!b) return;
      // a wall with openings is built in several pieces: its box is all of them together, not the first piece
      // (or a new wall colour would only reach a strip between the openings)
      const a = boxes[id];
      if (!a) { boxes[id] = b; return; }
      const x0 = Math.min(a[0], b[0]), y0 = Math.min(a[1], b[1]), x1 = Math.max(a[0] + a[2], b[0] + b[2]), y1 = Math.max(a[1] + a[3], b[1] + b[3]);
      boxes[id] = [x0, y0, x1 - x0, y1 - y0];
    });
    // a rug lies flat, so the camera can't see it: it gets the strip of floor in front of the wall, under its span
    const { w: RW, l: RL, h: RH } = m.room;
    const baseAt = { A: [RW / 2, 0, 0], C: [RW / 2, 0, RL], B: [RW, 0, RL / 2], D: [0, 0, RL / 2] }[wall] as [number, number, number];
    const pctY = (y: number) => ((1 - new THREE.Vector3(baseAt[0], y, baseAt[2]).project(camera).y) / 2) * 100;
    const floorPct = pctY(0), ceilPct = pctY(RH);
    const v = new THREE.Vector3();
    for (const r of floorM > 0 ? [] : m.pieces.filter((p) => p.category === "rug" && seenOn(p, wall))) {
      let x0 = Infinity, x1 = -Infinity;
      for (const dx of [-r.w / 2, r.w / 2]) for (const dz of [-r.d / 2, r.d / 2]) { v.set(r.cx + dx, 0, r.cz + dz).project(camera); x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); }
      const L = Math.max(0, ((x0 + 1) / 2) * 100), R = Math.min(100, ((x1 + 1) / 2) * 100), T = Math.max(0, floorPct - 7), B = Math.min(100, floorPct + 6);
      if (R - L > 2) boxes[r.id] = [L, T, R - L, B - T];
    }
    // the wall above its main low piece, for a painting or shelves, when there is nothing hung there yet
    if (!m.extras.some((e) => e.wall === wall && (e.kind === "art" || e.kind === "mirror"))) {
      const main = onWall.pieces.filter((p) => p.onWall && p.h < 1.4 && boxes[p.id]).sort((a, b) => b.w - a.w)[0];
      const b = main && boxes[main.id];
      const ceiling = Math.max(0, ceilPct);
      if (b) {
        const room = b[1] - ceiling - 10, h = Math.min(room - 6, 30), box: [number, number, number, number] = [b[0] + b[2] * 0.18, b[1] - 6 - h, b[2] * 0.64, h];
        const hitsWindow = Object.entries(boxes).some(([k, w]) => k.startsWith("window-") && w[0] < box[0] + box[2] && box[0] < w[0] + w[2] && w[1] < box[1] + box[3] && box[1] < w[1] + w[3]);
        if (h >= 10 && !hitsWindow) boxes[`decor-${wall}`] = box;
      }
    }
    pm.dispose();
    const normals = withoutCeiling(built.scene, () => normalPass(renderer, built.scene, camera, width, height));
    const materials = withoutCeiling(built.scene, () => materialPass(renderer, built.scene, camera, width, height));
    const positions = withoutCeiling(built.scene, () => positionPass(renderer, built.scene, camera, width, height));
    const light = lightInCamera(built, camera);
    const custom = isCustomLight(m.light) ? { lightTint: lightTint(lightOf(m)), lightLevel: lightLevel(lightOf(m)) } : {};
    const ids = withoutCeiling(built.scene, () => idPass(renderer, built.scene, camera, width, height));
    const alone = alonePass(renderer, built.scene, camera, width, height, onWall.pieces.filter((p) => p.category !== "rug").map((p) => p.id));
    built.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose?.();
      const mt = [mesh.material, mesh.userData.orig] as (Mat | Mat[] | undefined)[];
      mt.flatMap((x) => (Array.isArray(x) ? x : x ? [x] : [])).forEach((x) => x.dispose());
    });
    return { image, width, height, boxes, ids, outlines, alone, normals, materials, positions, light, ...custom };
  } finally {
    renderer.dispose();
    renderer.forceContextLoss?.();
  }
}

/**
 * Draws the whole room from its corner at eye height, as the guide for the whole-room picture: every piece,
 * free-standing ones included, the rug and what hangs on the walls. Same result shape as `renderGuide`.
 */
export function renderRoomGuide(m: ShowroomModel, width = 1792, height = 1008): Guide {
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  try {
    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.useLegacyLights = true;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const built = buildScene({ ...m, extras: m.extras.filter((e) => e.kind !== "pendant") }, false);
    const pm = new THREE.PMREMGenerator(renderer);
    try { built.scene.environment = pm.fromScene(built.envScene, 0.03).texture; } catch { /* no reflections */ }
    const v = viewFor("room", m.room, width / height);
    const camera = new THREE.PerspectiveCamera(v.f, width / height, 0.05, 40);
    camera.position.set(v.p[0], v.p[1], v.p[2]);
    camera.lookAt(v.t[0], v.t[1], v.t[2]);
    camera.updateMatrixWorld();
    renderer.render(built.scene, camera);
    const image = canvas.toDataURL("image/jpeg", 0.92);
    const boxes: Guide["boxes"] = {}, outlines: NonNullable<Guide["outlines"]> = {};
    for (const o of built.scene.children) {
      const id = o.userData.id as string | undefined;
      if (!id) continue;
      const b = screenBox(o, camera);
      if (b) boxes[id] = b;
      if (b && !SHELL_IDS.has(id) && !id.startsWith("window-")) { const ob = outlineBox(o, camera); if (ob) outlines[id] = ob; }
    }
    // the shell: walls (all of them, as one), floor, doors and windows
    const union = (a: [number, number, number, number] | undefined, b: [number, number, number, number]) => {
      if (!a) return b;
      const x0 = Math.min(a[0], b[0]), y0 = Math.min(a[1], b[1]), x1 = Math.max(a[0] + a[2], b[0] + b[2]), y1 = Math.max(a[1] + a[3], b[1] + b[3]);
      return [x0, y0, x1 - x0, y1 - y0] as [number, number, number, number];
    };
    built.scene.traverse((o) => {
      const id = o.userData.id as string | undefined;
      if (!id || (id !== "walls" && id !== "floor" && id !== "doors" && !id.startsWith("window-"))) return;
      const b = screenBox(o, camera);
      if (b) boxes[id] = union(id === "walls" || id === "doors" ? boxes[id] : undefined, b);
    });
    pm.dispose();
    const ids = withoutCeiling(built.scene, () => idPass(renderer, built.scene, camera, width, height));
    built.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose?.();
      const mt = [mesh.material, mesh.userData.orig] as (Mat | Mat[] | undefined)[];
      mt.flatMap((x) => (Array.isArray(x) ? x : x ? [x] : [])).forEach((x) => x.dispose());
    });
    return { image, width, height, boxes, ids, outlines };
  } finally {
    renderer.dispose();
    renderer.forceContextLoss?.();
  }
}

/** A floor option the 3D room can draw itself (no image AI): its pattern, in a colour. */
export type FloorPattern = "planks" | "herringbone";
/**
 * The wall's floor alone in a pattern and colour, unlit (its light comes from the empty room, floorOptions.ts), seen
 * exactly as renderGuide sees the wall (same pieces for the framing, same camera). RGBA; alpha 255 where the floor is.
 */
export function renderFloorOption(m: ShowroomModel, wall: Wall, width: number, height: number, floorM: number, pitch: number, pattern: FloorPattern | { image: HTMLImageElement | HTMLCanvasElement; tileM: number }, hex: string): { data: Uint8ClampedArray; width: number; height: number } {
  const len = wall === "A" || wall === "C" ? m.room.w : m.room.l;
  const onWall: ShowroomModel = { ...m, openings: m.openings.filter((o) => o.wall === wall), pieces: m.pieces.filter((p) => seenOn(p, wall) && (p.category !== "rug" || floorM > 0)), extras: m.extras.filter((e) => e.wall === wall && e.kind !== "pendant") };
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, alpha: true });
  try {
    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);
    const built = buildScene(onWall, false);
    const camera = elevationCamera(m.room, wall, width / height, floorM, pitch);
    if (floorM > 0) built.scene.traverse((o) => { if (o.userData.id === "walls" && o.userData.wall && o.userData.wall !== wall) o.visible = false; });
    keepInFrame(built.scene, camera, len / 2);
    built.scene.background = null;
    const L = m.room.l, Wd = m.room.w;
    built.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (o.userData.id !== "floor") { mesh.visible = false; return; }
      if (typeof pattern === "object") {
        // a library texture: one picture covers tileM × tileM metres of floor, in its own colours
        const tex = new THREE.Texture(pattern.image);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.needsUpdate = true;
        tex.repeat.set(L / pattern.tileM, Wd / pattern.tileM);
        mesh.material = new THREE.MeshBasicMaterial({ map: tex });
        return;
      }
      const base = pattern === "herringbone" ? herringboneTex() : plankTex();
      const tex = base.clone(); tex.needsUpdate = true;
      tex.repeat.set(pattern === "herringbone" ? L / 3 : L / 2, pattern === "herringbone" ? Wd / 3 : Wd / 2);
      mesh.material = new THREE.MeshBasicMaterial({ map: tex, color: tint(hex) });
    });
    renderer.render(built.scene, camera);
    const c2 = document.createElement("canvas"); c2.width = width; c2.height = height;
    const g = c2.getContext("2d")!;
    g.drawImage(canvas, 0, 0);
    const d = g.getImageData(0, 0, width, height);
    for (let i = 3; i < d.data.length; i += 4) d.data[i] = d.data[i] >= 128 ? 255 : 0;
    return { data: d.data, width, height };
  } finally {
    renderer.dispose();
    renderer.forceContextLoss?.();
  }
}

/**
 * The 3D room's light on its empty walls, floor, door and windows: the same view, lights and soft shadows as
 * renderGuide, every surface plain white, so a pixel's brightness is only the light there (falloff along the wall,
 * the darker floor by the wall, corners). Library textures are laid under it (wallScenes/roomFrom3D.ts).
 */
export function renderLightPass(m: ShowroomModel, wall: Wall, width: number, height: number, floorM: number, pitch: number): { data: Uint8ClampedArray; width: number; height: number } {
  const len = wall === "A" || wall === "C" ? m.room.w : m.room.l;
  const onWall: ShowroomModel = { ...m, openings: m.openings.filter((o) => o.wall === wall), pieces: m.pieces.filter((p) => seenOn(p, wall) && (p.category !== "rug" || floorM > 0)), extras: m.extras.filter((e) => e.wall === wall && e.kind !== "pendant") };
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  try {
    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.useLegacyLights = true;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const built = buildScene(onWall, false);
    const camera = elevationCamera(m.room, wall, width / height, floorM, pitch);
    if (floorM > 0) built.scene.traverse((o) => { if (o.userData.id === "walls" && o.userData.wall && o.userData.wall !== wall) o.visible = false; });
    keepInFrame(built.scene, camera, len / 2);
    // empty, and every surface plain white: only the light is left
    const things = new Set([...onWall.pieces.map((p) => p.id), ...onWall.extras.map((e) => e.id)]);
    built.scene.children.filter((o) => things.has(o.userData.id as string)).forEach((o) => { o.visible = false; });
    const white = new THREE.MeshStandardMaterial({ color: 0x9a9a9a, roughness: 0.9, metalness: 0 });
    built.scene.traverse((o) => { const mesh = o as THREE.Mesh; if (mesh.isMesh) mesh.material = white; });
    renderer.render(built.scene, camera);
    const c2 = document.createElement("canvas"); c2.width = width; c2.height = height;
    const g = c2.getContext("2d")!;
    g.drawImage(canvas, 0, 0);
    const d = g.getImageData(0, 0, width, height);
    white.dispose();
    return { data: d.data, width, height };
  } finally {
    renderer.dispose();
    renderer.forceContextLoss?.();
  }
}

/**
 * The sketch a surface texture is made from (Admin › Surfaces): the app's own drawn texture of that kind, as a PNG
 * data URL, so the AI keeps its pattern and scale (planks, herringbone, tiles, plaster) and makes it real.
 */
export function textureSketch(kind: "floor" | "wall", style: string, size = 1024): string {
  const src = kind === "wall" ? plasterTex() : style === "herringbone" ? herringboneTex() : /tile/.test(style) ? tileTex() : /concrete/.test(style) ? plasterTex() : plankTex();
  const im = src.image as HTMLCanvasElement;
  const c = document.createElement("canvas"); c.width = size; c.height = size;
  c.getContext("2d")!.drawImage(im, 0, 0, size, size);
  return c.toDataURL("image/png");
}
/** Square stone tiles, grey (tinted by the material). */
const tileTex = () => ctex("tiles", 1024, 1024, (g, w) => {
  const n = 4, u = w / n, r = rng(71);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const v = Math.round(206 - r() * 30); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x * u, y * u, u, u); }
  mottle(g, w, w, 9, 300, 10, 60, "rgba(60,55,50,0.06)", "rgba(255,255,255,0.07)");
  g.fillStyle = "rgba(0,0,0,0.35)";
  for (let k = 0; k <= n; k++) { g.fillRect(k * u - 2, 0, 4, w); g.fillRect(0, k * u - 2, w, 4); }
});

/** A door or window of the 3D room alone, seen straight on, cropped square round it (the sketch a library door or
 *  window is made from). PNG data URL. */
export function openingSketch(base: ShowroomModel, kind: "door" | "window", size = 1024): string {
  const room = base.room, mid = room.w / 2;
  const o: Opening = kind === "door" ? { id: "o", wall: "A", kind: "door", at: mid, width: 0.9, sill: 0, head: 2.1, arched: false } : { id: "o", wall: "A", kind: "window", at: mid, width: 1.2, sill: 0.9, head: Math.min(2.2, room.h - 0.25), arched: false };
  const W = 1536, H = 1024;
  const canvas = document.createElement("canvas"); canvas.width = W; canvas.height = H;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  try {
    renderer.setPixelRatio(1); renderer.setSize(W, H, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.useLegacyLights = true;
    const m: ShowroomModel = { ...base, openings: [o], pieces: [], extras: [], radiators: [] };
    const built = buildScene(m, false);
    const camera = elevationCamera(room, "A", W / H, 0, 0);
    keepInFrame(built.scene, camera, room.w / 2);
    renderer.render(built.scene, camera);
    const v = new THREE.Vector3();
    const toPx = (x: number, y: number) => { v.set(x, y, 0.01).project(camera); return [((v.x + 1) / 2) * W, ((1 - v.y) / 2) * H]; };
    const [x0, y0] = toPx(o.at - o.width / 2 - 0.08, o.head + 0.08), [x1, y1] = toPx(o.at + o.width / 2 + 0.08, Math.max(0, o.sill - 0.08));
    const side = Math.max(x1 - x0, y1 - y0) * 1.15, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const c = document.createElement("canvas"); c.width = size; c.height = size;
    const g = c.getContext("2d")!;
    g.fillStyle = "#EEEAE4"; g.fillRect(0, 0, size, size);
    g.drawImage(canvas, cx - side / 2, cy - side / 2, side, side, 0, 0, size, size);
    return c.toDataURL("image/png");
  } finally {
    renderer.dispose();
    renderer.forceContextLoss?.();
  }
}

/**
 * The pieces' boxes in a view, exactly as renderGuide gives them (% of the picture), without drawing anything: no
 * WebGL, a few milliseconds instead of a second. For where a library piece stands in its sketch (referenceBox).
 */
export function guideBoxes(m: ShowroomModel, wall: Wall, width: number, height: number, floorM = 0, pitch = FLOOR_PITCH): Guide["boxes"] {
  const len = wall === "A" || wall === "C" ? m.room.w : m.room.l;
  const onWall: ShowroomModel = { ...m, openings: m.openings.filter((o) => o.wall === wall), pieces: m.pieces.filter((p) => seenOn(p, wall) && (p.category !== "rug" || floorM > 0)), extras: m.extras.filter((e) => e.wall === wall && e.kind !== "pendant") };
  const built = buildScene(onWall, false);
  const camera = elevationCamera(m.room, wall, width / height, floorM, pitch);
  if (floorM > 0) built.scene.traverse((o) => { if (o.userData.id === "walls" && o.userData.wall && o.userData.wall !== wall) o.visible = false; });
  keepInFrame(built.scene, camera, len / 2);
  const boxes: Guide["boxes"] = {};
  for (const o of built.scene.children) {
    const id = o.userData.id as string | undefined;
    if (!id) continue;
    const b = screenBox(o, camera);
    if (b) boxes[id] = b;
  }
  built.scene.traverse((o) => { const mesh = o as THREE.Mesh; mesh.geometry?.dispose?.(); });
  return boxes;
}

/**
 * Each piece's real shadow on the empty room (walls and floor), as the 3D room's lights cast it: the room drawn plain
 * white without pieces, then with one piece at a time present only as a shadow caster (it draws nothing itself), and
 * the ratio of the two. 255 = no shadow, darker = its shadow there (the floor round its feet, the wall behind it). By
 * piece id, full picture size, one byte a pixel. One renderer for all. Two parts, multiplied: the key light's soft
 * shadow, and the piece's ambient occlusion (what it hides of a dome of soft lights: dark right under it and close
 * behind it), so removing or moving a piece takes both with it. Two small renders per piece.
 */
/** The ambient occlusion dome: directions (azimuth from the camera's back, elevation, radians) of its soft lights. */
const AO_DIRS: [number, number][] = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [(k * PI) / 4 + (k % 2 ? 0.2 : 0), k % 2 ? 0.5 : 0.95]);
/** The dome's light in all (the key light is 1.2), and how much of what a piece hides of it darkens the room. */
// occlusion: a soft darkening near pieces, not a second shadow (0.8 stacked with the key shadow went near black)
const AO_TOTAL = 1, AO_STRENGTH = 0.45;

export function renderPieceShadows(m: ShowroomModel, wall: Wall, width: number, height: number, floorM: number, pitch: number, ids: string[]): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  const len = wall === "A" || wall === "C" ? m.room.w : m.room.l;
  const onWall: ShowroomModel = { ...m, openings: m.openings.filter((o) => o.wall === wall), pieces: m.pieces.filter((p) => seenOn(p, wall) && (p.category !== "rug" || floorM > 0)), extras: m.extras.filter((e) => e.wall === wall && e.kind !== "pendant") };
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
  try {
    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.useLegacyLights = true;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const built = buildScene(onWall, false);
    const camera = elevationCamera(m.room, wall, width / height, floorM, pitch);
    if (floorM > 0) built.scene.traverse((o) => { if (o.userData.id === "walls" && o.userData.wall && o.userData.wall !== wall) o.visible = false; });
    keepInFrame(built.scene, camera, len / 2);
    // one soft key light from the upper left, a little in front of the wall: the light the library's pieces are
    // photographed in ("soft daylight from the upper left"), so a piece's shadow falls where its own shading says
    // (to its right, on the floor and the wall behind). The room's other lights only fill
    // the room's own lights only fill (dimmed, so a white wall never clips and hides a shadow)
    built.sun.castShadow = false; built.sun.intensity *= 0.2;
    built.points.forEach((pt) => { pt.castShadow = false; pt.intensity *= 0.3; });
    camera.updateMatrixWorld(true);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion), back = new THREE.Vector3(0, 0, 1).applyQuaternion(camera.quaternion);
    right.y = 0; right.normalize(); back.y = 0; back.normalize();
    const centre = new THREE.Vector3(m.room.w / 2, 0.6, m.room.l / 2);
    const key = new THREE.DirectionalLight(0xffffff, 1.2);
    // step 5 follows step 1: a configured light casts the pieces' shadows from its own side (kept at least 40° high,
    // so a low sun's shadow doesn't streak across the room: its long shadow is the sun pass's)
    if (isCustomLight(m.light)) {
      const l = lightOf(m), h = Math.max(40, l.heightDeg) * (Math.PI / 180);
      key.position.copy(centre).add(new THREE.Vector3(l.from[0] * Math.cos(h) * 6, Math.sin(h) * 6, l.from[1] * Math.cos(h) * 6));
    } else key.position.copy(centre).addScaledVector(right, -3.2).addScaledVector(back, 3.4).add(new THREE.Vector3(0, 4.2, 0));
    key.target.position.copy(centre);
    key.castShadow = true; key.shadow.mapSize.set(2048, 2048);
    const span = Math.max(m.room.w, m.room.l) * 0.85 + 1;
    Object.assign(key.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 0.5, far: span * 3 + 12 });
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.bias = -0.0006; key.shadow.normalBias = 0.03;
    built.scene.add(key); built.scene.add(key.target);
    const white = new THREE.MeshStandardMaterial({ color: 0x9a9a9a, roughness: 0.9, metalness: 0 });
    // the piece itself is drawn flat magenta (a colour the white room never has), so its own pixels can be told
    // apart from the shadow it casts; an invisible caster is left out of the shadow map, so it has to be drawn
    const marker = new THREE.MeshBasicMaterial({ color: 0xff00ff });
    const pieceOf = new Map<string, THREE.Object3D>();
    for (const o of built.scene.children) { const id = o.userData.id as string | undefined; if (id && onWall.pieces.some((p) => p.id === id)) pieceOf.set(id, o); }
    built.scene.traverse((o) => { const mesh = o as THREE.Mesh; if (mesh.isMesh) mesh.material = white; });
    for (const o of pieceOf.values()) { o.visible = false; o.traverse((c) => { const mesh = c as THREE.Mesh; if (mesh.isMesh) mesh.material = marker; }); }
    const read = () => {
      renderer.render(built.scene, camera);
      const c2 = document.createElement("canvas"); c2.width = width; c2.height = height;
      const g = c2.getContext("2d")!;
      g.drawImage(canvas, 0, 0);
      return g.getImageData(0, 0, width, height).data;
    };
    // ambient occlusion: a dome of soft lights over the room (AO_DIRS), each casting a shadow, so a piece darkens the
    // floor under it and round its feet, and the wall right behind it, the more the closer (the sky it hides)
    const dome = AO_DIRS.map(([az, el]) => {
      const l = new THREE.DirectionalLight(0xffffff, AO_TOTAL / AO_DIRS.length);
      const dir = new THREE.Vector3().addScaledVector(right, Math.cos(el) * Math.sin(az)).addScaledVector(back, Math.cos(el) * Math.cos(az)).add(new THREE.Vector3(0, Math.sin(el), 0));
      l.position.copy(centre).addScaledVector(dir, span * 1.5); l.target.position.copy(centre);
      l.castShadow = true; l.shadow.mapSize.set(1024, 1024);
      Object.assign(l.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 0.1, far: span * 4 });
      l.shadow.camera.updateProjectionMatrix(); l.shadow.bias = -0.0008; l.shadow.normalBias = 0.03;
      built.scene.add(l); built.scene.add(l.target);
      return l;
    });
    // the key light's shadow over the room's dim fill (as before); the occlusion by the dome alone, so the fill doesn't
    // wash it out
    const fill = [built.sun, ...built.points];
    const only = (which: "key" | "ao") => { key.visible = which === "key"; fill.forEach((l) => { l.visible = which === "key"; }); dome.forEach((l) => { l.visible = which === "ao"; }); };
    const ratioOf = (base: Uint8ClampedArray, lit: Uint8ClampedArray, floor: number) => {
      const r = new Float32Array(width * height);
      for (let p = 0; p < r.length; p++) {
        const i = p * 4;
        if (lit[i] > 200 && lit[i + 1] < 60 && lit[i + 2] > 200) { r[p] = 1; continue; } // the piece itself
        const a = base[i] + base[i + 1] + base[i + 2], b = lit[i] + lit[i + 1] + lit[i + 2];
        r[p] = a > 6 ? Math.min(1, Math.max(floor, b / a)) : 1;
      }
      return r;
    };
    only("key");
    const base = read();
    only("ao");
    const baseAo = read();
    for (const id of ids) {
      const o = pieceOf.get(id);
      if (!o) continue;
      o.visible = true;
      only("key");
      const lit = read();
      only("ao");
      const litAo = read();
      o.visible = false;
      // the key light's shadow soft at the edge, like daylight: blurred about one percent of the picture; the
      // occlusion tighter (it is darkest right at the contact), half a percent
      const soft = blurBox(ratioOf(base, lit, 0.35), width, height, Math.max(3, Math.round(width * 0.012)));
      const occl = blurBox(ratioOf(baseAo, litAo, 0.3), width, height, Math.max(2, Math.round(width * 0.005)));
      const sh = new Uint8Array(width * height);
      for (let p = 0; p < sh.length; p++) sh[p] = Math.round(255 * soft[p] * (1 - AO_STRENGTH * (1 - occl[p])));
      out.set(id, sh);
    }
    white.dispose(); marker.dispose();
    return out;
  } finally {
    renderer.dispose();
    renderer.forceContextLoss?.();
  }
}

/**
 * Sunlight through the room's windows and doors, as the 3D room casts it: the patch of sun on the empty wall and
 * floor (`room`: 0 none … 1 full sun, already weighted by how squarely it falls), and each piece's shadow inside that
 * patch (`pieces`: 255 = none, as renderPieceShadows). The sun is the 3D room's own (`Built.sun`, aimed in through the
 * first window, or from the wall C side); every wall stays in the scene as a shadow caster but draws nothing, so the
 * sun only comes in through the openings. A room without openings on the sun's side gets no patch (`room` all 0).
 * Scene-dependent: made for each wall, never baked into a library piece.
 */
export function renderSunPass(m: ShowroomModel, wall: Wall, width: number, height: number, floorM: number, pitch: number, ids: string[]): { room: Float32Array; pieces: Map<string, Uint8Array>; onPieces: Float32Array } {
  const pieces = new Map<string, Uint8Array>();
  const len = wall === "A" || wall === "C" ? m.room.w : m.room.l;
  // every opening of the room (the sun comes in through the side walls too), the pieces seen on this wall
  const model: ShowroomModel = { ...m, pieces: m.pieces.filter((p) => seenOn(p, wall) && p.category !== "rug"), extras: [] };
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
  try {
    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.useLegacyLights = true;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const built = buildScene(model, false);
    const camera = elevationCamera(m.room, wall, width / height, floorM, pitch);
    keepInFrame(built.scene, camera, len / 2);
    built.hemi.visible = false;
    built.points.forEach((pt) => { pt.visible = false; });
    built.sun.intensity = 1;
    // one sun for the whole room: in through the first window (or from the wall C side, as buildScene), low in the
    // sky (22°: late afternoon) and towards the middle of the room, so its patch reaches across the floor and up the walls
    const win = m.openings.find((o) => o.kind === "window") ?? m.openings.find((o) => o.kind === "door" && o.wall !== wall);
    if (isCustomLight(m.light)) {
      // step 1: the configured sun (it still only comes in where an opening lets it)
      const l = lightOf(m), v = lightVector(l), mid = new THREE.Vector3(m.room.w / 2, 0, m.room.l / 2), dist = Math.max(m.room.w, m.room.l) * 2;
      built.sun.position.set(mid.x + v[0] * dist, v[1] * dist, mid.z + v[2] * dist);
      built.sun.target.position.copy(mid);
      const span = Math.max(m.room.w, m.room.l) * 1.5 + 2;
      Object.assign(built.sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 0.5, far: dist * 3 });
      built.sun.shadow.camera.updateProjectionMatrix();
      built.sun.target.updateMatrixWorld();
      built.sun.shadow.mapSize.set(4096, 4096); built.sun.shadow.bias = -0.0002; built.sun.shadow.normalBias = 0.004;
    } else if (win) {
      const F = frames(m.room.w, m.room.l)[win.wall], at = F.at(win.at, 0, 0), mid = new THREE.Vector3(m.room.w / 2, 0, m.room.l / 2);
      const dir = new THREE.Vector3(at.x - mid.x, 0, at.z - mid.z).normalize();
      const dist = Math.max(m.room.w, m.room.l) * 2;
      built.sun.position.set(mid.x + dir.x * dist, Math.tan(SUN_ELEVATION) * dist, mid.z + dir.z * dist);
      built.sun.target.position.copy(mid);
      const span = Math.max(m.room.w, m.room.l) * 1.5 + 2;
      Object.assign(built.sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 0.5, far: dist * 3 });
      built.sun.shadow.camera.updateProjectionMatrix();
      built.sun.target.updateMatrixWorld();
      // tight biases: the walls are thin planes, and a looser one lets the sun leak along the corners and the ceiling
      built.sun.shadow.mapSize.set(4096, 4096); built.sun.shadow.bias = -0.0002; built.sun.shadow.normalBias = 0.004;
    }
    const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
    // casts a shadow, draws nothing: the other walls (and the sky, glass and doors' leaves stay as they are drawn)
    const caster = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    const marker = new THREE.MeshBasicMaterial({ color: 0xff00ff });
    const otherWall = (o: THREE.Object3D) => { for (let q: THREE.Object3D | null = o; q; q = q.parent) if (q.userData.id === "walls" && q.userData.wall) return q.userData.wall !== wall; return false; };
    built.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (o.userData.id === "sky") { mesh.visible = false; return; }
      // glass lets the sun through: a window's pane neither casts a shadow nor shows
      const was = mesh.material as THREE.Material;
      if (!Array.isArray(was) && was.transparent) { mesh.visible = false; return; }
      mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.material = otherWall(o) ? caster : white;
    });
    const pieceOf = new Map<string, THREE.Object3D>();
    for (const o of built.scene.children) { const id = o.userData.id as string | undefined; if (id && model.pieces.some((p) => p.id === id)) pieceOf.set(id, o); }
    for (const o of pieceOf.values()) { o.visible = false; o.traverse((c) => { const mesh = c as THREE.Mesh; if (mesh.isMesh) mesh.material = marker; }); }
    const read = () => {
      renderer.render(built.scene, camera);
      const c2 = document.createElement("canvas"); c2.width = width; c2.height = height;
      const g = c2.getContext("2d")!;
      g.drawImage(canvas, 0, 0);
      return g.getImageData(0, 0, width, height).data;
    };
    const lum = (d: Uint8ClampedArray, i: number) => d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
    const lit = read();
    // rugs lie in the sun like the floor: their pixels are the floor's here (they were left out of the model)
    let top = 0;
    for (let p = 0; p < width * height; p += 3) top = Math.max(top, lum(lit, p * 4));
    const room = new Float32Array(width * height);
    if (top > 8) for (let p = 0; p < room.length; p++) room[p] = lum(lit, p * 4) / top;
    // a soft edge, like the sun through a window (its penumbra)
    const soft = blurBox(room, width, height, Math.max(2, Math.round(width * 0.004)));
    if (top > 8) for (const id of ids) {
      const o = pieceOf.get(id);
      if (!o) continue;
      o.visible = true;
      const withIt = read();
      o.visible = false;
      const r = new Float32Array(width * height).fill(1);
      for (let p = 0; p < r.length; p++) {
        const i = p * 4;
        if (withIt[i] > 200 && withIt[i + 1] < 60 && withIt[i + 2] > 200) continue; // the piece itself
        const a = lum(lit, i);
        if (a > top * 0.08) r[p] = Math.min(1, lum(withIt, i) / a);
      }
      const b = blurBox(r, width, height, Math.max(2, Math.round(width * 0.004)));
      const sh = new Uint8Array(width * height);
      // only the sun it takes away: full where the patch was full, nothing outside the patch
      for (let p = 0; p < sh.length; p++) sh[p] = Math.round(255 * (1 - SUN_GAIN * soft[p] * (1 - b[p]) / (1 + SUN_GAIN * soft[p])));
      pieces.set(id, sh);
    }
    // the sun on the pieces themselves, all of them in place (one shades another): where a piece stands in the patch
    const onPieces = new Float32Array(width * height);
    if (top > 8) {
      const plain = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
      for (const o of pieceOf.values()) { o.visible = true; o.traverse((c) => { const mesh = c as THREE.Mesh; if (mesh.isMesh) mesh.material = plain; }); }
      const all = read();
      for (let p = 0; p < onPieces.length; p++) onPieces[p] = Math.min(1, lum(all, p * 4) / top);
      plain.dispose();
    }
    white.dispose(); caster.dispose(); marker.dispose();
    return { room: soft, pieces, onPieces };
  } finally {
    renderer.dispose();
    renderer.forceContextLoss?.();
  }
}

/** How high the sun stands (radians above the horizon): a low, long patch, as in an afternoon photograph. */
const SUN_ELEVATION = (22 * PI) / 180;

/** How much brighter full sun makes a surface than the room's light alone (1 + SUN_GAIN). */
export const SUN_GAIN = 1.5;

/** A box blur, radius r, twice (close to a Gaussian). */
export function blurBox(m: Float32Array, W: number, H: number, r: number): Float32Array {
  let a = m;
  for (let pass = 0; pass < 2; pass++) {
    const t = new Float32Array(a.length), o = new Float32Array(a.length);
    for (let y = 0; y < H; y++) { let s = 0, n = 0; for (let x = -r; x < W + r; x++) { if (x + r < W && x + r >= 0) { s += a[y * W + x + r]; n++; } if (x - r - 1 >= 0 && x - r - 1 < W) { s -= a[y * W + x - r - 1]; n--; } if (x >= 0 && x < W) t[y * W + x] = s / Math.max(1, n); } }
    for (let x = 0; x < W; x++) { let s = 0, n = 0; for (let y = -r; y < H + r; y++) { if (y + r < H && y + r >= 0) { s += t[(y + r) * W + x]; n++; } if (y - r - 1 >= 0 && y - r - 1 < H) { s -= t[(y - r - 1) * W + x]; n--; } if (y >= 0 && y < H) o[y * W + x] = s / Math.max(1, n); } }
    a = o;
  }
  return a;
}
