import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

/**
 * Every backend function call in the app goes through supabase.functions.invoke.
 * When the sign-in token went stale (sleeping tab, long idle), the function rejects
 * it with 401 before doing any work, so refreshing the session and calling once
 * more is safe and never repeats billed work.
 */
let installed = false;
export function installSessionRetry() {
  if (installed) return;
  installed = true;
  const fns = supabase.functions;
  const original = fns.invoke.bind(fns);
  fns.invoke = (async (name: string, options?: Parameters<typeof original>[1]) => {
    const first = await original(name, options);
    const status = first.error instanceof FunctionsHttpError
      ? (first.error.context as Response | undefined)?.status
      : undefined;
    if (status !== 401) return first;
    const { data } = await supabase.auth.refreshSession();
    if (!data?.session) return first;
    return original(name, options);
  }) as typeof fns.invoke;
}
