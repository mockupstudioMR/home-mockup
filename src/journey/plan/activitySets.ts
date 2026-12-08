/**
 * Which step 3 activities the layouts can actually serve: an activity is active only when at least one full
 * furniture set (furniture_groupings) for the room lists it. Full: every piece of the set, its main piece and every
 * member (optional ones too), exists in the piece library (an approved ready-made piece of its kind), and the pieces it
 * can't do without have a size in the size table (furniture_specs) so the layout can place them. An activity with no
 * such set would be picked and then have pieces in the plan the wall pictures can't show.
 */
import { findSpec, type Grouping, type Spec } from "../../../supabase/functions/_shared/layoutRules";
import { categoryOf, type Category } from "../showroom3d/library";

/** The kind of piece a set's piece is, as the piece library files it (sofa, chair, table, lamp…). */
export const libraryCategoryOf = (specs: Spec[], name: string, variant?: string | null): Category => categoryOf(findSpec(specs, name, variant)?.kind ?? "", name);

/**
 * The set is full: its main piece and every piece it needs have a size, and (when `library` is given: the kinds
 * the piece library has an approved piece of) every one of its pieces, optional ones too, is in the library.
 */
export function isCompleteSet(g: Grouping, specs: Spec[], library?: Set<Category>): boolean {
  if (!findSpec(specs, g.anchor_name, g.anchor_variant)) return false;
  if (!g.members.every((m) => m.optional || !!findSpec(specs, m.spec_name, m.spec_variant))) return false;
  if (!library) return true;
  return [{ n: g.anchor_name, v: g.anchor_variant }, ...g.members.map((m) => ({ n: m.spec_name, v: m.spec_variant }))].every((x) => library.has(libraryCategoryOf(specs, x.n, x.v)));
}

/** The full sets for a room that serve an activity (matched by name, any case). */
export function setsForActivity(groupings: Grouping[], specs: Spec[], roomType: string, activity: string, library?: Set<Category>): Grouping[] {
  const a = activity.trim().toLowerCase(), room = roomType.replace(/_/g, "-");
  return groupings.filter((g) => (g.room_types.includes(room) || g.room_types.includes(room.replace(/-/g, "_"))) && g.activities.some((x) => x.trim().toLowerCase() === a) && isCompleteSet(g, specs, library));
}

/** Which pieces of a set the piece library doesn't have yet (by name), for the admin. */
export function missingFromLibrary(g: Grouping, specs: Spec[], library: Set<Category>): string[] {
  return [g.anchor_name, ...g.members.map((m) => m.spec_name)].filter((n, i, all) => all.indexOf(n) === i && !library.has(libraryCategoryOf(specs, n)));
}
