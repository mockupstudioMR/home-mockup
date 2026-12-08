/**
 * Which rooms can be designed: a room is active only when at least one of its activities is (a full furniture set,
 * every piece in the piece library, serves it: activitySets.ts). Until the sets, the library and the activities
 * table have loaded every room counts as active, so nothing is greyed out by a slow connection.
 */
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { loadRules } from "./arrangeLayout";
import { loadLibrary } from "../library/loadLibrary";
import { roomIsActive } from "./activitySets";

export function useActiveRooms(): (room: string) => boolean {
  const [check, setCheck] = useState<((room: string) => boolean) | null>(null);
  useEffect(() => {
    let off = false;
    Promise.all([
      loadRules(),
      loadLibrary(),
      supabase.from("room_activities").select("room_type,activity_name").then(({ data }) => data ?? [], () => []),
    ]).then(([rules, lib, rows]) => {
      if (off) return;
      const kinds = new Set([...lib.values()].map((a) => a.key.category));
      const byRoom = new Map<string, string[]>();
      for (const r of rows as { room_type: string; activity_name: string }[]) {
        const k = r.room_type.replace(/_/g, "-");
        byRoom.set(k, [...(byRoom.get(k) ?? []), r.activity_name]);
      }
      const memo = new Map<string, boolean>();
      setCheck(() => (room: string) => {
        if (!memo.has(room)) memo.set(room, roomIsActive(room, byRoom.get(room) ?? [], rules.groupings, rules.specs, kinds));
        return memo.get(room)!;
      });
    }, () => undefined);
    return () => { off = true; };
  }, []);
  return check ?? (() => true);
}
