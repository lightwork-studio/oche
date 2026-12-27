import { defineConfig } from "vitest/config";
import { BaseSequencer, type TestSpecification } from "vitest/node";

class LongestFirst extends BaseSequencer {
  /**
   * CI splits the files (`--shard=1/2`). Vitest's own split goes by a hash of the path, which can put most of
   * the slow files together. The simulations take most of the time, so they are dealt out first, one at a time.
   * That goes by name, not by time, so more parts aren't always faster: look at the times when the count changes.
   */
  override async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { shard } = this.ctx.config;
    if (!shard) return files;
    const later = ({ moduleId }: TestSpecification) => Number(!moduleId.includes("/src/sim/"));
    return [...files]
      .sort((a, b) => later(a) - later(b) || (a.moduleId < b.moduleId ? -1 : 1))
      .filter((_, at) => at % shard.count === shard.index - 1);
  }

  /** The longest file of all is a small one, and Vitest starts with the largest where it knows no times. */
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
