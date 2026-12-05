import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ getSession: vi.fn(), refreshSession: vi.fn(), getUser: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth } }));
import { currentSessionUserId } from "@/lib/currentSession";

describe("wall-picture session identity", () => {
  beforeEach(() => vi.resetAllMocks());

  it("accepts a signed-in session without the incompatible user lookup", async () => {
    auth.getSession.mockResolvedValue({ data: { session: { user: { id: "room-owner" }, access_token: "test-token", expires_at: Date.now() / 1000 + 3600 } } });
    auth.getUser.mockResolvedValue({ data: { user: null }, error: { message: "Auth session missing" } });
    expect(await currentSessionUserId()).toBe("room-owner");
    expect(auth.getUser).not.toHaveBeenCalled();
    expect(auth.refreshSession).not.toHaveBeenCalled();
  });

  it("does not give signed-out visitors an upload identity", async () => {
    auth.getSession.mockResolvedValue({ data: { session: null } });
    expect(await currentSessionUserId()).toBeUndefined();
    expect(auth.refreshSession).not.toHaveBeenCalled();
  });

  it("renews an expiring session once before saving pictures", async () => {
    auth.getSession.mockResolvedValue({ data: { session: { user: { id: "room-owner" }, access_token: "test-token", expires_at: Date.now() / 1000 + 30 } } });
    auth.refreshSession.mockResolvedValue({ data: { session: { user: { id: "room-owner" } } }, error: null });
    expect(await currentSessionUserId()).toBe("room-owner");
    expect(auth.refreshSession).toHaveBeenCalledTimes(1);
  });

  it("does not use an expired identity when renewal fails", async () => {
    auth.getSession.mockResolvedValue({ data: { session: { user: { id: "room-owner" }, access_token: "test-token", expires_at: Date.now() / 1000 - 1 } } });
    auth.refreshSession.mockResolvedValue({ data: { session: null }, error: new Error("Session renewal unavailable") });
    await expect(currentSessionUserId()).rejects.toThrow("Session renewal unavailable");
  });
});