import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const setup = vi.hoisted(() => ({ signedIn: false, make: vi.fn(), set: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: setup.signedIn ? { id: "room-owner" } : null }) }));
vi.mock("@/journey/state", () => ({ useJourney: () => ({
  s: { layouts: [{ id: "layout-1" }], preview: { current: 0, versions: [{ image: "https://example.test/preview.jpg" }] },
    showroom: { edits: {}, scenes: Object.fromEntries(["A", "B", "C", "D", "room"].map((wall) => [wall, { status: "failed", key: "saved-key", error: "Sign in to make your room's pictures." }])) } },
  set: setup.set,
}) }));
vi.mock("@/journey/showroom3d/model", () => ({ buildModel: () => ({}) }));
vi.mock("@/journey/showroom3d/record", () => ({ buildRecord: () => ({}), sameRecord: () => true }));
vi.mock("@/journey/sync", () => ({ saveStyleRecord: vi.fn() }));
vi.mock("@/journey/wallScenes/runner", () => ({
  currentProgress: () => null, isRunning: () => false, makeRoomPictures: setup.make,
  onProgress: () => () => {}, stopMaking: vi.fn(), wallKey: () => "saved-key",
  PICTURES: ["A", "B", "C", "D", "room"], wallsToMake: () => ["A", "B", "C", "D", "room"],
}));
import { useRoomPictures } from "@/journey/wallScenes/useRoomPictures";

describe("signing in after a wall-picture failure", () => {
  beforeEach(() => { vi.clearAllMocks(); setup.signedIn = false; });

  it("does not replay paid picture requests or rewrite saved failures when sign-in changes", () => {
    const { result, rerender, unmount } = renderHook(() => useRoomPictures(true));
    expect(result.current.status("A")).toBe("failed");
    setup.signedIn = true;
    rerender();
    expect(setup.make).not.toHaveBeenCalled();
    expect(setup.set).not.toHaveBeenCalled();
    result.current.start(["A"]);
    expect(setup.make).toHaveBeenCalledTimes(1);
    expect(setup.make.mock.calls[0][2]).toEqual(["A"]);
    unmount();
  });
});