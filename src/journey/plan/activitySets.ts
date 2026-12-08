/**
 * Which step 3 activities the layouts can actually serve: an activity is active only when at least one complete
 * furniture set (furniture_groupings) for the room lists it. Complete: its main piece and every piece it can't do
 * without (members not marked optional) are in the size table (furniture_specs), so the layout can place the whole
 * set. An activity with no such set would be picked and then have nothing in the plan for it.
 */
import { findSpec, type Grouping, type Spec } from "../../../supabase/functions/_shared/layoutRules";

/** The set is whole: its main piece and every piece it needs have a size. */
export function isCompleteSet(g: Grouping, specs: Spec[]): boolean {
  if (!findSpec(specs, g.anchor_name, g.anchor_variant)) return false;
  return g.members.every((m) => m.optional || !!findSpec(specs, m.spec_name, m.spec_variant));
}

/** The complete sets for a room that serve an activity (matched by name, any case). */
export function setsForActivity(groupings: Grouping[], specs: Spec[], roomType: string, activity: string): Grouping[] {
  const a = activity.trim().toLowerCase(), room = roomType.replace(/_/g, "-");
  return groupings.filter((g) => (g.room_types.includes(room) || g.room_types.includes(room.replace(/-/g, "_"))) && g.activities.some((x) => x.trim().toLowerCase() === a) && isCompleteSet(g, specs));
}
