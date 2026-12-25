import { beforeAll, describe, expect, it } from "vitest";
import { restoreDrill } from "../../core/career/drills/drill";
import { CAREER, TOUR } from "../../core/career/game";
import { newPlayer } from "../../core/career/testing/careers";
import { drillOn, playDrill } from "../../core/career/testing/drilling";
import { type Career, DRILLS, type DrillKind } from "../../core/career/types";
import { summarizePlay } from "../../core/play/play";
import { createDrillGame, type DrillGame } from "../../render/drill-game";
import { hudModel } from "../hud-model";
import { drillModel, drillPreviewOf, scoreText } from "./drill-model";
import { trainingOf } from "./training-model";

let begun: Career;
beforeAll(() => {
  begun = CAREER.create(newPlayer("drill model"));
}, 60_000);

const planned = (drill: DrillKind): Career =>
  CAREER.setSlot(begun, 0, { do: "train", drill }, "week");

const sit = (career: Career): DrillGame =>
  createDrillGame({
    career,
    api: CAREER,
    pace: () => "instant",
    keep: () => ({ note: null }),
    onLeave: () => {},
  });
const modelOf = (game: DrillGame) =>
  drillModel(game.now(), hudModel(summarizePlay(game.state, game.config), null));

describe("the writing beside the board", () => {
  it("says for every drill what it is, how far, and what to throw at", () => {
    const of = (kind: DrillKind) => modelOf(sit(CAREER.startDrill(planned(kind), 0)));
    expect(of("clock")).toMatchObject({ progress: "0 of 20 numbers", asked: "Number 1" });
    expect(of("hundred-at-twenty")).toMatchObject({ progress: "Dart 1 of 30", asked: "Treble 20" });
    expect(of("doubles-ladder")).toMatchObject({ progress: "Dart 1 of 30", asked: "Double 2" });
    expect(of("one-two-one")).toMatchObject({
      progress: "Go 1 of 4, visit 1",
      asked: "Finish 121",
    });
    expect(of("pressure").asked).toMatch(/^Double \d+$/);
    expect(of("long-breath")).toMatchObject({ progress: "Breath 1 of 12", asked: "Hold the bull" });
    const match = of("practice-match");
    expect(match.asked).toBeNull();
    expect(match.rows.map((r) => r.value).slice(0, 2)).toEqual(["301", "301"]);
    for (const kind of DRILLS) {
      expect(of(kind).says, kind).toBeTruthy();
      expect(of(kind).rows.find((r) => r.id === "best")?.value).toBe("None yet");
    }
  });

  it("marks what went in, and only reads it out as a visit begins", () => {
    const { drill } = drillOn(CAREER, CAREER.startDrill(planned("clock"), 0), 25);
    if (drill === null) throw new Error("no drill is at the board");
    const { darts } = restoreDrill(drill).drill.match.play;
    expect(darts.length).toBeGreaterThan(0);
    const model = modelOf(sit({ ...planned("clock"), drill }));
    expect(model.says).toBeNull();
    expect(model.visit).toHaveLength(3);
    const first = Number(/\d+$/.exec(model.visit?.[0]?.text ?? "")?.[0]);
    expect(model.visit?.[0]?.good).toBe(first === 1);
  });

  it("ends with the score, the best, and what it trained by how much", () => {
    const now = sit(CAREER.startDrill(planned("clock"), 0)).now();
    const { drill, rng } = restoreDrill(CAREER.startDrill(planned("clock"), 0).drill as never);
    const over = { score: 31, newBest: true, gains: { steadiness: 2.31 }, factor: 1.27 };
    const at = { ...now, drill: playDrill(drill, rng), best: 44, over };
    const game = sit(CAREER.startDrill(planned("clock"), 0));
    const hud = hudModel(summarizePlay(game.state, game.config), null);
    expect(drillModel(at, hud).card).toEqual({
      title: "Your best yet",
      score: "31 darts",
      best: "Best before: 44 darts",
      trained: "Steadiness +2.31",
      text: "27% more than by itself",
    });
    const worse = { ...over, score: 60, newBest: false, factor: 1 };
    expect(drillModel({ ...at, over: worse }, hud).card).toMatchObject({
      title: "That's that",
      best: "Best so far: 44 darts",
      text: "As much as it brings by itself",
    });
  });
});

describe("the page before a drill", () => {
  const source = (career: Career) => ({ career, api: CAREER, tour: TOUR });

  it("explains it in a sentence or two, with the best and what it brings", () => {
    for (const kind of DRILLS) {
      const view = drillPreviewOf(source(planned(kind)), 0);
      expect(view?.begun).toBe(false);
      expect(view?.text.split(/[.!?](?:\s|$)/).filter(Boolean).length, kind).toBeLessThanOrEqual(2);
      expect(view?.figures[0]).toEqual({ label: "Your best", value: "None yet" });
      expect(view?.partners).toHaveLength(kind === "practice-match" ? 3 : 0);
      // However little the training of a week brings, it is said.
      const [, alone, well, needs] = view?.figures ?? [];
      expect(alone?.value, kind).toMatch(/^[\w ]+,? \+\d+\.\d\d/);
      expect(well?.value, kind).toMatch(/^[\w ]+,? \+\d+\.\d\d/);
      expect(needs?.value, kind).toMatch(
        /^\d+(\.\d average| darts( or fewer)?| finish(es)?| points)$/,
      );
    }
  });

  it("goes back to the one that has begun, and has nothing for a slot that is done", () => {
    const started = CAREER.startDrill(planned("pressure"), 0);
    expect(drillPreviewOf(source(started), undefined)).toMatchObject({ slot: 0, begun: true });
    const done = CAREER.finishDrill(started, { score: 40, quality: 1 });
    expect(drillPreviewOf(source(done), 0)).toBeNull();
    const row = trainingOf(source(done)).drills.find((d) => d.id === "pressure");
    expect(row?.best).toBe("40 points");
  });

  it("writes every drill's count its own way", () => {
    expect(scoreText("clock", 1)).toBe("1 dart");
    expect(scoreText("one-two-one", 124)).toBe("Up to 124");
    expect(scoreText("practice-match", 54.3)).toBe("54.3 average");
  });
});
