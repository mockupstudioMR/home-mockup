// The layer algorithm's step-by-step pictures (quality/algorithm/steps.demo.ts): not a test, run by hand.
import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: { environment: "jsdom", globals: true, setupFiles: ["./src/test/setup.ts"], include: ["quality/algorithm/*.demo.ts"], testTimeout: 900_000 },
  resolve: { alias: { "@": path.resolve(__dirname, "../../src") } },
});
