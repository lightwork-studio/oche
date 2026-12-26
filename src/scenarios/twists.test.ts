import { describe, expect, it } from "vitest";
import { PLACEHOLDER_LADDER } from "../core/content/ladder";
import { summarizePlay } from "../core/play/play";
import { PLAYER } from "../core/run/run";
import { decodeRunSave, encodeRunSave } from "../core/run/save";
import { scenarios } from "./registry";
import { type TwistScenario, twistSession } from "./twists";

const NEW: readonly TwistScenario[] = [
  "closing-time",
  "head-start",
  "stay-on",
  "quiet-night",
  "any-way-home",
  "rowdy-house",
  "knock-first",
  "hot-potato",
];

describe("the twist scenarios", () => {
  it.each(NEW)("has one for %s, in play under it, from a save the game loads", (name) => {
    expect(scenarios.map((s) => s.name)).toContain(`twist-${name}`);
    const session = twistSession(name);
    expect(session.between).toBe(false);
    expect(session.twist?.id).toBe(name);
    const save = session.save();
    expect(decodeRunSave(encodeRunSave(save), PLACEHOLDER_LADDER)).toEqual(save);
    // The same moment every time.
    expect(twistSession(name).save()).toEqual(save);
  });

  it("shows what each one does", () => {
    const at = (name: TwistScenario) => {
      const { state, config, run } = twistSession(name);
      return { state, config, run, play: summarizePlay(state, config) };
    };
    expect(at("closing-time").play.timer?.totalMs).toBe(9000);
    expect(at("head-start").play.scores).toEqual([501, 461]);
    const stay = at("stay-on");
    expect(stay.state).toMatchObject({ phase: "visit-over", turn: PLAYER });
    expect(stay.play.player).toBe(PLAYER);
    expect(stay.state.match.legs[0]?.visits.at(-1)?.scored).toBeGreaterThanOrEqual(100);
    const quiet = at("quiet-night");
    expect(quiet.run.hazards).toHaveLength(2);
    expect(quiet.play.hazards).toEqual([]);
    const route = at("any-way-home").play.checkout?.map((d) => d.label);
    expect(route?.at(-1)).toMatch(/^S\d+$/);
    expect(at("knock-first").play.scores[PLAYER]).toBe(301);
    expect(twistSession("knock-first").twistNow).toMatch(/to get in/);
    const potato = twistSession("hot-potato");
    expect(potato.twistNow).toBe("The 20 counts nothing this visit");
    expect(potato.shut).toEqual([20]);
    expect(at("rowdy-house").state.economy.crowd).toBeGreaterThan(50);
  });
});
