/** The approved library pieces, by key (see pieceLibrary.ts). Read once per page. */
import { supabase } from "@/lib/looseDb";
import { LIB_CAMERA, fromRow, keyOf, type LibAsset } from "./pieceLibrary";

let cache: Promise<Map<string, LibAsset>> | null = null;
export function loadLibrary(fresh = false): Promise<Map<string, LibAsset>> {
  if (!cache || fresh) {
    cache = (async () => {
      const { data, error } = await supabase.from("showroom_asset_library").select("*").eq("camera_key", LIB_CAMERA.key).eq("approved", true);
      if (error) throw new Error(`The piece library could not be read: ${error.message}`);
      const out = new Map<string, LibAsset>();
      for (const r of (data ?? []) as never[]) { const a = fromRow(r); if (a) out.set(keyOf(a.key), a); }
      return out;
    })();
    cache.catch(() => { cache = null; });
  }
  return cache;
}
