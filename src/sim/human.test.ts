import { describe, expect, it } from "vitest";
import { NO_MODIFIERS } from "../core/board/geometry";
import { GAME_CONTENT } from "../core/content/game";
import type { Effect } from "../core/effects/effect";
import { createPipeline } from "../core/effects/pipeline";
import type { OcheConditions } from "../core/play/conditions";
import { DEFAULT_PLAY_TIMING } from "../core/play/play";
import { createRng } from "../core/rng";
import type { ThrowParams } from "../core/throw/thrower";
import type { ThrowBot } from "./bot";
import { createBot } from "./bots";
import { createHumanBot, HUMANS, type HumanThrow, humanThrow } from "./human";
import { skillPolicy } from "./policy";
import { practise, type ThrowRecord } from "./throw-log";

/** Darts at the treble 20: a naive plan aims nowhere else until a finish is near. */
function scoringDarts(
  human: HumanThrow,
  darts: number,
  more: { readonly effects?: readonly Effect[]; readonly visitTimeMs?: number } = {},
): readonly ThrowRecord[] {
  const bot = createHumanBot(human, skillPolicy(1), createRng("human-test"));
  return practise(bot, {
    seed: "human-test",
    darts,
    startScore: 9000,
    board: NO_MODIFIERS,
    ...(more.visitTimeMs === undefined ? {} : { visitTimeMs: more.visitTimeMs }),
    ...(more.effects === undefined ? {} : { effects: createPipeline(more.effects) }),
  }).throws;
}

/** How far its darts land from the treble 20, on each axis, while it still aims there. */
function spread(throws: readonly ThrowRecord[]): number {
  const thrown = throws.filter((t) => !t.lost && t.left > 200);
  const sum = thrown.reduce((s, t) => s + t.landing.x ** 2 + (t.landing.y - 103) ** 2, 0);
  return Math.sqrt(sum / thrown.length / 2);
}

const seconds = (throws: readonly ThrowRecord[]): number =>
  throws.reduce((s, t) => s + t.aimMs, 0) / throws.length / 1000;
const lost = (throws: readonly ThrowRecord[]): number =>
  throws.filter((t) => t.lost).length / throws.length;

const conditions = (change: Partial<OcheConditions>): Effect => ({
  id: "test-conditions",
  priority: 0,
  initialState: null,
  modifyConditions: (c) => ({ ...c, ...change }),
});
const hand = (change: (p: ThrowParams) => ThrowParams): Effect => ({
  id: "test-hand",
  priority: 0,
  initialState: null,
  modifySway: (p) => change(p),
});
const breath = (budgetMs: number): Effect =>
  hand((p) => ({ ...p, breathe: { ...p.breathe, budgetMs } }));
const sway = (factor: number): Effect =>
  hand((p) => ({ ...p, sway: { ...p.sway, amplitudeMm: p.sway.amplitudeMm * factor } }));

describe("the human bot's throw", { timeout: 60_000 }, () => {
  it("takes a person's time over a dart, not always the same", () => {
    const times = scoringDarts(humanThrow(3), 600).map((t) => t.aimMs / 1000);
    const mean = times.reduce((s, t) => s + t, 0) / times.length;
    expect(mean).toBeGreaterThan(2.2);
    expect(mean).toBeLessThan(2.8);
    const sorted = [...times].sort((a, b) => a - b);
    expect(sorted[60]).toBeLessThan(2);
    expect(sorted[540]).toBeGreaterThan(3);
    // The quick bot, for comparison, is done in well under a second.
    const quick = practise(createBot("quick", 3, createRng("q")), {
      seed: "q",
      darts: 200,
      startScore: 9000,
      board: NO_MODIFIERS,
    });
    expect(seconds(quick.throws)).toBeLessThan(1);
  });

  it("lands closer and takes less time the higher its skill", () => {
    const all = HUMANS.map((h) => scoringDarts(h, 900));
    for (let i = 1; i < all.length; i++) {
      expect(spread(all[i] ?? [])).toBeLessThan(spread(all[i - 1] ?? []));
      expect(seconds(all[i] ?? [])).toBeLessThan(seconds(all[i - 1] ?? []));
    }
  });

  it("plays the same for the same seed", () => {
    expect(scoringDarts(humanThrow(4), 60)).toEqual(scoringDarts(humanThrow(4), 60));
  });

  it("hurries on a short clock: quicker darts that land worse, and more of them lost", () => {
    for (const skill of [1, 3, 5]) {
      const usual = scoringDarts(humanThrow(skill), 900);
      const short = scoringDarts(humanThrow(skill), 900, { visitTimeMs: 6000 });
      expect(seconds(short), `skill ${skill}`).toBeLessThan(0.85 * seconds(usual));
      expect(spread(short), `skill ${skill}`).toBeGreaterThan(1.1 * spread(usual));
      expect(lost(short), `skill ${skill}`).toBeGreaterThan(lost(usual));
      expect(lost(short), `skill ${skill}`).toBeLessThan(0.25);
    }
  });

  it("now and then loses a dart on the usual clock, a weak player more often", () => {
    const weak = lost(scoringDarts(humanThrow(1), 6000));
    expect(weak).toBeGreaterThan(0.001);
    expect(weak).toBeLessThan(0.02);
    expect(lost(scoringDarts(humanThrow(5), 6000))).toBeLessThan(weak);
  });

  it("throws better with more breath and less sway, and worse without", () => {
    for (const skill of [3, 5]) {
      const with_ = (effect: Effect): number =>
        spread(scoringDarts(humanThrow(skill), 2500, { effects: [effect] }));
      expect(with_(breath(3600)), `skill ${skill}`).toBeLessThan(with_(breath(0)));
      expect(with_(sway(0.5)), `skill ${skill}`).toBeLessThan(with_(sway(1.5)));
    }
  });

  it("uses its breath by habit: a sharing bot keeps some for the last dart", () => {
    const third = (skill: number, habit: HumanThrow["breath"]): number => {
      const throws = scoringDarts({ ...humanThrow(skill), breath: habit }, 600);
      const last = throws.filter((t) => t.dart === 2);
      return last.reduce((s, t) => s + t.breathMs, 0) / last.length;
    };
    expect(third(4, "sharing")).toBeGreaterThan(400);
    expect(third(4, "early")).toBeLessThan(third(4, "sharing") / 2);
  });

  it("throws worse with a dragging aim, on a turning board and in failing lights", () => {
    const plain = scoringDarts(humanThrow(3), 4000);
    const drag = scoringDarts(humanThrow(3), 4000, { effects: [conditions({ aimLagMs: 280 })] });
    expect(spread(drag)).toBeGreaterThan(spread(plain));
    const turning = scoringDarts(humanThrow(3), 4000, {
      effects: [conditions({ spinDegPerS: 28 })],
    });
    expect(spread(turning)).toBeGreaterThan(spread(plain));
    const dark = scoringDarts(humanThrow(3), 4000, { effects: [conditions({ flicker: 1 })] });
    expect(spread(dark)).toBeGreaterThan(spread(plain));
  });

  it("needs longer to find a number that isn't in its place", () => {
    const [first = 20] = NO_MODIFIERS.order;
    const order = NO_MODIFIERS.order.map((n) => (n === first ? 3 : n === 3 ? first : n));
    const on = (board: typeof NO_MODIFIERS): number =>
      seconds(
        practise(createHumanBot(humanThrow(3), skillPolicy(1), createRng("find")), {
          seed: "find",
          darts: 600,
          startScore: 9000,
          board,
        }).throws,
      );
    expect(on({ ...NO_MODIFIERS, order }) - on(NO_MODIFIERS)).toBeGreaterThan(0.15);
  });

  it("gives the same darts whether its long looks are one step or many", () => {
    const stepped = (bot: ThrowBot): ThrowBot => ({
      input: (state, config) => {
        const { forMs, ...input } = bot.input(state, config);
        return forMs === undefined ? input : { ...input, forMs: forMs / 7 };
      },
    });
    const bot = (): ThrowBot => createHumanBot(humanThrow(3), skillPolicy(3), createRng("steps"));
    const play = (b: ThrowBot) =>
      practise(b, { seed: "steps", darts: 120, startScore: 501, board: NO_MODIFIERS }).throws;
    const once = play(bot());
    const often = play(stepped(bot()));
    once.forEach((t, i) => {
      expect(often[i]?.landing.x).toBeCloseTo(t.landing.x, 1);
      expect(often[i]?.landing.y).toBeCloseTo(t.landing.y, 1);
    });
  });
});

describe("what works on time, sway, breath or sight", { timeout: 60_000 }, () => {
  /** Points a visit over legs of 501, with the content `ids` in force. */
  const average = (skill: number, ids: readonly string[], darts = 9000): number => {
    const { legDarts } = practise(createBot("human", skill, createRng("feel/bot")), {
      seed: "feel",
      darts,
      startScore: 501,
      board: NO_MODIFIERS,
      effects: createPipeline(ids.map((id) => GAME_CONTENT.createEffect(id, id))),
    });
    return (legDarts.length * 501 * 3) / legDarts.reduce((n, d) => n + d, 0);
  };

  it("changes the human bot's scoring the right way", () => {
    const plain = average(3, []);
    for (const id of ["last-call", "closing-time", "sticky-floor", "power-cut"]) {
      expect(average(3, [id]), id).toBeLessThan(plain - 0.5);
    }
    for (const id of ["deep-lungs", "ice-in-the-veins"]) {
      expect(average(3, [id]), id).toBeGreaterThan(plain + 0.5);
    }
  });

  it("makes the Gold Watch worth something once the clock is short", () => {
    for (const skill of [1, 3]) {
      const short = average(skill, ["last-call"]);
      expect(average(skill, ["last-call", "gold-watch"]), `skill ${skill}`).toBeGreaterThan(
        short + 1,
      );
    }
    expect(DEFAULT_PLAY_TIMING.visitTimeMs).toBe(15_000);
  });
});
