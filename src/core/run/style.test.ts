import { describe, expect, it } from "vitest";
import { PLACEHOLDER_LADDER } from "../content/ladder";
import { FIRST_STYLE, type Gear, PLAIN_GEAR, STYLES, styleOf } from "../content/styles";
import { createPipeline } from "../effects/pipeline";
import { currentLeg } from "../match/match";
import { boardFor, throwParamsOf } from "../play/play";
import { DEFAULT_THROW_PARAMS } from "../throw/thrower";
import { autoplay, autoplayInput } from "./autoplay";
import { awaitsChoice, startRun } from "./run";
import { decodeRunSave, encodeRunSave } from "./save";
import { type RunSession, resumeRunSession, startRunSession } from "./session";
import { gearEffects } from "./style";

const LADDER = PLACEHOLDER_LADDER;
const OPTIONS = { ladder: LADDER };
const STEP = 1000 / 60;
const withStyle = (style: string, seed = "style"): RunSession =>
  startRunSession(seed, OPTIONS, { style });

/** The darts of every finished visit of `player` in the leg at the oche. */
const visitsOf = (session: RunSession, player: number): number[] =>
  currentLeg(session.state.match)
    .visits.filter((v) => v.player === player && !v.checkout && v.bust === null)
    .map((v) => v.darts.length);

describe("a run's style", () => {
  it("is the first one unless another is asked for, and the run keeps its numbers", () => {
    expect(startRun("s", LADDER)).toMatchObject({ style: FIRST_STYLE, gear: PLAIN_GEAR });
    for (const { id, gear } of STYLES) {
      const run = startRun("s", LADDER, undefined, undefined, { style: id });
      expect(run).toMatchObject({ style: id, gear });
    }
    expect(() => startRun("s", LADDER, undefined, undefined, { style: "borrowed" })).toThrow(
      RangeError,
    );
  });

  it("adds nothing with plain gear, so the first style plays as runs did before styles", () => {
    expect(gearEffects(PLAIN_GEAR)).toEqual([]);
    const session = withStyle(FIRST_STYLE);
    expect(session.config.match.visitDarts).toBeUndefined();
    expect(throwParamsOf(session.state, session.config)).toEqual(DEFAULT_THROW_PARAMS);
    // The seed deals the same run whatever the style is.
    for (const { id } of STYLES) {
      const other = withStyle(id).run;
      expect(other.hazards, id).toEqual(session.run.hazards);
      expect(other.foe, id).toEqual(session.run.foe);
    }
  });

  it("gives the player its darts a visit, and leaves the opponent their three", () => {
    for (const [style, darts] of [
      ["old-pair", 2],
      ["handful", 4],
      [FIRST_STYLE, 3],
    ] as const) {
      const session = withStyle(style);
      for (let i = 0; i < 200 && visitsOf(session, 1).length < 2; i++) autoplay(session, 60, STEP);
      const mine = visitsOf(session, 0);
      expect(mine.length, style).toBeGreaterThan(0);
      expect(new Set(mine), style).toEqual(new Set([darts]));
      expect(new Set(visitsOf(session, 1)), style).toEqual(new Set([3]));
    }
  });

  it("counts the least time for its darts into the clock a twist's card names", () => {
    // Six seconds are above the least for three darts, and below it for four.
    const twist = { id: "closing-time", numbers: { ms: 6000 } };
    for (const [style, clock] of [
      ["old-pair", "6 seconds a visit"],
      [FIRST_STYLE, "6 seconds a visit"],
      ["handful", "6.7 seconds a visit"],
    ] as const) {
      const session = withStyle(style);
      const { foe } = session.run;
      if (foe === null) throw new Error("the first leg has nobody to play");
      expect(session.twistOf({ ...foe, twist }).detail, style).toBe(clock);
    }
  });

  it("scales the player's own rings and sway, not the opponent's", () => {
    const { gear } = styleOf("old-pair");
    // They keep no state, so a save has nothing of them to go stale.
    expect(createPipeline(gearEffects(gear)).initialStates()).toEqual({});
    const session = withStyle("old-pair");
    const plain = withStyle(FIRST_STYLE);
    const width = (s: RunSession, player: number, bed: "treble" | "double"): number => {
      const { inner, outer } = boardFor(s.state.boards, player).geometry.rings[bed];
      return outer - inner;
    };
    for (const bed of ["treble", "double"] as const) {
      expect(width(session, 0, bed) / width(plain, 0, bed), bed).toBeCloseTo(gear[bed], 6);
      expect(width(session, 1, bed), bed).toBeCloseTo(width(plain, 1, bed), 6);
    }
    expect(throwParamsOf(session.state, session.config).sway.amplitudeMm).toBeCloseTo(
      DEFAULT_THROW_PARAMS.sway.amplitudeMm * gear.sway,
      6,
    );
  });

  it("lets through only its share of a hazard", () => {
    const turned = (style: string): number => {
      const run = { ...withStyle(style).run, hazards: ["spinning-board"] };
      const session = resumeRunSession({ run, leg: null }, OPTIONS);
      // Standing still, so both boards turn for the same time under the same number of visits.
      for (let i = 0; i < 60_000 && session.state.phase !== "leg-over"; i++) {
        session.step({ aim: null, breathe: false, throw: false }, STEP);
        const visits = currentLeg(session.state.match).visits.filter((v) => v.player === 0).length;
        if (visits === 3) break;
      }
      return Math.abs(session.state.spinDeg);
    };
    const all = turned(FIRST_STYLE);
    expect(all).toBeGreaterThan(5);
    expect(turned("all-weathers") / all).toBeCloseTo(styleOf("all-weathers").gear.hazards, 6);
  });

  it("goes with the run into a save and back, and isn't an upgrade", () => {
    const session = withStyle("handful");
    autoplay(session, 600, STEP);
    const back = resumeRunSession(JSON.parse(JSON.stringify(session.save())), OPTIONS);
    expect(back.state).toEqual(session.state);
    expect(back.run).toMatchObject({ style: "handful", upgrades: [] });
    expect(back.config.effects?.effects.map((e) => e.id)).toEqual(
      session.config.effects?.effects.map((e) => e.id),
    );
    for (const effect of gearEffects(styleOf("handful").gear)) {
      expect(effect).toMatchObject({ slotless: true });
      expect(effect.owned ?? false).toBe(false);
    }
    // A run's own numbers can be anything the limits allow, not only a style's.
    const odd: Gear = { ...PLAIN_GEAR, darts: 5 };
    const raised = resumeRunSession({ run: { ...session.run, gear: odd }, leg: null }, OPTIONS);
    expect(raised.config.match.visitDarts).toEqual([5]);
  });

  it.each([
    [FIRST_STYLE, "s2"],
    ["old-pair", "s1"],
    ["handful", "s1"],
    ["all-weathers", "s2"],
  ])(
    "saves a whole run with %s so that reloading it anywhere changes nothing",
    { timeout: 60_000 },
    (style, seed) => {
      const reloads = new Set<string>();
      /** Plays the run to its end, through `reload` in every place it can be saved in. */
      const played = (reload: (session: RunSession, at: string) => RunSession): string => {
        let session = withStyle(style, seed);
        while (session.run.status === "playing") {
          if (session.run.shop !== null) {
            for (const offer of session.run.shop.offers.keys()) {
              session.shop({ type: "buy", item: { offer } });
            }
            session = reload(session, "in the shop");
            if (awaitsChoice(session.run)) session.leaveShop();
          }
          if (awaitsChoice(session.run)) {
            session = reload(session, "at the cards");
            session.choose("safer");
          }
          if (session.between) session.nextLeg();
          for (let i = 1; !session.between; i++) {
            session.step(autoplayInput(session), STEP);
            // Prime, so that it stops in every phase of a throw.
            if (i % 397 === 0 && !session.between) session = reload(session, "in play");
          }
        }
        return encodeRunSave(reload(session, "at the end").save());
      };
      const reloaded = played((session, at) => {
        reloads.add(at);
        return resumeRunSession(decodeRunSave(encodeRunSave(session.save()), LADDER), OPTIONS);
      });
      expect(reloads).toEqual(new Set(["in play", "in the shop", "at the cards", "at the end"]));
      expect(reloaded).toBe(played((session) => session));
      const { run } = decodeRunSave(reloaded, LADDER);
      expect(run).toMatchObject({ style, gear: styleOf(style).gear });
      expect(run.status).not.toBe("playing");
      expect(run.upgrades.length).toBeGreaterThan(0);
    },
  );
});
