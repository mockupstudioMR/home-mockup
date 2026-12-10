/**
 * The layers of a made wall picture, in one ZIP ("Download layers" under each wall on the walls screen, for
 * everyone), so a wall can be used or checked file by file.
 * One folder per picture (wall-A … wall-D, whole-room), each with:
 *   manifest.json                 the Generator PRO manifest as published
 *   00-empty-room.* / 00-photo.*  the background the layers are drawn on (walls only, the floor black: it is a
 *                                 layer), and the photo they were cut from
 *   NN-<layer>/                   one folder per layer, NN = drawing order (01 is drawn first, at the bottom)
 *     1-<option>.webp             the colour image of each option (the item carved out on black: lighten)
 *     1-<option>-shadow.webp      that option's own shadow (multiply), or shadow.webp when shared
 *     1-<option>-thumb.jpg        its thumbnail
 *   layers.txt                    the same, as a list: order, blend, options and which shadow each one uses
 *   status.txt                    the picture's state (ready, failed, …), its error and when it was made
 *   stored-files/<run>/           a picture without a manifest (failed or stopped): every file its run had
 *                                 already saved (guide.jpg, background.jpg, …), to see how far it got
 *   MISSING.txt                   files that could not be fetched (only if any)
 */
import { supabase } from "@/lib/looseDb";
import { currentSessionUserId } from "@/lib/currentSession";
import type { Pic, WallScene } from "./runner";

/** Files a run of one picture saved, newest run first: [path inside the run folder, URL]. */
export type StoredFiles = (pic: Pic, scene: WallScene) => Promise<{ path: string; url: string }[]>;

/** The person's own scene folders for this picture (`<user>/scenes/<key>-<wall>-<time>/`), the two newest runs. */
export const storedFiles: StoredFiles = async (pic, scene) => {
  const uid = await currentSessionUserId();
  if (!uid || !scene.key) return [];
  const bucket = supabase.storage.from("design-images");
  const prefix = `${scene.key}-${pic.toLowerCase()}-`;
  const { data: dirs } = await bucket.list(`${uid}/scenes`, { search: prefix, limit: 100 });
  const runs = ((dirs ?? []) as { name: string }[]).filter((d) => d.name.startsWith(prefix)).map((d) => d.name).sort().reverse().slice(0, 2);
  const out: { path: string; url: string }[] = [];
  for (const run of runs) {
    const { data: files } = await bucket.list(`${uid}/scenes/${run}`, { limit: 1000 });
    for (const f of (files ?? []) as { name: string; id?: string | null }[]) {
      if (f.id === null) continue; // a sub-folder
      out.push({ path: `${run}/${f.name}`, url: bucket.getPublicUrl(`${uid}/scenes/${run}/${f.name}`).data.publicUrl as string });
    }
  }
  return out;
};

type Layer = {
  title?: string; order?: number; blend?: string; group?: string;
  variations?: string[]; shadows?: string[]; shadow?: string; thumbnails?: string[]; variationNames?: string[];
  box?: { x: number; y: number; w: number; h: number };
};
type Manifest = { background?: string; photo?: string; imageSize?: { width: number; height: number }; layers?: Record<string, Layer> };

const FOLDER: Record<Pic, string> = { A: "wall-A", B: "wall-B", C: "wall-C", D: "wall-D", room: "whole-room" };
const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "option";
const ext = (url: string, fallback: string) => {
  const m = /\.([a-z0-9]{2,5})(?:$|[?#])/i.exec(url.split("?")[0].split("#")[0]);
  return m ? `.${m[1].toLowerCase()}` : fallback;
};

/** The files of one picture: [path in the ZIP, URL], plus its layers.txt. */
function filesOf(folder: string, m: Manifest, scene: WallScene) {
  const files: [string, string][] = [];
  const lines: string[] = [
    `${folder}  ·  ${scene.status}${scene.at ? `  ·  made ${scene.at}` : ""}`,
    `size ${m.imageSize?.width ?? "?"} × ${m.imageSize?.height ?? "?"}${scene.canvas ? `  ·  canvas ${scene.canvas.preset}, ${scene.canvas.pxPerCm} px/cm` : ""}`,
    "",
    "Drawn bottom to top: the background (the empty room, its floor black), then each layer in order: its shadow (multiply), then the option on black (lighten; a layer marked blend pro-soft has soft edges: add it instead (linear dodge) for exact edges — lighten still works, with a slightly darker 1 px rim). A wall made the simple way has see-through cut-outs instead, drawn normally.",
    "",
  ];
  if (m.background) files.push([`${folder}/00-empty-room${ext(m.background, ".jpg")}`, m.background]);
  if (m.photo && m.photo !== m.background) files.push([`${folder}/00-photo${ext(m.photo, ".jpg")}`, m.photo]);
  const layers = Object.entries(m.layers ?? {}).sort(([, a], [, b]) => (a.order ?? 0) - (b.order ?? 0));
  layers.forEach(([name, l], i) => {
    const dir = `${folder}/${String(i + 1).padStart(2, "0")}-${slug(name)}`;
    const vs = l.variations ?? [];
    lines.push(`${String(i + 1).padStart(2, "0")}  ${l.title ?? name}  (order ${l.order ?? "?"}${l.blend ? `, blend ${l.blend}` : ""}${l.group ? `, ${l.group}` : ""}${l.box ? `, box ${l.box.x},${l.box.y} ${l.box.w}×${l.box.h}` : ""})`);
    if (!vs.length) lines.push("    no options: only a hotspot");
    vs.forEach((v, j) => {
      const label = `${j + 1}-${slug(l.variationNames?.[j] ?? `option ${j + 1}`)}`;
      files.push([`${dir}/${label}${ext(v, ".webp")}`, v]);
      const own = l.shadows?.[j];
      if (own) files.push([`${dir}/${label}-shadow${ext(own, ".webp")}`, own]);
      const th = l.thumbnails?.[j];
      if (th) files.push([`${dir}/${label}-thumb${ext(th, ".jpg")}`, th]);
      lines.push(`    ${label}: ${own ? "own shadow" : l.shadow ? "shared shadow" : "no shadow (see-through)"}${/none\.webp/.test(v) ? "  ·  empty (the room as it is)" : ""}`);
    });
    if (l.shadow && !(l.shadows ?? []).includes(l.shadow)) files.push([`${dir}/shadow${ext(l.shadow, ".webp")}`, l.shadow]);
  });
  return { files, text: lines.join("\n") + "\n" };
}

/**
 * Fetches every layer of every picture given (one wall, or several) that has a manifest and downloads them as one
 * ZIP. Returns how many files went in, which could not be fetched, and the ZIP's address and name (to offer as a
 * link too).
 */
export async function downloadWallLayers(scenes: Partial<Record<Pic, WallScene>>, onProgress?: (done: number, total: number) => void, stored: StoredFiles = storedFiles, publish: Publish = publishZip) {
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  const jobs: [string, string][] = [];
  const missing: Record<string, string[]> = {};
  let pictures = 0;
  for (const pic of Object.keys(FOLDER) as Pic[]) {
    const scene = scenes[pic];
    if (!scene) continue;
    pictures++;
    const folder = FOLDER[pic];
    zip.file(`${folder}/status.txt`, [
      `${folder}: ${scene.status}`,
      scene.error ? `error: ${scene.error}` : "",
      scene.at ? `made: ${scene.at}` : "",
      `key: ${scene.key}`,
      scene.manifestUrl ? `manifest: ${scene.manifestUrl}` : "no manifest: the picture was not finished",
      scene.skipped?.length ? `without alternatives: ${scene.skipped.join(", ")}` : "",
      scene.simple ? `made the simple way (cut-outs over the photo, not layers on black): ${scene.simple}` : "",
    ].filter(Boolean).join("\n") + "\n");
    if (!scene.manifestUrl) {
      // not finished: whatever its run had saved so far
      try {
        for (const f of await stored(pic, scene)) jobs.push([`${folder}/stored-files/${f.path}`, f.url]);
      } catch (e) {
        (missing[folder] ??= []).push(`stored files  (${(e as Error).message})`);
      }
      continue;
    }
    try {
      const res = await fetch(scene.manifestUrl);
      if (!res.ok) throw new Error(`${res.status}`);
      const raw = await res.text();
      zip.file(`${folder}/manifest.json`, raw);
      const { files, text } = filesOf(folder, JSON.parse(raw) as Manifest, scene);
      zip.file(`${folder}/layers.txt`, text);
      jobs.push(...files);
    } catch (e) {
      (missing[folder] ??= []).push(`manifest.json  ${scene.manifestUrl}  (${(e as Error).message})`);
    }
  }
  if (!pictures) throw new Error("No wall pictures have been made yet.");

  let done = 0, next = 0, added = 0;
  onProgress?.(0, jobs.length);
  await Promise.all(Array.from({ length: Math.min(6, jobs.length) }, async () => {
    while (next < jobs.length) {
      const [path, url] = jobs[next++];
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`${res.status}`);
        // pictures are already compressed: stored as they are
        zip.file(path, await res.arrayBuffer(), { compression: "STORE" });
        added++;
      } catch (e) {
        (missing[path.split("/")[0]] ??= []).push(`${path}  ${url}  (${(e as Error).message})`);
      }
      onProgress?.(++done, jobs.length);
    }
  }));
  for (const [folder, list] of Object.entries(missing)) zip.file(`${folder}/MISSING.txt`, list.join("\n") + "\n");

  const blob = await zip.generateAsync({ type: "blob" });
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
  const only = (Object.keys(FOLDER) as Pic[]).filter((p) => scenes[p]);
  const name = `${only.length === 1 ? FOLDER[only[0]] : "room"}-layers-${stamp}.zip`;
  const url = saveFile(blob, name);
  // a real web address for the same ZIP: a blob address can't be saved in an app added to the home screen, in a
  // page shown in a frame, or once Safari has dropped the download; an ordinary link downloads everywhere
  let link: string | null = null, linkError = "";
  try { link = await publish(blob, name); } catch (e) { linkError = (e as Error).message || "storage refused it"; }
  return { files: added, missing: Object.values(missing).flat(), url, link: link ?? url, linkError, name, size: blob.size };
}

/** Stores a ZIP where the person can fetch it with an ordinary link; returns that link (it downloads, not opens). */
export type Publish = (blob: Blob, name: string) => Promise<string | null>;

/** The person's own `<user>/exports/` folder in the public pictures bucket, as a download link. */
export const publishZip: Publish = async (blob, name) => {
  const uid = await currentSessionUserId();
  if (!uid) throw new Error("not signed in");
  const bucket = supabase.storage.from("design-images");
  const path = `${uid}/exports/${name}`;
  const { error } = await bucket.upload(path, blob, { contentType: "application/zip", upsert: true });
  if (error) throw new Error(error.message);
  return bucket.getPublicUrl(path, { download: name }).data.publicUrl as string;
};

/**
 * Starts the download of a file made in the browser and returns its address. Some browsers (Safari, an app in a
 * frame) drop a download started long after the click, as packing takes a while: the caller keeps the address
 * on a real link the person can tap, so it stays valid until the page goes (it is not revoked here).
 */
export function saveFile(blob: Blob, name: string): string {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.rel = "noopener";
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => a.remove(), 0);
  return url;
}
