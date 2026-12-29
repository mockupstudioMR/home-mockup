import { describe, expect, it } from "vitest";
import { fileIdOf, modelGone, omniVideo, pickVideoModels } from "../../supabase/functions/_shared/videoModel";
import { recordingType, walkFileName } from "@/journey/wallScenes/tourVideo";

const veo = (name: string) => ({ name: `models/${name}`, supportedGenerationMethods: ["predictLongRunning"] });

describe("3D walk · which video model", () => {
  it("takes the best Veo 3.1+ first, then Omni Flash, then an older Veo, and never a retired one", () => {
    const listed = [veo("veo-3.0-generate-001"), veo("veo-3.0-fast-generate-001"), veo("veo-3.1-fast-generate-001"), veo("veo-3.1-generate-001"), { name: "models/gemini-omni-1.1-flash", supportedGenerationMethods: ["generateContent"] }, { name: "models/gemini-3.8-flash", supportedGenerationMethods: ["generateContent"] }, { name: "models/veo-2.0-generate-001", supportedGenerationMethods: ["generateContent"] }];
    expect(pickVideoModels(listed).map((m) => `${m.api}:${m.id}`)).toEqual(["veo:veo-3.1-generate-001", "veo:veo-3.1-fast-generate-001", "omni:gemini-omni-1.1-flash", "veo:veo-3.0-generate-001", "veo:veo-3.0-fast-generate-001"]);
  });

  it("after the 22 Oct 2026 shutdown (no Veo 3.1 listed) the walk goes to Omni Flash", () => {
    const listed = [veo("veo-3.0-generate-001"), { name: "models/gemini-omni-1.1-flash" }];
    expect(pickVideoModels(listed)[0]).toEqual({ id: "gemini-omni-1.1-flash", api: "omni" });
  });

  it("puts the secret's model first only when Google lists it", () => {
    const listed = [veo("veo-3.0-generate-001"), { name: "models/gemini-omni-1.1-flash" }];
    expect(pickVideoModels(listed, "veo-3.0-generate-001")[0].id).toBe("veo-3.0-generate-001");
    expect(pickVideoModels(listed, "veo-3.1-generate-preview")[0].id).toBe("gemini-omni-1.1-flash");
  });

  it("reads a retired model's answer as 'try the next one', and finds Omni's video", () => {
    expect(modelGone(404)).toBe(true);
    expect(modelGone(400, "models/veo-3.1-generate-preview is not found for API version v1beta, or is not supported for predictLongRunning.")).toBe(true);
    expect(modelGone(400, "Invalid image")).toBe(false);
    expect(omniVideo({ id: "v1_x", steps: [{ type: "model_output", content: [{ type: "text", text: "ok" }, { type: "video", uri: "https://generativelanguage.googleapis.com/v1beta/files/abc-123", mime_type: "video/mp4" }] }] })).toMatchObject({ uri: expect.stringContaining("abc-123") });
    expect(fileIdOf("https://generativelanguage.googleapis.com/v1beta/files/abc-123")).toBe("abc-123");
    expect(omniVideo({ steps: [] })).toBeNull();
  });
});

describe("3D walk · export", () => {
  it("records MP4 where the browser can, else WebM, and names the file after the room", () => {
    expect(recordingType((t) => t.startsWith("video/mp4"))).toEqual({ mime: "video/mp4;codecs=avc1", ext: "mp4" });
    expect(recordingType((t) => t === "video/webm")).toEqual({ mime: "video/webm", ext: "webm" });
    expect(recordingType(() => false)).toBeNull();
    expect(walkFileName("Living room", "mp4")).toBe("living-room-3d-walk.mp4");
  });
});
