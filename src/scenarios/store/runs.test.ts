import { afterEach, describe, expect, it, vi } from "vitest";
import { GAME_CONTENT } from "../../core/content/game";
import { PLACEHOLDER_LADDER } from "../../core/content/ladder";
import { SHOP } from "../../core/content/shop";
import { currentPlayer } from "../../core/match/match";
import { PLAYER } from "../../core/run/run";
import { decodeRunSave, encodeRunSave } from "../../core/run/save";
import { resumeRunSession } from "../../core/run/session";
import { termsOf } from "../../core/run/terms";
import { RUN_SLOT } from "../../platform/run-save";
import type { RunSceneOptions } from "../../render/run-scene";
import type { SceneContext } from "../../render/view";
import { DEFAULT_SEED, findScenario, shotSeeds } from "../registry";
import { couldShow, playVisit, STORE_MOMENTS, type StoreMomentName } from "./moments";
import { storeSave } from "./runs";
import RUNS from "./runs.json";
import { STORE_SCREENSHOTS } from "./screenshots";
import { TRAILER } from "./trailer";

/** What the scenarios start the game with. */
const started: (RunSceneOptions | undefined)[] = [];
class Started extends Error {}

vi.mock("../../render/run-scene", () => ({
  createRunScene: (options?: RunSceneOptions) => () => {
    started.push(options);
    throw new Started();
  },
  createRunGame: (_seed: string, options?: RunSceneOptions) => {
    started.push(options);
    throw new Started();
  },
}));

afterEach(() => {
  started.length = 0;
});

const names = Object.keys(STORE_MOMENTS) as StoreMomentName[];
const shots = [...STORE_SCREENSHOTS, ...TRAILER].filter((s) => s.scenario !== "store-art");

describe("the store's shots of the game", () => {
  it.each(shots.map((s) => [s.name, s] as const))("%s is a run's", async (_, shot) => {
    const scenario = findScenario(shot.scenario);
    const seed = shot.seed ?? (scenario && shotSeeds(scenario)[0]) ?? DEFAULT_SEED;
    const scene = await scenario?.load();
    // A scene that isn't the game's own would fail here in another way, or not at all.
    expect(() => scene?.({ seed } as SceneContext)).toThrow(Started);
    const [options] = started;
    expect(options?.ladder ?? PLACEHOLDER_LADDER).toBe(PLACEHOLDER_LADDER);
    if (options?.start !== "play") {
      // A menu before the run.
      expect(["style", "book"]).toContain(options?.start);
      return;
    }
    const file = options.storage?.read(RUN_SLOT) ?? "";
    const save = decodeRunSave(file, PLACEHOLDER_LADDER, { content: GAME_CONTENT });
    expect(encodeRunSave(save)).toBe(file);
    expect(save.run.status).toBe("playing");
    // On a night there is to pick, as every run of the game's is: spare legs and all.
    const { terms } = save.run;
    expect(terms).toEqual(termsOf(terms.tier, terms.hints));
  });

  it("have every moment there is a save of, and no other", () => {
    const used = shots.filter((s) => s.scenario === "store-run").map((s) => s.seed);
    expect([...new Set(used)].sort()).toEqual([...names].sort());
    expect(Object.keys(RUNS)).toEqual(names);
  });
});

describe("a moment of the store's", () => {
  const options = { ladder: PLACEHOLDER_LADDER, content: GAME_CONTENT, shop: SHOP };

  it.each(names)("%s is still what its save leads to", (name) => {
    const session = resumeRunSession(storeSave(name), options);
    // In its leg of the thirteen, before the player's visit, with its hazard as far on as it says.
    expect(couldShow(name, session)).toBe(true);
    expect(currentPlayer(session.state.match)).toBe(PLAYER);
    expect(STORE_MOMENTS[name].shows(playVisit(name, session))).toBe(true);
  });

  it("wins the run in its last leg, against the last boss", () => {
    const session = resumeRunSession(storeSave("last-leg"), options);
    expect(session.leg + 1).toBe(13);
    expect(session.foe.opponent).toBe("chairwoman");
    playVisit("last-leg", session);
    while (!session.between) session.step({ aim: null, breathe: false, throw: false }, 100);
    expect(session.run.status).toBe("won");
  });
});
