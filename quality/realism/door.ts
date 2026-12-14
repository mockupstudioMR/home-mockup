// Debug: where the 3D room says the door is on Monica's wall (terracotta room), against its box.
import { buildModel } from "@/journey/showroom3d/model";
import * as scene from "@/journey/showroom3d/scene";
import type { JourneyState } from "@/journey/state";
import { CASES } from "../cases";
const log = (s: string) => { console.log(s); document.getElementById("log")!.textContent += s + "\n"; };
const state = CASES.find((c) => c.name === "terracotta")!.state as JourneyState;
const m = buildModel(state), wall = "A" as const, W = 900;
const floorM = Math.max(1.2, scene.floorDepthFor(m, wall)), pitch = (20 * Math.PI) / 180, ext = scene.wallViewExtent(m.room, wall, floorM, pitch), H = Math.round((W * ext.h) / ext.w);
const eg = scene.renderGuide(m, wall, W, H, floorM, pitch, true);
log(`door box % ${JSON.stringify(eg.boxes.doors)} opening ${JSON.stringify(m.openings)}`);
const ids = eg.ids!; const keys = ids.keys;
const rows: Record<string, [number, number]> = {};
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = ids.data[y * W + x]; if (!k) continue; const id = keys[k - 1]; const r = rows[id] ?? [y, y]; r[0] = Math.min(r[0], y); r[1] = Math.max(r[1], y); rows[id] = r; }
log(`rows by id (H=${H}): ${JSON.stringify(rows)}`);
// the door's column: id at each 10th row
const db = eg.boxes.doors!, cx = Math.round(((db[0] + db[2] / 2) / 100) * W);
let col = ""; for (let y = 0; y < H; y += 12) { const k = ids.data[y * W + cx]; col += (k ? keys[k - 1] : "-") + " "; } log("column through the door: " + col);
document.title = "done";
