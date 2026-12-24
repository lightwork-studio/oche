import { describe, expect, it } from "vitest";
import { PLACEHOLDER_LADDER } from "../core/content/ladder";
import { decodeRunSave, encodeRunSave } from "../core/run/save";
import { spareSession } from "./nights";

describe("the run-spare-leg scenario", () => {
  it("loses its leg in the rival's next visit, with a spare for it", () => {
    const session = spareSession();
    expect(() => decodeRunSave(encodeRunSave(session.save()), PLACEHOLDER_LADDER)).not.toThrow();
    for (let i = 0; i < 60 * 4 && session.state.phase !== "leg-over"; i++) {
      session.step({ aim: null, breathe: false, throw: false }, 1000 / 60);
    }
    expect(session.state.phase).toBe("leg-over");
    expect(session.run).toMatchObject({ status: "playing", leg: 0, results: [{ won: false }] });
  });
});
