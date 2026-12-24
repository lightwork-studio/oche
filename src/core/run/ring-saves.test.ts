import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PLACEHOLDER_LADDER } from "../content/ladder";
import { currentLeg } from "../match/match";
import { autoplayInput } from "./autoplay";
import { decodeRunSave } from "./save";
import { type RunSession, resumeRunSession } from "./session";

/**
 * No save holds a ring, so a leg in play goes on with today's. This one is from before the bulls had room
 * past 57.45 mm (`BULLS` in `board/geometry.ts`): the Old Pair on leg 5, with Fat Wire, Dinner Plate,
 * Bullseye Lens and Old Faithful at their top levels, one dart into a visit. That dart is at 70 mm or so
 * below the bull, which was in the single 2 then and is in the outer bull now.
 *
 * It isn't a recorded save. The leg was really played on the old rings, but the run around it is put
 * together by hand: the rival, the gold, the score and the finished legs aren't from a real run.
 */
const BEFORE = readFileSync(new URL("./fixtures/run-v14-wide-bulls.save", import.meta.url), "utf8");
const STEP = 1000 / 60;
const BELOW_THE_BULL = { x: 0, y: -70 };

const resumed = (): RunSession =>
  resumeRunSession(decodeRunSave(BEFORE, PLACEHOLDER_LADDER), { ladder: PLACEHOLDER_LADDER });

/** The player's darts of the leg, those of the visit in play last. */
function dartsOf(session: RunSession) {
  const { visits, current } = currentLeg(session.state.match);
  const open = current === null ? [] : [current];
  return [...visits, ...open].filter((v) => v.player === 0).flatMap((v) => v.darts);
}

/** Throws the player's next dart at a point. */
function throwAt(session: RunSession, at: { readonly x: number; readonly y: number }): void {
  const thrown = dartsOf(session).length;
  for (let i = 0; i < 1000 && dartsOf(session).length === thrown; i++) {
    const { phase, phaseMs } = session.state;
    const ready = phase === "aiming" && phaseMs >= 400;
    session.step({ aim: at, breathe: phaseMs >= 100, throw: ready }, STEP);
  }
}

describe("a leg in play from before the bulls had more room", () => {
  it("keeps what its darts scored, and goes on with the wider rings", () => {
    const session = resumed();
    const { outerBull } = session.state.geometry.rings;
    expect(outerBull.outer).toBeGreaterThan(75);
    const before = dartsOf(session);
    expect(before.at(-1)?.hit).toEqual({ ring: "single", segment: 2, score: 2 });
    // Saved again at once, it is the save it was.
    expect(session.save()).toEqual(decodeRunSave(BEFORE, PLACEHOLDER_LADDER));
    // Against the file itself too, or a reader that changes darts would agree with itself.
    const { actions, darts } = JSON.parse(BEFORE).data.leg.play;
    expect(session.save().leg?.play).toMatchObject({ actions, darts });

    throwAt(session, BELOW_THE_BULL);
    const after = dartsOf(session);
    expect(after.slice(0, -1)).toEqual(before);
    expect(after.at(-1)?.hit).toEqual({ ring: "outer-bull", segment: null, score: 25 });
    expect(after.at(-1)?.scoreBefore).toBe(before.at(-1)?.scoreAfter);
  });

  it("can be played to its end", () => {
    const session = resumed();
    for (let i = 0; i < 60_000 && !session.between; i++) {
      session.step(autoplayInput(session), STEP);
    }
    expect(session.between).toBe(true);
    expect(session.run.results).toHaveLength(5);
  });
});
