import { defineConfig } from "vitest/config";
import { BaseSequencer, type TestSpecification } from "vitest/node";

/** The longest file of all is a small one, and Vitest starts with the largest where it knows no times. */
class LongestFirst extends BaseSequencer {
  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const last = ({ moduleId }: TestSpecification) => !moduleId.endsWith("balance-strong.test.ts");
    return (await super.sort(files)).sort((a, b) => Number(last(a)) - Number(last(b)));
  }
}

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
    sequence: { sequencer: LongestFirst },
  },
});
