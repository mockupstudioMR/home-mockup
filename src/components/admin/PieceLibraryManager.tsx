/**
 * The piece library (src/journey/library): ready-made pieces, made once, then only sized and recoloured for each
 * person's walls. For every furniture type and style (and side, when a piece stands turned in a room): draw its 3D
 * sketch at the library's fixed camera, have the AI make the real piece from it in neutral grey on a transparent
 * background, check it on black and recoloured, approve it. Only approved pieces are used.
 */
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/looseDb";
import { invokeAi } from "@/lib/invokeAi";
import { useToast } from "@/hooks/use-toast";
import { LIBRARY, type Category } from "@/journey/showroom3d/library";
import { LIB_BUCKET, LIB_CAMERA, LIB_CATEGORIES, fromRow, keyOf, toRow, type LibAsset, type LibKey, type View } from "@/journey/library/pieceLibrary";
import { renderReference } from "@/journey/library/reference";
import { opaqueBox, placePiece, recolour } from "@/journey/library/compose";
import type { Rgba } from "@/journey/wallScenes/layers";

const NAMES: Record<string, string> = {
  sofa: "Sofas", chair: "Armchairs", table: "Coffee tables", side: "Side tables", shelf: "Shelves", console: "Sideboards & consoles", bed: "Beds",
  dining: "Dining tables", dchair: "Dining chairs", desk: "Desks", media: "TV units", wardrobe: "Wardrobes", bench: "Benches", lamp: "Floor lamps", plant: "Plants", rug: "Rugs",
};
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
  const src = await rgbaOf(pieceUrl);
  const box = opaqueBox(src);
  if (!box) return [];
  const { colour, alpha } = placePiece(src, box, src.width, src.height);
  return [urlOf(colour), ...SAMPLES.map((h) => urlOf(recolour(colour, alpha, h)))];
}

export default function PieceLibraryManager() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [category, setCategory] = useState<Category>("sofa");
  const [view, setView] = useState<View>(0);
  const { data: assets = [] } = useQuery({
    queryKey: ["piece-library"],
    queryFn: async () => {
      const { data, error } = await supabase.from("showroom_asset_library").select("*").eq("camera_key", LIB_CAMERA.key);
      if (error) throw error;
      return ((data ?? []) as never[]).map(fromRow).filter((a): a is LibAsset => !!a);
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
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
        {LIB_CATEGORIES.map((c) => (
          <button key={c} type="button" className={`btn sm ${c === category ? "" : "ghost"}`} onClick={() => setCategory(c)}>
            {NAMES[c] ?? c} · {done(c)}/{LIBRARY[c].length}
          </button>
        ))}
      </div>
      <div style={{ display: "flex", gap: 6, marginBottom: 14 }} role="group" aria-label="Side">
        {SIDES.map(([v, l]) => (
          <button key={v} type="button" className={`btn sm ${v === view ? "" : "ghost"}`} onClick={() => setView(v)}>{l}</button>
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(330px,1fr))", gap: 14 }}>
        {LIBRARY[category].map((s) => (
          <PieceCard key={`${category}-${s.id}-${view}`} k={{ category, shape: s.id, view }} name={`${s.name} (${s.note})`} asset={byKey.get(keyOf({ category, shape: s.id, view }))} onSaved={refresh} toast={toast} />
        ))}
      </div>
    </div>
  );
}

function PieceCard({ k, name, asset, onSaved, toast }: { k: LibKey; name: string; asset?: LibAsset; onSaved: () => void; toast: ReturnType<typeof useToast>["toast"] }) {
  const [ref, setRef] = useState<string | null>(null);
  const [made, setMade] = useState<string | null>(null);
  const [views, setViews] = useState<string[]>([]);
  const [busy, setBusy] = useState("");
  const [frame, setFrame] = useState(FRAMES[0]);
  const [note, setNote] = useState("");
  const shown = made ?? asset?.pieceUrl ?? null;
  useEffect(() => { let live = true; if (shown) previews(shown).then((v) => live && setViews(v), () => live && setViews([])); else setViews([]); return () => { live = false; }; }, [shown]);

  async function draw() {
    setBusy("Drawing the sketch…");
    try { setRef((await renderReference(k)).image); } catch (e) { toast({ title: "Couldn't draw the sketch", description: (e as Error).message, variant: "destructive" }); } finally { setBusy(""); }
  }
  async function make() {
    setBusy("Making the piece (about a minute)…");
    try {
      const reference = ref ?? (await renderReference(k)).image;
      setRef(reference);
      const side = SIDES.find(([v]) => v === k.view)?.[1].toLowerCase() ?? "front";
      const { data, error } = await invokeAi<{ imageUrl?: string; error?: string }>("make-library-piece", { body: { reference, piece: name, side, frame, note: note.trim() || undefined } });
      if (error || !data?.imageUrl) throw error ?? new Error(data?.error ?? "No picture came back.");
      setMade(data.imageUrl);
    } catch (e) {
      toast({ title: "Couldn't make the piece", description: (e as Error).message, variant: "destructive" });
    } finally { setBusy(""); }
  }
  async function save(approved: boolean) {
    setBusy(approved ? "Approving…" : "Saving…");
    try {
      let pieceUrl = asset?.pieceUrl ?? "", referenceUrl = asset?.referenceUrl ?? "";
      const bucket = supabase.storage.from(LIB_BUCKET);
      const dir = `library/${LIB_CAMERA.key}/${keyOf(k).replace(/:/g, "-")}`, stamp = Date.now().toString(36);
      const put = async (name: string, dataUrl: string) => {
        const path = `${dir}/${name}-${stamp}.png`;
        const { error } = await bucket.upload(path, await (await fetch(dataUrl)).blob(), { contentType: "image/png", upsert: true });
        if (error) throw new Error(error.message);
        return bucket.getPublicUrl(path).data.publicUrl as string;
      };
      if (made) pieceUrl = await put("piece", made);
      if (ref && (made || !referenceUrl)) referenceUrl = await put("sketch", ref);
      if (!pieceUrl || !referenceUrl) throw new Error("Make the piece first.");
      const row = toRow({ id: asset?.id, key: k, pieceUrl, referenceUrl, width: 1024, height: 1024, approved });
      const { error } = await supabase.from("showroom_asset_library").upsert(row, { onConflict: "room_type,camera_key,asset_key,width,height" });
      if (error) throw new Error(error.message);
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
        {views[0] ? <img src={views[0]} alt="The piece on black" style={{ ...tile, background: "#000" }} /> : <div style={{ ...tile, background: "#000", display: "flex", alignItems: "center", justifyContent: "center", color: "#aaa", fontSize: 12 }}>No piece yet</div>}
      </div>
      {views.length > 1 && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 6, marginTop: 6 }}>
          {views.slice(1).map((v, i) => <img key={i} src={v} alt={`Recoloured ${SAMPLES[i]}`} style={{ ...tile, background: "#000" }} />)}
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
        {(made || (asset && !asset.approved)) && <button type="button" className="btn sm" onClick={() => save(true)} disabled={!!busy}>Approve</button>}
        {made && <button type="button" className="btn ghost sm" onClick={() => save(false)} disabled={!!busy}>Save without approving</button>}
        {asset?.approved && !made && <button type="button" className="btn ghost sm" onClick={() => save(false)} disabled={!!busy}>Unapprove</button>}
      </div>
      {busy && <p className="small" role="status" style={{ margin: "6px 0 0" }}>{busy}</p>}
    </div>
  );
}
