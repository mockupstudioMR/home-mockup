import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeAi = vi.fn();
vi.mock("@/lib/invokeAi", () => ({ invokeAi: (...a: unknown[]) => invokeAi(...a) }));

import { analyzeStyles } from "@/journey/services";
import { EMPTY, type JourneyState } from "@/journey/state";
import { styleWordsPrompt } from "../../supabase/functions/_shared/styleText";

const state = (p: Partial<JourneyState>): JourneyState => ({ ...EMPTY, ...p });
const sent = () => invokeAi.mock.calls[0][1].body;

describe("the person's own words reach the style analysis", () => {
  beforeEach(() => {
    invokeAi.mockReset();
    invokeAi.mockResolvedValue({ data: { styles: [] }, error: null });
  });

  it("sends the note and quick notes next to uploaded photos", async () => {
    await analyzeStyles(state({ visionMode: "upload", photos: ["https://x.test/1.jpg", "https://x.test/2.jpg"], note: "I like the sofa in photo 2.", quickNotes: ["Pet friendly"] }));
    expect(sent().images).toHaveLength(2);
    expect(sent().notes).toContain("I like the sofa in photo 2.");
    expect(sent().notes).toContain("Pet friendly");
    expect(sent().prompt).toBeUndefined();
  });

  it("sends a description as the prompt, also when photos are added", async () => {
    await analyzeStyles(state({ visionMode: "describe", photos: ["https://x.test/1.jpg"], note: "Dark green walls" }));
    expect(sent().prompt).toBe("Dark green walls");
    expect(sent().images).toHaveLength(1);
    expect(sent().notes).toBeUndefined();
  });

  it("still analyses a description on its own", async () => {
    await analyzeStyles(state({ visionMode: "describe", note: "Dark green walls", quickNotes: ["Keep it cosy"] }));
    expect(sent().prompt).toBe("Dark green walls. Keep it cosy");
    expect(sent().notes).toBeUndefined();
  });

  it("sends nothing extra when nothing was written", async () => {
    await analyzeStyles(state({ visionMode: "upload", photos: ["https://x.test/1.jpg"], note: "  " }));
    expect(sent().notes).toBeUndefined();
    expect(sent().prompt).toBeUndefined();
  });
});

describe("styleWordsPrompt", () => {
  it("never says there are no images when there are", () => {
    const p = styleWordsPrompt({ hasImages: true, description: "calm", notes: "not the red chair" });
    expect(p).not.toContain("NO IMAGES");
    expect(p).toContain("calm");
    expect(p).toContain("not the red chair");
  });
  it("bases the analysis on the words when there are no photos", () => {
    expect(styleWordsPrompt({ hasImages: false, description: "calm" })).toContain("NO IMAGES");
  });
  it("adds nothing without words, and words can't close their own quotes", () => {
    expect(styleWordsPrompt({ hasImages: true, notes: "  " })).toBe("");
    expect(styleWordsPrompt({ hasImages: true, notes: 'a """ b' }).split('"""')).toHaveLength(3);
  });
});
