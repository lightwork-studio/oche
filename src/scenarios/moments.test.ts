import { describe, expect, it } from "vitest";
import { summarizePlay } from "../core/play/play";
import { PLAYER } from "../core/run/run";
import { decodeRunSave, encodeRunSave } from "../core/run/save";
import { resumeRunSession } from "../core/run/session";
import { FINAL, onLastForty } from "./moments";

describe("the scene of a won run", () => {
  it("starts from a save the game loads, with the player on 40 in the last leg", () => {
    const save = decodeRunSave(encodeRunSave(onLastForty()), FINAL);
    const { run, state, config, between } = resumeRunSession(save, { ladder: FINAL });
    expect(run).toMatchObject({ status: "playing", leg: FINAL.legs.length - 1 });
    expect(between).toBe(false);
    expect(state.turn).toBe(PLAYER);
    expect(summarizePlay(state, config).scores[PLAYER]).toBe(40);
  });
});
