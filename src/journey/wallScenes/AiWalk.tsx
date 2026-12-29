/**
 * "3D walk": once all four walls are confirmed, one button makes a photoreal video walk through the room with
 * Google's video model: a clip per turn from one wall to the next, played one after the other, in a loop.
 * AI only on this button (4 video clips).
 */
import { useRef, useState } from "react";
import { curRoom, useJourney, type Wall } from "../state";
import { makeRoomTour } from "../services";
import { inStore } from "@/embed/store";
import { roomName } from "../data";
import { joinClips, saveFile, walkFileName } from "./tourVideo";

const WALLS: Wall[] = ["A", "B", "C", "D"];

export function AiWalk() {
  const { s, set } = useJourney();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState("");
  // a wall's confirmed picture, while it still belongs to its current wall picture; its photoreal one if made
  const stops = WALLS.map((w) => {
    const f = s.showroom?.final?.[w], sc = s.showroom?.scenes?.[w];
    const ok = f?.url && (!f.scene || f.scene === sc?.manifestUrl);
    return ok ? { wall: w, url: f!.real ?? f!.url } : null;
  });
  const ready = stops.every(Boolean);
  const from = stops.map((x) => x?.url ?? "").join("|");
  const tour = s.showroom?.tour;
  // a shop's one video stays theirs when they change a wall afterwards
  const current = !!tour && (inStore() || tour.from === from);

  const make = async () => {
    setBusy(true); setErr(""); setNote("Starting 4 video clips…");
    try {
      const clips = await makeRoomTour(s, stops as { wall: string; url: string }[], (d, n) => setNote(`${d} of ${n} clips ready…`));
      set((p) => ({ showroom: { ...(p.showroom ?? { edits: {} }), edits: p.showroom?.edits ?? {}, tour: { clips, from, at: new Date().toISOString() } } }));
      setOpen(true);
    } catch (e) {
      setErr((e as Error).message || "The 3D walk could not be made. Try again.");
    } finally { setBusy(false); setNote(""); }
  };
  // the walk's clips joined into one video file, saved on the person's device (no AI: played and recorded here)
  const exportVideo = async () => {
    if (!tour) return;
    setErr(""); setSaving("Making your video…");
    try {
      const { blob, ext } = await joinClips(tour.clips, (d, n) => setSaving(`Making your video… ${Math.round(d)} of ${Math.round(n)} s (keep this tab open)`));
      saveFile(blob, walkFileName(roomName(curRoom(s)), ext));
    } catch (e) {
      setErr((e as Error).message || "The video could not be made. Try again.");
    } finally { setSaving(""); }
  };

  return (
    <div className="wo-tour">
      <div>
        <b>3D walk</b>
        <span className="small">
          {ready
            ? `A photoreal video walk through your room, made from your four confirmed walls at their real sizes (the video AI makes 4 clips, a few minutes).${inStore() ? " You can make one: choose your pieces and photoreal pictures first." : ""}`
            : `Confirm the options on all four walls first (${stops.filter(Boolean).length} of 4 confirmed).`}
        </span>
        {note && <span className="small" role="status">{note}</span>}
        {saving && <span className="small" role="status">{saving}</span>}
        {err && <span className="small" role="alert">{err}</span>}
      </div>
      {current && !busy ? (
        <span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn auto" onClick={() => setOpen(true)}>Play 3D walk</button>
          <button type="button" className="btn ghost auto" disabled={!!saving} onClick={exportVideo}>{saving ? "Making the video…" : "Export video"}</button>
          {!inStore() && <button type="button" className="link-btn" onClick={make}>Make it again</button>}
        </span>
      ) : (
        <button type="button" className="btn auto" disabled={!ready || busy} onClick={make}>
          {busy ? "Making the 3D walk…" : "3D walk"}
        </button>
      )}
      {open && tour && current && <Player clips={tour.clips} onClose={() => setOpen(false)} />}
    </div>
  );
}

/** The clips one after the other, round and round. */
function Player({ clips, onClose }: { clips: string[]; onClose: () => void }) {
  const [i, setI] = useState(0);
  const ref = useRef<HTMLVideoElement>(null);
  return (
    <div role="dialog" aria-modal="true" aria-label="3D walk through your room"
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.88)", zIndex: 1000, display: "grid", placeItems: "center", padding: 16 }}>
      <div style={{ width: "min(1200px, 100%)" }}>
        <video ref={ref} key={clips[i]} src={clips[i]} autoPlay muted playsInline controls
          onEnded={() => setI((i + 1) % clips.length)} style={{ width: "100%", borderRadius: 8, background: "#000" }} />
        <div style={{ display: "flex", justifyContent: "space-between", color: "#fff", marginTop: 8, gap: 8, flexWrap: "wrap" }}>
          <span className="small">Turn {i + 1} of {clips.length} · made by the video AI, small details can differ from your pieces</span>
          <button type="button" className="btn auto" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
