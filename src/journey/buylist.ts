/** The buying list (step 9.1), put together from every decision made in steps 3–8. */
import type { JourneyState, Wall, WallItem } from "./state";
import { dims } from "./sizes";
import { KEEP_FLOOR, decorFor, surfacesFor } from "./finishes";
import { inStore } from "@/embed/store";
import { buildModel } from "./showroom3d/model";

export type Action = "Buy" | "Keep" | "Custom" | "Keep · yours" | "Own or buy" | "Buy or keep";
export type BuyRow = {
  id: string;
  tab: "furniture" | "finishes";
  name: string;
  qty: string;
  size: string;
  wall: string;
  action: Action;
  /** The status tag next to the action ("Fit TBC", "Quote TBC" …). */
  status?: string;
  image?: string;
  colour?: string;
  /** `image` is the palette's sample of its material, not a picture of the item itself. */
  swatch?: boolean;
  /** The 3D room's piece it stands for ("lay-3", "keep-<id>"), so its picture can be taken from its wall's layers. */
  ref?: string;
  /** The person has checked the size against their room (or the product) and confirmed it (step 6.1). */
  confirmed?: boolean;
  /** Store mode: what goes in the shop's cart, and its price. A row to buy without one isn't sold in this shop. */
  cartId?: string;
  price?: number;
  currency?: string;
};
export const NOT_SOLD = "Not sold in this shop";

/** Whether a size is a real one (has a number), so it can be confirmed; "Example size" or "Measure first" can't. */
export const hasNumbers = (size: string) => /\d/.test(size);
/** A size in cm as the list writes it: W × D × H. */
export const cmSize = (w: number, d: number, h?: number | null) => [w, d, h].filter((v): v is number => v != null && v > 0).map((v) => Math.round(v)).join(" × ");

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const word = (m?: string) => (m ?? "").split(" ")[0].toLowerCase();
/** Where the piece comes from can be switched per piece (step 5.0 sets the default). */
export const SOURCES: Action[] = ["Buy", "Custom", "Keep · yours"];
export const statusFor = (a: Action, r: Pick<BuyRow, "tab" | "name" | "status">) =>
  a === "Custom" ? "Quote TBC" : a === "Keep · yours" || a === "Keep" ? undefined : r.status;

const ACTION_OF: Record<WallItem["action"], Action | undefined> = { Buy: "Buy", Changed: "Buy", Custom: "Custom", Keep: "Keep", "Use mine": "Keep · yours", TBC: undefined, "—": undefined };

/**
 * Rooms designed wall by wall (step 5): furniture, decor and light fittings come from each wall's items,
 * with the piece picked on the wall screen when there is one. Points and finishes keep their own rows.
 */
export function wallRows(s: JourneyState): BuyRow[] {
  const rows: BuyRow[] = [];
  // the size each piece has in the design: the picked product's real size, else the 3D room's piece
  let pieces = new Map<string, { w: number; d: number; h: number }>();
  try {
    pieces = new Map(buildModel(s, s.showroom?.edits ?? {}).pieces.map((p) => [p.id, p]));
  } catch {
    /* no room to build yet: the walls' own notes only */
  }
  const designSize = (it: WallItem) => {
    const z = it.choice?.sizeCm;
    if (z && z.w > 0 && z.d > 0) return cmSize(z.w, z.d, z.h);
    if (/cm/.test(it.note)) return it.note.replace(/ cm.*$/, "");
    const p = it.ref ? pieces.get(it.ref) : undefined;
    return p && p.w > 0 && p.d > 0 ? cmSize(p.w * 100, p.d * 100, p.h * 100) : undefined;
  };
  for (const w of ["A", "B", "C", "D"] as Wall[]) {
    for (const it of s.walls[w]?.items ?? []) {
      const fitting = it.group === "lighting" && !/socket|switch|dimmer|blind/i.test(it.name);
      if (it.group !== "furniture" && !fitting) continue;
      const action = ACTION_OF[it.action];
      if (!action) continue;
      const keep = action === "Keep" || action === "Keep · yours";
      rows.push({
        id: `w-${w}-${it.ref ?? it.n}`,
        tab: fitting ? "finishes" : "furniture",
        name: it.choice?.name ?? it.name,
        qty: "1",
        size: (keep && !/cm|measured/i.test(it.note) ? undefined : designSize(it)) ?? (keep && /measured/i.test(it.note) ? "Measured" : keep ? "Measure actual W × D × H" : "Example size"),
        wall: w,
        action,
        status: it.choice ? "Chosen" : keep ? undefined : action === "Custom" ? "Quote TBC" : fitting ? "Spec TBC" : "Fit TBC",
        ...(it.ref ? { ref: it.ref } : {}),
        ...(it.choice?.cartId ? { cartId: it.choice.cartId, price: it.choice.price, currency: it.choice.currency } : {}),
        ...(it.choice?.image ? { image: it.choice.image } : { colour: fitting ? "#B08D57" : keep ? "#4A3022" : "#9E8E7A" }),
      });
    }
  }
  return rows;
}

export function composeBuyList(s: JourneyState): BuyRow[] {
  const rows: BuyRow[] = [];
  const pal = s.moodboard?.palette ?? [];
  const sw = (i: number) => ({ image: pal[i]?.image, colour: pal[i]?.hex, swatch: !!pal[i]?.image });
  const byGroup = (re: RegExp) => pal.findIndex((p) => re.test((p.material ?? p.name).toLowerCase()));
  const woodI = byGroup(/walnut|oak|ash|teak|wood/);
  const metalI = byGroup(/brass|black|nickel|bronze|copper/);
  const wallI = byGroup(/plaster|paint|limewash|wallpaper|greige/);
  const walls = s.walls;
  const wallOfRole = (re: RegExp) => (Object.entries(walls) as [Wall, { role?: string }][]).filter(([, w]) => re.test(w?.role ?? "")).map(([k]) => k)[0];
  const anchorWall = wallOfRole(/sofa|bed|table|desk/i) ?? "A";
  const windowWall = wallOfRole(/window/i) ?? s.placements.find((p) => p.kind === "windows")?.wall ?? "C";
  const entryWall = wallOfRole(/entry/i) ?? s.placements.find((p) => p.kind === "doors")?.wall ?? "D";
  const keepWall = s.keeping[0]?.wall ?? "B";

  if (s.wallFlow) rows.push(...wallRows(s));
  else {
    if (s.anchor) {
      const colour = word(s.anchor.material);
      const generic = cap(`${colour && colour !== s.anchor.shape.toLowerCase() ? colour + " " : ""}${s.anchor.shape.toLowerCase()} ${s.anchor.kind}`);
      const product = s.anchor.product;
      rows.push({ id: "anchor", tab: "furniture", name: product ? product.name : generic, qty: "1", size: dims(s.anchor), wall: anchorWall, action: "Buy", status: product ? "Chosen" : "Fit TBC", ...sw(0), ...(product?.image ? { image: product.image, swatch: false } : {}) });
    }
    if (s.accent && s.accent.decision !== "skip")
      rows.push({ id: "accent", tab: "furniture", name: s.accent.name.replace("statement", "accent"), qty: "1", size: "80 × 85 × 85", wall: s.accent.wall ?? windowWall, action: "Buy", status: "Fit TBC", ...sw(1) });
    const sup = s.supporting.map((x) => x.name);
    for (const [i, n] of sup.entries()) {
      const size = /coffee/i.test(n) ? "110 × 65 × 38" : /side/i.test(n) ? "Ø 45 × H 50" : /console/i.test(n) ? "100 × 30 × 80" : "Example size";
      const wall = /coffee/i.test(n) ? "Centre" : /side/i.test(n) ? s.accent?.wall ?? windowWall : /console/i.test(n) ? entryWall : "TBC";
      rows.push({ id: `sup${i}`, tab: "furniture", name: /console/i.test(n) ? "Slim console" : n, qty: "1", size, wall, action: "Buy", status: "Fit TBC", ...sw(i === 1 ? metalI : woodI) });
    }
    for (const k of s.keeping) {
      const set = !!k.extraLabel;
      rows.push({
        id: `keep-${k.id}`,
        tab: "furniture",
        name: `${k.status === "buy" ? "Your pick:" : k.status === "bought" ? "Bought" : "Existing"} ${k.name.toLowerCase().replace(/^upright /, "")}${set ? ` + ${k.extraLabel!.split(" ")[0].toLowerCase()}` : ""}`,
        qty: set ? "1 set" : "1",
        size: k.measured ? `${dims(k)}` : "Measure actual W × D × H",
        wall: k.wall ?? keepWall,
        action: k.status === "buy" ? "Buy" : "Keep",
        status: k.status === "buy" ? "You buy it" : k.status === "bought" ? "Arriving" : "required",
        image: k.photos[0],
        colour: "#4A3022",
      });
    }
    const furnRead = (s.preview?.read ?? []).find((r) => r.key === "furniture")?.keywords.join(" ").toLowerCase() ?? "";
    if (/shelv/.test(furnRead)) {
      const wood = (pal[woodI]?.material ?? "walnut").split(" ").slice(-1)[0].toLowerCase();
      const metal = word(pal[metalI]?.material?.split(" ").slice(-1)[0] ?? "brass");
      rows.push({ id: "builtin", tab: "furniture", name: `${cap(wood)} shelving + ${metal} inset`, qty: "1 set", size: "Wall width × depth × height TBC", wall: anchorWall, action: "Custom", status: "Quote TBC", ...sw(woodI) });
    }
  }
  const lay = s.layouts[s.chosenLayout ?? 0];
  if (lay?.items.some((i) => i.kind === "rug")) rows.push({ id: "rug", tab: "furniture", name: "Rug", qty: "1", size: "240 × 340", wall: "Centre", action: "Buy", status: "Layout TBC", colour: "#A4462F" });
  // Decor, as switched on in step 6.5 — computed before the curtain row so the same window
  // can't produce both "Curtains + track" and a second decor "Curtains" line.
  const decorOn = decorFor(s).filter((x) => x.on);
  const hasWindows = s.placements.some((p) => p.kind === "windows");
  if (hasWindows) rows.push({ id: "curtains", tab: "furniture", name: "Curtains + track", qty: "1 set", size: "Track width, drop, fullness TBC", wall: windowWall, action: "Buy", status: "Measure first", ...sw(0) });
  // Pieces swapped for the person's own on step 8.
  if (!s.wallFlow)
    for (const [w, plan] of Object.entries(walls) as [Wall, { items?: { name: string; action: string }[] }][])
      for (const it of plan?.items ?? []) if (it.action === "Use mine") rows.push({ id: `mine-${w}-${it.name}`, tab: "furniture", name: it.name, qty: "1", size: /mirror/i.test(it.name) ? "Ø 80" : "Your own", wall: w, action: "Keep · yours", colour: "#C4A060" });
  // Decor, as switched on in step 6.5
  const DECOR: Record<string, { id: string; qty: string; size: string; wall: string; action: Action; colour: string }> = {
    "Art & mirror": { id: "art", qty: "1–2", size: "Example 80 × 100 each", wall: keepWall, action: "Own or buy", colour: "#2F5B4A" },
    Cushions: { id: "cushions", qty: "4", size: "45 × 45 or 50 × 50", wall: anchorWall, action: "Buy or keep", colour: "#6E3550" },
    "Plants + pots": { id: "plants", qty: "2–4", size: "Pot Ø 25–35, height TBC", wall: `${anchorWall}, ${windowWall}`, action: "Buy or keep", colour: "#4F7A4A" },
    "Ceramics & decor": { id: "ceramics", qty: "Small set", size: "Objects 15–30 high", wall: anchorWall, action: "Buy or keep", colour: "#B4572E" },
    Curtains: { id: "curtains-d", qty: "1 pair", size: "Track width × drop TBC", wall: windowWall, action: "Buy", colour: "#9E8E7A" },
    Rug: { id: "rug-d", qty: "1", size: "Example 200 × 300", wall: "Floor", action: "Buy", colour: "#C9B79A" },
  };
  for (const d of decorOn) {
    if (d.name === "Curtains" && hasWindows) continue; // already covered by "Curtains + track" above
    const k = DECOR[d.name];
    rows.push(k ? { id: k.id, tab: "furniture", name: d.name === "Art & mirror" ? "Artwork" : d.name, qty: k.qty, size: k.size, wall: k.wall, action: k.action, colour: k.colour } : { id: `d-${d.name.toLowerCase().replace(/\W+/g, "-")}`, tab: "furniture", name: d.name, qty: "TBC", size: "Size TBC", wall: anchorWall, action: "Buy or keep", colour: "#9E8E7A" });
  }

  // Finishes (step 6.4), lighting & electrical
  const surf = surfacesFor(s);
  const byMat = new Map<string, Wall[]>();
  for (const w of ["A", "B", "C", "D"] as Wall[]) byMat.set(surf.walls[w], [...(byMat.get(surf.walls[w]) ?? []), w]);
  Array.from(byMat.entries()).forEach(([mat, ws], i) => {
    const pi = pal.findIndex((x) => (x.material ?? x.name) === mat);
    rows.push({ id: i === 0 ? "f-wall" : `f-wall${i + 1}`, tab: "finishes", name: mat, qty: "m² TBC", size: "Wall area after survey", wall: ws.join(", "), action: "Buy", status: "Measure first", ...(pi >= 0 ? sw(pi) : { colour: "#B6AC9E" }) });
  });
  if (surf.floor !== KEEP_FLOOR) rows.push({ id: "f-floor", tab: "finishes", name: surf.floor, qty: "m² TBC", size: "Room area + 10%", wall: "Floor", action: "Buy", status: "Measure first", ...sw(woodI) });
  for (const l of s.lighting?.layers ?? []) rows.push({ id: `l-${l.key}`, tab: "finishes", name: l.decision === "change" && l.change ? l.change : l.name, qty: "1", size: l.key === "overall" ? "Drop TBC" : "Example size", wall: l.key === "overall" ? "Ceiling" : l.key === "task" ? s.accent?.wall ?? windowWall : keepWall, action: "Buy", status: "Spec TBC", ...sw(metalI) });
  if (!s.wallFlow && Object.values(walls).some((w) => w?.items?.some((i) => i.name === "Wall sconce"))) rows.push({ id: "l-sconce", tab: "finishes", name: "Wall sconce", qty: "1", size: "Example size", wall: entryWall, action: "Buy", status: "Spec TBC", ...sw(metalI) });
  rows.push({ id: "e-sockets", tab: "finishes", name: "Sockets", qty: s.lighting?.sockets ? String(s.lighting.sockets) : "TBC", size: "Standard plate", wall: "All", action: "Buy", status: "Electrician", ...sw(metalI) });
  rows.push({ id: "e-switch", tab: "finishes", name: s.lighting?.dimmer ? "Switch + dimmer" : "Switches", qty: s.lighting?.switches ? String(s.lighting.switches) : "TBC", size: "Standard plate", wall: entryWall, action: "Buy", status: "Electrician", ...sw(metalI) });
  if (s.lighting?.blind) rows.push({ id: "e-blind", tab: "finishes", name: "Blind power", qty: "1", size: "Outlet", wall: windowWall, action: "Buy", status: "Electrician", ...sw(metalI) });
  if (s.houseState === "core-shell" || s.houseState === "redoing" || s.allowInWalls) rows.push({ id: "e-ac", tab: "finishes", name: "AC unit", qty: "1", size: "Indoor unit · size TBC", wall: anchorWall, action: "Buy", status: "Position TBC", colour: "#7C9AA8" });
  if (s.samplesAdded) rows.push({ id: "samples", tab: "finishes", name: "Material samples", qty: String(pal.length), size: "Sample size", wall: "—", action: "Buy", status: "Order first", ...sw(0) });
  return rows;
}

/** The composed list with the person's own edits (sizes, where each piece comes from) applied. */
export function buyList(s: JourneyState): BuyRow[] {
  const edits = s.buyEdits ?? {};
  const inShop = (r: BuyRow): BuyRow => (inStore() && !r.cartId && !/^Keep/.test(r.action) ? { ...r, action: "Own or buy", status: NOT_SOLD } : r);
  return composeBuyList(s).map(inShop).map((r) => {
    const e = edits[r.id];
    if (!e) return r;
    const action = (e.action as Action) ?? r.action;
    const size = e.size ?? r.size;
    return { ...r, size, action, status: e.action ? statusFor(action, r) : r.status, confirmed: !!e.confirmed && hasNumbers(size) };
  });
}

export function tally(rows: BuyRow[]) {
  return {
    /** Sizes confirmed, of the items on the list. */
    confirmed: rows.filter((r) => r.confirmed).length,
    toBuy: rows.filter((r) => r.action === "Buy").length,
    keeping: rows.filter((r) => r.action === "Keep" || r.action === "Keep · yours" || r.action === "Buy or keep").length,
    custom: rows.filter((r) => r.action === "Custom").length,
  };
}

export const toCsv = (rows: BuyRow[]) =>
  ["Item,Qty,Size (cm),Size confirmed,Wall,Action,Status", ...rows.map((r) => [r.name, r.qty, r.size, r.confirmed ? "Yes" : "No", r.wall, r.action, r.status ?? ""].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))].join("\n");
