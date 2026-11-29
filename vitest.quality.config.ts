// The layer quality benchmark (quality/): slow, so not part of `npm test`. Run with `npm run quality`.
import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["quality/**/*.test.ts"],
    testTimeout: 900_000,
  },
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
});
