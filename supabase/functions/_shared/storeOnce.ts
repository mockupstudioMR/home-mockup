/**
 * What a shopper gets once in a shop: a photoreal picture per wall, and the video walk. The database keeps who had what
 * (store_once), takes the shop's credits when it starts and gives them back when it fails. On MockUp Studio's own site
 * all of this answers "go on" and changes nothing.
 */
import { adminClient, refusal, type AuthedCaller } from "./auth.ts";

type Cors = Record<string, string>;
const missing = (e: { code?: string } | null) => e?.code === "PGRST202" || e?.code === "42883";
const oops = (cors: Cors) => new Response(JSON.stringify({ error: "Could not check this shop's credits. Please try again." }), { status: 503, headers: { ...cors, "Content-Type": "application/json" } });

/** The shopper's side of one thing: `refused` to answer at once, else `end` to say how it went. */
export async function claimOnce(caller: AuthedCaller, what: string, fn: string, cors: Cors): Promise<{ refused: Response | null; inStore: boolean; end: (made: boolean) => Promise<void> }> {
  const free = { refused: null, inStore: false, end: async () => {} };
  if (caller.kind !== "user" || !caller.sessionId) return free;
  const who = { _session: caller.sessionId, _user: caller.userId };
  const { data, error } = await adminClient().rpc("claim_store_once", { ...who, _what: what, _fn: fn });
  if (error) return missing(error) ? free : { ...free, refused: oops(cors) };
  if (data === "none") return free;
  return {
    refused: refusal(data as string, cors), inStore: true,
    end: async (made) => {
      const { error: e } = await adminClient().rpc("end_store_once", { ...who, _what: what, _made: made });
      if (e) console.error("[storeOnce] could not record how it ended", what, made, e.message);
    },
  };
}

export type ClipStart = { go?: boolean; url?: string; operation?: string; busy?: boolean; spent?: boolean };
/** The video's clips, for a shopper (`claimOnce` said inStore). */
export function clipsOf(caller: AuthedCaller) {
  const who = caller.kind === "user" ? { _session: caller.sessionId, _user: caller.userId } : {};
  const set = async (a: { turn?: string; operation?: string; state: string; value?: string }) => {
    const { data, error } = await adminClient().rpc("set_store_clip", { ...who, _turn: a.turn ?? null, _operation: a.operation ?? null, _state: a.state, _value: a.value ?? null });
    if (error) throw new Error("The video's state couldn't be saved. Try again.");
    return data === true;
  };
  return {
    start: async (turn: string): Promise<ClipStart> => {
      const { data, error } = await adminClient().rpc("start_store_clip", { ...who, _turn: turn });
      if (error) throw new Error("The video couldn't be started. Try again.");
      return data as ClipStart;
    },
    set,
  };
}
/** Whether this sign-in belongs to a shop (for a call that charges nothing itself, like asking for a clip). */
export async function isShopper(caller: AuthedCaller): Promise<boolean> {
  if (caller.kind !== "user" || !caller.sessionId) return false;
  const { data, error } = await adminClient().from("store_sessions").select("session_id").eq("session_id", caller.sessionId).maybeSingle();
  if (error && error.code !== "PGRST205" && error.code !== "42P01") throw new Error("Your sign-in couldn't be checked. Try again.");
  return !!data;
}
