import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const { scripts } = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
const ci = read(".github/workflows/ci.yml");

/** CI runs the parts of `pnpm check` as jobs of their own, so a new part would be missing there unnoticed. */
describe("what CI runs", () => {
  it("is all of `pnpm check`: put a new step into `check:code`, or give it a job in ci.yml and add it here", () => {
    expect(scripts.check).toBe("pnpm check:static && pnpm sim:smoke && pnpm e2e");
    expect(scripts["check:static"]).toBe("pnpm check:code && pnpm test");
  });

  it.each(["check:code", "test", "sim:smoke", "e2e"])(
    "has a step that runs `pnpm %s`",
    (script) => {
      const runs = [...ci.matchAll(/^ +run: pnpm (\S+)/gm)].map((match) => match[1]);
      expect(runs).toContain(script);
    },
  );
});
