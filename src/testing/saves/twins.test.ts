import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../../core/content/game";
import { PLACEHOLDER_LADDER } from "../../core/content/ladder";
import { currentLeg } from "../../core/match/match";
import { createRng } from "../../core/rng";
import { PLAYER } from "../../core/run/run";
import { type RunSession, resumeRunSession, startRunSession } from "../../core/run/session";
import { createHand } from "./hand";
import {
  DIMENSIONS,
  EASY_LADDER,
  type LegPlan,
  legCases,
  legsToCoverAll,
  type Picks,
  planOf,
  runWithLeg,
} from "./legs";
import { nothingSeen, playLeg, playTwins, type Seen, STEP_MS } from "./twins";

/**
 * The twin test: a leg played twice from the same seed, once straight through and once saved and
 * loaded after every step that saves, goes the same way dart for dart, for the player and the rival.
 * Every upgrade at every level, every twist, hazard, habit and house rule is in it, because the legs
 * are put together from the registries (`legs.ts`).
 *
 * `pnpm test` plays as few legs as show everything once. `pnpm saves:long` plays many more, for a
 * review of anything a save holds (docs/plan.md, "Old saves in the tests"). A leg that fails names its
 * seed, and `pnpm test twins -t "<seed>:"` plays it alone.
 */
const LONG = import.meta.env.MODE === "saves-long";
const LEGS = LONG ? 600 : legsToCoverAll();

const LADDER = PLACEHOLDER_LADDER;
const TIMEOUT = { timeout: 120_000 };
const STARTERS = ["player", "rival"] as const;
const QUIRKS = [...GAME_CONTENT.ofKind("habit"), ...GAME_CONTENT.ofKind("rule")].map((d) => d.id);

const legOf = (seed: string, plan: LegPlan): RunSession =>
  resumeRunSession({ run: runWithLeg(seed, plan), leg: null }, { ladder: LADDER });

function twinLeg(seed: string, plan: LegPlan, seen: Seen): void {
  playLeg(playTwins(legOf(seed, plan), seed, seen), createHand(seed, plan.hand), seen);
}

const named = (picks: Picks): string => picks.map(([what, value]) => `${what} ${value}`).join(", ");

/** What is wrong with the leg of `picks`, or null. */
function problemWith(seed: string, picks: Picks, seen = nothingSeen()): string | null {
  try {
    twinLeg(seed, planOf(picks), seen);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** What went wrong, without the step and the values, to tell one problem from another. */
function kindOf(problem: string | null): string | undefined {
  const kind = /refused: [^:]*|differ at step \d+: \S+|loaded leg shows|gave/.exec(problem ?? "");
  return kind?.[0].replace(/\d+/g, "#") ?? problem ?? undefined;
}

/**
 * The leg without everything that it goes wrong in the same way without: what is left is to blame.
 * The last hazard stays, since a run that comes to a leg without any draws the ladder's.
 */
function culprits(seed: string, picks: Picks, problem: string): Picks {
  return picks.reduce<Picks>((left, pick) => {
    const without = left.filter((p) => p !== pick);
    if (!without.some(([dimension]) => dimension === "hazard")) return left;
    return kindOf(problemWith(seed, without)) === kindOf(problem) ? without : left;
  }, picks);
}

describe("a leg that is saved and loaded all the way goes as one that isn't", () => {
  const cases = legCases(LEGS);

  for (const { seed, picks } of cases) {
    it(`${seed}: ${named(picks)}`, TIMEOUT, () => {
      const problem = problemWith(seed, picks);
      if (problem === null) return;
      const blame = named(culprits(seed, picks, problem));
      expect.fail(
        `${problem}\n  It takes no more than: ${blame}\n  Alone: pnpm test twins -t "${seed}:"`,
      );
    });
  }

  it("has every value of every dimension", () => {
    for (const { name, values } of DIMENSIONS) {
      const played = new Set(
        cases.flatMap(({ picks }) => picks.filter(([d]) => d === name).map(([, value]) => value)),
      );
      expect([...played].sort(), name).toEqual([...values].sort());
    }
  });

  it(
    "with busts, one of them forgiven, a visit that runs out, an extra dart, and either winner",
    TIMEOUT,
    () => {
      const wanted = [
        ...["player bust", "rival bust", "forgiven bust", "extra dart", "timeout"],
        ...["player won", "rival won"],
      ];
      const missing = (): string[] => wanted.filter((thing) => !seen.things.has(thing));
      const seen = nothingSeen();
      for (let i = 1; i <= 20 && missing().length > 0; i++) {
        for (const [hand, upgrade] of [
          ["greedy", "lucky-bounce@1"],
          ["slow", "spare-flight@1"],
        ] as const) {
          const seed = `all-sorts-${i}-${hand}`;
          const picks: Picks = [
            ["hand", hand],
            ["upgrade", upgrade],
          ];
          expect(problemWith(seed, picks, seen), seed).toBeNull();
        }
      }
      expect(missing()).toEqual([]);
    },
  );
});

describe("a leg with somebody on 1 saves and loads", () => {
  /**
   * A leg with Any Way Home against a rival who is in no hurry. The test tries the seeds in order,
   * without saving, until somebody is on 1, so it finds itself another leg when a change to the game
   * moves the darts.
   */
  const planWith = (quirk: string | null, starter: LegPlan["starter"]): LegPlan => ({
    ...planOf([
      ["hand", "one-left"],
      ["twist", "any-way-home"],
    ]),
    rival: { average: 60, checkoutRate: 0.03 },
    quirk,
    starter,
  });

  /** Plays the first leg of `plan` in which `what` happens as twins, and says its seed if it fails. */
  function twinsWhere(
    what: string,
    plan: LegPlan,
    tries: number,
    happens: (session: RunSession) => boolean,
  ): void {
    for (let i = 1; i <= tries; i++) {
      const seed = `${what}, ${plan.quirk ?? "no habit"}, ${plan.starter} first, ${i}`;
      const session = legOf(seed, plan);
      const hand = createHand(seed, plan.hand);
      while (!session.between && !happens(session)) {
        if (session.step(hand.input(session), STEP_MS).checkpoint) hand.next();
      }
      if (session.between) continue;
      try {
        twinLeg(seed, plan, nothingSeen());
      } catch (error) {
        throw new Error(`the leg with the seed "${seed}"`, { cause: error });
      }
      return;
    }
    expect.fail(`${what} in none of ${tries} legs`);
  }

  const onOne = (session: RunSession, player: number): boolean =>
    currentLeg(session.state.match).scores[player] === 1;

  for (const [i, quirk] of [null, ...QUIRKS].entries()) {
    for (const starter of LONG ? STARTERS : [STARTERS[i % 2] ?? "player"]) {
      it(`the player, against ${quirk ?? "no habit"}, with the ${starter} first`, TIMEOUT, () => {
        twinsWhere("the player on 1", planWith(quirk, starter), 60, (s) => onOne(s, PLAYER));
      });
    }
  }

  it.each(STARTERS)("the player, while the 1 is shut, with the %s first", TIMEOUT, (starter) => {
    const shut = (s: RunSession): boolean => onOne(s, PLAYER) && s.shut.includes(1);
    twinsWhere("the player on 1 while it is shut", planWith("shuts-number", starter), 200, shut);
  });

  it("the rival, who may finish on one double only", TIMEOUT, () => {
    const plan: LegPlan = {
      ...planWith("same-old-double", "player"),
      hand: "greedy",
      rival: { average: 100, checkoutRate: 0.03 },
    };
    twinsWhere("the rival on 1", plan, 400, (s) => onOne(s, PLAYER + 1));
  });
});

describe("a whole run that is saved and loaded all the way goes as one that isn't", () => {
  /** Something to do in the shop, by luck: buy, sell or reroll, whether it can be done or not. */
  function browse(luck: () => number): Parameters<RunSession["shop"]>[0] {
    const roll = luck();
    if (roll < 0.6) return { type: "buy", item: { offer: Math.floor(luck() * 3) } };
    if (roll < 0.7) return { type: "buy", item: { staple: "fresh-flights" } };
    if (roll < 0.85) return { type: "reroll" };
    return { type: "sell", slot: 0 };
  }

  interface Played {
    run: RunSession["run"];
    legs: number;
  }

  function playRun(seed: string, ladder: typeof LADDER): Played {
    try {
      return playTwinRun(seed, ladder);
    } catch (error) {
      throw new Error(`the run with the seed "${seed}"`, { cause: error });
    }
  }

  function playTwinRun(seed: string, ladder: typeof LADDER): Played {
    const seen = nothingSeen();
    const rng = createRng(`${seed}/shopping`);
    const twins = playTwins(startRunSession(seed, { ladder }), seed, seen, ladder);
    const { straight } = twins;
    for (;;) {
      playLeg(twins, createHand(`${seed}/${straight.leg}`, "plain"), seen);
      if (straight.run.status !== "playing") return { run: straight.run, legs: seen.legs };
      for (let i = 0; i < 6; i++) {
        const action = browse(() => rng.next());
        twins.both((s) => s.shop(action));
      }
      twins.both((s) => s.leaveShop());
      if (straight.run.choice !== null) {
        const risk = rng.next() < 0.5 ? "riskier" : "safer";
        twins.both((s) => s.choose(risk));
      }
      // A run loaded between two legs, with nobody to pick, is in the next leg at once.
      twins.both((s) => {
        if (s.between) s.nextLeg();
      });
    }
  }

  it("a run that is won, over every leg of the ladder", TIMEOUT, () => {
    // The hand loses some of these. Another seed takes over when a change of the game moves them.
    const tries = 20;
    for (let i = 1; i <= tries; i++) {
      const { run, legs } = playRun(`easy-run-${i}`, EASY_LADDER);
      if (run.status !== "won") continue;
      expect(legs).toBe(EASY_LADDER.legs.length);
      expect(run.upgrades.length).toBeGreaterThan(1);
      return;
    }
    expect.fail(`none of ${tries} runs was won`);
  });

  if (LONG) {
    for (let i = 1; i <= 12; i++) {
      it(`easy-run-${i}`, TIMEOUT, () => void playRun(`easy-run-${i}`, EASY_LADDER));
      it(`run-${i}`, TIMEOUT, () => void playRun(`run-${i}`, LADDER));
    }
  }
});
