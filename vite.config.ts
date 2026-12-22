import { defineConfig } from "vitest/config";

export default defineConfig({
  build: {
    target: "es2022",
    sourcemap: true,
    // Three.js alone is about 500 kB. A desktop game loads it once from disk.
    chunkSizeWarningLimit: 1500,
  },
  test: {
    include: ["src/**/*.test.ts", "electron/**/*.test.ts"],
    environment: "node",
  },
});
