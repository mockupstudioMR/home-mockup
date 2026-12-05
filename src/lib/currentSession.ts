import { supabase } from "@/integrations/supabase/client";

/** Read the same session as the UI; storage and database policies verify it on every request. */
export async function currentSessionUser() {
  const { data, error } = await supabase.auth.getSession();
  const session = data.session;
  if (error || !session?.user?.id || !session.access_token) return { data: { user: null }, error };
  if (session.expires_at && session.expires_at * 1000 <= Date.now() + 60_000) {
    const { data: fresh, error } = await supabase.auth.refreshSession();
    return { data: { user: error ? null : fresh.session?.user ?? null }, error };
  }
  return { data: { user: session.user }, error: null };
}

export async function currentSessionUserId(): Promise<string | undefined> {
  const { data, error } = await currentSessionUser();
  if (error) throw error;
  return data.user?.id;
}