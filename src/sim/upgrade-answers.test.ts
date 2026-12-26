import { describe, expect, it } from "vitest";
import { boardTargets } from "../core/ai/targets";
import { createBoardGeometry, NO_MODIFIERS } from "../core/board/geometry";
import { GAME_CONTENT } from "../core/content/game";
import { createPipeline } from "../core/effects/pipeline";
import { DEFAULT_PLAY_TIMING, HUMAN_SEAT, type PlayConfig, startPlay } from "../core/play/play";
import { createRng } from "../core/rng";
import { upgradeEffects } from "../core/run/shop";
import { DEFAULT_THROW_PARAMS } from "../core/throw/thrower";
import { dartInHand } from "./bot";
import { upgradeAim } from "./upgrade-answers";

/** What the bot with the upgrade `id` aims at after `darts` of its visit, from `startScore`. */
function aim(id: string, darts: readonly string[], startScore = 501): string | null {
  const config: PlayConfig = {
    ...DEFAULT_PLAY_TIMING,
    board: NO_MODIFIERS,
    throw: DEFAULT_THROW_PARAMS,
    effects: createPipeline(upgradeEffects([id], GAME_CONTENT)),
    seats: [HUMAN_SEAT],
    match: { startScore },
  };
  const beds = boardTargets(createBoardGeometry());
  const start = startPlay(config, createRng("aim"));
  const hits = darts.map((label) => {
    const hit = beds.find((b) => b.label === label)?.hit;
    if (hit === undefined) throw new Error(`no bed ${label}`);
    return hit;
  });
  const leg = start.match.legs.at(-1);
  if (leg?.current == null) throw new Error("no visit in play");
  const thrown = hits.map((hit) => ({ hit }) as never);
  const legs = [{ ...leg, current: { ...leg.current, darts: thrown } }];
  const state = { ...start, match: { ...start.match, legs } };
  return upgradeAim(state, config, dartInHand(state, config))?.label ?? null;
}

describe("what the bot throws for its upgrades", () => {
  it("goes for the double of a treble it has hit with the Shanghai", () => {
    expect(aim("shanghai", [])).toBeNull();
    expect(aim("shanghai", ["S20"])).toBeNull();
    expect(aim("shanghai", ["T19"])).toBe("D19");
    // The last dart is the solver's: it finds the bed that wins.
    expect(aim("shanghai", ["T19", "S19"])).toBeNull();
    expect(aim("shanghai", ["T19"], 230)).toBeNull();
  });

  it("opens a visit in the bull with Through the Middle, until a finish is near", () => {
    expect(aim("through-the-middle", [])).toBe("Bull");
    expect(aim("through-the-middle", ["S20"])).toBeNull();
    expect(aim("through-the-middle", [], 230)).toBeNull();
    expect(aim("fat-wire", ["T19"])).toBeNull();
  });
});
