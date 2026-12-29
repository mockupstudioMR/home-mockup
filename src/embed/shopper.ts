/**
 * Who the shopper is, in store mode. Guests browse and plan freely; the moment something uses AI (paid with the shop's
 * credits) or is kept online, `ensureShopper` asks for their email and a code sent to it (EmailGate). That sign-in is
 * tied to the shop on the server (join_store), which is what makes the shop's credits pay for it.
 */
import { useEffect, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/lib/looseDb";
import { inStore, storeInfo, storeSuffix } from "./store";

const JOINED = "hm_store_session";
let ask: ((why: string) => Promise<boolean>) | null = null;
/** EmailGate registers itself here. */
export const onAsk = (f: typeof ask) => { ask = f; };

const sessionIdOf = (token: string): string | null => {
  try {
    return (JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))) as { session_id?: string }).session_id ?? null;
  } catch {
    return null;
  }
};

/** Whether this browser's sign-in was made in this shop. A main-site sign-in the browser shares never counts. */
export async function isShopper(): Promise<boolean> {
  const { data } = await supabase.auth.getSession();
  const id = data.session ? sessionIdOf(data.session.access_token) : null;
  try {
    return !!id && localStorage.getItem(JOINED + storeSuffix()) === id;
  } catch {
    return false;
  }
}

/** Whether the shopper has signed in to this shop: null while that isn't known yet. */
export function useShopper(): boolean | null {
  const { user, loading } = useAuth();
  const [is, setIs] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    const look = () => void isShopper().then((v) => live && setIs(v));
    if (!loading) look();
    window.addEventListener(JOINED, look);
    return () => { live = false; window.removeEventListener(JOINED, look); };
  }, [user, loading]);
  return is;
}

let asking: Promise<boolean> | null = null;
/** True when the call may go on: always on the main site; in a shop once the shopper has signed in with their email. */
export async function ensureShopper(why = "To continue, tell us where to save your room."): Promise<boolean> {
  if (!inStore() || (await isShopper())) return true;
  // several calls at once (a moodboard's pictures) share one question
  asking ??= (ask ? ask(why) : Promise.resolve(false)).finally(() => { asking = null; });
  return asking;
}
export const NEEDS_EMAIL = "Add your email to use this.";

export async function sendCode(email: string) {
  const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
  if (error) throw new Error(/rate|seconds/i.test(error.message) ? "Please wait a minute before asking for another code." : "The code couldn't be sent. Check the address and try again.");
}
export async function confirmCode(email: string, token: string) {
  const { data, error } = await supabase.auth.verifyOtp({ email, token, type: "email" });
  if (error || !data.session) throw new Error("That code isn't right, or it has expired.");
  const { error: joinError } = await supabase.rpc("join_store", { _key: storeInfo()!.key });
  if (joinError) {
    await supabase.auth.signOut();
    throw new Error("This shop can't save rooms right now. Try again later.");
  }
  const id = sessionIdOf(data.session.access_token);
  if (id) localStorage.setItem(JOINED + storeSuffix(), id);
  // the room made as a guest is kept at once; a shopper who starts empty gets their saved room back
  const [{ isBlank, newerFromAccount, saveToAccount }, { EMPTY, STORAGE_KEY }] = await Promise.all([import("@/journey/accountState"), import("@/journey/state")]);
  const here = { ...EMPTY, ...JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") };
  if (!isBlank(here)) await saveToAccount(here).catch(() => undefined);
  const saved = await newerFromAccount(here).catch(() => null);
  if (saved) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    window.location.reload();
    return;
  }
  window.dispatchEvent(new Event(JOINED));
}
