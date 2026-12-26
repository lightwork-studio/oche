import { describe, expect, it } from "vitest";
import type { Hit } from "../core/board/hit-test";
import { type MatchConfig, type MatchState, reduce, replay } from "../core/match/match";
import type { DartRules } from "../core/match/rules";
import { DEFAULT_OPPONENT, HUMAN_SEAT, type PlayEvent } from "../core/play/play";
import { createRng } from "../core/rng";
import {
  applyCues,
  CALLOUT_MS,
  type CalloutTone,
  CROWD_REACTIONS,
  type Cues,
  calledInVisit,
  calledTotal,
  calloutView,
  cuesFor,
  frozen,
  GOLD_FLOAT_MS,
  goldView,
  HIT_STOP_MS,
  JUICE_START,
  type JuiceState,
  MAXIMUM_TEXT,
  NO_CUES,
  SHAKE_MS,
  SHAKE_RAD,
  shakeOffset,
  stepJuice,
} from "./juice";

const STEP = 1000 / 60;
const SEATS = [HUMAN_SEAT, DEFAULT_OPPONENT];

/** A dart in the usual notation: T20, D16, S5, 25, BULL, MISS. */
function hit(code: string): Hit {
  if (code === "MISS") return { ring: "miss", segment: null, score: 0 };
  if (code === "BULL") return { ring: "bull", segment: null, score: 50 };
  if (code === "25") return { ring: "outer-bull", segment: null, score: 25 };
  const segment = Number(code.slice(1));
  const rings = { S: ["single", 1], D: ["double", 2], T: ["treble", 3] } as const;
  const bed = rings[code[0] as keyof typeof rings];
  if (bed === undefined || !(segment >= 1 && segment <= 20)) throw new Error(`no bed ${code}`);
  return { ring: bed[0], segment, score: segment * bed[1] };
}

/**
 * A match where `history` has been thrown, and a function that throws one more dart and returns
 * the events of that step, as the leg reports them when the dart lands.
 */
function match(history: string[], options: Partial<MatchConfig> = {}) {
  let state: MatchState = replay(options, history.map(hit)).state;
  // `worth` is what an upgrade makes the dart score, if not what its bed does.
  return (code: string, worth = hit(code).score, rules: Partial<DartRules> = {}): PlayEvent[] => {
    const step = reduce(state, { type: "throw", hit: { ...hit(code), score: worth }, rules });
    state = step.state;
    const dart = { reticle: { x: 0, y: 0 }, landing: { x: 0, y: 0 }, turnDeg: 0, hit: hit(code) };
    return [
      {
        type: "landed",
        dart: { ...dart, points: null, stuck: true, outcome: null, timedOut: false },
        match: step.events,
        rewards: [],
      },
    ];
  };
}

const at = (cues: Cues) => ({
  sounds: cues.sounds.map((s) => s.name),
  callout: cues.callout?.text ?? null,
  hitStopMs: cues.hitStopMs,
});

describe("cues from match events", () => {
  it("thunks every dart that lands, by ring and place in the visit, and shakes by ring", () => {
    const throwDart = match([]);
    const first = cuesFor(throwDart("S20"), SEATS);
    expect(first.sounds).toEqual([{ name: "thunk", ring: "single", dart: 0 }]);
    expect(first).toMatchObject({ callout: null, hitStopMs: 0, shake: 1 });
    expect(cuesFor(throwDart("D5"), SEATS)).toMatchObject({
      sounds: [{ name: "thunk", ring: "double", dart: 1 }],
      callout: null,
      hitStopMs: 0,
    });
    const miss = cuesFor(throwDart("MISS"), SEATS);
    expect(miss.sounds).toEqual([{ name: "thunk", ring: "miss", dart: 2, surface: "wood" }]);
    expect(miss.shake).toBeLessThan(first.shake);
  });

  it("calls a treble and the bull, with a hit-stop, for either player", () => {
    const throwDart = match([]);
    const treble = cuesFor(throwDart("T19"), SEATS);
    expect(treble.callout).toEqual({ text: "TREBLE 19", tone: "treble", you: true });
    expect(treble.hitStopMs).toBe(HIT_STOP_MS.hit);
    expect(treble.shake).toBeGreaterThan(cuesFor(match([])("S19"), SEATS).shake);
    throwDart("S1");
    expect(cuesFor(throwDart("BULL"), SEATS)).toMatchObject({
      callout: { text: "BULLSEYE", tone: "bull", you: true },
      hitStopMs: HIT_STOP_MS.hit,
    });
    // The opponent's visit.
    expect(cuesFor(throwDart("T20"), SEATS).callout).toEqual({
      text: "TREBLE 20",
      tone: "treble",
      you: false,
    });
    // The outer bull is no big moment.
    expect(at(cuesFor(throwDart("25"), SEATS))).toEqual({
      sounds: ["thunk"],
      callout: null,
      hitStopMs: 0,
    });
  });

  it("calls a 180 from the visit's total, over the third treble", () => {
    const throwDart = match([]);
    throwDart("T20");
    throwDart("T20");
    const cues = cuesFor(throwDart("T20"), SEATS);
    expect(at(cues)).toEqual({
      sounds: ["thunk", "maximum"],
      callout: MAXIMUM_TEXT,
      hitStopMs: HIT_STOP_MS.maximum,
    });
    expect(MAXIMUM_TEXT).toBe("ONE HUNDRED AND EIGHTY");
    expect(cues.callout).toMatchObject({ tone: "maximum", you: true });

    // 180 is the total that counts, not three trebles: T20 T19 T20 is 177.
    const other = match([]);
    other("T20");
    other("T19");
    expect(cuesFor(other("T20"), SEATS).callout?.text).toBe("TREBLE 20");
  });

  it("calls a visit whose first three darts are a 180 by its own total, and no other above 180", () => {
    const visit = (codes: readonly string[]) => {
      const throwDart = match([], { visitDarts: [4] });
      return codes.map((code) => cuesFor(throwDart(code), SEATS)).at(-1)?.callout?.text;
    };
    // The caller says what the visit scored, as the scoreboard does.
    expect(visit(["T20", "T20", "T20", "MISS"])).toBe(MAXIMUM_TEXT);
    expect(visit(["T20", "T20", "T20", "S20"])).toBe("TWO HUNDRED");
    expect(visit(["T20", "T20", "T20", "T20"])).toBe("TWO HUNDRED AND FORTY");
    expect(visit(["T20", "T20", "S20", "D20"])).toBe(MAXIMUM_TEXT);
    expect(visit(["S20", "T20", "T20", "T20"])).toBe("TREBLE 20");
    expect(visit(["T20", "T20", "S20", "S20"])).toBeUndefined();
  });

  it("says which dart made the 180 or the checkout, also when more darts followed", () => {
    const madeBy = (darts: number, codes: readonly string[]) => {
      const throwDart = match([], { visitDarts: [darts] });
      return codes.map((code) => cuesFor(throwDart(code), SEATS)).at(-1)?.madeBy;
    };
    expect(madeBy(3, ["T20", "T20", "T20"])).toBe(2);
    expect(madeBy(4, ["T20", "T20", "T20", "MISS"])).toBe(2);
    expect(madeBy(4, ["T20", "T20", "T20", "T20"])).toBe(2);
    expect(madeBy(4, ["T20", "T20", "S20", "D20"])).toBe(3);
    expect(madeBy(3, ["T20", "T20", "S20"])).toBeNull();
    const last = match([
      ...["T20", "T20", "T20", "MISS", "MISS", "MISS", "T20", "T20", "T20", "MISS", "MISS"],
      ...["MISS", "T15", "MISS", "MISS", "MISS", "MISS", "MISS"],
    ]);
    last("T20");
    expect(cuesFor(last("D18"), SEATS)).toMatchObject({
      callout: { text: "CHECKOUT 96" },
      madeBy: 1,
    });
  });

  it("calls a 180 whose fourth dart the clock took, without a thunk for it", () => {
    const throwDart = match([], { visitDarts: [4] });
    for (const code of ["T20", "T20", "T20"]) throwDart(code);
    const [landed] = throwDart("MISS");
    if (landed?.type !== "landed") throw new Error("no dart landed");
    const cues = cuesFor(
      [{ type: "timedOut", player: 0, misses: 1, match: landed.match, rewards: [] }],
      SEATS,
    );
    expect(cues).toMatchObject({
      callout: { text: MAXIMUM_TEXT, you: true },
      madeBy: 2,
      gold: null,
    });
    expect(cues.sounds).toEqual([{ name: "maximum" }]);
  });

  it("says a total as a caller does", () => {
    const said = [1, 19, 20, 99, 100, 101, 180, 200, 217, 237, 240, 999].map(calledTotal);
    expect(said).toEqual([
      ...["ONE", "NINETEEN", "TWENTY", "NINETY-NINE", "ONE HUNDRED", "ONE HUNDRED AND ONE"],
      ...["ONE HUNDRED AND EIGHTY", "TWO HUNDRED", "TWO HUNDRED AND SEVENTEEN"],
      ...["TWO HUNDRED AND THIRTY-SEVEN", "TWO HUNDRED AND FORTY"],
      "NINE HUNDRED AND NINETY-NINE",
    ]);
    expect(calledTotal(1240)).toBe("1,240");
  });

  it("calls a bust with its sound and no hit-stop, over the treble that caused it", () => {
    // The player is on 41 after 180, 180 and 100, the AI missing in between.
    const throwDart = match([
      ...["T20", "T20", "T20", "MISS", "MISS", "MISS", "T20", "T20", "T20", "MISS", "MISS"],
      ...["MISS", "T20", "S20", "S20", "MISS", "MISS", "MISS"],
    ]);
    throwDart("S20");
    const cues = cuesFor(throwDart("T20"), SEATS);
    expect(at(cues)).toEqual({ sounds: ["thunk", "bust"], callout: "BUST", hitStopMs: 0 });
    expect(cues.callout).toMatchObject({ tone: "bust", you: true });
  });

  it("calls a checkout with the score it finished from, the opponent's too", () => {
    // The player is on 96 after 180, 180 and 45, the AI missing in between: T20 then D18.
    const throwDart = match([
      ...["T20", "T20", "T20", "MISS", "MISS", "MISS", "T20", "T20", "T20", "MISS", "MISS"],
      ...["MISS", "T15", "MISS", "MISS", "MISS", "MISS", "MISS"],
    ]);
    expect(cuesFor(throwDart("T20"), SEATS).callout?.text).toBe("TREBLE 20");
    const cues = cuesFor(throwDart("D18"), SEATS);
    expect(at(cues)).toEqual({
      sounds: ["thunk", "checkout"],
      callout: "CHECKOUT 96",
      hitStopMs: HIT_STOP_MS.checkout,
    });
    expect(cues.callout).toMatchObject({ tone: "checkout", you: true });

    // The opponent finishes 50 on the bull: the checkout, not the bull, is called.
    const theirs = match(["MISS", "MISS", "MISS"], { startScore: 50 });
    const bull = cuesFor(theirs("BULL"), SEATS);
    expect(bull.callout).toEqual({ text: "CHECKOUT 50", tone: "checkout", you: false });
    expect(bull.sounds.map((s) => s.name)).toEqual(["thunk", "checkout"]);
  });

  it("calls a Shanghai by its name, and a checkout on the same three beds by its score", () => {
    const won = { canFinish: true, outright: true } as const;
    const shanghai = cuesFor(match(["T20", "S20"])("D20", 421, won), SEATS);
    expect(shanghai.callout).toMatchObject({ text: "SHANGHAI", tone: "checkout" });
    // From 180 its last treble takes off exactly what a 180 would.
    const near = cuesFor(match(["S20", "D20"], { startScore: 180 })("T20", 120, won), SEATS);
    expect(near.callout?.text).toBe("SHANGHAI");
    const plain = cuesFor(match(["T20", "S20"], { startScore: 120 })("D20"), SEATS);
    expect(plain.callout?.text).toBe("CHECKOUT 120");
  });

  it("calls out a score that a big visit puts back up, for the one it belongs to", () => {
    const rules = { shoveFrom: 100, shoveBy: 20 };
    const mine = cuesFor(match(["T20", "S20", "S20", "T20", "S20"], rules)("S20"), SEATS);
    expect(mine.callout).toEqual({ text: "YOU GO BACK UP 20", tone: "shove", you: true });
    // It is no big moment: no crowd, no hit-stop.
    expect(mine).toMatchObject({ crowd: null, hitStopMs: 0, madeBy: null });
    const theirs = match(["S20", "S1", "S1", "S20", "S1", "S1", "S20", "S20"], rules);
    expect(cuesFor(theirs("T20"), SEATS).callout).toEqual({
      text: "THEY GO BACK UP 20",
      tone: "shove",
      you: false,
    });
    // A 180 stays the 180's own moment.
    const big = match(["S1", "S1", "S1", "S20", "S1", "S1", "T20", "T20"], rules);
    const maximum = cuesFor(big("T20"), SEATS);
    expect(maximum.callout).toEqual({
      text: "180: THEY GO BACK UP 20",
      tone: "maximum",
      you: true,
    });
    expect(maximum).toMatchObject({ madeBy: 2, crowd: CROWD_REACTIONS.maximum.you });
  });

  it("calls out a score that goes back up when the visit's time ran out", () => {
    const step = replay(
      { shoveFrom: 100, shoveBy: 20 },
      ["S20", "S1", "S1", "S20", "S1", "S1", "T20", "T20", "MISS"].map(hit),
    );
    const events: PlayEvent[] = [
      { type: "timedOut", player: 0, misses: 1, match: step.events, rewards: [] },
    ];
    expect(cuesFor(events, SEATS).callout?.text).toBe("THEY GO BACK UP 20");
  });

  it("says what a dart that missed hit, from where it landed", () => {
    const landings: unknown[] = [];
    const surfaceAt = (landing: unknown) => {
      landings.push(landing);
      return "metal" as const;
    };
    expect(cuesFor(match([])("MISS"), SEATS, surfaceAt).sounds).toEqual([
      { name: "thunk", ring: "miss", dart: 0, surface: "metal" },
    ]);
    expect(landings).toEqual([{ x: 0, y: 0 }]);
    // Only a miss is asked about.
    cuesFor(match([])("T20"), SEATS, surfaceAt);
    expect(landings).toHaveLength(1);
  });

  it("has the crowd cheer the player's big moments, clap for the opponent's and groan at a bust", () => {
    // 180, from either side.
    const maximum = ["T20", "T20"];
    expect(cuesFor(match(maximum)("T20"), SEATS).crowd).toEqual(CROWD_REACTIONS.maximum.you);
    const others = ["MISS", "MISS", "MISS", ...maximum];
    expect(cuesFor(match(others)("T20"), SEATS).crowd).toEqual(CROWD_REACTIONS.maximum.them);
    // A checkout, and a bust, from 40.
    const short = { startScore: 40 };
    const theirs = ["MISS", "MISS", "MISS"];
    expect(cuesFor(match([], short)("D20"), SEATS).crowd).toEqual(CROWD_REACTIONS.checkout.you);
    expect(cuesFor(match(theirs, short)("D20"), SEATS).crowd).toEqual(
      CROWD_REACTIONS.checkout.them,
    );
    expect(cuesFor(match([], short)("T20"), SEATS).crowd).toEqual(CROWD_REACTIONS.bust.you);
    expect(cuesFor(match(theirs, short)("T20"), SEATS).crowd).toEqual(CROWD_REACTIONS.bust.them);
    expect(CROWD_REACTIONS).toMatchObject({
      maximum: { you: { kind: "cheer" }, them: { kind: "applause" } },
      checkout: { you: { kind: "cheer" }, them: { kind: "applause" } },
      bust: { you: { kind: "groan" }, them: { kind: "groan" } },
    });
    // The smaller moments leave it be.
    for (const code of ["T19", "BULL", "S5", "MISS"]) {
      expect(cuesFor(match([])(code), SEATS).crowd, code).toBeNull();
    }
  });

  it("makes no sound for darts the visit timer counted as misses, or for other events", () => {
    const step = replay({}, [hit("MISS")]);
    const events: PlayEvent[] = [
      { type: "timedOut", player: 0, misses: 3, match: step.events, rewards: [] },
      { type: "cleared" },
      { type: "legOver", winner: 0 },
      { type: "rematch", starter: 1 },
    ];
    expect(cuesFor(events, SEATS)).toBe(NO_CUES);
    expect(cuesFor([], SEATS)).toBe(NO_CUES);
  });
});

describe("calledInVisit", () => {
  const callout = (tone: CalloutTone) => ({ callout: { text: "", tone, you: true } });
  const CLEARED: PlayEvent[] = [{ type: "cleared" }];

  it("keeps the visit's biggest callout until the darts are pulled out", () => {
    let called = calledInVisit(null, [], NO_CUES);
    expect(called).toBeNull();
    for (const [tone, biggest] of [
      ["treble", "treble"],
      ["maximum", "maximum"],
      ["bull", "maximum"],
      ["checkout", "checkout"],
    ] as const) {
      called = calledInVisit(called, [], callout(tone));
      expect(called).toBe(biggest);
      // It outlasts the callout itself.
      called = calledInVisit(called, [], NO_CUES);
      expect(called).toBe(biggest);
    }
    expect(calledInVisit(called, [{ type: "legOver", winner: 0 }], NO_CUES)).toBe("checkout");
    expect(calledInVisit(called, CLEARED, NO_CUES)).toBeNull();
    expect(calledInVisit(called, CLEARED, callout("treble"))).toBe("treble");
  });
});

const cues = (overrides: Partial<Cues>): Cues => ({ ...NO_CUES, ...overrides });
const TREBLE: Cues = cues({
  sounds: [{ name: "thunk", ring: "treble", dart: 0 }],
  callout: { text: "TREBLE 20", tone: "treble", you: true },
  hitStopMs: HIT_STOP_MS.hit,
  shake: 1.6,
});

/** Runs `state` for `steps` fixed steps, recording whether each one stood still. */
function run(state: JuiceState, steps: number): { state: JuiceState; frozen: boolean[] } {
  const seen: boolean[] = [];
  let s = state;
  for (let i = 0; i < steps; i++) {
    seen.push(frozen(s));
    s = stepJuice(s, STEP);
  }
  return { state: s, frozen: seen };
}

describe("hit-stop", () => {
  const motion = { reducedMotion: false, shakeRng: createRng("hit-stop") };

  it("freezes three steps for a treble, more for a 180 and a checkout, then lets go", () => {
    const frames = (ms: number) =>
      run(applyCues(JUICE_START, cues({ hitStopMs: ms }), motion), 12).frozen.filter(Boolean)
        .length;
    expect(frames(HIT_STOP_MS.hit)).toBe(3);
    expect(frames(HIT_STOP_MS.maximum)).toBe(8);
    expect(frames(HIT_STOP_MS.checkout)).toBe(9);
    expect(frozen(JUICE_START)).toBe(false);

    const after = run(applyCues(JUICE_START, TREBLE, motion), 3);
    expect(after.frozen).toEqual([true, true, true]);
    expect(frozen(after.state)).toBe(false);
    expect(after.state.hitStopMs).toBe(0);
  });

  it("keeps the longer hit-stop when a smaller one comes in during it", () => {
    let s = applyCues(JUICE_START, cues({ hitStopMs: HIT_STOP_MS.checkout }), motion);
    s = stepJuice(s, STEP);
    s = applyCues(s, cues({ hitStopMs: HIT_STOP_MS.hit }), motion);
    expect(s.hitStopMs).toBeCloseTo(HIT_STOP_MS.checkout - STEP, 9);
  });
});

describe("camera shake", () => {
  /** The shake's offsets, step by step, after one impact from `seed`'s shake `Rng`. */
  function trace(seed: string, reducedMotion = false, strength = 2): { x: number; y: number }[] {
    let s = applyCues(JUICE_START, cues({ shake: strength }), {
      reducedMotion,
      shakeRng: createRng(seed),
    });
    const out: { x: number; y: number }[] = [];
    for (let i = 0; i < 16; i++) {
      out.push(shakeOffset(s));
      s = stepJuice(s, STEP);
    }
    return out;
  }

  it("is the same for the same seed and different for another", () => {
    expect(trace("leg-1")).toEqual(trace("leg-1"));
    expect(trace("leg-1")).not.toEqual(trace("leg-2"));
  });

  it("is small, dies away and stops", () => {
    const offsets = trace("leg-1", false, 3);
    const size = offsets.map((o) => Math.hypot(o.x, o.y));
    expect(Math.max(...size)).toBeGreaterThan(0);
    expect(Math.max(...size)).toBeLessThanOrEqual(3 * SHAKE_RAD * Math.SQRT2);
    // Under a quarter of a degree, even for the biggest moment.
    expect(Math.max(...size)).toBeLessThan((0.25 * Math.PI) / 180);
    const early = Math.max(...size.slice(0, 4));
    const late = Math.max(...size.slice(9, 13));
    expect(late).toBeLessThan(early / 3);
    const steps = Math.ceil(SHAKE_MS / STEP);
    expect(offsets[steps]).toEqual({ x: 0, y: 0 });
  });

  it("scales with the impact", () => {
    const peak = (strength: number) =>
      Math.max(...trace("same", false, strength).map((o) => Math.hypot(o.x, o.y)));
    expect(peak(3)).toBeCloseTo(3 * peak(1), 9);
  });

  it("lets a new impact take over a fading one, but not a bigger one still running", () => {
    const rng = createRng("take-over");
    const opts = { reducedMotion: false, shakeRng: rng };
    let s = applyCues(JUICE_START, cues({ shake: 1 }), opts);
    s = run(s, 6).state;
    s = applyCues(s, cues({ shake: 1 }), opts);
    expect(s.shake?.ageMs).toBe(0);
    let big = applyCues(JUICE_START, cues({ shake: 3 }), opts);
    big = stepJuice(big, STEP);
    big = applyCues(big, cues({ shake: 1 }), opts);
    expect(big.shake).toMatchObject({ strength: 3, ageMs: STEP });
  });

  it("is off with reduced motion, along with the hit-stop, but the callout still shows", () => {
    expect(trace("leg-1", true).every((o) => o.x === 0 && o.y === 0)).toBe(true);
    const calm = applyCues(JUICE_START, TREBLE, {
      reducedMotion: true,
      shakeRng: createRng("calm"),
    });
    expect(calm).toMatchObject({ hitStopMs: 0, shake: null });
    expect(frozen(calm)).toBe(false);
    expect(calloutView(calm)?.text).toBe("TREBLE 20");
  });

  it("draws from its Rng with reduced motion too, so the setting never changes later shakes", () => {
    const full = createRng("stream");
    const calm = createRng("stream");
    applyCues(JUICE_START, cues({ shake: 1 }), { reducedMotion: false, shakeRng: full });
    applyCues(JUICE_START, cues({ shake: 1 }), { reducedMotion: true, shakeRng: calm });
    expect(full.next()).toBe(calm.next());
    // A step with nothing to shake draws nothing.
    const idle = createRng("stream");
    applyCues(JUICE_START, NO_CUES, { reducedMotion: false, shakeRng: idle });
    expect(idle.next()).toBe(createRng("stream").next());
  });
});

describe("callouts", () => {
  const motion = { reducedMotion: false, shakeRng: createRng("callouts") };

  it("comes in, holds, goes and is gone after its time", () => {
    let s = applyCues(JUICE_START, TREBLE, motion);
    const start = calloutView(s);
    expect(start).toMatchObject({ text: "TREBLE 20", tone: "treble", you: true, id: 1 });
    expect(start?.enter).toBe(0);
    expect(start?.leave).toBe(0);

    s = run(s, Math.ceil(CALLOUT_MS.enter / STEP)).state;
    expect(calloutView(s)).toMatchObject({ enter: 1, pop: 1, leave: 0 });
    // It overshoots on the way in.
    const midway = calloutView(run(applyCues(JUICE_START, TREBLE, motion), 6).state);
    expect(midway?.pop).toBeGreaterThan(1);

    s = run(
      s,
      Math.floor((CALLOUT_MS.total - CALLOUT_MS.enter - CALLOUT_MS.leave) / STEP) - 1,
    ).state;
    expect(calloutView(s)?.leave).toBe(0);
    s = run(s, Math.ceil(CALLOUT_MS.leave / STEP / 2)).state;
    const going = calloutView(s)?.leave ?? 0;
    expect(going).toBeGreaterThan(0);
    expect(going).toBeLessThan(1);
    s = run(s, Math.ceil(CALLOUT_MS.leave / STEP)).state;
    expect(calloutView(s)).toBeNull();
  });

  it("replaces the callout on show with the next one, numbered anew", () => {
    let s = applyCues(JUICE_START, TREBLE, motion);
    s = run(s, 10).state;
    s = applyCues(s, TREBLE, motion);
    expect(calloutView(s)).toMatchObject({ text: "TREBLE 20", id: 2, enter: 0 });
    s = applyCues(s, cues({ callout: { text: "BUST", tone: "bust", you: false } }), motion);
    expect(calloutView(s)).toMatchObject({ text: "BUST", tone: "bust", you: false, id: 3 });
  });

  it("leaves the state alone when nothing is going on", () => {
    expect(stepJuice(JUICE_START, STEP)).toBe(JUICE_START);
    expect(applyCues(JUICE_START, NO_CUES, motion)).toBe(JUICE_START);
  });
});

describe("the gold float", () => {
  const motion = { reducedMotion: false, shakeRng: createRng("gold") };
  const landed = (rewards: { kind: "dart" | "maximum"; gold: number }[]): PlayEvent => ({
    type: "landed",
    dart: {
      reticle: { x: 0, y: 103 },
      landing: { x: 1, y: 104 },
      turnDeg: 0,
      hit: hit("T20"),
      points: 60,
      stuck: true,
      outcome: "scored",
      timedOut: false,
    },
    match: [],
    rewards: rewards.map((r) => ({ ...r, score: 0 })),
  });

  it("floats the gold a dart paid, with its visit's bonus, up from where it landed", () => {
    const c = cuesFor(
      [
        landed([
          { kind: "dart", gold: 4 },
          { kind: "maximum", gold: 30 },
        ]),
      ],
      SEATS,
    );
    expect(c.gold).toEqual({ amount: 34, at: { x: 1, y: 104 } });
    // A dart that paid nothing floats nothing.
    expect(cuesFor([landed([])], SEATS).gold).toBeNull();
    expect(cuesFor([landed([{ kind: "dart", gold: 0 }])], SEATS)).toBe(NO_CUES);
  });

  it("rises and fades over its time, then is gone, and a new one replaces it", () => {
    const c = cuesFor([landed([{ kind: "dart", gold: 5 }])], SEATS);
    let s = applyCues(JUICE_START, c, motion);
    expect(goldView(s)).toEqual({
      id: 1,
      text: "+5 gold",
      at: { x: 1, y: 104 },
      rise: 0,
      opacity: 1,
    });
    s = run(s, Math.round(GOLD_FLOAT_MS / 2 / STEP)).state;
    const half = goldView(s);
    expect(half?.rise).toBeGreaterThan(0.5);
    expect(half?.opacity).toBe(1);
    s = run(s, Math.round(GOLD_FLOAT_MS / 3 / STEP)).state;
    expect(goldView(s)?.opacity).toBeLessThan(1);
    s = applyCues(s, c, motion);
    expect(goldView(s)).toMatchObject({ id: 2, rise: 0, opacity: 1 });
    s = run(s, Math.ceil(GOLD_FLOAT_MS / STEP) + 1).state;
    expect(goldView(s)).toBeNull();
    expect(s.gold).toBeNull();
  });
});
