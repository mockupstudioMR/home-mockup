/**
 * The room's layered wall pictures on screen: starts making them as soon as the walls step opens (all walls at
 * once, as decided), shows how far it got, and keeps the saved style record of the room up to date.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { saveStyleRecord } from "../sync";
import { useJourney, type JourneyState } from "../state";
import { buildModel } from "../showroom3d/model";
import { buildRecord, sameRecord } from "../showroom3d/record";
import { loadLibrary } from "../library/loadLibrary";
import type { LibAsset } from "../library/pieceLibrary";
import { currentProgress, isRunning, libraryChanged, makeRoomPictures, onProgress, stopMaking, wallKey, PICTURES, wallsToMake, type Method, type Pic, type Progress, type WallScene } from "./runner";

/** What a wall's picture is doing, for display. */
/** "incomplete": made, but a shop product picked for it couldn't be drawn yet (a similar piece shows): make again. */
export type WallStatus = "ready" | "making" | "waiting" | "failed" | "outdated" | "incomplete" | "stopped" | "none";

export function useRoomPictures(autoStart = false) {
  const { s, set } = useJourney();
  const { user } = useAuth();
  const latest = useRef(s);
  latest.current = s;
  const [prog, setProg] = useState<Progress | null>(currentProgress());
  const [, rerender] = useState(0);
  useEffect(() => onProgress((p) => { setProg(p); rerender((n) => n + 1); }), []);

  const save = useCallback((wall: Pic, scene: WallScene) => set((p) => ({
    showroom: { ...(p.showroom ?? { edits: {} }), edits: p.showroom?.edits ?? {}, scenes: { ...(p.showroom?.scenes ?? {}), [wall]: scene } },
  })), [set]);
  // the piece library as it is now (read fresh when the walls open): a wall made from library pictures that were
  // remade or approved since in Admin › Piece library shows as outdated
  const [lib, setLib] = useState<Map<string, LibAsset> | undefined>(undefined);
  useEffect(() => { let on = true; loadLibrary(true).then((l) => { if (on) setLib(l); }).catch(() => undefined); return () => { on = false; }; }, []);
  const libRef = useRef(lib);
  libRef.current = lib;
  const start = useCallback((walls?: Pic[], method?: Method) => void makeRoomPictures(() => latest.current, save, walls ?? wallsToMake(latest.current, libRef.current), method), [save]);

  const model = useMemo(() => buildModel(s), [s]);
  const keys = useMemo(() => Object.fromEntries(PICTURES.map((w) => [w, wallKey(s, model, w)])) as Record<Pic, string>, [s, model]);
  const scenes = s.showroom?.scenes ?? {};
  const running = isRunning();
  const status = (w: Pic): WallStatus => {
    const sc = scenes[w];
    if (prog?.wall === w) return "making";
    if (!sc) return running ? "waiting" : "none";
    // two walls can be made at once: a wall marked as being made while the run goes on is being made
    if (sc.status === "making") return running ? "making" : "stopped";
    if (sc.status === "failed") return sc.key === keys[w] ? "failed" : running ? "waiting" : "outdated";
    if (sc.key !== keys[w] || libraryChanged(sc, model, w, lib)) return running ? "waiting" : "outdated";
    return sc.productsMissing?.some((x) => !x.permanent) ? "incomplete" : "ready";
  };
  const ready = canMake(s);

  // All walls up front: start once when the walls step opens, for pictures never finished. Failed and outdated
  // pictures are made again only when the person asks ("Make it again"): every remake is some 15 image calls a
  // wall, so a changed room or a new picture version must not quietly remake every room that opens this step.
  const tried = useRef(false);
  useEffect(() => {
    if (!autoStart || tried.current || running || ready !== true) return;
    // the walls only (no image AI): the whole-room picture only by its own button
    const todo = PICTURES.filter((w) => { const st = status(w); return w !== "room" && (st === "none" || st === "stopped"); });
    tried.current = true;
    if (todo.length) start(todo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart, ready]);

  // The saved style of the room follows whatever the room is made from.
  const layoutId = s.layouts[s.chosenLayout ?? 0]?.id;
  const recordKey = useMemo(() => JSON.stringify([model, layoutId]), [model, layoutId]);
  useEffect(() => {
    const t = window.setTimeout(() => {
      const st = latest.current;
      const record = buildRecord(buildModel(st, st.showroom?.edits ?? {}), st.showroom?.edits ?? {}, layoutId);
      if (sameRecord(record, st.showroom?.record)) return;
      set((p) => ({ showroom: { ...(p.showroom ?? { edits: {} }), edits: p.showroom?.edits ?? {}, record } }));
      void saveStyleRecord(st, record);
    }, 800);
    return () => window.clearTimeout(t);
  }, [recordKey, layoutId, set]);

  // A saved failure describes the old attempt, not the current sign-in. Keep it stored and
  // require an explicit remake; never replay paid image calls just because sign-in changed.
  const error = (w: Pic) => {
    const message = scenes[w]?.error;
    return user && message && /sign in|session has expired|not signed in/i.test(message)
      ? "Please try again."
      : message;
  };
  return { scenes, status, error, progress: prog, running, start, stop: stopMaking, ready };
}

/** Whether the pictures can be made yet, or what is missing. */
export function canMake(s: JourneyState): true | string {
  if (!s.layouts[s.chosenLayout ?? 0]) return "Choose a layout in step 4 first.";
  if (!s.preview?.versions[s.preview.current]?.image) return "Make your preview in step 2 first: the pictures copy its style.";
  return true;
}
