/**
 * The piece library (src/journey/library): ready-made pieces, made once, then only sized and recoloured for each
 * person's walls. For every furniture type and style (and side, when a piece stands turned in a room): draw its 3D
 * sketch at the library's fixed camera, have the AI make the real piece from it in neutral grey on a transparent
 * background, check it on black and recoloured, approve it. Only approved pieces are used, and a piece is approved only by
 * hand, one at a time, after it passes the checks (pieceCheck.ts). Making or remaking one never approves it.
 */
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/looseDb";
import { invokeAi } from "@/lib/invokeAi";
import { useToast } from "@/hooks/use-toast";
import { LIBRARY, type Category } from "@/journey/showroom3d/library";
import { LIB_BUCKET, LIB_CAMERA, LIB_CATEGORIES, fromRow, keyOf, signAssets, storedUrl, toRow, type LibAsset, type LibKey, type View } from "@/journey/library/pieceLibrary";
import { referenceSilhouette, renderOpeningReference, renderReference } from "@/journey/library/reference";
import { SURFACES, SURFACE_KINDS, isTexture, loadSurfaces, surfaceKey, type SurfaceAsset, type SurfaceKind, type SurfaceStyle } from "@/journey/library/surfaceLibrary";
import { isTextureUsable } from "@/journey/wallScenes/roomFrom3D";
import { parseProductKey } from "@/journey/library/productPieces";
import { checkPiece, type PieceReport } from "@/journey/library/pieceCheck";
import { cleanPiece, opaqueBox, placePiece, recolour } from "@/journey/library/compose";
import { PREVIEW_ROOM, queuedWallPreviews } from "@/journey/library/wallPreview";
import type { Rgba } from "@/journey/wallScenes/layers";

const NAMES: Record<string, string> = {
  sofa: "Sofas", chair: "Armchairs", table: "Coffee tables", side: "Side tables", shelf: "Shelves", console: "Sideboards & consoles", bed: "Beds",
  dining: "Dining tables", dchair: "Dining chairs", desk: "Desks", media: "TV units", wardrobe: "Wardrobes", bench: "Benches", lamp: "Floor lamps", plant: "Plants", rug: "Rugs",
};
const SURFACE_NAMES: Record<SurfaceKind, string> = { floor: "Floors", wall: "Wall finishes", door: "Doors", window: "Windows" };
const SIDES: [View, string][] = [[0, "Front"], [90, "Left side"], [270, "Right side"], [180, "Back"]];
const FRAMES = ["light natural oak", "dark walnut", "black metal", "brushed brass"];
const SAMPLES = ["#9BAA8F", "#B4503C", "#2F3E5C"];

const load = (src: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => ok(i); i.onerror = () => no(new Error("The picture could not be loaded.")); i.src = src; });
async function rgbaOf(src: string, size = 512): Promise<Rgba> {
  const im = await load(src);
  const c = document.createElement("canvas"); c.width = size; c.height = size;
  const g = c.getContext("2d")!; g.drawImage(im, 0, 0, size, size);
  const d = g.getImageData(0, 0, size, size);
  return { data: d.data, width: size, height: size };
}
function urlOf(img: Rgba) {
  const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
  c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  return c.toDataURL("image/png");
}
/** The piece as the walls will show it: on black, and in a few moodboard colours. */
async function previews(pieceUrl: string): Promise<string[]> {
  // cleaned as the walls clean it (cleanPiece), so what is approved here is what the walls show
  const src = cleanPiece(await rgbaOf(pieceUrl));
  const box = src && opaqueBox(src);
  if (!src || !box) return [];
  const { colour, alpha } = placePiece(src, box, src.width, src.height);
  return [urlOf(colour), ...SAMPLES.map((h) => urlOf(recolour(colour, alpha, h)))];
}

/** The piece's checks: against its 3D sketch for a library piece; a shop piece's sketch size isn't stored, so without. */
async function reportOn(pieceUrl: string, k: LibKey | null): Promise<PieceReport> {
  const sketch = k ? await referenceSilhouette(k) : null;
  if (k && !sketch) throw new Error("its 3D sketch couldn't be drawn in this browser, so it can't be checked");
  return checkPiece(await rgbaOf(pieceUrl), sketch, k?.category);
}
const WORDS: Record<string, string> = { shape: "angle and shape", legs: "legs", leftovers: "leftover floor or shadow" };
function Checks({ report }: { report: PieceReport | string | null }) {
  if (!report) return <p className="small" role="status" style={{ margin: "8px 0 0" }}>Checking the piece…</p>;
  if (typeof report === "string") return <p className="small" role="alert" style={{ margin: "8px 0 0", color: "#8a2c1c" }}>Not checked: {report}.</p>;
  return report.ok
    ? <p className="small" style={{ margin: "8px 0 0", color: "#3E6B55" }}>Checks passed.{report.notChecked.length ? ` Check by eye: ${report.notChecked.map((c) => WORDS[c] ?? c).join(", ")}.` : " Look at it once more before you approve it."}</p>
    : <ul className="small" role="alert" style={{ margin: "8px 0 0", paddingLeft: 18, color: "#8a2c1c" }}>{report.faults.map((f) => <li key={f.check}>{f.reason}</li>)}</ul>;
}
/** The report on the picture shown, made again when it changes. */
function useReport(url: string | null, k: LibKey | null) {
  const [report, setReport] = useState<PieceReport | string | null>(null);
  const id = k ? keyOf(k) : "";
  useEffect(() => {
    let live = true;
    setReport(null);
    if (url) reportOn(url, k).then((r) => live && setReport(r), (e: Error) => live && setReport(e.message || "the picture didn't load"));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, id]);
  return report;
}
const passed = (r: PieceReport | string | null) => !!r && typeof r !== "string" && r.ok;

const sideName = (v: View) => SIDES.find(([x]) => x === v)?.[1].toLowerCase() ?? "front";
const pieceName = (k: LibKey) => { const sh = LIBRARY[k.category].find((x) => x.id === k.shape); return sh ? `${sh.name} (${sh.note})` : k.shape; };

/** One AI picture: the real piece made from its 3D sketch. Returns both (data URLs). */
/** Checks the pieces' storage folder exists before a billed picture is made (else every picture is lost on save). */
async function storageReady() {
  const { error } = await supabase.storage.from(LIB_BUCKET).list("", { limit: 1 });
  if (error) throw new Error(`Storage blocked: the piece library's file folder is not available (${error.message}). No picture was made.`);
}

/** The function needs a live sign-in; without one the app sends only its public key and is refused. */
async function signedIn() {
  const { data } = await supabase.auth.getSession();
  if (data.session && (data.session.expires_at ?? 0) * 1000 > Date.now() + 60_000) return;
  const { data: fresh } = await supabase.auth.refreshSession();
  if (!fresh.session) throw new Error("You're signed out. Please sign in again as an admin. No picture was made.");
}

async function makePiece(k: LibKey, frame: string, note?: string, reference?: string) {
  await signedIn();
  await storageReady();
  const ref = reference ?? (await renderReference(k)).image;
  const { data, error } = await invokeAi<{ imageUrl?: string; error?: string }>("make-library-piece", { body: { reference: ref, piece: pieceName(k), side: sideName(k.view), frame, note } });
  if (error || !data?.imageUrl) throw error ?? new Error(data?.error ?? "No picture came back.");
  return { reference: ref, piece: data.imageUrl };
}

/** Stores a piece (its picture and its sketch) and its library row. */
async function savePiece(k: LibKey, asset: LibAsset | undefined, made: string | null, ref: string | null, approved: boolean) {
  let pieceUrl = storedUrl(asset?.pieceUrl ?? ""), referenceUrl = storedUrl(asset?.referenceUrl ?? "");
  const bucket = supabase.storage.from(LIB_BUCKET);
  const dir = `library/${LIB_CAMERA.key}/${keyOf(k).replace(/:/g, "-")}`, stamp = Date.now().toString(36);
  const put = async (name: string, dataUrl: string) => {
    const path = `${dir}/${name}-${stamp}.png`;
    const { error } = await bucket.upload(path, await (await fetch(dataUrl)).blob(), { contentType: "image/png", upsert: true });
    if (error) throw new Error(error.message);
    return bucket.getPublicUrl(path).data.publicUrl as string;
  };
  // A freshly made piece is a data URL; a kept one may be a signed URL, stored back in its plain form above.
  if (made) pieceUrl = await put("piece", made);
  if (ref && (made || !referenceUrl)) referenceUrl = await put("sketch", ref);
  if (!pieceUrl || !referenceUrl) throw new Error("Make the piece first.");
  const row = toRow({ id: asset?.id, key: k, pieceUrl, referenceUrl, width: 1024, height: 1024, approved });
  const { error } = await supabase.from("showroom_asset_library").upsert(row, { onConflict: "room_type,camera_key,asset_key,width,height" });
  if (error) throw new Error(error.message);
}

/**
 * Fill the library in one go: every style's front and side not made yet, one AI picture each, one at a time (a failed
 * one is listed and skipped, never retried by itself: pictures are billed). None is approved: each is looked at and
 * approved by hand below.
 */
function FillLibrary({ have, haveSurfaces, onSaved }: { have: Set<string>; haveSurfaces: Set<string>; onSaved: () => void }) {
  // every view a wall can need, made ahead (ready-made: never made per room): the front, and one side for every type that looks different from the side (the other side is the same piece
  // mirrored on the walls): without it a piece turned sideways on a wall is shown facing front. Rugs, plants and
  // lamps look the same from every side
  // and a back for seating, which shows from behind on the walls a table set or a sofa in the room faces
  const views = (c: Category) => (["rug", "plant", "lamp"].includes(c) ? [0] : ["sofa", "chair", "dchair", "bench"].includes(c) ? [0, 90, 180] : [0, 90]);
  const todo = LIB_CATEGORIES.flatMap((c) => LIBRARY[c].flatMap((sh) => views(c).map((v) => ({ category: c, shape: sh.id, view: v as View }))))
    .filter((k) => !have.has(keyOf(k)) && !(k.view === 90 && have.has(keyOf({ ...k, view: 270 as View }))));
  // and the room itself: floors, wall finishes, doors and windows
  const todoSurfaces = SURFACE_KINDS.flatMap((kind) => SURFACES[kind].filter((st) => !haveSurfaces.has(surfaceKey(kind, st.id))).map((st) => ({ kind, st })));
  const [run, setRun] = useState<{ done: number; total: number; now: string } | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const stop = useRef(false);
  async function go() {
    stop.current = false; setFailed([]);
    // the room's surfaces first (every library wall needs them), then the furniture
    const list: { label: string; id: string; make: () => Promise<void> }[] = [
      ...todoSurfaces.map(({ kind, st }) => ({ label: `${SURFACE_NAMES[kind]}: ${st.name}`, id: surfaceKey(kind, st.id), make: () => makeSurface(kind, st) })),
      ...todo.map((k) => ({ label: `${NAMES[k.category] ?? k.category}: ${pieceName(k)}`, id: keyOf(k), make: async () => { const { reference, piece } = await makePiece(k, FRAMES[0]); await savePiece(k, undefined, piece, reference, false); } })),
    ];
    for (const [i, job] of list.entries()) {
      if (stop.current) break;
      setRun({ done: i, total: list.length, now: job.label });
      try {
        await job.make();
        onSaved();
      } catch (e) {
        const msg = (e as Error).message || "failed";
        setFailed((f) => [...f, `${job.id}: ${msg}`]);
        // the next ones would fail the same way: out of credit, not allowed, the function not deployed, a missing key
        if (/credit|blocked|sign in|admins only|isn't deployed|_API_KEY/i.test(msg)) break;
      }
    }
    setRun(null);
  }
  return (
    <div style={{ border: "1px solid #EEE1D9", borderRadius: 14, padding: 12, background: "#FBF4EF", marginBottom: 14 }}>
      <b>Fill the library</b>
      <p className="small" style={{ margin: "4px 0 8px" }}>
        {todo.length + todoSurfaces.length ? `${todo.length + todoSurfaces.length} not made yet (${todoSurfaces.length} floors, wall finishes, doors and windows; ${todo.length} furniture fronts, sides and backs of seating): one AI picture each, about a minute each. Keep this page open while it runs.` : "Everything is made: every floor, wall finish, door and window, and every furniture style's front, side and (seating) back. Use the cards below to remake or approve single ones."}
      </p>
      {todo.length + todoSurfaces.length > 0 && (
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          {run ? (
            <button type="button" className="btn ghost sm" onClick={() => { stop.current = true; }}>Stop after this one</button>
          ) : (
            <button type="button" className="btn sm" onClick={go}>Make all {todo.length + todoSurfaces.length}</button>
          )}
          <span className="small">Nothing made here goes live until you approve it below.</span>
        </div>
      )}
      {run && <p className="small" role="status" style={{ margin: "8px 0 0" }}>Making {run.done + 1} of {run.total} · {run.now}</p>}
      {failed.length > 0 && <p className="small" role="alert" style={{ margin: "8px 0 0", color: "#8A3B1A" }}>Not made ({failed.length}): {failed.join(" · ")}</p>}
    </div>
  );
}

export default function PieceLibraryManager() {
  const { toast } = useToast();
  const qc = useQueryClient();
  // a furniture type, or a surface of the room (floors, wall finishes, doors, windows): all in the piece library
  const [category, setCategory] = useState<Category | SurfaceKind>("sofa");
  const surface = (SURFACE_KINDS as string[]).includes(category) ? (category as SurfaceKind) : null;
  const { data: surfaces = [] } = useQuery({ queryKey: ["surface-library"], queryFn: () => loadSurfaces(false) });
  const refreshSurfaces = () => qc.invalidateQueries({ queryKey: ["surface-library"] });
  const [view, setView] = useState<View>(0);
  const { data: assets = [] } = useQuery({
    queryKey: ["piece-library"],
    queryFn: async () => {
      const { data, error } = await supabase.from("showroom_asset_library").select("*").eq("camera_key", LIB_CAMERA.key).not("asset_key", "like", "product:%").not("asset_key", "like", "failed:%");
      if (error) throw error;
      return signAssets(supabase as never, ((data ?? []) as never[]).map(fromRow).filter((a): a is LibAsset => !!a));
    },
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["piece-library"] });
  const byKey = new Map(assets.map((a) => [keyOf(a.key), a]));
  const done = (c: Category) => LIBRARY[c].filter((s) => byKey.get(keyOf({ category: c, shape: s.id, view: 0 }))?.approved).length;

  return (
    <div>
      <h3 style={{ margin: "0 0 4px" }}>Piece library</h3>
      <p className="small" style={{ margin: "0 0 12px", color: "#6E6166" }}>
        Ready-made pieces for the walls: each made once from its 3D sketch at the library camera ({LIB_CAMERA.pitchDeg}° from above, orthographic), in light grey so it can be recoloured to any moodboard. Only approved pieces are used. Each "Make" is one AI picture.
      </p>
      <AuditLibrary assets={assets} onSaved={refresh} />
      <FillLibrary have={new Set(byKey.keys())} haveSurfaces={new Set(surfaces.map((a) => surfaceKey(a.kind, a.style)))} onSaved={() => { refresh(); refreshSurfaces(); }} />
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
        {LIB_CATEGORIES.map((c) => (
          <button key={c} type="button" className={`btn sm ${c === category ? "" : "ghost"}`} onClick={() => setCategory(c)}>
            {NAMES[c] ?? c} · {done(c)}/{LIBRARY[c].length}
          </button>
        ))}
        {SURFACE_KINDS.map((k) => (
          <button key={k} type="button" className={`btn sm ${k === category ? "" : "ghost"}`} onClick={() => setCategory(k)}>
            {SURFACE_NAMES[k]} · {surfaces.filter((a) => a.kind === k && a.approved).length}/{SURFACES[k].length}
          </button>
        ))}
      </div>
      {surface ? (
        <SurfaceCards kind={surface} all={surfaces} onSaved={refreshSurfaces} toast={toast} />
      ) : (
        <>
          <div style={{ display: "flex", gap: 6, marginBottom: 14 }} role="group" aria-label="Side">
            {SIDES.map(([v, l]) => (
              <button key={v} type="button" className={`btn sm ${v === view ? "" : "ghost"}`} onClick={() => setView(v)}>{l}</button>
            ))}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(330px,1fr))", gap: 14 }}>
            {LIBRARY[category as Category].map((s) => (
              <PieceCard key={`${category}-${s.id}-${view}`} k={{ category: category as Category, shape: s.id, view }} name={`${s.name} (${s.note})`} asset={byKey.get(keyOf({ category: category as Category, shape: s.id, view }))} onSaved={refresh} toast={toast} />
            ))}
          </div>
        </>
      )}
      <ShopPieces toast={toast} />
    </div>
  );
}

const SEE_THROUGH = "This texture is see-through: it was made like a furniture piece (by an older make-library-piece). Remake it (it is now made another way when that happens) or upload a photo of the material.";

/** One surface made by the AI (from the app's own drawing of it) and stored: a texture or a door / window. */
async function makeSurface(kind: SurfaceKind, style: SurfaceStyle, id?: string) {
  await signedIn();
  await storageReady();
  const reference = isTexture(kind) ? (await import("@/journey/showroom3d/scene")).textureSketch(kind as "floor" | "wall", style.id) : await renderOpeningReference(kind as "door" | "window");
  const what = isTexture(kind) ? `${style.name}: ${style.note}` : `${style.name} (${style.note})`;
  const { data, error } = await invokeAi<{ imageUrl?: string; error?: string }>("make-library-piece", { body: { reference, piece: what, kind: isTexture(kind) ? "texture" : "opening" } });
  if (error || !data?.imageUrl) throw error ?? new Error(data?.error ?? "No picture came back.");
  let made = data.imageUrl;
  // a floor or wall texture must fill its square. One with see-through parts was made as a furniture piece: the
  // server's make-library-piece is an older version without textures. Then the texture is made by the preview's
  // function (generate-design, always deployed) as an edit of the same drawing, so nothing waits for a redeploy
  if (isTexture(kind) && !isTextureUsable(await rgbaOf(made, 256))) made = await textureByPreviewFunction(reference, `${style.name}: ${style.note}`, kind as "floor" | "wall");
  if (isTexture(kind) && !isTextureUsable(await rgbaOf(made, 256))) throw new Error(SEE_THROUGH);
  await saveSurface(kind, style.id, made, reference, false, id);
}

/**
 * A floor or wall texture made by the preview's function (generate-design: one AI picture, an edit of the drawing):
 * used when make-library-piece doesn't make textures yet. The drawing is stored first, so the AI can read it.
 */
async function textureByPreviewFunction(sketch: string, what: string, kind: "floor" | "wall"): Promise<string> {
  const bucket = supabase.storage.from(LIB_BUCKET), path = `library/${LIB_CAMERA.key}/texture-sketches/${Date.now().toString(36)}.png`;
  const { error: upErr } = await bucket.upload(path, await (await fetch(sketch)).blob(), { contentType: "image/png", upsert: false });
  if (upErr) throw new Error(upErr.message);
  const { data: signed } = await bucket.createSignedUrl(path, 3600);
  if (!signed?.signedUrl) throw new Error("The drawing couldn't be shared with the AI.");
  const change = `Turn this whole drawing into a real, high-resolution photograph of ${what}, seen exactly straight on from ${kind === "floor" ? "above" : "the front"} with no perspective, filling the entire square edge to edge. Keep exactly the same pattern, layout and scale as the drawing (the same planks, blocks or tiles in the same places), only real material, real grain and real texture. It must tile seamlessly: its left edge continues into its right edge and its top into its bottom, no border, vignette or frame. Even, soft, shadowless light, no objects, no room, no text.`;
  const { data, error } = await invokeAi<{ imageUrl?: string; error?: string }>("generate-design", {
    body: { stylePreference: "texture", colorPalette: "", roomType: "living-room", budgetFeel: "mid", mustHaveElements: [], detectedColors: [], sourceImageUrl: signed.signedUrl, modificationPrompt: change, refinementLayer: "architecture" },
    timeoutMs: 150_000,
  });
  if (error || !data?.imageUrl) throw error ?? new Error(data?.error ?? "No texture came back.");
  return data.imageUrl;
}

/** A texture the admin has as a photo: uploaded as it is (no AI), checked to fill its square, cropped square. */
async function uploadSurface(kind: SurfaceKind, style: string, file: File, id?: string) {
  await signedIn();
  await storageReady();
  const url = URL.createObjectURL(file);
  try {
    const im = await load(url);
    const side = Math.min(im.naturalWidth, im.naturalHeight), size = Math.min(1024, side);
    const c = document.createElement("canvas"); c.width = size; c.height = size;
    c.getContext("2d")!.drawImage(im, (im.naturalWidth - side) / 2, (im.naturalHeight - side) / 2, side, side, 0, 0, size, size);
    const data = c.toDataURL(isTexture(kind) ? "image/jpeg" : "image/png", 0.92);
    if (isTexture(kind) && !isTextureUsable(await rgbaOf(data, 256))) throw new Error("This photo has see-through parts: a texture must fill its square.");
    await saveSurface(kind, style, data, data, false, id);
  } finally { URL.revokeObjectURL(url); }
}

/**
 * The room itself as ready-made layers, in the piece library like the furniture (src/journey/library/
 * surfaceLibrary.ts): floor and wall textures, doors and windows, made once (one AI picture each, from the app's own
 * drawing of it), approved, then laid by the 3D room on every library wall: no AI-made empty room. A kind with nothing
 * approved falls back to the app's own drawn textures and the 3D room's door and window.
 */
function SurfaceCards({ kind, all, onSaved, toast }: { kind: SurfaceKind; all: SurfaceAsset[]; onSaved: () => void; toast: ReturnType<typeof useToast>["toast"] }) {
  const [busy, setBusy] = useState("");
  const of = (style: string) => all.find((a) => a.kind === kind && a.style === style);
  const run = async (label: string, job: () => Promise<void>) => {
    setBusy(label);
    try { await job(); } catch (e) { toast({ title: "Couldn't make it", description: (e as Error).message, variant: "destructive" }); } finally { setBusy(""); onSaved(); }
  };
  const approve = async (a: SurfaceAsset, on: boolean) => {
    const { error } = await supabase.from("showroom_asset_library").update({ approved: on }).eq("id", a.id!);
    if (error) toast({ title: "Couldn't save", description: error.message, variant: "destructive" }); else onSaved();
  };
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(260px,1fr))", gap: 14 }}>
      {SURFACES[kind].map((st) => {
        const a = of(st.id);
        return (
          <div key={st.id} style={{ border: "1px solid #EEE1D9", borderRadius: 14, padding: 12 }}>
            <div className="small"><b>{st.name}</b> · {st.note}{st.tileCm ? ` · one picture = ${st.tileCm} cm of ${kind}` : ""}</div>
            {a ? <SurfacePreview url={a.pieceUrl} texture={isTexture(kind)} /> : <div className="small" style={{ height: 170, marginTop: 8, display: "flex", alignItems: "center", justifyContent: "center", background: "#F6EFEA", borderRadius: 8 }}>Not made yet</div>}
            {a && !a.approved && <div className="small" style={{ marginTop: 4 }}>Saved, not approved</div>}
            <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
              <button type="button" className="btn sm ghost" disabled={!!busy} onClick={() => run(`Making ${st.name}…`, () => makeSurface(kind, st, a?.id))}>{busy || (a ? "Remake" : "Make")}</button>
              {a && <button type="button" className="btn sm ghost" onClick={() => approve(a, !a.approved)}>{a.approved ? "✓ Approved · withdraw" : "Approve"}</button>}
              <label className="btn sm ghost" style={{ cursor: busy ? "default" : "pointer" }}>
                Upload a photo
                <input type="file" accept="image/jpeg,image/png,image/webp" hidden disabled={!!busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void run(`Saving ${st.name}…`, () => uploadSurface(kind, st.id, f, a?.id)); }} />
              </label>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** A surface's picture: a texture 2 × 2 (so a seam would show), a door or window on a checkerboard; says so if it can't load. */
function SurfacePreview({ url, texture }: { url: string; texture: boolean }) {
  const [bad, setBad] = useState(false);
  // a texture with see-through parts: made as a furniture piece, never laid on the walls (roomFrom3D.ts)
  const [clear, setClear] = useState(false);
  useEffect(() => { let live = true; if (texture) rgbaOf(url, 256).then((r) => live && setClear(!isTextureUsable(r)), () => undefined); return () => { live = false; }; }, [url, texture]);
  if (clear) return <p className="small" role="alert" style={{ minHeight: 170, marginTop: 8, color: "#8a2c1c" }}>{SEE_THROUGH} The walls don't use it: they show the 3D room's own drawing instead.</p>;
  if (bad) return <p className="small" role="alert" style={{ height: 170, marginTop: 8, color: "#8a2c1c" }}>The picture couldn't be loaded (the link may have expired: reload the page).</p>;
  const img = (k: number) => <img key={k} src={url} alt="" onError={() => setBad(true)} style={{ width: "100%", height: "100%", objectFit: texture ? "cover" : "contain", display: "block" }} />;
  return texture
    ? <div style={{ height: 170, marginTop: 8, borderRadius: 8, overflow: "hidden", display: "grid", gridTemplateColumns: "1fr 1fr", gridTemplateRows: "1fr 1fr" }}>{[0, 1, 2, 3].map(img)}</div>
    : <div style={{ height: 170, marginTop: 8, borderRadius: 8, background: "repeating-conic-gradient(#ddd 0 25%,#fff 0 50%) 0 0/16px 16px" }}>{img(0)}</div>;
}

/** Stores a surface's picture and sketch and its library row. */
async function saveSurface(kind: SurfaceKind, style: string, made: string, ref: string, approved: boolean, id?: string) {
  const bucket = supabase.storage.from(LIB_BUCKET);
  const dir = `library/${LIB_CAMERA.key}/surface-${kind}-${style}`, stamp = Date.now().toString(36);
  const put = async (name: string, dataUrl: string) => {
    const blob = await (await fetch(dataUrl)).blob(), jpeg = blob.type === "image/jpeg";
    const path = `${dir}/${name}-${stamp}.${jpeg ? "jpg" : "png"}`;
    const { error } = await bucket.upload(path, blob, { contentType: jpeg ? "image/jpeg" : "image/png", upsert: true });
    if (error) throw new Error(error.message);
    return bucket.getPublicUrl(path).data.publicUrl as string;
  };
  const pieceUrl = await put("piece", made), referenceUrl = await put("sketch", ref);
  const row = { ...(id ? { id } : {}), category: kind === "floor" ? "floor" : "walls", room_type: "any", camera_key: LIB_CAMERA.key, asset_key: surfaceKey(kind, style), width: 1024, height: 1024, image_paths: [pieceUrl, referenceUrl], shadow_path: null, style_tags: ["surface", kind, style], license_scope: "commercial", approved };
  const { error } = await supabase.from("showroom_asset_library").upsert(row, { onConflict: "room_type,camera_key,asset_key,width,height" });
  if (error) throw new Error(error.message);
}

type ShopRow = { id: string; asset_key: string; image_paths: string[]; approved: boolean; created_at: string; style_tags: string[] };
/**
 * Shop products made into wall pieces (make-product-piece, src/journey/library/productPieces.ts). A new piece is the
 * person's own whose wall needed it ("waiting") and shows on no wall, theirs included: approve it to make it the shared piece
 * every wall with that product gets. Withdraw a shared one that doesn't look like the product (the walls then show the library's piece and it is
 * never made again); delete it to have it made again the next time it's needed.
 */
function ShopPieces({ toast }: { toast: ReturnType<typeof useToast>["toast"] }) {
  const qc = useQueryClient();
  const { data = [] } = useQuery({
    queryKey: ["piece-library-products"],
    queryFn: async () => {
      const { data, error } = await supabase.from("showroom_asset_library").select("id, asset_key, image_paths, approved, created_at, style_tags").eq("camera_key", LIB_CAMERA.key).like("asset_key", "product:%").or("style_tags.cs.{shared},style_tags.cs.{ready}").order("created_at", { ascending: false }).limit(500);
      if (error) throw error;
      // the shared pieces, and people's own ones that are ready (not those still being made)
      const rows = ((data ?? []) as ShopRow[]).filter((r) => { const k = parseProductKey(r.asset_key); return k && (r.image_paths ?? []).length >= 2 && (!k.by || (r.style_tags ?? []).includes("ready")); });
      const sharedKeys = new Set(rows.filter((r) => !parseProductKey(r.asset_key)!.by).map((r) => r.asset_key));
      const ids = [...new Set(rows.map((r) => parseProductKey(r.asset_key)!.productId))];
      const { data: products } = ids.length ? await supabase.from("shop_products").select("id, name, image_urls, source_url").in("id", ids) : { data: [] };
      const byId = new Map(((products ?? []) as { id: string; name: string; image_urls: string[] | null; source_url: string | null }[]).map((p) => [p.id, p]));
      const signed = await signAssets(supabase as never, rows.map((r) => ({ key: { category: "sofa", shape: r.id, view: 0 }, pieceUrl: r.image_paths[0], referenceUrl: r.image_paths[1], width: 1024, height: 1024, approved: r.approved }) as LibAsset));
      return rows.map((r, i) => {
        const key = parseProductKey(r.asset_key)!;
        const sharedKey = `product:${key.productId}:${key.category}:${key.view}`;
        return { ...r, key, sharedKey, hasShared: !key.by || sharedKeys.has(sharedKey), product: byId.get(key.productId), pieceUrl: signed[i].pieceUrl, referenceUrl: signed[i].referenceUrl };
      });
    },
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["piece-library-products"] });
  const say = (error: { message: string } | null, ok: string) => { if (error) toast({ title: "Couldn't change it", description: error.message, variant: "destructive" }); else { toast({ title: ok }); refresh(); } };
  async function setApproved(id: string, approved: boolean) {
    const { error } = await supabase.from("showroom_asset_library").update({ approved }).eq("id", id);
    say(error, approved ? "Back on the walls" : "Withdrawn: walls show the library's piece instead");
  }
  /** A person's own piece made the shared one (replacing a withdrawn shared piece, if any). */
  async function share(r: (typeof data)[number]) {
    const { error } = await supabase.from("showroom_asset_library").upsert({
      category: r.key.category === "lamp" ? "lighting" : r.key.category === "plant" ? "decor" : r.key.category === "rug" ? "floor" : "furniture", room_type: "any", camera_key: LIB_CAMERA.key,
      asset_key: r.sharedKey, width: 1024, height: 1024, image_paths: r.image_paths, shadow_path: null, style_tags: ["product", r.key.category, "shared"], license_scope: "commercial", approved: true,
    }, { onConflict: "room_type,camera_key,asset_key,width,height" });
    say(error, "Approved: every wall with this product gets it");
  }
  async function remove(id: string) {
    const { error } = await supabase.from("showroom_asset_library").delete().eq("id", id);
    say(error, "Deleted: it will be made again the next time a wall needs it");
  }
  const tile = { width: "100%", aspectRatio: "1", objectFit: "contain" as const, borderRadius: 10, border: "1px solid #EEE1D9" };
  return (
    <div style={{ marginTop: 22 }}>
      <h4 style={{ margin: "0 0 4px" }}>Shop pieces · {data.length}</h4>
      <p className="small" style={{ margin: "0 0 10px", color: "#6E6166" }}>
        Real products picked by people, made into wall pieces from the product's photos (once per product and side, in its own colours). A new one shows on no wall until you approve it: the person sees a similar library piece and "Your product is being prepared". Check it looks like its product photo.
      </p>
      {!data.length && <p className="small">None yet: they are made when a wall shows a product someone picked.</p>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(300px,1fr))", gap: 12 }}>
        {data.map((r) => (
          <div key={r.id} style={{ border: "1px solid #EEE1D9", borderRadius: 14, padding: 10, background: "#fff" }}>
            <b style={{ fontSize: 13 }}>{r.product?.name ?? "Product removed"}</b>
            <div className="small" style={{ color: "#6E6166", marginBottom: 6 }}>
              {NAMES[r.key.category] ?? r.key.category} · {SIDES.find(([v]) => v === r.key.view)?.[1] ?? "Front"} · {r.key.by ? "Waiting for you: on no wall yet" : r.approved ? "On everyone's walls" : "Withdrawn"}
              {r.product?.source_url && <> · <a href={r.product.source_url} target="_blank" rel="noreferrer">shop page</a></>}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6 }}>
              {r.product?.image_urls?.[0] ? <img src={r.product.image_urls[0]} alt="Product photo" style={tile} /> : <div style={tile} />}
              <img src={r.referenceUrl} alt="3D sketch" style={{ ...tile, background: "#EEEAE4" }} />
              <img src={r.pieceUrl} alt="The wall piece" style={{ ...tile, background: "#000" }} />
            </div>
            <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
              {r.key.by ? (
                <ShopApprove url={r.pieceUrl} label={r.hasShared ? "Use this one for everyone" : "Approve"} onApprove={() => share(r)} />
              ) : r.approved ? (
                <button type="button" className="btn ghost sm" onClick={() => setApproved(r.id, false)}>Withdraw</button>
              ) : (
                <ShopApprove url={r.pieceUrl} label="Put back" onApprove={() => setApproved(r.id, true)} />
              )}
              <button type="button" className="btn ghost sm" onClick={() => remove(r.id)}>Delete (make again)</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Approve a shop piece: only once its picture passes the checks that need no sketch. */
function ShopApprove({ url, label, onApprove }: { url: string; label: string; onApprove: () => void }) {
  const report = useReport(url, null);
  return <><div style={{ flexBasis: "100%" }}><Checks report={report} /></div><button type="button" className="btn sm" disabled={!passed(report)} onClick={onApprove}>{label}</button></>;
}

/**
 * Every approved library piece through today's checks: pieces approved before the checks existed (or in one go) may not
 * pass them. Lists the ones that fail; withdrawing is the admin's choice, one by one.
 */
function AuditLibrary({ assets, onSaved }: { assets: LibAsset[]; onSaved: () => void }) {
  const live = assets.filter((a) => a.approved);
  const [at, setAt] = useState<number | null>(null);
  const [bad, setBad] = useState<{ asset: LibAsset; why: string }[]>([]);
  const [done, setDone] = useState(0);
  const [err, setErr] = useState("");
  async function go() {
    setBad([]); setDone(0); setErr("");
    for (const [i, a] of live.entries()) {
      setAt(i);
      try {
        const r = await reportOn(a.pieceUrl, a.key);
        if (!r.ok) setBad((b) => [...b, { asset: a, why: r.faults.map((f) => f.reason).join(" ") }]);
      } catch (e) { setBad((b) => [...b, { asset: a, why: `Not checked: ${(e as Error).message}.` }]); }
      setDone(i + 1);
      // let the page draw between two pieces
      await new Promise((ok) => setTimeout(ok, 0));
    }
    setAt(null);
  }
  async function withdraw(a: LibAsset) {
    const { error } = await supabase.from("showroom_asset_library").update({ approved: false }).eq("id", a.id!);
    if (error) { setErr(error.message); return; }
    setBad((b) => b.filter((x) => x.asset.id !== a.id));
    onSaved();
  }
  return (
    <div style={{ border: "1px solid #EEE1D9", borderRadius: 14, padding: 12, background: "#FBF4EF", marginBottom: 14 }}>
      <b>Check approved pieces</b>
      <p className="small" style={{ margin: "4px 0 8px" }}>Runs every approved piece through the checks for angle, legs, edges and leftovers. No AI, nothing is changed.</p>
      <button type="button" className="btn sm" disabled={at !== null || !live.length} onClick={go}>{at !== null ? `Checking ${at + 1} of ${live.length}` : `Check ${live.length} pieces`}</button>
      {at === null && done > 0 && <p className="small" role="status" style={{ margin: "8px 0 0" }}>{done} checked, {bad.length} to look at.</p>}
      {err && <p className="small" role="alert" style={{ color: "#8a2c1c" }}>Couldn't withdraw it: {err}</p>}
      {bad.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(260px,1fr))", gap: 10, marginTop: 10 }}>
          {bad.map(({ asset: a, why }) => (
            <div key={keyOf(a.key)} style={{ display: "grid", gridTemplateColumns: "84px 1fr", gap: 10, background: "#fff", border: "1px solid #EEE1D9", borderRadius: 10, padding: 8 }}>
              <img src={a.pieceUrl} alt="" style={{ width: 84, height: 84, objectFit: "contain", background: "#EEEAE4", borderRadius: 8 }} />
              <div className="small"><b>{NAMES[a.key.category] ?? a.key.category}: {pieceName(a.key)}, {sideName(a.key.view)}</b><br />{why}<br />
                <button type="button" className="btn ghost sm" style={{ marginTop: 6 }} onClick={() => withdraw(a)}>Withdraw</button></div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function PieceCard({ k, name, asset, onSaved, toast }: { k: LibKey; name: string; asset?: LibAsset; onSaved: () => void; toast: ReturnType<typeof useToast>["toast"] }) {
  const [ref, setRef] = useState<string | null>(null);
  const [made, setMade] = useState<string | null>(null);
  const [views, setViews] = useState<string[]>([]);
  // the piece as a wall shows it (the wall's own steps, in a grey-floored room): replaces the quick on-black views
  const [onWall, setOnWall] = useState(false);
  const keyRef = useRef(k);
  keyRef.current = k;
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState("");
  const [frame, setFrame] = useState(FRAMES[0]);
  const [note, setNote] = useState("");
  const shown = made ?? asset?.pieceUrl ?? null;
  const report = useReport(shown, k);
  // a preview that can't be made says why (the picture didn't load, or nothing of the piece is left after cleaning),
  // and the picture itself shows as it is: never "No piece yet" for a piece that exists
  useEffect(() => {
    let live = true;
    setWhy("");
    setOnWall(false);
    if (shown) previews(shown).then((v) => {
      if (!live) return;
      setViews(v);
      if (!v.length) { setWhy("Nothing of the piece is left after cleaning: its background isn't see-through, or it is empty. Remake it."); return; }
      // then as walls show it: cut to its sketch, placed on its 3D outline, relit, its shadow and glass (wallPreview.ts)
      queuedWallPreviews(keyRef.current, shown, [null, ...SAMPLES]).then((w) => { if (live && w.length) { setViews(w); setOnWall(true); } }, () => undefined);
    }, (e: Error) => { if (live) { setViews([]); setWhy(`The preview couldn't be made: ${e.message || "the picture didn't load"}.`); } });
    else setViews([]);
    return () => { live = false; };
  }, [shown]);

  async function draw() {
    setBusy("Drawing the sketch…");
    try { setRef((await renderReference(k)).image); } catch (e) { toast({ title: "Couldn't draw the sketch", description: (e as Error).message, variant: "destructive" }); } finally { setBusy(""); }
  }
  async function make() {
    setBusy("Making the piece (about a minute)…");
    try {
      const r = await makePiece(k, frame, note.trim() || undefined, ref ?? undefined);
      setRef(r.reference);
      setMade(r.piece);
    } catch (e) {
      toast({ title: "Couldn't make the piece", description: (e as Error).message, variant: "destructive" });
    } finally { setBusy(""); }
  }
  async function save(approved: boolean) {
    setBusy(approved ? "Approving…" : "Saving…");
    try {
      await savePiece(k, asset, made, ref, approved);
      setMade(null);
      onSaved();
      toast({ title: approved ? "Approved: the walls can use it" : "Saved (not approved)" });
    } catch (e) {
      toast({ title: "Couldn't save", description: (e as Error).message, variant: "destructive" });
    } finally { setBusy(""); }
  }

  const tile = { width: "100%", aspectRatio: "1", objectFit: "contain" as const, borderRadius: 10, border: "1px solid #EEE1D9" };
  return (
    <div style={{ border: "1px solid #EEE1D9", borderRadius: 14, padding: 12, background: "#fff" }}>
      <b style={{ fontSize: 14 }}>{name}</b>
      <div className="small" style={{ color: "#6E6166", marginBottom: 8 }}>
        {asset ? (asset.approved ? "Approved" : "Saved, not approved") : "Not made yet"}{made ? " · new version, not saved" : ""}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        {ref || asset?.referenceUrl ? <img src={ref ?? asset!.referenceUrl} alt="3D sketch" style={{ ...tile, background: "#EEEAE4" }} /> : <button type="button" className="btn ghost sm" style={tile} onClick={draw} disabled={!!busy}>Draw the 3D sketch</button>}
        {views[0] ? <img src={views[0]} alt={onWall ? "The piece as a wall shows it" : "The piece on black"} title={onWall ? "As a wall shows it: the wall's own steps, in a grey-floored room" : "On black (the wall preview is on its way)"} style={{ ...tile, background: onWall ? PREVIEW_ROOM.wall : "#000" }} />
          : shown ? <img src={shown} alt="The piece as made" title="The picture as made (no preview)" style={{ ...tile, background: "repeating-conic-gradient(#ddd 0 25%,#fff 0 50%) 0 0/16px 16px" }} />
          : <div style={{ ...tile, background: "#000", display: "flex", alignItems: "center", justifyContent: "center", color: "#aaa", fontSize: 12 }}>No piece yet</div>}
      </div>
      {why && <p className="small" role="alert" style={{ color: "#8a2c1c", margin: "6px 0 0" }}>{why}</p>}
      {shown && <Checks report={report} />}
      {views.length > 1 && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 6, marginTop: 6 }}>
          {views.slice(1).map((v, i) => <img key={i} src={v} alt={`Recoloured ${SAMPLES[i]}`} style={{ ...tile, background: onWall ? PREVIEW_ROOM.wall : "#000" }} />)}
        </div>
      )}
      <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap", alignItems: "center" }}>
        <select value={frame} onChange={(e) => setFrame(e.target.value)} aria-label="Legs and frame" style={{ fontSize: 13, padding: "4px 6px", borderRadius: 8 }}>
          {FRAMES.map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Extra words (optional)" style={{ flex: 1, minWidth: 120, fontSize: 13, padding: "4px 8px", borderRadius: 8, border: "1px solid #E2D2CA" }} />
      </div>
      <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
        <button type="button" className="btn sm" onClick={make} disabled={!!busy}>{shown ? "Remake" : "Make"}</button>
        {(made || (asset && !asset.approved)) && <button type="button" className="btn sm" onClick={() => save(true)} disabled={!!busy || !passed(report)} title={passed(report) ? undefined : "It has to pass the checks first"}>Approve</button>}
        {made && <button type="button" className="btn ghost sm" onClick={() => save(false)} disabled={!!busy}>Save without approving</button>}
        {asset?.approved && !made && <button type="button" className="btn ghost sm" onClick={() => save(false)} disabled={!!busy}>Unapprove</button>}
      </div>
      {busy && <p className="small" role="status" style={{ margin: "6px 0 0" }}>{busy}</p>}
    </div>
  );
}
