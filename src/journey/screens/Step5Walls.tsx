/**
 * Step 5 · Your walls. Straight after the layout, the room is shown as its four walls, drawn as outlines
 * from what the journey knows. Each wall then opens as its own showroom: everything on that wall
 * (furniture, decor, walls & floor, light, power, inside the wall) in one list, in order along the wall.
 * Choices are stored on the walls (s.walls) and in the finishes, so the buying list (step 9) picks them up.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/lib/looseDb";
import { invokeAi } from "@/lib/invokeAi";
import { GeneratorProShowroom } from "@/components/showroom/GeneratorProShowroom";
import { Back, Go, Screen, useGo } from "../Shell";
import { I } from "../icons";
import { roomName } from "../data";
import { AiWalk } from "../wallScenes/AiWalk";
import { curRoom, useJourney, type JourneyState, type Wall, type WallItem, type WallPlan } from "../state";
import { KEEP_FLOOR, surfacesFor } from "../finishes";
import { choiceOf, findShopPieces, type ShopPiece } from "../shopPieces";
import { inStore, storeInfo } from "@/embed/store";
import { findStorePieces } from "@/embed/storeProducts";
import { pieceWord, recordChoices } from "@/embed/choices";
import { LearnAsk } from "@/embed/LearnAsk";
import { generatePreview } from "../services";
import { saveStepDone } from "../sync";
import { outlineFor, wallLength, type Outline } from "../wallOutline";
import { useWalls, WALLS } from "./Step8";
import { PlanDrawing } from "./Step4";
import { WallElevation } from "./WallElevation";
import { useRoomPictures, type WallStatus } from "../wallScenes/useRoomPictures";
import { LayeredWall } from "../wallScenes/LayeredWall";
import { downloadWallLayers } from "../wallScenes/downloadLayers";
import { LightControl } from "../wallScenes/LightControl";
import "../walls.css";
import { asset } from "@/lib/asset";
import { lazy, Suspense } from "react";

/** What import-product-link answers for a pasted shop link. */
type ImportedProduct = { id: string; name: string; image: string | null; url: string; price: number | null; currency: string | null; kind: string | null; sizeCm: { w: number; d: number; h: number | null } | null };

const WalkTour = lazy(() => import("../showroom3d/WalkTour"));

const lc = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
const metres = (cm: number) => `${(cm / 100).toFixed(2)} m`;
const isPoint = (i: WallItem) => /socket|switch|dimmer|blind/i.test(i.name);
const isSet = (wp: WallPlan) => wp.status !== "review";

const SCRIPT_URL = asset("/generator-pro/showroom-configurator.js");

/** Finish every wall and the steps they replace (5–8: furniture, colours, lighting, details). */
function useFinishWalls() {
  const { s, set } = useJourney();
  const { walls, setWall } = useWalls();
  return () => {
    WALLS.forEach((w) => walls[w].status === "review" && setWall(w, { status: "kept" }));
    set((x) => ({ done: Array.from(new Set([...x.done, 5, 6, 7, 8])) }));
    void saveStepDone(s, 8);
  };
}

function useOutlines(walls: Record<Wall, WallPlan>, s: JourneyState) {
  return useMemo(() => Object.fromEntries(WALLS.map((w) => [w, outlineFor(s, w, walls[w])])) as Record<Wall, Outline>, [s, walls]);
}

/** One short line per wall: what's on it. */
function wallLine(wp: WallPlan) {
  const furn = wp.items.filter((i) => i.group === "furniture").map((i) => (i.action === "Keep" ? `your ${lc(i.name)}` : lc(i.choice?.name ?? i.name)));
  const light = wp.items.filter((i) => i.group === "lighting" && !isPoint(i)).map((i) => lc(i.name));
  const points = wp.items.filter((i) => i.group === "lighting" && isPoint(i)).length;
  const parts = [...furn, ...light];
  const text = parts.length ? parts.join(" · ") : "Kept clear";
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}${points ? ` · ${points} point${points > 1 ? "s" : ""}` : ""}`;
}

const STATUS_TEXT: Record<WallStatus, string> = {
  ready: "Ready", making: "Making now", waiting: "Waiting", failed: "Couldn't be made", outdated: "Out of date · make again", incomplete: "Your pick not shown yet · make again", stopped: "Stopped", none: "Not made yet",
};

/** The room's hyper-realistic pictures: one per wall, every piece swappable. Made for all walls up front. */
function RoomPictures() {
  const { status, error, progress, running, start, stop, ready, scenes } = useRoomPictures(true);
  const all = [...WALLS, "room"] as const;
  // the walls (no image AI); the whole-room picture uses the image AI, so it has its own button and is never made with them
  const again = WALLS.filter((w) => status(w) !== "ready" && status(w) !== "making" && status(w) !== "waiting");
  const roomTodo = status("room") !== "ready" && status("room") !== "making" && status("room") !== "waiting";
  // anyone can download one picture's layers as a ZIP (see downloadLayers.ts)
  type Pack = { busy?: { done: number; total: number }; note?: string; err?: string; url?: string; link?: string; name?: string; size?: number };
  const [packs, setPacks] = useState<Partial<Record<(typeof all)[number], Pack>>>({});
  const setPack = (w: (typeof all)[number], p: Pack) => setPacks((o) => ({ ...o, [w]: p }));
  const downloadOne = async (w: (typeof all)[number]) => {
    const old = packs[w]?.url;
    if (old) URL.revokeObjectURL(old);
    setPack(w, { busy: { done: 0, total: 0 } });
    try {
      const r = await downloadWallLayers({ [w]: scenes[w] }, (done, total) => setPack(w, { busy: { done, total } }));
      setPack(w, { url: r.url, link: r.link, err: r.linkError ? `Couldn't store the ZIP online (${r.linkError}), so it can only be saved from this tab.` : undefined, name: r.name, size: r.size, note: r.missing.length ? `${r.files} files, ${r.missing.length} could not be fetched (listed in MISSING.txt).` : `${r.files} files.` });
    } catch (e) {
      setPack(w, { note: (e as Error).message || "The layers could not be downloaded." });
    }
  };
  return (
    <section className="wo-pics" aria-label="Your room's pictures">
      <div className="wo-pics-h">
        <div>
          <b>Your room as real pictures</b>
          <span className="small">Each wall as a photograph in the style of your preview, with every piece in its place. Tap any piece to swap it for one of two alternatives.</span>
        </div>
        {running ? (
          <button type="button" className="link-btn" onClick={stop}>Stop</button>
        ) : again.length > 0 && ready === true ? (
          <button type="button" className="btn auto" onClick={() => start(again)}>{again.length === WALLS.length ? "Make my walls' pictures" : `Make ${again.length === 1 ? `wall ${again[0]}` : `${again.length} walls`} again`}</button>
        ) : ready === true ? (
          // walls made before a new look (shadows, light, finish) keep their old pictures until made again: from the
          // piece library this costs no AI
          <button type="button" className="btn auto" onClick={() => start([...WALLS], "library")}>Remake all walls with the newest look (no AI)</button>
        ) : null}
      </div>
      {ready !== true && <p className="small" role="note">{ready}</p>}
      <LightControl disabled={running} />
      <ul className="wo-pics-l">
        {/* a shop shows the four walls only: the whole-room picture takes 15–25 AI pictures */}
        {all.filter((w) => w !== "room" || !inStore()).map((w) => {
          const st = status(w);
          const p = progress?.wall === w ? progress : null;
          return (
            <li key={w} className={`st-${st}`}>
              <Go to={w === "room" ? "S4-Showroom" : "S5-Wall"} extra={w === "room" ? undefined : `/${w}`}>
                <i>{w === "room" ? "◰" : w}</i>
                <span>
                  <b>{w === "room" ? "Whole room" : `Wall ${w}`} · {STATUS_TEXT[st]}</b>
                  <small>
                    {p ? `${p.step} · ${p.done} of ${p.total}` : st === "failed" ? error(w) : (st === "ready" || st === "incomplete") ? `${scenes[w]?.layers?.length ?? 0} swappable pieces` : ""}
                  </small>
                  {!p && (st === "ready" || st === "incomplete") && scenes[w]?.simple && <small className="wo-pics-simple">Simple layers only, not on black: {scenes[w]!.simple}.</small>}
                {!p && (st === "ready" || st === "incomplete") && scenes[w]?.built && <small>Built up piece by piece (new layers).</small>}
                {!p && (st === "ready" || st === "incomplete") && scenes[w]?.library && <small>Made from the piece library.</small>}
                {!p && (st === "ready" || st === "incomplete") && scenes[w]?.timings && <small>Made in {fmtS(scenes[w]!.timings!.totalS)}: {scenes[w]!.timings!.aiCalls} AI picture{scenes[w]!.timings!.aiCalls === 1 ? "" : "s"} ({fmtS(scenes[w]!.timings!.aiS)}), {scenes[w]!.timings!.files} files saved ({fmtS(scenes[w]!.timings!.uploadS)}).</small>}
                {!p && (st === "ready" || st === "incomplete") && !!scenes[w]?.leftOut?.length && <small>Not in the piece library yet, left out: {scenes[w]!.leftOut!.join(", ")}.</small>}
                {!p && (st === "ready" || st === "incomplete") && scenes[w]?.strays && <small>Check this picture: {scenes[w]!.strays}.</small>}
                {!p && (st === "ready" || st === "incomplete") && !!scenes[w]?.facingWrong?.length && <small>Facing front, its side isn't in the piece library yet: {scenes[w]!.facingWrong!.join(", ")}.</small>}
                {!p && (st === "ready" || st === "incomplete") && !!scenes[w]?.productsMissing?.length && <small>Shown as a similar piece, your pick couldn't be drawn yet: {scenes[w]!.productsMissing!.map((x) => `${x.name} (${x.reason})`).join(", ")}.</small>}
                </span>
              </Go>
              {w === "room" && roomTodo && !running && ready === true && (
                <div className="wo-pics-dl">
                  <button type="button" className="link-btn" onClick={() => start(["room"])}>Make the whole-room picture (uses the image AI: about 15–25 AI pictures)</button>
                </div>
              )}
              {p && <span className="bar" aria-hidden="true"><span style={{ width: `${Math.max(4, (p.done / Math.max(1, p.total)) * 100)}%` }} /></span>}
              {scenes[w] && st !== "making" && (() => {
                const k = packs[w] ?? {};
                return (
                  <div className="wo-pics-dl">
                    <button type="button" className="link-btn" onClick={() => downloadOne(w)} disabled={!!k.busy}>
                      {k.busy ? `Packing layers · ${k.busy.done} of ${k.busy.total || "…"}` : "Download layers"}
                    </button>
                    {k.link && (/^https:/.test(k.link)
                      // a page in a new tab that downloads it: a link straight to the file is blocked inside a frame
                      // (the Lovable preview), a page opened from it is not
                      ? <a href={asset(`save-layers.html?u=${encodeURIComponent(k.link)}`)} target="_blank" rel="noopener">Not downloaded? Save the ZIP ({Math.max(1, Math.round((k.size ?? 0) / 1e6))} MB)</a>
                      : <a href={k.link} download={k.name}>Not downloaded? Save the ZIP ({Math.max(1, Math.round((k.size ?? 0) / 1e6))} MB)</a>)}
                    {k.note && <small role="status">{k.note}</small>}
                    {k.err && <small role="alert">{k.err}</small>}
                    {w !== "room" && !running && !inStore() && (<>
                      {/* walls are made from the piece library by default; the other two ways stay as tests */}
                      <button type="button" className="link-btn" onClick={() => start([w], "library")}>Remake from the piece library</button>
                      <button type="button" className="link-btn" onClick={() => start([w], "built")}>Remake with the new layers (test)</button>
                      <button type="button" className="link-btn" onClick={() => start([w], "taken-apart")}>Make from one AI photo (old way, test)</button>
                    </>)}
                  </div>
                );
              })()}
            </li>
          );
        })}
      </ul>
      {running && <p className="small" role="status">This takes a few minutes per wall. Keep this page open; you can open the walls meanwhile.</p>}
    </section>
  );
}

/** 5 · Your walls — the four walls as outlines, straight after the layout. */
export function YourWalls() {
  const { s, set } = useJourney();
  const go = useGo();
  const { walls } = useWalls();
  const outlines = useOutlines(walls, s);
  const finish = useFinishWalls();
  const lay = s.layouts[s.chosenLayout ?? 0];
  const setUp = WALLS.filter((w) => isSet(walls[w])).length;
  const next = WALLS.find((w) => !isSet(walls[w]));
  useEffect(() => {
    // Keep the composed walls in the journey, and mark this room as designed wall by wall.
    set((x) => ({ wallFlow: true, walls: Object.keys(x.walls).length ? x.walls : walls }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const kept = s.keeping.length ? s.keeping.map((k) => lc(k.name)).join(", ") : s.nothingKept ? "nothing" : "not set";
  const fixedN = s.placements.filter((p) => p.wall).length;
  const shops = s.catalogPhotos.length ? "your shops" : "suggestions";
  const [touring, setTouring] = useState(false);

  return (
    <Screen board="S5-Walls" step={5} right={roomName(curRoom(s))} wrapClass="wrap wide"
      dock={
        <>
          <Back to="S4-Summary" />
          {next ? (
            <button className="btn" type="button" onClick={() => go("S5-Wall", `/${next}`)}>
              {setUp ? `Next: wall ${next}` : `Start with wall ${next}`}
              <I.next />
            </button>
          ) : (
            <Go className="btn" to="S9-BuyList" onClick={finish}>
              Next: make it happen
              <I.next />
            </Go>
          )}
        </>
      }
    >
      <div className="wo-head">
        <div className="left" style={{ flex: "1 1 560px" }}>
          <p className="eyebrow">Step 5 · Your walls</p>
          <h1 className="h1" style={{ fontSize: "clamp(36px,4vw,56px)" }}>Your room, wall by wall</h1>
          <p className="sub" style={{ fontSize: "18px" }}>
            We drew each wall from your layout: the pieces you placed, the doors and windows, and the points you marked as fixed. Open a wall to choose everything on it.
          </p>
        </div>
        <div className="wo-prog">
          <span className="small"><b>{setUp} of 4</b> walls set up</span>
          <div className="bar" role="progressbar" aria-valuenow={setUp} aria-valuemin={0} aria-valuemax={4} aria-label="Walls set up">
            <span style={{ width: `${Math.max(2, (setUp / 4) * 100)}%` }} />
          </div>
        </div>
      </div>
      <div className="wo-tour">
        <div>
          <b>3D walking tour</b>
          <span className="small">Walk through your room in 3D, built from its sizes, your floor plan and layout, with each wall's picture at its stop.</span>
        </div>
        <button type="button" className="btn auto" onClick={() => setTouring(true)}>Start 3D walking tour</button>
      </div>
      {touring && <Suspense fallback={null}><WalkTour onClose={() => setTouring(false)} /></Suspense>}
      {(!inStore() || storeInfo()!.video) && <AiWalk />}
      {inStore() && <LearnAsk />}
      <RoomPictures />
      <div className="wo-before" aria-label="Carried over">
        <span>Carried over:</span>
        <Go to="S4-Layouts">Layout <b>{lay?.name ?? "not chosen"}</b></Go>
        <Go to="S3-Existing">You keep <b>{kept}</b></Go>
        {inStore() ? <span>You shop at <b>{storeInfo()!.name}</b></span> : <Go to="S5-Shops">You shop at <b>{shops}</b></Go>}
        <Go to="S3-Fixed">Fixed <b>{fixedN} on the walls</b></Go>
      </div>
      <div className="wo-grid">
        <aside className="wo-plan">
          {lay && <PlanDrawing layout={lay} s={s} box={{ w: 220, h: 288 }} />}
          <p className="small">
            <b>{metres(wallLength(s, "A"))} × {metres(wallLength(s, "B"))}</b>
            {outlines.A.example ? " · example size" : ""}
            <br />Walls go clockwise: A at the top of the plan.
          </p>
          <ul className="legend" aria-label="How to read the drawings">
            <li><i className="lg-dash" />From your layout</li>
            <li><i className="lg-kept" />Yours, kept</li>
            <li><i className="lg-open" />Door or window</li>
            <li><i className="lg-pt" />Power point</li>
          </ul>
        </aside>
        {WALLS.map((w) => {
          const wp = walls[w];
          const o = outlines[w];
          const done = isSet(wp);
          return (
            <Go key={w} to="S5-Wall" extra={`/${w}`} className={`wo-card${done ? " ok" : ""}`} ariaLabel={`Open wall ${w}, ${wp.role.toLowerCase()} wall`}>
              <span className="h">
                <span className="lt">{done ? "✓" : w}</span>
                <b>{wp.role} wall</b>
                <small>{metres(o.length)}</small>
                <span className={`tag${done ? " ok" : ""}`}>{done ? "Set up" : "To set up"}</span>
              </span>
              {finalOf(s, w)
                ? <img className="wo-final" src={finalOf(s, w)!.url} alt={`Wall ${w} with your confirmed options`} loading="lazy" />
                : <WallElevation o={o} wp={wp} compact labels />}
              <span className="f">
                <span>{wallLine(wp)}</span>
                <span className="go">{done ? "Open again" : "Open"} <I.next /></span>
              </span>
            </Go>
          );
        })}
      </div>
    </Screen>
  );
}

const ACTIONS: Record<string, { v: WallItem["action"]; t: string }[]> = {
  furniture: [{ v: "Buy", t: "Buy new" }, { v: "Keep", t: "Keep" }, { v: "Use mine", t: "Use mine" }, { v: "Custom", t: "Custom made" }],
  finishes: [{ v: "Buy", t: "New finish" }, { v: "Keep", t: "Keep as is" }],
  fitting: [{ v: "Buy", t: "Buy new" }, { v: "Keep", t: "Keep" }, { v: "Use mine", t: "Use mine" }],
  point: [{ v: "Keep", t: "Keep" }, { v: "Buy", t: "New" }, { v: "TBC", t: "To check" }],
  inside: [{ v: "TBC", t: "To check" }, { v: "Keep", t: "Keep" }, { v: "—", t: "None" }],
};
const actionsFor = (i: WallItem) => actionsOf(i).filter((a) => !inStore() || a.v !== "Custom");
const actionsOf = (i: WallItem) => (i.group === "lighting" ? (isPoint(i) ? ACTIONS.point : ACTIONS.fitting) : ACTIONS[i.group]);
const tagFor = (i: WallItem) => (i.choice ? "tag ok" : i.action === "Keep" ? "tag ok" : i.action === "TBC" ? "tag tbc" : i.action === "—" ? "tag line" : "tag");
const actionLabel = (i: WallItem) => (i.choice ? "Chosen" : actionsFor(i).find((a) => a.v === i.action)?.t ?? i.action);
const TYPE: Record<WallItem["group"], string> = { furniture: "Furniture & decor", finishes: "Walls", lighting: "Light & power", inside: "Inside the wall" };

/** What to look for in the catalogue for an item. */
function catalogueKind(name: string) {
  const t = name.toLowerCase();
  const k = ["sofa", "chair", "table", "console", "mirror", "bed", "desk", "bench", "rug", "sconce", "pendant", "lamp", "curtain"].find((x) => t.includes(x));
  if (k) return k;
  if (/shelv/.test(t)) return "shelf";
  if (/light/.test(t)) return "lamp";
  return t.split(" ").slice(-1)[0];
}
const canChoose = (i: WallItem) => !i.choice && !/piano/i.test(i.name) && i.action !== "Keep" && (i.group === "furniture" || (i.group === "lighting" && !isPoint(i)));

function Choices({ item, onPick }: { item: WallItem; onPick: (p: ShopPiece, shown: ShopPiece[]) => void }) {
  const { s } = useJourney();
  const kind = catalogueKind(item.name);
  const words = useMemo(() => [...(s.moodboard?.feels ?? []), ...s.styles.flatMap((st) => st.keywords.filter((k) => k.on).map((k) => k.word))], [s.moodboard, s.styles]);
  const { data = [], isLoading, isError } = useQuery({ queryKey: ["wall-pieces", inStore() ? item.name : kind, words.join(",")], queryFn: () => (inStore() ? findStorePieces(item.name, words) : findShopPieces(kind, words)), staleTime: 300_000 });
  if (isLoading) return <p className="small" role="status">Looking in your shops…</p>;
  if (isError) return <p className="small" role="alert">The shop's products couldn't be loaded. Try again in a moment.</p>;
  if (!data.length && inStore()) return <p className="small">Not sold in this shop. The picture shows a similar piece so you can see the whole room.</p>;
  if (!data.length) return <p className="small">No matching {kind} in your shops yet. Pick "Use mine" or "Custom made", or paste a link below.</p>;
  return (
    <div className="ws-choices" role="list" aria-label={`Choices for ${lc(item.name)}`}>
      {data.slice(0, 5).map((p) => (
        <button key={p.id} type="button" role="listitem" className="ws-c" onClick={() => onPick(p, data.slice(0, 5))}>
          {p.image ? <img src={p.image} alt="" /> : <span className="ph" />}
          <span className="n">{p.name}</span>
          {p.price != null && <span className="m">{p.currency ?? "€"} {p.price}</span>}
          {p.own && <span className="tg">Your shop</span>}
        </button>
      ))}
    </div>
  );
}

function wallFinishes(s: JourneyState) {
  const pal = (s.moodboard?.palette ?? []).filter((p) => /plaster|paint|limewash|wallpaper|greige|panel|tile|green|white|plum|clay/i.test(p.material ?? p.name));
  const names = Array.from(new Set([...pal.map((p) => p.material ?? p.name), "Warm greige", "Limewash white", "Grey plaster"]));
  return names.slice(0, 6).map((n) => ({ name: n, image: pal.find((p) => (p.material ?? p.name) === n)?.image, hex: pal.find((p) => (p.material ?? p.name) === n)?.hex }));
}
function floorFinishes(s: JourneyState) {
  const wood = (s.moodboard?.palette ?? []).find((p) => /walnut|oak|ash|teak|wood/i.test(p.material ?? p.name));
  const own = wood ? `${(wood.material ?? wood.name).split(" ").slice(-1)[0].replace(/^\w/, (c) => c.toUpperCase())} flooring` : undefined;
  return Array.from(new Set([own, "Light oak flooring", "Terrazzo", "Micro-cement", KEEP_FLOOR].filter(Boolean) as string[]));
}

/** 5.1 · One wall as a showroom: everything on it, in order, on one screen. A fresh screen per wall. */
export function WallShowroom({ param }: { param?: string }) {
  return <OneWall key={param ?? "A"} param={param} />;
}

/** The confirmed picture of a wall, while it still belongs to the wall's current picture. */
function finalOf(s: ReturnType<typeof useJourney>["s"], w: Wall) {
  const f = s.showroom?.final?.[w], sc = s.showroom?.scenes?.[w];
  return f?.url && (!f.scene || f.scene === sc?.manifestUrl) ? f : undefined;
}

function OneWall({ param }: { param?: string }) {
  const { s, set } = useJourney();
  const go = useGo();
  const { toast } = useToast();
  const { walls, setWall } = useWalls();
  const finish = useFinishWalls();
  const w = (WALLS.includes(param as Wall) ? param : "A") as Wall;
  const wp = walls[w];
  const outlines = useOutlines(walls, s);
  const o = outlines[w];
  const [sel, setSel] = useState<number | undefined>(undefined);
  const [mode, setMode] = useState<"outline" | "picture">("outline");
  const finalPic = finalOf(s, w);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState(false);
  const [link, setLink] = useState("");
  const [reading, setReading] = useState(false);
  // the walls as they are now (a link takes up to two minutes to read; the person may change things meanwhile)
  const latestWalls = useRef(walls);
  latestWalls.current = walls;
  /** A pasted shop link: read the product on it (photos, real size, kind) so the walls can show it as a layer. */
  async function readLink(n: number, fallbackName: string) {
    const url = link.trim();
    if (!/^https?:\/\/\S+\.\S+/.test(url)) return toast({ title: "Paste a full shop link, starting with https://" });
    // the item it is for, found again after the wait by its layout piece (or its name): numbers can shift meanwhile
    const target = wp.items.find((i) => i.n === n);
    if (!target) return;
    // by its layout piece, or else by its name and place among items of that name (two "Wall art" stay apart)
    const nth = (items: WallItem[], it: WallItem) => items.filter((x) => !x.ref && x.name === it.name).indexOf(it);
    const at = target.ref ? -1 : nth(wp.items, target), picked = JSON.stringify(target.choice ?? null);
    const same = (items: WallItem[]) => (i: WallItem) => (target.ref ? i.ref === target.ref : !i.ref && i.name === target.name && nth(items, i) === at);
    const apply = (patch: Partial<WallItem>) => {
      const items = latestWalls.current[w].items, hit = items.find(same(items));
      // something else was picked for it meanwhile: that choice stands
      if (!hit || JSON.stringify(hit.choice ?? null) !== picked) return;
      setWall(w, { items: items.map((i) => (i === hit ? { ...i, ...patch } : i)) });
    };
    setReading(true);
    const { data, error } = await invokeAi<{ product?: ImportedProduct; error?: string }>("import-product-link", { body: { url }, timeoutMs: 120_000 });
    setReading(false);
    const p = data?.product;
    if (error || !p) {
      // the link is still kept, so it shows on the buying list; the picture can't show it without its photo
      apply({ choice: { name: `${fallbackName} from your link`, url }, action: "Buy" });
      toast({ title: "Link kept, but the product couldn't be read", description: `${error?.message ?? data?.error ?? "No product found."} Your walls will show a similar piece instead.` });
    } else {
      apply({ choice: { name: p.name, image: p.image ?? undefined, url: p.url, productId: p.id, price: p.price ?? undefined, currency: p.currency ?? undefined, ...(p.sizeCm ? { sizeCm: p.sizeCm } : {}), ...(p.kind ? { kind: p.kind } : {}) }, action: "Buy" });
      const size = p.sizeCm ? `${p.sizeCm.w} × ${p.sizeCm.d}${p.sizeCm.h ? ` × ${p.sizeCm.h}` : ""} cm` : "";
      toast({
        title: `Added: ${p.name}`,
        description: !/^https:\/\//.test(p.image ?? "") ? `No photo could be read from that page, so your walls show a similar piece.${size ? ` Size: ${size}.` : ""}` : size ? `${size}, as your walls will show it.` : "No size on its page: your walls use the planned size.",
      });
    }
    setLink((cur) => (cur.trim() === url ? "" : cur));
  }
  useEffect(() => {
    if (!s.wallFlow) set({ wallFlow: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const surfaces = surfacesFor(s);
  const redoFloor = s.houseState === "core-shell" || s.houseState === "redoing";
  const update = (n: number, patch: Partial<WallItem>) => setWall(w, { items: wp.items.map((i) => (i.n === n ? { ...i, ...patch } : i)) });
  const mine = inStore() ? { picked: true } : {};
  /** In a shop: the product they take off the wall (choices.ts; nothing happens unless shop and shopper agreed). */
  const removed = (i: WallItem) => { if (inStore() && i.choice?.productId) recordChoices(s, [{ event: "removed", piece: pieceWord(i.name), product: i.choice.productId }]); };
  const nextN = () => Math.max(0, ...wp.items.map((i) => i.n)) + 1;
  const addPoint = (kind: "Socket" | "Switch" | "Data point" | "Wall light") => {
    const e = wp.items.filter((i) => i.code?.startsWith(`${w}-E`)).length;
    const d = wp.items.filter((i) => i.code?.startsWith(`${w}-D`)).length;
    const item: WallItem = kind === "Data point"
      ? { n: nextN(), group: "inside", name: "Data point", note: "Added by you · position TBC", action: "TBC", code: `${w}-D${d + 1}`, x: 50, y: 80, added: true }
      : { n: nextN(), group: "lighting", name: kind, note: "Added by you · position TBC", action: "Buy", code: `${w}-E${e + 1}`, x: 50, y: 70, added: true };
    setWall(w, { items: [...wp.items, item] });
    setSel(item.n);
  };
  const setFinish = (n: number, name: string) => {
    update(n, { name, action: "Buy" });
    set((x) => ({ surfaces: { walls: { ...surfacesFor(x).walls, [w]: name }, floor: surfacesFor(x).floor } }));
  };

  // A prepared interactive scene of this wall, or an approved picture of it, or the wall's own picture.
  const lay = s.layouts[s.chosenLayout ?? 0];
  const view = `wall_${w.toLowerCase()}`;
  const { data: scene } = useQuery({
    queryKey: ["showroom-scene", s.projectId, s.roomId, lay?.id, view],
    enabled: Boolean(s.projectId && s.roomId && lay?.id),
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.from("showroom_scenes").select("manifest_url,assets_url").eq("project_id", s.projectId).eq("room_id", s.roomId).eq("layout_id", lay!.id).eq("view", view).eq("status", "ready").order("version", { ascending: false }).limit(1).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const picture = wp.image;
  const pics = useRoomPictures();
  const own = pics.scenes[w];
  const ownStatus = pics.status(w);
  // Open on the picture once this wall has its layered photograph.
  const hasOwn = own?.status === "ready";
  useEffect(() => { if (hasOwn) setMode("picture"); }, [hasOwn, w]);

  const ordered = o.order.map((n) => wp.items.find((i) => i.n === n)!).filter(Boolean);
  const hidden = wp.items.filter((i) => i.action === "—");
  const idx = WALLS.indexOf(w);
  const nextWall = WALLS.slice(idx + 1).find((x) => !isSet(walls[x])) ?? WALLS.slice(idx + 1)[0];
  const markThis = () => setWall(w, { status: wp.items.some((i) => i.choice || i.added) || wp.change ? "changed" : "kept" });

  const makePicture = async () => {
    if (!picture) return;
    const chosen = wp.items.filter((i) => i.choice).map((i) => `${lc(i.name)}: ${i.choice!.name}`);
    const request = [chosen.length ? `Use ${chosen.join("; ")}` : "", wp.change ?? ""].filter(Boolean).join(". ");
    if (!request) return toast({ title: "Choose something on this wall first" });
    setBusy(true);
    try {
      const img = await generatePreview(s, { sourceImage: picture, change: `Wall ${w} (${wp.role.toLowerCase()} wall): ${request}. Keep the rest.` });
      if (img) setWall(w, { image: img, status: "changed" });
      setMade(Boolean(img));
      setMode("picture");
    } catch (e) {
      toast({ title: "The picture couldn't be made", description: (e as Error).message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen board="S5-Wall" step={5} right={`Wall ${w} of 4`} wrapClass="wrap wide" wrapStyle={{ paddingTop: "28px" }}
      dock={
        <>
          <Back to="S5-Walls" label="All walls" />
          {idx < 3 ? (
            <button className="btn" type="button" onClick={() => { markThis(); go("S5-Wall", `/${nextWall}`); }}>
              Next: wall {nextWall}
              <I.next />
            </button>
          ) : (
            <Go className="btn" to="S9-BuyList" onClick={() => { markThis(); finish(); }}>
              Save &amp; next: make it happen
              <I.next />
            </Go>
          )}
        </>
      }
    >
      <nav className="ws-tabs" aria-label="Walls">
        <Go to="S5-Walls" className="all">All walls</Go>
        {WALLS.map((x) => (
          <Go key={x} to="S5-Wall" extra={`/${x}`} className={x === w ? "on" : isSet(walls[x]) ? "ok" : ""}>
            <i>{isSet(walls[x]) && x !== w ? "✓" : x}</i>
            {walls[x].role}
          </Go>
        ))}
      </nav>
      <div className="ws-split">
        <section className="ws-stage" aria-label={`Wall ${w}`}>
          <div className="ws-bar">
            <div>
              <h1 className="h3" style={{ margin: 0 }}>{wp.role} wall</h1>
              <span className="small">{metres(o.length)} × {metres(o.height)}{o.example ? " · example size, confirm in step 4" : ""}</span>
            </div>
            <div className="seg-ctl ws-mode" role="group" aria-label="View">
              <a href="#outline" className={mode === "outline" ? "on" : ""} aria-pressed={mode === "outline"} onClick={(e) => (e.preventDefault(), setMode("outline"))}>Outline</a>
              <a href="#picture" className={mode === "picture" ? "on" : ""} aria-pressed={mode === "picture"} onClick={(e) => (e.preventDefault(), setMode("picture"))}>Picture</a>
            </div>
          </div>
          {mode === "outline" ? (
            <div className="ws-draw">
              {/* once the options are confirmed in the showroom, the final picture takes the outline's place */}
              {finalPic ? (
                <figure className="ws-final">
                  <img src={finalPic.url} alt={`Wall ${w} with your confirmed options`} />
                  <figcaption className="small">Your confirmed options · change them in "Picture"</figcaption>
                </figure>
              ) : <WallElevation o={o} wp={wp} selected={sel} onPick={(n) => setSel(n === sel ? undefined : n)} />}
            </div>
          ) : own?.status === "ready" && own.manifestUrl && own.assetsUrl && !made ? (
            // The person's own wall: a photograph in their preview's style, every piece swappable.
            <div className="ws-scene">
              {ownStatus === "outdated" && <p className="ws-sample" role="note">This picture is out of date: your room, its pieces or the way pictures are made changed since. Make it again from "All walls".</p>}
              {ownStatus === "incomplete" && <p className="ws-sample" role="note">A product you picked couldn't be drawn yet, so a similar piece shows. Make it again from "All walls" to try once more.</p>}
              <LayeredWall wall={w} scene={own} />
            </div>
          ) : !own && ownStatus !== "making" && ownStatus !== "waiting" && scene?.manifest_url && scene.assets_url ? (
            // only a wall saved from another device, never an older room in place of this one
            <GeneratorProShowroom scriptUrl={SCRIPT_URL} configUrl={scene.manifest_url} assetsUrl={scene.assets_url} />
          ) : !(made && picture) && (ownStatus === "making" || ownStatus === "waiting") ? (
            <div className="ws-empty" role="status">
              <p className="p">{ownStatus === "making" ? "Making this wall's picture…" : "This wall's picture is next in line…"}</p>
              <p className="small">{pics.progress?.wall === w ? `${pics.progress.step} · ${pics.progress.done} of ${pics.progress.total}` : "Pictures are made one wall at a time."}</p>
            </div>
          ) : picture ? (
            <div className="ws-pic">
              <img src={picture} alt={`Wall ${w}, ${wp.role.toLowerCase()} wall`} />
            </div>
          ) : (
            <div className="ws-empty">
              <p className="p">{ownStatus === "failed" ? "This wall's picture couldn't be made." : "No picture of this wall yet."}</p>
              <p className="small">{ownStatus === "failed" && own?.error ? pics.error(w) : pics.ready === true ? "Sizes always come from the outline. The picture copies your preview's style." : pics.ready}</p>
              {pics.ready === true && !pics.running && <button type="button" className="btn auto" style={{ marginTop: 12 }} onClick={() => pics.start([w])}>Make this wall's picture</button>}
            </div>
          )}
          <div className="ws-foot">
            <span><i className="k-dot" />Tap a number or a piece to choose it</span>
            {picture && !inStore() && (
              <button type="button" className={`btn soft auto${busy ? " dis" : ""}`} onClick={makePicture}>
                {busy ? "Making the picture…" : "Make a picture with my choices"}
              </button>
            )}
          </div>
        </section>

        <aside className="ws-list" aria-label={`Everything on wall ${w}`}>
          <div className="ws-lh">
            <h2 className="h3">On this wall</h2>
            <span className="small">{ordered.length} things, left to right</span>
          </div>
          <ol className="ws-items">
            {ordered.map((it, k) => {
              const open = sel === it.n;
              return (
                <li key={it.n} className={`ws-it${open ? " open" : ""}`}>
                  <button type="button" className="ws-row" aria-expanded={open} onClick={() => setSel(open ? undefined : it.n)}>
                    <span className={`n${it.group === "inside" ? " in" : ""}${it.choice ? " ok" : ""}`}>{k + 1}</span>
                    {it.choice?.image && <img className="th" src={it.choice.image} alt="" />}
                    <span className="t">
                      <b>{it.choice?.name ?? it.name}</b>
                      <small>{TYPE[it.group]} · {it.choice ? lc(it.name) : it.note}{it.code ? ` · ${it.code}` : ""}</small>
                    </span>
                    <span className={tagFor(it)}>{actionLabel(it)}</span>
                  </button>
                  {open && (
                    <div className="ws-detail">
                      <div className="seg-ctl" role="group" aria-label={`What to do with ${lc(it.name)}`}>
                        {actionsFor(it).map((a) => (
                          <a key={a.v} href={`#${a.v}`} className={!it.choice && it.action === a.v ? "on" : ""} aria-pressed={!it.choice && it.action === a.v}
                            onClick={(e) => (e.preventDefault(), removed(it), update(it.n, { action: a.v, choice: undefined, ...mine }))}>{a.t}</a>
                        ))}
                      </div>
                      {it.group === "finishes" && !/curtain|door frame|trim/i.test(it.name) ? (
                        <div className="ws-sw" role="list" aria-label="Wall finish">
                          {wallFinishes(s).map((f) => (
                            <button key={f.name} type="button" role="listitem" className={`ws-s${it.name === f.name ? " sel" : ""}`} aria-pressed={it.name === f.name} onClick={() => setFinish(it.n, f.name)}>
                              <i style={f.image ? { backgroundImage: `url(${f.image})` } : { background: f.hex ?? "#D9CFC3" }} />
                              {f.name}
                            </button>
                          ))}
                        </div>
                      ) : canChoose(it) ? (
                        <Choices item={it} onPick={(p, shown) => { update(it.n, { choice: choiceOf(p), action: "Buy", ...mine }); if (inStore()) recordChoices(s, [{ event: "chosen", piece: pieceWord(it.name), product: p.id, shown: shown.map((x) => x.id) }]); }} />
                      ) : it.choice ? (
                        <p className="small">
                          {it.choice.url ? <a href={it.choice.url} target="_blank" rel="noreferrer">See it in the shop</a> : "Chosen"} ·{" "}
                          <a href="#change" onClick={(e) => (e.preventDefault(), removed(it), update(it.n, { choice: undefined, ...mine }))}>Choose another</a>
                        </p>
                      ) : null}
                      {canChoose(it) && !inStore() && (
                        <div className="ws-link">
                          <label htmlFor={`lk${it.n}`} className="small">Seen one you like? Paste its link</label>
                          <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
                            <input id={`lk${it.n}`} className="input" placeholder="https://" value={link} onChange={(e) => setLink(e.target.value)} />
                            <button type="button" className="btn soft auto" disabled={reading} onClick={() => void readLink(it.n, it.name)}>{reading ? "Reading the page…" : "Use it"}</button>
                          </div>
                        </div>
                      )}
                      {it.added && (
                        <button type="button" className="link-btn" onClick={() => { setWall(w, { items: wp.items.filter((x) => x.n !== it.n) }); setSel(undefined); }}>
                          Remove this point
                        </button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
            {redoFloor && (
              <li className="ws-it">
                <div className="ws-row static">
                  <span className="n fl">F</span>
                  <span className="t"><b>{surfaces.floor}</b><small>Floor · whole room</small></span>
                </div>
                <div className="ws-sw" role="list" aria-label="Floor">
                  {floorFinishes(s).map((f) => (
                    <button key={f} type="button" role="listitem" className={`ws-s txt${surfaces.floor === f ? " sel" : ""}`} aria-pressed={surfaces.floor === f}
                      onClick={() => set((x) => ({ surfaces: { walls: surfacesFor(x).walls, floor: f } }))}>{f}</button>
                  ))}
                </div>
              </li>
            )}
          </ol>
          {hidden.length > 0 && <p className="small" style={{ marginTop: 8 }}>Not on this wall: {hidden.map((i) => lc(i.name)).join(", ")}.</p>}
          <div className="ws-add" role="group" aria-label="Add a point to this wall">
            <span className="small">Add to this wall:</span>
            {(["Socket", "Switch", "Wall light", "Data point"] as const).map((k) => (
              <button key={k} type="button" onClick={() => addPoint(k)}><I.plus />{k}</button>
            ))}
          </div>
          <div className="field" style={{ marginTop: 14 }}>
            <label htmlFor="chg">Anything else for this wall?</label>
            <textarea id="chg" className="textarea" style={{ minHeight: 84 }} placeholder="e.g. a picture ledge above the sofa, a dimmable wall light"
              value={wp.change ?? ""} onChange={(e) => setWall(w, { change: e.target.value || undefined })} />
          </div>
        </aside>
      </div>
    </Screen>
  );
}

/** Seconds as "45 s" or "2 min 5 s". */
function fmtS(n: number) { return n < 60 ? `${n} s` : `${Math.floor(n / 60)} min${n % 60 ? ` ${n % 60} s` : ""}`; }
