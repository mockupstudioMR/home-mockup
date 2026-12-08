import { describe, expect, it } from "vitest";
import { isCompleteSet, setsForActivity } from "@/journey/plan/activitySets";
import { DEFAULT_GROUPINGS, DEFAULT_SPECS, type Grouping } from "../../supabase/functions/_shared/layoutRules";

describe("activities only where a complete furniture set serves them", () => {
  it("the built-in living room sets are complete and serve Relax and Watch films", () => {
    expect(setsForActivity(DEFAULT_GROUPINGS, DEFAULT_SPECS, "living-room", "Relax").length).toBeGreaterThan(0);
    expect(setsForActivity(DEFAULT_GROUPINGS, DEFAULT_SPECS, "living_room", "watch films").length).toBeGreaterThan(0);
  });
  it("no set for an activity, or only an incomplete one: inactive", () => {
    expect(setsForActivity(DEFAULT_GROUPINGS, DEFAULT_SPECS, "living-room", "Juggle")).toEqual([]);
    const broken: Grouping = { key: "x", name: "Yoga", room_types: ["living-room"], activities: ["Yoga"], anchor_name: "yoga mat", anchor_place: "floating", priority: 1, zone: "YOGA", members: [] };
    expect(isCompleteSet(broken, DEFAULT_SPECS)).toBe(false);
    expect(setsForActivity([broken], DEFAULT_SPECS, "living-room", "Yoga")).toEqual([]);
  });
  it("a missing optional piece doesn't make a set incomplete, a missing needed one does", () => {
    const g = DEFAULT_GROUPINGS.find((x) => x.members.some((m) => m.optional))!;
    expect(isCompleteSet({ ...g, members: [...g.members, { spec_name: "unknown thing", dx_cm: 0, dy_cm: 0, faces: "none", optional: true }] }, DEFAULT_SPECS)).toBe(isCompleteSet(g, DEFAULT_SPECS));
    expect(isCompleteSet({ ...g, members: [...g.members, { spec_name: "unknown thing", dx_cm: 0, dy_cm: 0, faces: "none" }] }, DEFAULT_SPECS)).toBe(false);
  });
});

describe("full set: every one of its pieces is in the piece library", () => {
  it("a set with a piece the library doesn't have (optional ones too) leaves its activity inactive", async () => {
    const { missingFromLibrary } = await import("@/journey/plan/activitySets");
    const tv = DEFAULT_GROUPINGS.find((g) => g.key === "tv-lounge")!;
    const all = new Set(["sofa", "table", "rug", "media", "side", "lamp", "chair", "bench", "shelf", "console", "plant", "dining", "dchair", "desk", "bed", "wardrobe"] as const);
    expect(isCompleteSet(tv, DEFAULT_SPECS, all as never)).toBe(true);
    const noLamp = new Set([...all].filter((c) => c !== "lamp"));
    expect(isCompleteSet(tv, DEFAULT_SPECS, noLamp as never)).toBe(false);
    expect(missingFromLibrary(tv, DEFAULT_SPECS, noLamp as never)).toEqual(["floor lamp"]);
    // the piano set: a piano is never in the piece library
    expect(setsForActivity(DEFAULT_GROUPINGS, DEFAULT_SPECS, "living-room", "Play piano", all as never)).toEqual([]);
  });
});

describe("a room is active only when one of its activities is", () => {
  it("a room whose every activity lacks a full set is inactive; one served activity is enough", async () => {
    const { roomIsActive, activitiesOf } = await import("@/journey/plan/activitySets");
    const lib = new Set(["sofa", "table", "rug", "media", "side", "lamp", "chair", "bench", "shelf", "console", "plant", "dining", "dchair", "desk", "bed", "wardrobe"]) as never;
    expect(roomIsActive("living-room", [], DEFAULT_GROUPINGS, DEFAULT_SPECS, lib)).toBe(true);
    expect(roomIsActive("bathroom", [], DEFAULT_GROUPINGS, DEFAULT_SPECS, lib)).toBe(false);
    expect(roomIsActive("living-room", [], DEFAULT_GROUPINGS, DEFAULT_SPECS, new Set() as never)).toBe(false); // an empty library
    expect(activitiesOf("living-room", ["Dance", "relax"])).toContain("Dance");
    expect(activitiesOf("living-room", ["Dance", "relax"]).filter((a) => a.toLowerCase() === "relax")).toHaveLength(1);
  });
});
