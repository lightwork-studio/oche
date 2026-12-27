import { beforeAll, describe, expect, it } from "vitest";
import { DRILL_LENGTH } from "../../core/career/drills/count";
import { countOf, restoreDrill } from "../../core/career/drills/drill";
import { CAREER, TOUR } from "../../core/career/game";
import { newPlayer } from "../../core/career/testing/careers";
import { drillOn, middleOf, playDrill, pointAt } from "../../core/career/testing/drilling";
import { type Career, DRILLS, type DrillKind } from "../../core/career/types";
import { currentLeg } from "../../core/match/match";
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
    unsaved: false,
    keep: () => ({ note: null }),
    overtaken: () => false,
    prove: () => null,
    onLeave: () => {},
  });
const modelOf = (game: DrillGame) =>
  drillModel(game.now(), hudModel(summarizePlay(game.state, game.config), null));

describe("the writing beside the board", () => {
  it("says for every drill what it is, how far, and what to throw at", () => {
    const of = (kind: DrillKind) => modelOf(sit(CAREER.startDrill(planned(kind), 0)));
    expect(of("clock")).toMatchObject({ progress: "Dart 1 of 45", asked: "Number 1" });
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
      expect(of(kind).goesAlone, kind).toBe(kind === "long-breath");
      expect(of(kind).visit, kind).toHaveLength(kind === "long-breath" ? 1 : 3);
    }
    expect(of("one-two-one").rows).toMatchObject([
      { id: "left", label: "Left", value: "121", big: true },
      { id: "score", label: "Finishes", value: "0", big: false },
      { id: "best" },
    ]);
  });

  it("shows at 121 what is left after every dart, also when no finish is left", () => {
    const game = sit(CAREER.startDrill(planned("one-two-one"), 0));
    const { geometry } = game.state;
    // Low numbers, so that nothing busts and soon nothing can be finished.
    const aim = middleOf({ ring: "any", segment: 1 }, geometry);
    const seen: string[] = [];
    let withoutWay = 0;
    for (let i = 0; i < 20_000 && game.now().drill.notes.length === 0; i++) {
      const ready = game.state.phase === "aiming" && game.state.phaseMs > 200;
      game.step({ aim, breathe: true, throw: ready, swayLeft: 0.1 }, 1000 / 60);
      const { rows, checkout } = modelOf(game);
      const left = rows.find((r) => r.big)?.value ?? "";
      const { visits, current } = currentLeg(game.now().drill.match.play.match);
      const darts = [...visits.flatMap((v) => v.darts), ...(current?.darts ?? [])];
      expect(left).toBe(String(121 - darts.reduce((sum, { hit }) => sum + hit.score, 0)));
      if (left !== seen.at(-1)) seen.push(left);
      if (checkout === null && Number(left) < 121) withoutWay++;
      if (darts.length === 6) break;
    }
    expect(seen.length).toBeGreaterThanOrEqual(6);
    expect(withoutWay).toBeGreaterThan(0);
  });

  it("has the best there was beside the score", () => {
    const career = planned("pressure");
    const drills = [{ drill: "pressure" as const, score: 27, season: 1, week: 1 }];
    const with_ = { ...career, bests: { ...career.bests, drills } };
    const { rows } = modelOf(sit(CAREER.startDrill(with_, 0)));
    expect(rows.find((r) => r.id === "best")?.value).toBe("27 points");
  });

  /** Everything a screen reader is given to say up to the end of a drill. */
  const heardIn = (kind: DrillKind): readonly string[] => {
    const game = sit(CAREER.startDrill(planned(kind), 0));
    const heard: string[] = [];
    for (let i = 0; i < 100_000 && !countOf(game.now().drill).over; i++) {
      const { drill } = game.now();
      const { phase, phaseMs } = game.state;
      const throws = phase === "aiming" && phaseMs > 200;
      const aim = countOf(drill).over ? null : pointAt(drill);
      game.step({ aim, breathe: kind === "long-breath", throw: throws, swayLeft: 0.2 }, 1000 / 60);
      const { says } = modelOf(game);
      if (says !== null && says !== heard.at(-1)) heard.push(says);
    }
    return heard;
  };

  it("announces a breath once, however long it is held", () => {
    const heard = heardIn("long-breath");
    expect(heard).toHaveLength(DRILL_LENGTH.breaths);
    expect(heard[0]).toBe("Hold the bull. Breath 1 of 12. Score 0.");
    expect(heard[1]).toMatch(/^Hold the bull\. Breath 2 of 12\. Score [1-9]\d*\.$/);
  });

  it("announces every new target, also in the middle of a visit", () => {
    const pressure = heardIn("pressure");
    expect(pressure).toHaveLength(DRILL_LENGTH.pressureDarts);
    expect(new Set(pressure.map((s) => s.split(".")[0])).size).toBe(DRILL_LENGTH.pressureDarts);
    // All numbers in turn, whichever dart of a visit they come up with.
    const clock = heardIn("clock").map((s) => Number(/^Number (\d+)\./.exec(s)?.[1]));
    expect([...new Set(clock)]).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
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
    const over = {
      score: 31,
      newBest: true,
      gains: { steadiness: 2.31 },
      factor: 1.27,
      canBringLess: false,
    };
    const at = { ...now, drill: playDrill(drill, rng), best: 44, over };
    const game = sit(CAREER.startDrill(planned("clock"), 0));
    const hud = hudModel(summarizePlay(game.state, game.config), null);
    expect(drillModel(at, hud).card).toEqual({
      title: "Your best yet",
      score: "31 darts",
      how: null,
      best: "Best before: 44 darts",
      trained: "Steadiness +2.31",
      text: "About 25% more than by itself",
      open: null,
    });
    const open = drillModel({ ...at, over: { ...over, canBringLess: true } }, hud).card?.open;
    expect(open).toMatch(/for good when the week begins.*more tiring day before it brings less/);
    const hardly = { ...over, factor: 1.012 };
    expect(drillModel({ ...at, over: hardly }, hud).card?.text).toBe("Hardly more than by itself");
    // Not home after all the darts there are: what the score is made of.
    const short = drillModel({ ...at, best: null, over: { ...over, score: 53 } }, hud).card;
    expect(short).toMatchObject({
      title: "That's a start",
      score: "53 darts",
      how: "45 thrown, 8 numbers missing",
      best: "Your first time at it",
    });
    const worse = { ...over, score: 45, newBest: false, factor: 1 };
    expect(drillModel({ ...at, over: worse }, hud).card).toMatchObject({
      title: "That's that",
      how: null,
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

  it("says how each one ends and how it counts, where that isn't plain", () => {
    const text = (kind: DrillKind) => drillPreviewOf(source(planned(kind)), 0)?.text ?? "";
    expect(text("clock")).toMatch(/ends after 45 darts.*missing.*one more/);
    expect(text("one-two-one")).toMatch(/nine darts.*four goes.*one higher.*same number again/);
    expect(text("long-breath")).toMatch(/12 breaths.*by itself.*2 points in the bull and 1 /);
  });

  it("names who a practice match that waits is against", () => {
    const career = planned("practice-match");
    const [, , better] = CAREER.drillPartners(career);
    if (better === undefined) throw new Error("nobody is better");
    expect(drillPreviewOf(source(career), 0)?.text).toContain("somebody of your choice");
    const waits = CAREER.startDrill(career, 0, better.person.id);
    const { text, partners } = drillPreviewOf(source(waits), undefined) ?? {};
    const { first, last } = better.person;
    expect(text).toBe(
      `One leg from 301 against ${first} ${last}. A bit of everything, and good for your form.`,
    );
    expect(partners).toEqual([]);
  });

  it("says what the training brings on its day, after the rest before it", () => {
    const tired = { ...begun, freshness: 10, week: { ...begun.week } };
    const clock = { do: "train", drill: "clock" } as const;
    const rest = { do: "rest" } as const;
    const plan = (thisWeek: Career["plan"]["standing"]) =>
      source(CAREER.setPlan(tired, { thisWeek }));
    const alone = (at: ReturnType<typeof source>, slot: number) =>
      drillPreviewOf(at, slot)?.figures[1]?.value;
    const rested = alone(plan([rest, rest, clock, rest, rest]), 2);
    // And that it isn't settled while those days can still change it.
    expect(drillPreviewOf(plan([rest, rest, clock, rest, rest]), 2)?.open).toMatch(/for good/);
    expect(drillPreviewOf(plan([clock, rest, rest, rest, rest]), 0)?.open).toBeNull();
    expect(rested).toBe(alone(source(planned("clock")), 0));
    expect(rested).not.toBe(alone(plan([clock, rest, rest, rest, rest]), 0));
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
    expect([121, 122, 124].map((s) => scoreText("one-two-one", s))).toEqual([
      "No finish",
      "1 finish",
      "3 finishes",
    ]);
    expect(scoreText("practice-match", 54.3)).toBe("54.3 average");
  });
});
