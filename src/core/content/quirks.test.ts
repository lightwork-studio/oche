import { describe, expect, it } from "vitest";
import { checkoutSolver } from "../ai/checkout";
import { chooseAim, opponentScatter } from "../ai/opponent";
import { createBoardGeometry, NO_MODIFIERS, STANDARD_ORDER } from "../board/geometry";
import type { Hit } from "../board/hit-test";
import type { DartInfo, Effect } from "../effects/effect";
import { createPipeline, type EffectPipeline, type EffectStates } from "../effects/pipeline";
import { currentLeg, type MatchState, reduce, startMatch } from "../match/match";
import { scoredHit } from "../match/rules";
import { BULL_AIM, calmConditions, leastVisitMs, NO_AIM } from "../play/conditions";
import {
  conditionsOf as conditionsAt,
  DEFAULT_OPPONENT,
  DEFAULT_PLAY_TIMING,
  followsAim,
  HUMAN_SEAT,
  hazardLevel,
  type PlayConfig,
  type PlayState,
  restorePlay,
  snapshotPlay,
  startPlay,
  stepPlay,
} from "../play/play";
import { createRng } from "../rng";
import { autoplay, autoplayInput } from "../run/autoplay";
import { dealLeg } from "../run/deal";
import { type RunState, startRun } from "../run/run";
import { decodeRunSave, encodeRunSave } from "../run/save";
import { resumeRunSession } from "../run/session";
import { ownedEffects } from "../run/shop";
import { DEFAULT_THROW_PARAMS } from "../throw/thrower";
import { GAME_CONTENT } from "./game";
import { PLACEHOLDER_LADDER } from "./ladder";
import { QUIRK_REMARKS } from "./quirk-lines";
import {
  type CopycatState,
  crowded,
  QUIRK_CONTENT,
  quirkDescription,
  quirkDetail,
  quirkStatus,
  shutDoubles,
  shutNumbers,
  WISE,
} from "./quirks";
import { maxLevel } from "./schema";
import { PLAIN_GEAR } from "./styles";
import { UPGRADE_CONTENT } from "./upgrades";

/** The time for a visit, before anything changes it. */
const VISIT_TIME_MS = DEFAULT_PLAY_TIMING.visitTimeMs;
const BEDS = checkoutSolver(createBoardGeometry()).targets;
const HITS = BEDS.map((t) => t.hit);
const bed = (label: string): Hit => {
  if (label === "miss") return { ring: "miss", segment: null, score: 0 };
  const found = BEDS.find((t) => t.label === label);
  if (found === undefined) throw new Error(`no bed ${label}`);
  return found.hit;
};
const dart = (player: 0 | 1, remaining = 501, index = 0): DartInfo => ({
  player,
  own: player === 0,
  leg: 0,
  index,
  dartsAllowed: 3,
  remaining,
});

/** A leg under way: the player throws first, and `pipeline` counts the darts as in the game. */
interface Leg {
  readonly pipeline: EffectPipeline;
  readonly states: EffectStates;
  readonly match: MatchState;
  /** Whether a dart may leave 1, as with Any Way Home. */
  readonly leaveOne?: boolean;
}

/** A leg with the quirk `id`, after `visits` in turn, each of three beds by their labels. */
function legAfter(id: string, ...visits: string[]): Leg {
  return play({ ...start([GAME_CONTENT.createEffect(id)]) }, ...visits);
}

function start(effects: readonly Effect[], startScore = 100_001): Leg {
  const pipeline = createPipeline(effects);
  const { state } = startMatch({ players: 2, startScore });
  return { pipeline, states: pipeline.initialStates(), match: state };
}

function play({ pipeline, states, match, leaveOne = false }: Leg, ...visits: string[]): Leg {
  const labels = visits.flatMap((v) => v.split(" "));
  for (const label of labels) {
    const { current, scores } = currentLeg(match);
    if (current === null) throw new Error("the leg is over");
    const player = current.player === 0 ? 0 : 1;
    const { dartsAllowed } = current;
    const info = {
      ...dart(player, scores[player], current.darts.length),
      dartsAllowed,
      canLeaveOne: leaveOne,
    };
    const { sources, ...scored } = pipeline.score(bed(label), states, info);
    const step = reduce(match, { type: "throw", hit: scored.hit, rules: scored });
    // The rival has far too much left for a finish, so they always follow a number they are given.
    const env = { rng: createRng("quirks"), owner: 0, followedAim: () => player === 1 };
    states = pipeline.afterDart(step.events, states, info, env, sources);
    match = step.state;
  }
  return { pipeline, states, match, leaveOne };
}

/** `leg` as the game plays it, against an average rival, at the start of the visit in play. */
function atOche({ pipeline, states, match }: Leg): { state: PlayState; config: PlayConfig } {
  const config: PlayConfig = {
    board: NO_MODIFIERS,
    throw: DEFAULT_THROW_PARAMS,
    effects: pipeline,
    seats: [HUMAN_SEAT, DEFAULT_OPPONENT],
    match: { startScore: match.config.startScore },
    ...DEFAULT_PLAY_TIMING,
  };
  const turn = currentLeg(match).current?.player ?? 0;
  const start = startPlay(config, createRng("at-oche"));
  return { config, state: { ...start, match, effects: states, inForce: states, turn } };
}

const conditionsOf = ({ pipeline, states }: Leg, visitTimeMs = VISIT_TIME_MS) =>
  pipeline.conditions(calmConditions(visitTimeMs), states);
const scoreOf = ({ pipeline, states }: Leg, player: 0 | 1, label: string) =>
  pipeline.score(bed(label), states, dart(player)).hit.score;
const shutOf = (id: string, { states }: Leg, yours = true) =>
  shutNumbers(GAME_CONTENT.get(id), states[id] ?? null, yours);
const statusOf = (id: string, leg: Leg, follows = true) => {
  const state = leg.states[id] ?? null;
  const lostMs = VISIT_TIME_MS - conditionsOf(leg).visitTimeMs;
  const { headStart } = conditionsOf(leg);
  return quirkStatus(GAME_CONTENT.get(id), state, state, { follows, lostMs, headStart });
};

/**
 * The rival's visit, thrown at the oche with `left` to go, after the player's darts missed twice and
 * hit `last`: what they had left before each dart, which darts were aimed at the treble 16, how far off
 * their aim each landed, and whether the copycat is wise to the player after it.
 */
const copiedVisit = (left: number, last: string, seed: string) => {
  const leg = play(start([GAME_CONTENT.createEffect("copycat")], left), `miss miss ${last}`);
  const { state: before, config } = atOche(leg);
  const rng = createRng(seed);
  const idle = { aim: null, breathe: false, throw: false };
  const treble = BEDS.find((t) => t.label === "T16")?.aim;
  let state = before;
  for (let i = 0; i < 2000 && currentLeg(state.match).visits.length === 1; i++) {
    state = stepPlay(state, config, idle, 1000 / 60, rng).state;
  }
  const { visits, winner } = currentLeg(state.match);
  expect(visits.at(-1)?.player).toBe(1);
  return {
    winner,
    left: visits.at(-1)?.darts.map((d) => d.scoreBefore) ?? [],
    at16: state.darts.map(({ reticle }) => reticle.x === treble?.x && reticle.y === treble?.y),
    off: state.darts.map(({ reticle, landing }) =>
      Math.hypot(landing.x - reticle.x, landing.y - reticle.y),
    ),
    wise: (state.effects.copycat as CopycatState).last === WISE,
  };
};

describe("the copycat", () => {
  it("throws at whatever number the player's last dart hit", () => {
    const aim = (...visits: string[]) => conditionsOf(legAfter("copycat", ...visits)).rivalAim;
    expect(aim()).toBe(NO_AIM);
    expect(aim("T20")).toBe(20);
    expect(aim("T20 T20 S5")).toBe(5);
    expect(aim("T20 T20 Bull")).toBe(BULL_AIM);
    expect(aim("T20 T20 25")).toBe(BULL_AIM);
    // A dart that misses leaves them to choose for themselves.
    expect(aim("T20 T20 miss")).toBe(NO_AIM);
    // Their own darts change nothing.
    expect(aim("T20 T20 S5", "T19 T19")).toBe(5);
    expect(statusOf("copycat", legAfter("copycat", "T20 T20 S5"))).toEqual([
      "Their first two at the 5",
    ]);
    expect(statusOf("copycat", legAfter("copycat", "Bull"))).toEqual([
      "Their first two at the bull",
    ]);
    expect(statusOf("copycat", legAfter("copycat"))).toEqual([]);
  });

  it("throws straighter at it than anywhere else, and only there", () => {
    const { rivalScatter, rivalAimScatter } = conditionsOf(legAfter("copycat", "T20 T20 S5"));
    expect(rivalAimScatter).toBeLessThan(1);
    expect(rivalScatter).toBe(1);
    const wise = legAfter("copycat", "T20 T20 S5", "T19 T19 T19");
    expect(conditionsOf(wise).rivalAimScatter).toBe(1);

    // In play: the darts of a copied visit from 501 land closer to the 16 than the others do to theirs.
    const spreadOf = (last: string) => {
      const off = Array.from({ length: 40 }, (_, i) => copiedVisit(501, last, `straight-${i}`).off);
      return off.flat().reduce((a, b) => a + b, 0) / off.flat().length;
    };
    expect(spreadOf("S16") / spreadOf("miss")).toBeLessThan(0.9);
  });

  it("throws two darts of a visit at it, and the third where it likes", () => {
    for (let i = 0; i < 10; i++) {
      expect(copiedVisit(501, "S16", `two-${i}`).at16).toEqual([true, true, false]);
    }
    // The HUD stops saying it once they have.
    const copies = (...darts: string[]) => {
      const leg = [GAME_CONTENT.createEffect("copycat")];
      const { state, config } = atOche(play(start(leg), "T20 T20 S5", ...darts));
      return followsAim(state, config);
    };
    expect([copies(), copies("S5"), copies("S5 S5")]).toEqual([true, true, false]);
  });

  it("copies every other visit: once it has, it is wise to the player for the next", () => {
    const seen = (...visits: string[]) => {
      const leg = legAfter("copycat", ...visits);
      return [conditionsOf(leg).rivalAim, ...statusOf("copycat", leg)];
    };
    const round = ["T20 T20 S5", "T19 T19 T19"];
    // Through the player's whole next visit and the rival's after it, whatever the player hits.
    expect(seen(...round)).toEqual([NO_AIM, "Wise to you for a visit"]);
    expect(seen(...round, "T20 T20 S5")).toEqual([NO_AIM, "Wise to you for a visit"]);
    expect(seen(...round, ...round)).toEqual([NO_AIM]);
    expect(seen(...round, ...round, "T20 T20 S5")).toEqual([5, "Their first two at the 5"]);
    // A visit in which there was nothing to copy doesn't count.
    expect(seen("T20 T20 miss", "T19 T19 T19", "T20 T20 S5")).toEqual([
      5,
      "Their first two at the 5",
    ]);
  });

  it.each([
    [501, "S16", true],
    [190, "S16", true],
    // They go out on T20 T18 D18, or set up another finish when they miss.
    [150, "S16", false],
    // T20 T19 D16: at the 16, but of their own accord.
    [149, "S16", false],
    [501, "miss", false],
  ] as const)(
    "with %i left and the player's %s before, is wise to it after: %s",
    (left, last, wise) => {
      expect(copiedVisit(left, last, "copied")).toMatchObject({ winner: null, wise });
    },
  );

  it.each([
    // No finish from 180, so the first dart goes at the 16. From 164 on there is one.
    { name: "their first dart", left: [180, 164, 144], at16: [true, false, false] },
    // The first dart goes for the finish from 170 and hits the single 1. From 169 there is none.
    { name: "their second dart", left: [170, 169, 153], at16: [false, true, false] },
  ])("is wise to it after a visit with only $name at the number", ({ left, at16 }) => {
    // Where their darts land is up to the seed: the first one that leaves these scores.
    const visit = Array.from({ length: 50 }, (_, i) =>
      copiedVisit(left[0] ?? 0, "S16", `copied-${i}`),
    ).find((v) => v.left.join() === left.join());
    expect(visit).toMatchObject({ winner: null, left, at16, wise: true });
  });

  it("isn't wise to it after a visit with only their third dart for score", () => {
    // They try to leave a finish from 170, miss, and with a 5 leave 165, which has none.
    const leg = [GAME_CONTENT.createEffect("copycat")];
    const { state: before, config } = atOche(play(start(leg, 170), "miss miss S16", "miss S5"));
    const idle = { aim: null, breathe: false, throw: false };
    const rng = createRng("third");
    let state = before;
    for (let i = 0; i < 2000 && currentLeg(state.match).visits.length === 1; i++) {
      state = stepPlay(state, config, idle, 1000 / 60, rng).state;
    }
    const visit = currentLeg(state.match).visits.at(-1);
    expect(visit?.player).toBe(1);
    expect(visit?.darts.map((d) => d.scoreBefore)).toEqual([170, 170, 165]);
    // Theirs is the number they would have thrown at with the first two.
    expect(state.darts.at(-1)?.reticle).not.toEqual(BEDS.find((t) => t.label === "T16")?.aim);
    expect((state.effects.copycat as CopycatState).last).toBe(16);
  });

  it("says where they are going only while they play for score", () => {
    // Off a finish they go for the 5 the player left them, and once they can finish, for that.
    const follows = (startScore: number, ...visits: string[]) => {
      const { state, config } = atOche(
        play(start([GAME_CONTENT.createEffect("copycat")], startScore), ...visits),
      );
      return followsAim(state, config);
    };
    expect(follows(501, "T20 T20 S5")).toBe(true);
    expect(follows(501, "T20 T20 miss")).toBe(false);
    expect(follows(100, "S20 S20 S5")).toBe(false);
    // The same while the player still throws, for the rival's next visit.
    expect(follows(501, "T20 T20 miss", "S1 S1 S1", "S5")).toBe(true);
    expect(follows(181, "S20 S20 miss", "T20 T20 S5", "S5")).toBe(false);
    const leg = legAfter("copycat", "T20 T20 S5");
    expect(statusOf("copycat", leg, false)).toEqual([]);
    expect(quirkDescription(GAME_CONTENT.get("copycat"))).toMatch(/when scoring, .*straighter/);
  });

  it("says it at the oche as it is, all through a leg", { timeout: 60_000 }, () => {
    const session = resumeRunSession(
      { run: runAgainst("copycat"), leg: null },
      { ladder: PLACEHOLDER_LADDER },
    );
    const said: number[] = [];
    const quiet: number[] = [];
    while (session.leg === 0 && !session.between) {
      autoplay(session, 20, 1000 / 60);
      if (session.state.phase !== "aiming") continue;
      const left = currentLeg(session.state.match).scores[1] ?? 0;
      (session.quirkNow.length > 0 ? said : quiet).push(left);
    }
    expect(said.length).toBeGreaterThan(0);
    expect(Math.min(...said)).toBeGreaterThan(130);
    expect(quiet.length).toBeGreaterThan(0);
  });
});

describe("the unlucky number", () => {
  it("throws them wide for one visit, after a dart in any ring of the 13", () => {
    const wide = (...visits: string[]) =>
      conditionsOf(legAfter("unlucky-number", ...visits)).rivalScatter;
    expect(wide("T20 T20 T20")).toBe(1);
    for (const hit of ["S13", "D13", "T13"]) expect(wide(`T20 ${hit} T20`)).toBe(1.6);
    // Through their visit, and not a dart longer.
    expect(wide("S13 T20 T20", "T20 T20")).toBe(1.6);
    expect(wide("S13 T20 T20", "T20 T20 T20")).toBe(1);
    // Their own 13 doesn't bother them.
    expect(wide("T20 T20 T20", "S13 S13")).toBe(1);
  });
});

describe("the one who shuts up shop", () => {
  it("shuts a number the player hits twice in a visit for the player's next, and opens it after", () => {
    const twice = legAfter("shuts-number", "T20 S20 T19");
    expect(scoreOf(twice, 0, "T20")).toBe(0);
    expect(scoreOf(twice, 0, "S20")).toBe(0);
    expect(scoreOf(twice, 0, "T19")).toBe(57);
    // Never for the rival.
    expect(scoreOf(twice, 1, "T20")).toBe(60);
    expect(shutOf("shuts-number", twice)).toEqual([20]);
    expect(shutOf("shuts-number", twice, false)).toEqual([]);
    expect(statusOf("shuts-number", twice)).toEqual(["The 20 is shut"]);
    const next = play(twice, "T20 T20 T20", "T19 T18 T17");
    expect(scoreOf(next, 0, "T20")).toBe(60);
    // Once each, or into the bull, shuts nothing.
    expect(shutOf("shuts-number", legAfter("shuts-number", "T20 T19 T18"))).toEqual([]);
    expect(shutOf("shuts-number", legAfter("shuts-number", "Bull Bull Bull"))).toEqual([]);
  });

  it("counts a dart in the shut number as a miss: no points, no pay, and no finish", () => {
    const { pipeline, states } = legAfter("shuts-number", "S20 S20 S1");
    const scored = pipeline.score(bed("D20"), states, dart(0, 40));
    expect(scored).toMatchObject({ hit: { ring: "miss", segment: null, score: 0 } });
    expect(scored.canFinish).toBe(false);
  });

  it("finds every number hit twice", () => {
    const hits = (labels: string) => labels.split(" ").map((l) => ({ hit: bed(l) }));
    expect(crowded(hits("S20 T20 S5"))).toEqual([20]);
    expect(crowded(hits("S20 T5 S5"))).toEqual([5]);
    expect(crowded(hits("S20 S1 S5"))).toEqual([]);
    expect(crowded(hits("S20 S5 S5 S20 S20"))).toEqual([5, 20]);
    expect(crowded(hits("S20 S20 S5"), 3)).toEqual([]);
  });

  it("shuts both numbers of a visit of four darts with two pairs", () => {
    const effects = ["spare-flight", "shuts-number"].map((id) => GAME_CONTENT.createEffect(id));
    const leg = play(start(effects), "T20 S20 T19 S19");
    expect(currentLeg(leg.match).visits[0]?.darts).toHaveLength(4);
    expect(shutOf("shuts-number", leg)).toEqual([20, 19]);
    expect([scoreOf(leg, 0, "T20"), scoreOf(leg, 0, "T19"), scoreOf(leg, 0, "T18")]).toEqual([
      0, 0, 54,
    ]);
    expect(statusOf("shuts-number", leg)).toEqual(["The 20 and the 19 are shut"]);
  });
});

describe("the same old double", () => {
  it("finishes on the 16 alone while there is enough left, and not after the player hits it", () => {
    const finishes = (leg: Leg, player: 0 | 1, remaining: number): string[] =>
      BEDS.filter(
        ({ hit }) =>
          (hit.ring === "double" || hit.ring === "bull") &&
          hit.score === remaining &&
          leg.pipeline.score(hit, leg.states, dart(player, remaining)).canFinish,
      ).map((t) => t.label);
    const calm = legAfter("same-old-double");
    expect(finishes(calm, 1, 32)).toEqual(["D16"]);
    for (const left of [40, 36, 34, 50]) expect(finishes(calm, 1, left), `${left}`).toEqual([]);
    // With less than that left, any double will do, so they are never stuck.
    for (let n = 1; n < 16; n++) expect(finishes(calm, 1, 2 * n)).toEqual([`D${n}`]);
    // The player finishes on whatever they like, before and after.
    const hit = legAfter("same-old-double", "T20 S16 T20");
    for (const leg of [calm, hit]) {
      expect(finishes(leg, 0, 40)).toEqual(["D20"]);
      expect(finishes(leg, 0, 32)).toEqual(["D16"]);
    }
    for (let left = 2; left <= 50; left++) expect(finishes(hit, 1, left)).toEqual([]);
    expect(statusOf("same-old-double", hit)).toEqual(["Put off: no finish"]);
    // For their next visit only, and not twice running: they are braced through the one after.
    const braced = play(hit, "T20 T20 T20");
    expect(finishes(braced, 1, 32)).toEqual(["D16"]);
    expect(statusOf("same-old-double", braced)).toEqual(["Braced for a visit"]);
    const again = play(braced, "S16 S16 S16");
    expect(finishes(again, 1, 32)).toEqual(["D16"]);
    const over = play(again, "T20 T20 T20");
    expect(statusOf("same-old-double", over)).toEqual([]);
    expect(finishes(play(over, "S16 T20 T20"), 1, 32)).toEqual([]);
  });
});

const scatterOf = (id: string, ...visits: string[]) =>
  conditionsOf(legAfter(id, ...visits)).rivalScatter;

describe("the one who needs quiet", () => {
  it("throws wide for a visit after a visit that ends on a double or either bull", () => {
    const wide = (...visits: string[]) => scatterOf("quiet-please", ...visits) > 1;
    for (const last of ["D5", "Bull", "25"]) expect(wide(`T20 T20 ${last}`), last).toBe(true);
    for (const last of ["T20", "S20", "miss"]) expect(wide(`Bull D5 ${last}`), last).toBe(false);
    // Not before the visit is over, through the whole of theirs, and not a dart longer.
    expect(wide("T20 Bull")).toBe(false);
    expect(wide("T20 T20 Bull", "T20 T20")).toBe(true);
    expect(wide("T20 T20 Bull", "T20 T20 Bull")).toBe(false);
    expect(statusOf("quiet-please", legAfter("quiet-please", "S1 S1 Bull"))).toEqual([
      "Put off for a visit",
    ]);
  });
});

describe("the one with the window open", () => {
  const { amplitudeMm } = DEFAULT_THROW_PARAMS.sway;
  /** How much wider the player's hand sways for the wind. */
  const windOf = (...visits: string[]) => {
    const { pipeline, states } = legAfter("ill-wind", ...visits);
    return pipeline.throwParams(DEFAULT_THROW_PARAMS, states, null).sway.amplitudeMm / amplitudeMm;
  };
  const { calm = 0, rest = 0, cap = 0 } = GAME_CONTENT.get("ill-wind").effect.numbers;
  /** `n` rounds without a bull. */
  const rounds = (n: number) => Array.from({ length: n }, () => ["S20 S20 S20", "S1 S1 S1"]).flat();
  const statusAfter = (...visits: string[]) =>
    statusOf("ill-wind", legAfter("ill-wind", ...visits));

  it("stays calm for the visits on the card, then blows harder after every visit, up to a gale", () => {
    const winds = Array.from({ length: calm + cap + 2 }, (_, n) => windOf(...rounds(n)));
    for (const wind of winds.slice(0, calm)) expect(wind).toBe(1);
    for (let n = calm; n < calm + cap; n++) expect(winds[n]).toBeGreaterThan(winds[n - 1] ?? 0);
    expect(new Set(winds.slice(calm + cap - 1)).size).toBe(1);
    // Nothing to say while it is calm, so a squarer window shows what to do about it (`quirk.css`).
    expect(statusAfter(...rounds(calm - 1))).toEqual([]);
    expect(statusAfter(...rounds(calm))).toEqual(["A draught: your aim sways"]);
  });

  it("is shut by a dart in either bull for as many visits as its card says, and starts over", () => {
    for (const bull of ["Bull", "25"]) {
      const shut = [...rounds(calm + 1), `${bull} S20 S20`, "S1 S1 S1"];
      for (let n = 0; n < rest; n++) expect(windOf(...shut, ...rounds(n)), `${n}`).toBe(1);
      expect(statusAfter(...shut)).toEqual([]);
      expect(windOf(...shut, ...rounds(rest))).toBe(windOf(...rounds(calm)));
    }
    // The rival's bull shuts nothing.
    expect(windOf(...rounds(calm - 1), "S20 S20 S20", "Bull Bull Bull")).toBe(
      windOf(...rounds(calm)),
    );
  });

  it("drops with the visit, not under the reticle, and says so", () => {
    const { pipeline, states } = legAfter("ill-wind", ...rounds(calm), "Bull");
    const before = legAfter("ill-wind", ...rounds(calm)).states;
    const now = pipeline.throwParams(DEFAULT_THROW_PARAMS, states, null, undefined, 0, before);
    expect(now.sway.amplitudeMm / amplitudeMm).toBe(windOf(...rounds(calm)));
    // The darts left in the visit still sway, so the window can't be shut yet.
    const says = (was: EffectStates, is: EffectStates) =>
      quirkStatus(GAME_CONTENT.get("ill-wind"), was["ill-wind"] ?? null, is["ill-wind"] ?? null, {
        follows: false,
        lostMs: 0,
        headStart: 0,
      });
    expect(says(before, states)).toEqual(["Shut from your next visit"]);
    expect(says(states, states)).toEqual([]);
    // A bull while it is calm has nothing to shut.
    const early = legAfter("ill-wind", ...rounds(calm - 1));
    expect(says(early.states, play(early, "Bull").states)).toEqual([]);
  });
});

describe("the one who has seen it before", () => {
  it("settles on a number hit twice, and is thrown by a visit all round the board", () => {
    const scatter = (...visits: string[]) => scatterOf("seen-it-before", ...visits);
    expect(scatter("T20 S20 T19")).toBeLessThan(1);
    expect(scatter("Bull 25 T19")).toBeLessThan(1);
    expect(scatter("T20 T19 T18")).toBeGreaterThan(1);
    expect(scatter("T20 T19 Bull")).toBeGreaterThan(1);
    // A miss is no number: neither the same nor another.
    expect(scatter("T20 T19 miss")).toBe(1);
    expect(scatter("miss miss T19")).toBe(1);
    // For their next visit only.
    expect(scatter("T20 T19 T18", "S1 S1")).toBeGreaterThan(1);
    expect(scatter("T20 T19 T18", "S1 S1 S1")).toBe(1);
  });
});

describe("the one with a double booked", () => {
  it("lets double 20 score for the player and not finish, and the rival finish as ever", () => {
    const { pipeline, states } = legAfter("shuts-double");
    const shut = pipeline.score(bed("D20"), states, dart(0, 40));
    expect([shut.hit.score, shut.canFinish]).toEqual([40, false]);
    expect(pipeline.score(bed("D20"), states, dart(1, 40)).canFinish).toBe(true);
    for (const other of ["D16", "D10", "Bull"]) {
      expect(pipeline.score(bed(other), states, dart(0, 40)).canFinish, other).toBe(true);
    }
    const def = GAME_CONTENT.get("shuts-double");
    expect(shutDoubles(def)).toEqual([20]);
    expect(shutDoubles(def, def.effect.numbers, false)).toEqual([]);
    expect(shutDoubles(GAME_CONTENT.get("copycat"))).toEqual([]);
  });

  it("leaves the player a way out of every score there is one for without it", () => {
    for (const upgrades of builds(8)) {
      const plain = createPipeline(upgrades);
      const pipeline = createPipeline([...upgrades, GAME_CONTENT.createEffect("shuts-double")]);
      expect(deadEnds(pipeline, pipeline.initialStates(), 0)).toEqual(
        deadEnds(plain, plain.initialStates(), 0),
      );
    }
  });
});

describe("the strengths", () => {
  const round = ["S20 S20 S20", "S20 S20 S20"];
  const rounds = (n: number) => Array.from({ length: n }, () => round).flat();

  it("Slow Starter: wide for three visits, and better than their average after", () => {
    const by = [0, 1, 2, 3, 4].map((n) => scatterOf("slow-starter", ...rounds(n)));
    for (const early of by.slice(0, 3)) expect(early).toBeGreaterThan(1);
    for (const late of by.slice(3)) expect(late).toBeLessThan(1);
  });

  it("Warms Up: a little better after every visit, down to a floor", () => {
    const by = Array.from({ length: 12 }, (_, n) => scatterOf("warms-up", ...rounds(n)));
    expect(by[0]).toBeGreaterThan(1);
    for (let n = 1; n < 6; n++) expect(by[n]).toBeLessThan(by[n - 1] ?? 0);
    expect(by[11]).toBe(by[10]);
    expect(by[11]).toBeLessThan(1);
  });

  it("Easily Rattled: wide for a visit after 100 on the bare board", () => {
    const wide = (...visits: string[]) => scatterOf("rattled", ...visits) > 1;
    expect(wide("T20 S20 S20")).toBe(true);
    expect(wide("T20 S20 S19")).toBe(false);
    expect(wide("T20 S20 S20", "S1 S1 S1")).toBe(false);
    // As its card says, a bust of as much doesn't: here 160 from 150.
    const bust = play(start([GAME_CONTENT.createEffect("rattled")], 150), "T20 T20 D20");
    expect(currentLeg(bust.match).visits[0]?.bust).not.toBeNull();
    expect(conditionsOf(bust).rivalScatter).toBe(1);
    expect(quirkDescription(GAME_CONTENT.get("rattled"))).toMatch(/100 or more without a bust/);
    // What the player's upgrades add doesn't count.
    const double: Effect = {
      id: "twice",
      priority: 1,
      initialState: null,
      scoreHit: (s) => ({ ...s, hit: { ...s.hit, score: 2 * s.hit.score } }),
    };
    const leg = play(start([double, GAME_CONTENT.createEffect("rattled")]), "S20 S20 S20");
    expect(currentLeg(leg.match).visits[0]?.scored).toBe(120);
    expect(conditionsOf(leg).rivalScatter).toBe(1);
  });

  it("Closer: better from the visit they start on 170 or less", () => {
    const at = (startScore: number) =>
      conditionsOf(
        play(start([GAME_CONTENT.createEffect("closer")], startScore), "S1 S1 S1", "T20 T20 T20"),
      ).rivalScatter;
    expect(at(351)).toBe(1);
    expect(at(350)).toBeLessThan(1);
  });

  it("Front Runner: better ahead and worse behind, from the first dart of the leg", () => {
    const scatter = (...visits: string[]) => scatterOf("front-runner", ...visits);
    expect(scatter()).toBe(1);
    expect(scatter("S1 S1 S1")).toBeGreaterThan(1);
    expect(scatter("miss miss miss", "S1 S1 S1")).toBeLessThan(1);
    expect(scatter("S1 S1 S1", "S5 S5 S5")).toBeLessThan(1);
    expect(scatter("S5 S5 S5", "S1 S1 S1")).toBeGreaterThan(1);
    expect(scatter("S5 S5 S5", "S5 S5 S5")).toBe(1);
  });

  it("Front Runner: ahead from the start with Head Start", () => {
    const under = (twist: string) => {
      const card = { opponent: "beachcomber", average: 60, checkoutRate: 0.26, gold: 0 };
      const run = startRun("ahead", PLACEHOLDER_LADDER, undefined, GAME_CONTENT);
      const riskier = { ...card, quirk: "front-runner", twist: { id: twist, numbers: {} } };
      const safer = { ...riskier, opponent: "regular", twist: { id: "quiet-night", numbers: {} } };
      const choice = { riskier, safer, picked: "riskier" as const };
      const session = resumeRunSession(
        { run: { ...run, foe: null, choice, deal: null }, leg: null },
        { ladder: PLACEHOLDER_LADDER },
      );
      const { rivalScatter } = conditionsAt(session.state, session.config);
      return { session, rivalScatter };
    };
    const ahead = under("head-start");
    expect(ahead.rivalScatter).toBeLessThan(1);
    expect(ahead.session.quirkNow).toEqual(["Ahead, and enjoying it"]);
    const level = under("long-night");
    expect(level.rivalScatter).toBe(1);
    expect(level.session.quirkNow).toEqual([]);
  });

  it("say what they are doing", () => {
    const says = (id: string, ...visits: string[]) => statusOf(id, legAfter(id, ...visits));
    expect(says("slow-starter")).toEqual(["Still finding the range"]);
    expect(says("slow-starter", ...rounds(3))).toEqual(["Found the range"]);
    expect(says("warms-up")).toEqual(["Still cold"]);
    expect(says("warms-up", ...rounds(5))).toEqual(["Warming up"]);
    expect(says("warms-up", ...rounds(12))).toEqual(["Warm as toast"]);
    expect(says("rattled", "T20 T20 T20")).toEqual(["Rattled for a visit"]);
    expect(says("front-runner", "S5 S5 S5", "S1 S1 S1")).toEqual(["Behind, and minding it"]);
  });
});

describe("what people say about their quirks", () => {
  it("goes with something the HUD says at the end of a visit", () => {
    // Visits that set off every quirk at some point, and leave it alone for long enough at others.
    const quiet = Array.from({ length: 9 }, () => ["S1 S5 S20", "S5 S5 S5"]).flat();
    const visits = [...quiet, "S13 S16 S16", "S5 S5 S5", "Bull 25 T19", "S5 S5 S5"];
    const big = ["T20 T20 T20", "S1 S1 S1", "T20 T19 T18", "S1 S1 S1", "T20 T20 Bull"];
    const finish = ["S1 S1 S1", "T20 T20 T20", "S1 S1 S1", "T20 T20 T20"];
    for (const { quirk, when } of QUIRK_REMARKS) {
      const said = new Set<string>();
      for (const startScore of [100_001, 501]) {
        let leg = start([GAME_CONTENT.createEffect(quirk)], startScore);
        for (const visit of startScore === 501 ? finish : [...visits, ...big]) {
          const before = leg.states;
          leg = play(leg, visit);
          const [was, is] = [before[quirk] ?? null, leg.states[quirk] ?? null];
          const at = { follows: true, lostMs: 0, headStart: 0 };
          for (const line of quirkStatus(GAME_CONTENT.get(quirk), was, is, at)) said.add(line);
        }
      }
      const found = [...said].some((line) => line.startsWith(when));
      expect(found, `${quirk}: "${when}" of ${[...said].join(" | ")}`).toBe(true);
    }
  });
});

describe("a leg with 1 left, brought back from a save", () => {
  const withOne = (quirk: string, startScore: number, ...visits: string[]): Leg => {
    const effects = ["any-way-home", quirk].map((id) => GAME_CONTENT.createEffect(id));
    return play({ ...start(effects, startScore), leaveOne: true }, ...visits);
  };
  const reload = (leg: Leg, config = atOche(leg).config, states = leg.states): PlayState => {
    const saved = JSON.parse(JSON.stringify(snapshotPlay(atOche(leg).state)));
    return restorePlay(config, { ...saved, effects: states, inForce: states });
  };

  it("loads while Shuts Up Shop has the player's 1 shut", () => {
    for (const visits of [["S1 S1 T20"], ["S1 S1 T20", "S5 S5 S5"]]) {
      const leg = withOne("shuts-number", 63, ...visits);
      expect(currentLeg(leg.match).scores[0]).toBe(1);
      expect(shutOf("shuts-number", leg)).toEqual([1]);
      expect(reload(leg)).toEqual(atOche(leg).state);
    }
  });

  it("loads while Same Old Double keeps a rival on 1 from finishing", () => {
    const leg = withOne("same-old-double", 62, "S5 S5 S5", "T20 S1 miss", "S16 miss miss");
    expect(currentLeg(leg.match).scores[1]).toBe(1);
    expect(leg.states["same-old-double"]).toEqual({ on: true });
    expect(reload(leg)).toEqual(atOche(leg).state);
  });

  it("is refused where 1 can never be finished, whatever the habit is doing", () => {
    for (const [quirk, visits, player] of [
      ["shuts-number", ["S1 S1 T20"], 0],
      ["same-old-double", ["S5 S5 S5", "T20 S1 S1", "S16 miss miss"], 1],
    ] as const) {
      const leg = withOne(quirk, 63, ...visits);
      expect(currentLeg(leg.match).scores[player]).toBe(1);
      const plain = atOche(start([GAME_CONTENT.createEffect(quirk)], 63)).config;
      const states = { [quirk]: leg.states[quirk] ?? null };
      expect(() => reload(leg, plain, states)).toThrow(/has 1 left, which no bed of theirs/);
    }
  });
});

describe("a dart that scores nothing with 1 left", () => {
  const onOne = (upgrade: string, quirk: string, startScore: number, ...visits: string[]): Leg => {
    const effects = [upgrade, quirk].map((id) => GAME_CONTENT.createEffect(id));
    return play({ ...start(effects, startScore), leaveOne: true }, ...visits);
  };
  /** The visit in play after the player's darts at these beds, thrown with a still hand. */
  const thrown = (leg: Leg, ...labels: string[]) => {
    const { state: start, config: usual } = atOche(leg);
    const still = { ...DEFAULT_THROW_PARAMS.sway, amplitudeMm: 0 };
    const config = { ...usual, throw: { ...DEFAULT_THROW_PARAMS, sway: still, scatterMm: 0 } };
    const rng = createRng("on-one");
    let state = start;
    for (const label of labels) {
      const aim = label === "miss" ? { x: 0, y: 200 } : BEDS.find((t) => t.label === label)?.aim;
      if (aim === undefined) throw new Error(`no bed ${label}`);
      state = stepPlay(state, config, { aim, breathe: false, throw: true }, 1000 / 60, rng).state;
      for (let t = 0; t < config.flightMs + 20; t += 1000 / 60) {
        const idle = { aim: null, breathe: false, throw: false };
        state = stepPlay(state, config, idle, 1000 / 60, rng).state;
      }
    }
    return { state, config };
  };

  it.each([
    ["any-way-home", "shuts-number", 63, ["S1 S1 T20", "S5 S5 S5"]],
    ["wild-double", "closed-for-inspection", 61, ["T20 miss miss", "S5 S5 S5"]],
  ] as const)("is a miss and no bust under %s and %s", (upgrade, quirk, startScore, visits) => {
    let leg = onOne(upgrade, quirk, startScore, ...visits);
    // The house rule comes round to the 1 in time. Until then both only miss.
    for (let i = 0; i < 4 && !shutOf(quirk, leg).includes(1); i++) {
      leg = play(leg, "miss miss miss", "miss miss miss");
    }
    expect(currentLeg(leg.match).scores[0]).toBe(1);
    expect(shutOf(quirk, leg)).toContain(1);

    const { state, config } = thrown(leg, "miss", "S1");
    const visit = currentLeg(state.match).current;
    expect(visit?.player).toBe(0);
    expect(visit?.darts.map((d) => [d.outcome, d.hit.score, d.scoreAfter])).toEqual([
      ["scored", 0, 1],
      ["scored", 0, 1],
    ]);
    expect(state.phase).toBe("aiming");
    // The crowd takes it for the misses it is.
    const open = thrown(onOne(upgrade, quirk, 100_001), "miss", "miss").state;
    expect(state.economy).toEqual(open.economy);
    // A dart that scores more than the 1 busts as ever.
    const over = STANDARD_ORDER.find((n) => n > 1 && !shutOf(quirk, leg).includes(n));
    const bust = currentLeg(thrown(leg, "miss", `S${over}`).state.match).visits.at(-1);
    expect([bust?.bust, bust?.darts.length]).toEqual(["below-zero", 2]);

    const saved = JSON.parse(JSON.stringify(snapshotPlay(state)));
    expect(saved.actions.at(-1).rules).toEqual({ canLeaveOne: true });
    expect(restorePlay(config, saved)).toEqual(state);
  });

  it("is a miss for a rival whom Same Old Double keeps from finishing too", () => {
    const leg = onOne("any-way-home", "same-old-double", 62, "S5 S5 S5", "T20 S1 miss");
    const off = play(leg, "S16 miss miss");
    expect(off.states["same-old-double"]).toEqual({ on: true });
    const after = play({ ...off, leaveOne: false }, "miss miss miss");
    expect(currentLeg(after.match).scores[1]).toBe(1);
    const visit = currentLeg(after.match).visits.at(-1);
    expect([visit?.player, visit?.bust, visit?.darts.length]).toEqual([1, null, 3]);
  });

  it("lets the rival go for a shut number when every open one would bust", () => {
    const board = createBoardGeometry();
    const shut = (hit: Hit) => ({
      ...scoredHit(hit.segment === 1 ? bed("miss") : hit),
      canFinish: false,
    });
    const scatter = opponentScatter({ average: 60, checkoutRate: 0.3 });
    const { target } = chooseAim(1, 3, board, scatter, shut);
    expect(target.hit.segment).toBe(1);
  });
});

describe("a dart in a shut number", () => {
  it.each([
    ["shuts-number", ["S20 S20 S1", "S1 S1 S1"], "T20"],
    ["closed-for-inspection", [], "T6"],
    ["any-other-business", [], "T6"],
  ] as const)("earns no Spare Flight under %s, and leaves its charge", (quirk, visits, shut) => {
    const effects = ["spare-flight", quirk].map((id) => GAME_CONTENT.createEffect(id));
    // The two visits spend no flight: their last darts miss.
    const calm = visits.map((v) => v.replace(/\S+$/, "miss"));
    const leg = play(start(effects), ...calm);
    expect(leg.states["spare-flight"]).toBe(0);
    const last = { ...dart(0), index: 2 };
    const open = leg.pipeline.score(bed("T5"), leg.states, last);
    expect(open.extraDarts).toBe(1);
    const scored = leg.pipeline.score(bed(shut), leg.states, last);
    expect(scored).toMatchObject({
      hit: { ring: "miss", segment: null, score: 0 },
      canFinish: false,
      forgiveBust: false,
      extraDarts: 0,
    });
    const after = play(leg, `miss miss ${shut}`);
    expect(currentLeg(after.match).current?.player).toBe(1);
    expect(after.states["spare-flight"]).toBe(0);
  });
});

describe("the bosses' house rules", () => {
  it("Last Orders: the rival's trebles take the player's time, and the player's win it back", () => {
    const time = (...visits: string[]) =>
      conditionsOf(legAfter("last-orders", ...visits)).visitTimeMs;
    expect(time()).toBe(VISIT_TIME_MS);
    expect(time("S20 S20 S20", "T20 T19 S20")).toBe(VISIT_TIME_MS - 2000);
    expect(time("S20 S20 S20", "T20 T19 S20", "T20 S20 S20")).toBe(VISIT_TIME_MS - 1000);
    // Never more than the visit had, and never more off than the rule allows.
    expect(time("T20 T20 T20")).toBe(VISIT_TIME_MS);
    const trebles = Array.from({ length: 8 }, () => ["S20 S20 S20", "T20 T20 T20"]).flat();
    expect(time(...trebles)).toBe(VISIT_TIME_MS - 7000);
    expect(statusOf("last-orders", legAfter("last-orders", "S1 S1 S1", "T20 S1 S1"))).toEqual([
      "1 second off your clock",
    ]);
  });

  it("the clock counts every treble, both ways, however little time the leg's hazards leave", () => {
    const id = "last-orders";
    const { pipeline } = legAfter(id);
    // 15 seconds, and what Last Call leaves of them at each of its levels.
    for (const base of [15_000, 12_000, 9600, 7680, 6144]) {
      const time = Array.from({ length: 8 }, (_, taken) => {
        const states = { [id]: { rounds: 9, taken, fed: false } };
        return pipeline.conditions(calmConditions(base), states).visitTimeMs;
      });
      expect(time[0]).toBe(base);
      const steps = time.slice(1).map((t, i) => (time[i] ?? 0) - t);
      for (const step of steps) {
        expect(step, `${base}`).toBeGreaterThan(100);
        expect(step, `${base}`).toBeCloseTo(Math.min(1000, (base - 5000) / 7));
      }
      expect(time[7]).toBeGreaterThanOrEqual(leastVisitMs(3) - 1e-6);
    }
    // A clock below the floor already loses nothing more.
    const spent = { [id]: { rounds: 9, taken: 7, fed: false } };
    expect(pipeline.conditions(calmConditions(4000), spent).visitTimeMs).toBe(4000);
  });

  it("the clock shares out what is above the least time for the player's own darts a visit", () => {
    const id = "last-orders";
    const { pipeline } = legAfter(id);
    for (const darts of [2, 3, 4]) {
      const base = calmConditions(7680, darts);
      const time = Array.from({ length: 8 }, (_, taken) => {
        const states = { [id]: { rounds: 9, taken, fed: false } };
        return pipeline.conditions(base, states).visitTimeMs;
      });
      for (const [i, t] of time.slice(1).entries()) {
        const step = (time[i] ?? 0) - t;
        expect(step, `${darts} darts`).toBeCloseTo((7680 - leastVisitMs(darts)) / 7);
      }
      expect(time[7], `${darts} darts`).toBeCloseTo(leastVisitMs(darts));
    }
  });

  it("the clock says the time really lost", { timeout: 60_000 }, () => {
    const run = { ...runAgainst("last-orders"), hazards: ["last-call"] };
    const session = resumeRunSession({ run, leg: null }, { ladder: PLACEHOLDER_LADDER });
    const lost = new Set<string>();
    while (session.leg === 0 && !session.between) {
      autoplay(session, 20, 1000 / 60);
      if (session.leg !== 0 || session.state.phase !== "aiming") continue;
      const level = hazardLevel(session.state.inForce["last-call"]);
      const without = VISIT_TIME_MS * 0.8 ** level;
      const s =
        Math.round((without - conditionsAt(session.state, session.config).visitTimeMs) / 100) / 10;
      const line = s === 0 ? [] : [`${s === 1 ? "1 second" : `${s} seconds`} off your clock`];
      expect(session.quirkNow).toEqual(line);
      for (const l of line) lost.add(l);
    }
    expect(lost.size).toBeGreaterThan(1);
  });

  it("Closed for Inspection: a quarter is shut for both, and the next one every round", () => {
    let leg = legAfter("closed-for-inspection");
    const seen: number[][] = [];
    for (let round = 0; round < 8; round++) {
      const shut = shutOf("closed-for-inspection", leg);
      expect(shutOf("closed-for-inspection", leg, false)).toEqual(shut);
      expect(statusOf("closed-for-inspection", leg)).toEqual([`Shut: ${shut.join(", ")}`]);
      seen.push([...shut]);
      for (const player of [0, 1] as const) {
        for (const segment of STANDARD_ORDER) {
          for (const [ring, times] of [
            ["S", 1],
            ["D", 2],
            ["T", 3],
          ] as const) {
            expect(scoreOf(leg, player, `${ring}${segment}`)).toBe(
              shut.includes(segment) ? 0 : times * segment,
            );
          }
        }
        expect([scoreOf(leg, player, "25"), scoreOf(leg, player, "Bull")]).toEqual([25, 50]);
      }
      // It moves on after both have thrown, not after the player alone.
      leg = play(leg, "S1 S1 S1");
      expect(shutOf("closed-for-inspection", leg)).toEqual(shut);
      leg = play(leg, "S1 S1 S1");
    }
    // Five neighbours at a time. Every number is shut one round in four, and the 20 not at first.
    for (let at = 0; at < 5; at++) {
      const four = seen.slice(at, at + 4).flat();
      expect(four.sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    }
    expect(seen.slice(0, 3).flat()).not.toContain(20);
  });

  it("Second Helpings: two of the player's darts in one number make the rival's next visit better", () => {
    const scatter = (...visits: string[]) =>
      conditionsOf(legAfter("second-helpings", ...visits)).rivalScatter;
    expect(scatter("T20 T19 T18")).toBe(1);
    expect(scatter("T20 T20 S5")).toBeLessThan(1);
    expect(scatter("T20 T20 S5", "T20 T20")).toBeLessThan(1);
    expect(scatter("T20 T20 S5", "T20 T20 T20")).toBe(1);
    // Two trips to the bull feed nobody: it is no number.
    expect(scatter("Bull Bull S5")).toBe(1);
    expect(statusOf("second-helpings", legAfter("second-helpings", "T20 T20 S5"))).toEqual([
      "Well fed: throws far better",
    ]);
  });

  it("Any Other Business: brings the three back one after another", () => {
    const round = ["T20 T20 S1", "T19 T19 S1"];
    const at = (rounds: number, ...more: string[]) =>
      legAfter(
        "any-other-business",
        ...Array.from({ length: rounds }, () => round).flat(),
        ...more,
      );
    const doing = (rounds: number) => {
      const leg = at(rounds);
      const shut = shutOf("any-other-business", leg);
      const open = STANDARD_ORDER.find((n) => !shut.includes(n));
      return {
        shut: shut.length > 0,
        fed: conditionsOf(at(rounds, `S${open} S${open} miss`)).rivalScatter < 1,
        // The clock moves with the rival's trebles of the round that is on.
        clock: conditionsOf(at(rounds, "S2 S3 S5", "T1 T11 T14")).visitTimeMs < VISIT_TIME_MS,
      };
    };
    expect(doing(0)).toEqual({ shut: true, fed: false, clock: false });
    expect(doing(1)).toEqual({ shut: true, fed: true, clock: false });
    expect(doing(2)).toEqual({ shut: true, fed: true, clock: true });
    expect(doing(3)).toEqual({ shut: true, fed: true, clock: true });
    expect(quirkDetail(GAME_CONTENT.get("any-other-business"))).toBe(
      "First a quarter of the board shuts, then two darts in a number feed your rival, then trebles move your clock",
    );
  });
});

describe("every quirk", () => {
  it("says what it is and what to do in words, with nothing but its own numbers", () => {
    for (const def of QUIRK_CONTENT) {
      expect(def.description, def.id).toMatch(/^[A-Z].*[.]$/);
      // A description holds no number of its own: they are filled in, and so follow the data.
      expect(def.description, def.id).not.toMatch(/\d/);
      expect(quirkDescription(def), def.id).not.toMatch(/[{}]|undefined/);
      expect(quirkDetail(def), def.id).not.toBe(def.description);
    }
    expect(quirkDetail(GAME_CONTENT.get("unlucky-number"))).toBe("Put a dart in the 13");
    expect(quirkDetail(GAME_CONTENT.get("last-orders"))).toBe(
      "Up to 1 second a treble, 7 seconds in all",
    );
    // The two whose number is the whole point name it on the card.
    expect(quirkDescription(GAME_CONTENT.get("unlucky-number"))).toBe(
      "Goes to pieces for a visit when you hit the unlucky 13.",
    );
    expect(quirkDescription(GAME_CONTENT.get("same-old-double"))).toBe(
      "Holds out for double 16. Hit that number, and there's no finish next visit. Not twice running.",
    );
  });

  it("starts each leg from nothing", () => {
    // A double that is booked is booked all along: there is nothing to keep.
    for (const { id } of QUIRK_CONTENT.filter((d) => d.id !== "shuts-double")) {
      const effect = GAME_CONTENT.createEffect(id);
      // A visit that every quirk minds, with the rival on 170.
      const leg = play(start([effect], 350), "T20 T20 S16", "T20 T20 T20", "T13 T13 D16");
      const { states } = leg;
      expect(states[id], id).not.toEqual(effect.initialState);
      const env = { state: states[id] ?? null, rng: createRng("end"), owner: 0 };
      expect(effect.onLegEnd?.({ winner: 0 } as never, env), id).toEqual(effect.initialState);
    }
  });

  it("loads the visits in which a habit rests, as they were", { timeout: 60_000 }, () => {
    /** The states of a leg against `quirk`, played with every third dart at the 16, each loaded back. */
    const statesOf = (quirk: string): { state: string; after: string | null }[] => {
      const options = { ladder: PLACEHOLDER_LADDER };
      const session = resumeRunSession({ run: runAgainst(quirk), leg: null }, options);
      const seen: { state: string; after: string | null }[] = [];
      while (session.leg === 0 && !session.between) {
        const { state } = session;
        const input = autoplayInput(session);
        const at16 = input.aim !== null && state.darts.length === 2;
        session.step({ ...input, aim: at16 ? { x: -105, y: -76 } : input.aim }, 1000 / 60);
        const save = session.save();
        const now = JSON.stringify(save.leg?.play.effects[quirk]);
        if (save.leg === null || now === seen.at(-1)?.state) continue;
        const loaded = resumeRunSession(
          decodeRunSave(encodeRunSave(save), PLACEHOLDER_LADDER),
          options,
        );
        expect(loaded.save()).toEqual(save);
        const mine = currentLeg(session.state.match).visits.filter((v) => v.player === 0);
        seen.push({ state: now, after: mine.at(-1)?.darts.at(-1)?.hit.ring ?? null });
      }
      return seen;
    };
    const copycat = statesOf("copycat");
    expect(copycat.map((s) => s.state)).toContain('{"last":-1}');
    // Over it, with nothing copied yet, though the player's last dart hit a number.
    expect(copycat).toContainEqual({ state: '{"last":0}', after: "single" });
    expect(statesOf("same-old-double").map((s) => s.state)).toContain('{"on":"braced"}');
  });

  it("refuses a saved state its leg's darts couldn't have left", () => {
    const refuse = (id: string, state: unknown, visits: string[], message: RegExp) => {
      const { match } = legAfter(id, ...visits);
      const { visits: done, current } = currentLeg(match);
      const [mine, rival] = [0, 1].map((player) => ({
        visits: done.filter((v) => v.player === player),
        darts: current?.player === player ? current.darts : [],
      }));
      const leg = { ...mine, rival };
      const check = GAME_CONTENT.createEffect(id).assertState;
      expect(() => check?.(state as never, leg as never), id).toThrow(message);
    };
    refuse("copycat", { last: 5 }, ["T20"], /last must be 20: 5/);
    refuse("copycat", { last: 20, extra: 1 }, ["T20"], /extra isn't a field/);
    // Nobody is wise, or braced, before they have thrown a visit.
    refuse("copycat", { last: WISE }, ["T20"], /last must be 20: -1/);
    refuse("copycat", { last: 5 }, ["T20 T20 T20", "S5 S5 S5"], /last must be 20: 5/);
    refuse("unlucky-number", { on: true }, ["T20 T20 T20"], /needs a dart in the 13/);
    refuse("unlucky-number", { on: 1 }, ["S13"], /true or false/);
    refuse("shuts-number", { shut: [5] }, ["T20 T20 S5"], /shut must be \[20\]: \[5\]/);
    refuse("shuts-number", { shut: [] }, ["T20 T20 S5"], /shut must be \[20\]: \[\]/);
    refuse("quiet-please", { on: true }, ["T20 T20 T20"], /needs a visit/);
    const { calm = 0, rest = 0 } = GAME_CONTENT.get("ill-wind").effect.numbers;
    const level = (visits: number) => new RegExp(`level must be ${1 - visits}: 1`);
    refuse("ill-wind", { level: 1 }, [], level(calm));
    refuse("ill-wind", { level: 1 }, ["S1 S1 S1", "S1 S1 S1", "Bull"], level(rest));
    refuse("seen-it-before", { mood: "thrown" }, ["T20 T20 T19"], /no visit left the mood/);
    refuse("seen-it-before", { mood: "glum" }, ["T20 T20 T19"], /no visit left the mood glum/);
    refuse("slow-starter", { visits: 1 }, ["S1 S1 S1"], /visits must be 0: 1/);
    refuse("warms-up", { visits: 0 }, ["S1 S1 S1", "S1 S1 S1"], /visits must be 1: 0/);
    refuse("rattled", { on: true }, ["S20 S20 S20"], /needs a visit/);
    refuse("closer", { on: true }, ["S1 S1 S1", "S1 S1 S1"], /on doesn't fit/);
    refuse("front-runner", { gained: 0 }, ["S1 S1 S1"], /gained must be -3: 0/);
    refuse("same-old-double", { on: true }, ["T20"], /needs a dart in the 16/);
    refuse("same-old-double", { on: "braced" }, ["S16"], /before their first visit/);
    refuse("same-old-double", { on: "maybe" }, ["S16"], /true, false or braced/);
    // The rounds are the rival's visits, and the clock has lost no more than their trebles took.
    const round = ["T20 T19 S1", "T20 S1 S1"];
    for (const rounds of [-1, 0, 2, 1.5]) {
      refuse("last-orders", { rounds, taken: 0, fed: false }, round, /rounds must be 1/);
    }
    refuse("last-orders", { rounds: 1, taken: 2, fed: false }, round, /taken must be/);
    refuse("any-other-business", { rounds: 1, taken: 1, fed: false }, round, /taken must be/);
    refuse("any-other-business", { rounds: 0, taken: 0, fed: true }, ["T20 T20 S1"], /round 2/);
    refuse("second-helpings", { rounds: 0, taken: 0, fed: true }, ["T20 S1 S5"], /two|2 darts/);
    refuse("second-helpings", { rounds: 0, taken: 0 }, [], /has no fed/);
    refuse("last-orders", null, [], /must be an object/);
  });
});

/** A run at its first leg, against somebody of the venue's with `quirk`. */
function runAgainst(quirk: string): RunState {
  const foe = { opponent: "regular", average: 60, checkoutRate: 0.25, quirk, gold: 0 };
  return { ...startRun("against", PLACEHOLDER_LADDER), hazards: [], foe, choice: null, deal: null };
}

/** Sets of upgrades as full as a dart case gets, each at its top level, and none at all. */
function builds(count: number): Effect[][] {
  const rng = createRng("quirk-builds");
  const sets = Array.from({ length: count }, () => {
    const pool = UPGRADE_CONTENT.map((d) => d.id);
    const ids = Array.from(
      { length: PLAIN_GEAR.slots },
      () => pool.splice(rng.int(0, pool.length - 1), 1)[0] ?? "",
    );
    const levels = Object.fromEntries(
      ids.map((id) => [id, maxLevel(GAME_CONTENT.get(id))] as const).filter(([, l]) => l > 1),
    );
    return [...ownedEffects({ upgrades: ids, levels }, GAME_CONTENT)];
  });
  return [[], ...sets];
}

/** The scores up to 170 that `player` can't finish from, with the states as they are. */
function deadEnds(pipeline: EffectPipeline, states: EffectStates, player: 0 | 1): number[] {
  const open = new Set<number>();
  const dead: number[] = [];
  for (let left = 2; left <= 170; left++) {
    const ok = HITS.some((hit) => {
      const scored = pipeline.score(hit, states, dart(player, left));
      const next = left - scored.hit.score;
      return scored.hit.score > 0 && (next === 0 ? scored.canFinish : open.has(next));
    });
    if (ok) open.add(left);
    else dead.push(left);
  }
  return dead;
}

describe("no quirk makes a leg impossible", () => {
  const RULES = QUIRK_CONTENT.filter((d) => d.kind === "rule").map((d) => d.id);

  it("leaves every score the upgrades can finish a way out in this round or the next", () => {
    for (const upgrades of builds(8)) {
      const plain = createPipeline(upgrades);
      const without = deadEnds(plain, plain.initialStates(), 0);
      for (const id of ["closed-for-inspection", "any-other-business"]) {
        const pipeline = createPipeline([...upgrades, GAME_CONTENT.createEffect(id)]);
        const initial = pipeline.initialStates();
        const dead = Array.from({ length: 4 }, (_, i) =>
          deadEnds(pipeline, { ...initial, [id]: { rounds: 4 + i, taken: 0, fed: false } }, 0),
        );
        dead.forEach((scores, i) => {
          // What one round leaves no way out of, the next has one for. A dart in a shut number costs nothing.
          const next = dead[(i + 1) % 4] ?? [];
          expect(
            scores.filter((s) => next.includes(s) && !without.includes(s)),
            `${id}, round ${5 + i}`,
          ).toEqual([]);
        });
      }
    }
  });

  it("leaves the rival a way to finish, under any twist", () => {
    const twists = GAME_CONTENT.ofKind("twist").map((d) => d.id);
    for (const { id } of QUIRK_CONTENT.filter((d) => d.kind !== "rule")) {
      for (const twist of twists) {
        const pipeline = createPipeline([twist, id].map((e) => GAME_CONTENT.createEffect(e)));
        expect(deadEnds(pipeline, pipeline.initialStates(), 1), `${id}, ${twist}`).toEqual([]);
      }
    }
  });

  it("leaves the player time to throw, with every upgrade, hazard and twist that touches the clock", () => {
    const hazards = PLACEHOLDER_LADDER.venues.flatMap((v) =>
      (v.hazards?.pool ?? []).map((id) => {
        const cap = v.hazards?.maxLevel ?? 0;
        return { effect: GAME_CONTENT.createEffect(id, id, { cap }), cap };
      }),
    );
    for (const id of RULES) {
      for (const upgrades of builds(8)) {
        for (const { effect, cap } of hazards) {
          const rule = GAME_CONTENT.createEffect(id);
          const pipeline = createPipeline([...upgrades, effect, rule]);
          let deep = effect.initialState;
          for (let i = 0; i < cap * 20; i++) {
            const env = { state: deep as never, rng: createRng("deep"), owner: 0 };
            deep = effect.onVisitEnd?.({ player: 0, darts: [] } as never, env) ?? deep;
          }
          const states = {
            ...pipeline.initialStates(),
            [effect.id]: deep,
            [id]: { rounds: 30, taken: 7, fed: true },
          };
          const { visitTimeMs, rivalScatter } = conditionsOf({ pipeline, states } as Leg);
          expect(visitTimeMs, `${id}, ${effect.id}`).toBeGreaterThanOrEqual(leastVisitMs(3));
          expect(rivalScatter).toBeGreaterThan(0.5);
        }
      }
    }
  });

  it.each([2, 5, 8, 12])(
    "plays the boss of leg %i to its end, with saves on the way",
    {
      timeout: 60_000,
    },
    (leg) => {
      const won = { won: true, darts: 15, scored: 501, bestVisit: 140, checkout: 40, tally: null };
      for (const seed of ["boss-a", "boss-b"]) {
        const run: RunState = {
          ...startRun(seed, PLACEHOLDER_LADDER),
          leg,
          results: Array.from({ length: leg }, (_, i) => ({ leg: i, ...won })),
          ...dealLeg(PLACEHOLDER_LADDER, GAME_CONTENT, seed, leg),
        };
        let session = resumeRunSession({ run, leg: null }, { ladder: PLACEHOLDER_LADDER });
        expect(session.quirk?.rule).toBe(true);
        for (let i = 0; i < 400 && !session.between && session.run.status === "playing"; i++) {
          autoplay(session, 150, 1000 / 60);
          if (session.run.leg !== leg) break;
          const text = encodeRunSave(session.save());
          const again = resumeRunSession(decodeRunSave(text, PLACEHOLDER_LADDER), {
            ladder: PLACEHOLDER_LADDER,
          });
          expect(encodeRunSave(again.save())).toBe(text);
          session = again;
        }
        expect(session.run.results.length).toBeGreaterThan(leg);
      }
    },
  );
});
