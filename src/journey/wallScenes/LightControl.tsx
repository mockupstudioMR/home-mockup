/**
 * Step 1 of the layer algorithm, for the person: how the room's light falls (roomLight.ts). Every wall picture
 * follows it (the room's light and sun patch, each piece's shadow, each piece relit, the AI finish's words). A change
 * marks the walls made with another light as "Room changed": made again from the piece library, with no AI.
 */
import { useJourney } from "../state";
import { LIGHT_PRESETS, type LightPreset, type RoomLightChoice } from "../showroom3d/roomLight";

const SIDE = ["wall A", "wall B", "wall C", "wall D"];
/** The side the light comes from, in words: the nearest wall's side. */
export const sideName = (deg: number) => SIDE[Math.round((((deg % 360) + 360) % 360) / 90) % 4];

export function LightControl({ disabled }: { disabled?: boolean }) {
  const { s, set } = useJourney();
  const cur: RoomLightChoice = s.roomLight ?? { preset: "window" };
  const put = (next: RoomLightChoice) => set({ roomLight: next.preset === "window" ? undefined : next });
  const pick = (preset: LightPreset) => put(preset === "custom" ? { preset, fromDeg: cur.fromDeg ?? 0, heightDeg: cur.heightDeg ?? 30, strength: cur.strength ?? 1 } : { preset });
  return (
    <fieldset className="wo-light" disabled={disabled}>
      <legend><b>Light</b> <span className="small">How the daylight falls on every wall. Changing it remakes the walls from the piece library, with no AI.</span></legend>
      <div className="wo-light-chips" role="radiogroup" aria-label="Light">
        {LIGHT_PRESETS.map((o) => (
          <button key={o.preset} type="button" role="radio" aria-checked={cur.preset === o.preset} className={cur.preset === o.preset ? "on" : ""} onClick={() => pick(o.preset)}>{o.label}</button>
        ))}
      </div>
      {cur.preset === "custom" && (
        <div className="wo-light-own">
          <label>
            <span>{`Comes from the side of ${sideName(cur.fromDeg ?? 0)}`}</span>
            <input type="range" min={0} max={359} step={5} value={cur.fromDeg ?? 0} onChange={(e) => put({ ...cur, fromDeg: +e.target.value })} />
          </label>
          <label>
            <span>Sun height: {cur.heightDeg ?? 30}°</span>
            <input type="range" min={3} max={80} step={1} value={cur.heightDeg ?? 30} onChange={(e) => put({ ...cur, heightDeg: +e.target.value })} />
          </label>
          <label>
            <span>Strength: {Math.round((cur.strength ?? 1) * 100)}%</span>
            <input type="range" min={40} max={180} step={5} value={Math.round((cur.strength ?? 1) * 100)} onChange={(e) => put({ ...cur, strength: +e.target.value / 100 })} />
          </label>
        </div>
      )}
    </fieldset>
  );
}
