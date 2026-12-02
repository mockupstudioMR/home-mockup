import { describe, expect, it } from "vitest";
import { AI_CREDIT_ERROR_MESSAGE, getAiErrorMessage } from "@/lib/aiErrorMessage";

describe("AI error messages keep what the provider said", () => {
  it("a credits message keeps the providers' own answer on its end", () => {
    const m = getAiErrorMessage(new Error("AI credits are exhausted for this workspace. Add credits, then try again. [AI said: openai/gpt-image-2.5-sunburst direct 429: insufficient_quota You exceeded your current quota]"));
    expect(m.startsWith(AI_CREDIT_ERROR_MESSAGE)).toBe(true);
    expect(m).toMatch(/\[AI said: openai\/gpt-image-2\.5-sunburst direct 429: insufficient_quota/);
  });
  it("without it, unchanged", () => {
    expect(getAiErrorMessage(new Error("Edge said 402"))).toBe(AI_CREDIT_ERROR_MESSAGE);
    expect(getAiErrorMessage(new Error("Something odd"))).toBe("Something odd");
  });
});
