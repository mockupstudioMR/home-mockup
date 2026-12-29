import { createClient } from "npm:@supabase/supabase-js@2";

/**
 * Caller verification for edge functions.
 *
 * Functions run with the service-role key, so they bypass row-level security.
 * The platform's default JWT check also accepts the public (anon/publishable)
 * key, which means "verify_jwt" alone does NOT prove a user is signed in.
 * Every function that spends AI credits or touches user data must call
 * `requireUser` (or `requireAdmin`) before doing any work.
 */

export type AuthedCaller =
  | { kind: "user"; userId: string; email: string | null; /** The sign-in itself: a shop's shopper is known by it (storeOnce.ts). */ sessionId?: string }
  | { kind: "service" };

const json = (body: unknown, status: number, headers: Record<string, string>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, "Content-Type": "application/json" },
  });

const bearer = (req: Request) => {
  const header = req.headers.get("Authorization") ?? req.headers.get("authorization") ?? "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : "";
};

export const adminClient = () =>
  createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

/**
 * Returns the signed-in caller, or a 401 Response to return immediately.
 * Server-to-server calls that present the service-role key are allowed.
 */
export async function requireUser(
  req: Request,
  corsHeaders: Record<string, string>,
  /** charge "self": the function takes a shop's credits itself (storeOnce.ts); it must do so before any AI. */
  opts: { charge?: "self" } = {},
): Promise<AuthedCaller | Response> {
  const token = bearer(req);
  if (!token) return json({ error: "Please sign in to continue." }, 401, corsHeaders);

  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (serviceKey && token === serviceKey) return { kind: "service" };

  // Signed out: the browser sends the publishable key (not a user token).
  const publishable = [Deno.env.get("SUPABASE_ANON_KEY"), Deno.env.get("SUPABASE_PUBLISHABLE_KEY")];
  if (publishable.includes(token) || token.split(".").length !== 3) {
    return json({ error: "Please sign in to continue." }, 401, corsHeaders);
  }

  try {
    // Verify the signed token itself (signing keys); getUser also demands a live
    // server session and rejects valid tokens with "Auth session missing".
    const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "";
    const client = createClient(Deno.env.get("SUPABASE_URL")!, anon, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await client.auth.getClaims(token);
    const claims = data?.claims as { sub?: string; email?: string; role?: string; session_id?: string } | undefined;
    if (error || !claims?.sub || claims.role !== "authenticated") {
      console.error("[auth] token rejected", error?.message, claims?.role);
      return json({ error: "Your session has expired. Please sign in again." }, 401, corsHeaders);
    }
    const refused = opts.charge === "self" ? null : await chargeStore(req, claims.sub, claims.session_id, corsHeaders);
    if (refused) return refused;
    return { kind: "user", userId: claims.sub, email: claims.email ?? null, sessionId: claims.session_id };
  } catch (e) {
    console.error("[auth] user verification failed", e);
    return json({ error: "Could not verify your session. Please try again." }, 401, corsHeaders);
  }
}

/**
 * A sign-in made inside a shop's plugin (store_sessions) pays with that shop's credits: taken here, before any work,
 * so no function can forget it. MockUp Studio's own sign-ins are not charged. Returns the refusal, or null to go on.
 */
export async function chargeStore(req: Request, userId: string, sessionId: string | undefined, corsHeaders: Record<string, string>): Promise<Response | null> {
  if (!sessionId) return null;
  const fn = new URL(req.url).pathname.split("/").filter(Boolean).pop() ?? "";
  const { data, error } = await adminClient().rpc("spend_store_credits", { _session: sessionId, _user: userId, _fn: fn });
  if (error) {
    // the store tables aren't in this database yet: no sign-in can belong to a store
    if (error.code === "PGRST202" || error.code === "42883") return null;
    console.error("[auth] store credits could not be checked", error.message);
    return json({ error: "Could not check this shop's credits. Please try again." }, 503, corsHeaders);
  }
  return refusal(data as string, corsHeaders);
}

/** What a shop's credits answered, as the refusal the shopper reads; null = go on. */
export function refusal(data: string, corsHeaders: Record<string, string>): Response | null {
  if (data === "none" || data === "ok") return null;
  if (data === "used") return json({ error: "You've already made this one in this shop.", used: true }, 409, corsHeaders);
  if (data === "busy") return json({ error: "This is being made already. Look again in a few minutes.", busy: true }, 409, corsHeaders);
  if (data === "limit") return json({ error: "You've reached today's limit for design pictures in this shop. You can go on tomorrow.", limit: true }, 429, corsHeaders);
  if (data === "blocked") return json({ error: "This isn't available in this shop." }, 403, corsHeaders);
  return json({ error: "This shop has no design credits left right now. Please tell the shop, or try again later." }, 402, corsHeaders);
}

/** True when the caller is the service role or has the admin role. */
export async function isAdmin(caller: AuthedCaller): Promise<boolean> {
  if (caller.kind === "service") return true;
  const args = { _user_id: caller.userId, _role: "admin" };
  const { data, error } = await adminClient().rpc("has_role", args);
  if (!error) return data === true;
  console.error("[auth] has_role via service key failed", error.message);
  return false;
}

/** Like requireUser, but only admins (or the service role) get through. */
export async function requireAdmin(
  req: Request,
  corsHeaders: Record<string, string>,
): Promise<AuthedCaller | Response> {
  const caller = await requireUser(req, corsHeaders);
  if (caller instanceof Response) return caller;
  if (!(await isAdmin(caller))) return json({ error: "Admins only." }, 403, corsHeaders);
  return caller;
}

/**
 * Returns a 403/404 Response unless the caller owns the design (admins and the
 * service role may act on any design). Returns null when access is allowed.
 * Needed because these functions write with the service-role key.
 */
export async function forbidUnlessDesignOwner(
  caller: AuthedCaller,
  designId: string | undefined | null,
  corsHeaders: Record<string, string>,
): Promise<Response | null> {
  if (!designId || caller.kind === "service") return null;
  const { data, error } = await adminClient()
    .from("generated_designs")
    .select("user_id")
    .eq("id", designId)
    .maybeSingle();
  if (error) {
    console.error("[auth] design ownership lookup failed", error);
    return json({ error: "Could not check access to this design." }, 500, corsHeaders);
  }
  if (!data) return json({ error: "Design not found." }, 404, corsHeaders);
  if (data.user_id === caller.userId) return null;
  if (await isAdmin(caller)) return null;
  return json({ error: "You can only change your own designs." }, 403, corsHeaders);
}
