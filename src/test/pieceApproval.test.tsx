import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

// one saved, unapproved sofa in the library; what its checks say is set per test
const row = { id: "1", category: "furniture", room_type: "any", camera_key: "ortho-p20", asset_key: "sofa:straight:0", width: 1024, height: 1024, image_paths: ["p.png", "s.png"], shadow_path: null, style_tags: [], license_scope: "commercial", approved: false };
vi.mock("@/lib/looseDb", () => {
  const q = (rows: unknown[]): unknown => { const o: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(ok) }; for (const f of ["select", "eq", "not", "like", "or", "order", "limit", "in"]) o[f] = (c: unknown) => (f === "like" && c === "asset_key" ? q([]) : o); return o; };
  return { supabase: { from: () => q([row]), storage: { from: () => ({ createSignedUrls: async (p: string[]) => ({ data: p.map((x) => ({ path: x, signedUrl: x })) }) }) }, auth: {} } };
});
vi.mock("@/journey/library/surfaceLibrary", async (o) => ({ ...(await o<object>()), loadSurfaces: async () => [] }));
vi.mock("@/journey/library/reference", () => ({ referenceSilhouette: async () => ({ mask: [1], width: 1, height: 1 }), renderReference: vi.fn(), renderOpeningReference: vi.fn() }));
const checkPiece = vi.fn();
vi.mock("@/journey/library/pieceCheck", () => ({ checkPiece: () => checkPiece() }));
const { default: PieceLibraryManager } = await import("@/components/admin/PieceLibraryManager");

class Img { onload?: () => void; crossOrigin = ""; naturalWidth = 8; naturalHeight = 8; set src(_: string) { setTimeout(() => this.onload?.(), 0); } }
vi.stubGlobal("Image", Img);
HTMLCanvasElement.prototype.getContext = (() => ({ drawImage() {}, putImageData() {}, getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) })) as never;
const show = () => render(<QueryClientProvider client={new QueryClient()}><PieceLibraryManager /></QueryClientProvider>);

describe("approving a library piece", () => {
  it("is blocked, with the reason, while a check fails", async () => {
    checkPiece.mockReturnValue({ ok: false, faults: [{ check: "legs", reason: "A leg or foot is cut off." }], notChecked: [], measured: {} });
    const { unmount } = show();
    await waitFor(() => expect(screen.getByText("A leg or foot is cut off.")).toBeTruthy());
    expect((screen.getByRole("button", { name: "Approve" }) as HTMLButtonElement).disabled).toBe(true);
    unmount();
  });
  it("is open once the checks pass, and making the library never offers to approve in one go", async () => {
    checkPiece.mockReturnValue({ ok: true, faults: [], notChecked: [], measured: {} });
    show();
    await waitFor(() => expect((screen.getByRole("button", { name: "Approve" }) as HTMLButtonElement).disabled).toBe(false));
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});
