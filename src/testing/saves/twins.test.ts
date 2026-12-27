import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../../core/content/game";
import { type Ladder, PLACEHOLDER_LADDER } from "../../core/content/ladder";
import { OLD_BUSINESS } from "../../core/content/old-business";
import { CONTENT_KINDS, type ContentKind, maxLevel } from "../../core/content/schema";
import { SHOP } from "../../core/content/shop";
import { FIRST_STYLE, STYLES } from "../../core/content/styles";
import { TIERS } from "../../core/content/tiers";
import { currentLeg, visitDartsOf } from "../../core/match/match";
import { PLAYER } from "../../core/run/run";
import { type RunSession, resumeRunSession, startRunSession } from "../../core/run/session";
import { isStaple } from "../../core/run/shop";
import { attemptAt } from "../../core/run/terms";
import { createHand } from "./hand";
import {
  DIMENSIONS,
  EASY_LADDER,
  type LegPlan,
  legCases,
  legsToCoverAll,
  type Picks,
  PROFILES,
  planOf,
  runWithLeg,
  WAYS_TO_THE_LAST,
} from "./legs";
import { nothingSeen, type Played, playLeg, playRun, playTwins, type Seen, STEP_MS } from "./twins";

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
const QUIRKS = (["habit", "strength", "rule"] as const)
  .flatMap((kind) => GAME_CONTENT.ofKind(kind))
  .map((d) => d.id);

const legOf = (seed: string, plan: LegPlan): RunSession =>
  resumeRunSession({ run: runWithLeg(seed, plan), leg: null }, { ladder: LADDER });

function twinLeg(seed: string, plan: LegPlan, seen: Seen): void {
  playLeg(playTwins(legOf(seed, plan), seed, seen), createHand(seed, plan.hand, plan.flick), seen);
}

const levelled = (id: string, level: number): string => `${id}@${level}`;

/** The content the leg at the oche is really played with, each at its level. */
function contentAt({ run, state, config, twist, quirk }: RunSession): string[] {
  const inPlay = (id: string): boolean => Object.hasOwn(state.effects, id);
  const others = [...(config.hazards ?? []), twist, quirk].flatMap((thing) => thing?.id ?? []);
  return [
    ...run.upgrades.filter(inPlay).map((id) => levelled(id, run.levels[id] ?? 1)),
    ...others.filter(inPlay).map((id) => levelled(id, 1)),
  ];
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
  const kind = /refused: [^:]*|differ at step \d+: \S+|loaded leg shows another \S+|gave/.exec(
    problem ?? "",
  );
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

  it("is dealt every value of every dimension, and each makes another leg of it", () => {
    for (const { name, values } of DIMENSIONS) {
      const played = new Set(
        cases.flatMap(({ picks }) => picks.filter(([d]) => d === name).map(([, value]) => value)),
      );
      expect([...played].sort(), name).toEqual([...values].sort());
      const plans = new Set(values.map((value) => JSON.stringify(planOf([[name, value]]))));
      expect(plans.size, name).toBe(values.length);
    }
  });

  /** Content that the legs don't get as such, and why. */
  const LEFT_OUT: Partial<Record<ContentKind, string>> = {
    bonus: "the set bonuses follow from the upgrades a leg has",
  };

  it("plays all the content there is, at every level", () => {
    // Asked of the legs at the oche, so that a dimension that puts nothing into its leg fails.
    const played = new Set(
      cases.flatMap(({ seed, picks }) => contentAt(legOf(seed, planOf(picks)))),
    );
    for (const kind of CONTENT_KINDS) {
      if (LEFT_OUT[kind] !== undefined) continue;
      const all = GAME_CONTENT.ofKind(kind).flatMap((def) =>
        Array.from({ length: isStaple(SHOP, def.id) ? 1 : maxLevel(def) }, (_, i) =>
          levelled(def.id, i + 1),
        ),
      );
      expect(
        all.filter((thing) => !played.has(thing)),
        `no leg is played with this ${kind}: give it a line in DIMENSIONS, or say in LEFT_OUT why not`,
      ).toEqual([]);
    }
  });

  it("plays every starting style, with its numbers", () => {
    // Asked of the legs at the oche too. No state in a save names what a style does there.
    const played = new Map(
      cases.map(({ seed, picks }) => {
        const { run, state } = legOf(seed, planOf(picks));
        return [run.style, { ...run.gear, darts: visitDartsOf(state.match.config, PLAYER) }];
      }),
    );
    expect(Object.fromEntries(played)).toEqual(
      Object.fromEntries(STYLES.map(({ id, gear }) => [id, gear])),
    );
  });

  it("plays every night, with and without hints, and legs that were lost before", () => {
    const runs = cases.map(({ seed, picks }) => legOf(seed, planOf(picks)).run);
    const nights = new Set(runs.map(({ terms }) => `${terms.tier}, hints ${terms.hints}`));
    expect([...nights].sort()).toEqual(
      TIERS.flatMap(({ id }) => [`${id}, hints false`, `${id}, hints true`]).sort(),
    );
    const goes = new Set(runs.map((run) => attemptAt(run, run.leg)));
    const most = Math.max(...TIERS.map((t) => t.spares));
    expect([...goes].sort()).toEqual(Array.from({ length: most + 1 }, (_, times) => times));
  });

  it("plays a leg that was lost before with other darts, and so one thrown with a flick", () => {
    const night: Picks[number] = ["night", "tuesday"];
    const darts = (picks: Picks): string => {
      const session = legOf("other-darts", planOf([night, ...picks]));
      const plan = planOf(picks);
      playLeg(
        playTwins(session, "other-darts", nothingSeen()),
        createHand("other-darts", plan.hand, plan.flick),
        nothingSeen(),
      );
      return JSON.stringify(session.state.match.legs);
    };
    const legs = [[], [["lost before", "1"]], [["lost before", "2"]], [["controls", "flick"]]];
    expect(new Set(legs.map((picks) => darts(picks as unknown as Picks))).size).toBe(legs.length);
    expect(darts([["hints", "off"]])).toBe(darts([]));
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

describe("a leg in which somebody throws twice running saves and loads", () => {
  const twists = GAME_CONTENT.ofKind("twist").filter((d) => d.tags.includes("order"));
  const rules = GAME_CONTENT.ofKind("rule");

  // The last one's is another rule for every way there.
  const legs = rules.flatMap(({ id }) =>
    (id === OLD_BUSINESS ? WAYS_TO_THE_LAST : ["none"]).map((met): [string, string] => [id, met]),
  );

  it.each(twists.map((d) => d.id))("with %s, against every boss's rule", TIMEOUT, (twist) => {
    const wrong = legs.flatMap(([quirk, met]) =>
      Array.from({ length: LONG ? 20 : 4 }, (_, i) => {
        const seed = `running-${twist}-${quirk}-${met}-${i + 1}`;
        const problem = problemWith(seed, [
          ["twist", twist],
          ["quirk", quirk],
          ["bosses met", met],
          ["starter", STARTERS[i % 2] ?? "player"],
        ]);
        return problem === null ? [] : [`${seed}: ${problem}`];
      }).flat(),
    );
    expect(wrong).toEqual([]);
  });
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
      const hand = createHand(seed, plan.hand, plan.flick);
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
  const profiles = Object.values(PROFILES);
  /**
   * Run `i`, by a player with one profile or another, the first with little open to them, and a starting
   * style, a night, the hints and a way to throw that change from one round of the profiles to the next.
   * The first round has the second style.
   */
  const play = (name: string, i: number, ladder: Ladder, alone = false): Played => {
    const seed = `${name}-${i}`;
    const round = Math.floor((i - 1) / profiles.length);
    const style = STYLES[(round + 1) % STYLES.length]?.id ?? FIRST_STYLE;
    const tier = TIERS[round % TIERS.length]?.id ?? "";
    const start = { ...profiles[(i - 1) % profiles.length], style, tier, hints: round % 2 === 0 };
    const flick = round % 2 === 1;
    return playRun(startRunSession(seed, { ladder }, start), seed, ladder, { alone, flick });
  };

  // Whether it lost a leg on the way and played it again on a spare leg.
  it.each([
    ["without losing any", false],
    ["with a leg lost and played again", true],
  ])("a run that is won, over every leg of the ladder, %s", TIMEOUT, (_, spared) => {
    // The hand loses some of these, which is found out without saving. Another seed takes over when a
    // change of the game moves them.
    const tries = 60;
    for (let i = 1; i <= tries; i++) {
      const which = 1 + (i - 1) * profiles.length;
      const { run: found } = play("easy-run", which, EASY_LADDER, true);
      if (found.status !== "won" || found.results.some((r) => !r.won) !== spared) continue;
      const { run, legs } = play("easy-run", which, EASY_LADDER);
      expect(run.status).toBe("won");
      expect(run.results.filter((r) => r.won)).toHaveLength(EASY_LADDER.legs.length);
      expect(legs).toBe(run.results.length);
      expect(run.upgrades.length).toBeGreaterThan(1);
      expect(run.unlocked.length).toBeLessThan(GAME_CONTENT.ofKind("upgrade").length);
      expect(run.number).toBeGreaterThan(1);
      return;
    }
    expect.fail(`none of ${tries} runs was won`);
  });

  if (LONG) {
    for (let i = 1; i <= 12; i++) {
      it(`easy-run-${i}`, TIMEOUT, () => void play("easy-run", i, EASY_LADDER));
      it(`run-${i}`, TIMEOUT, () => void play("run", i, LADDER));
    }
  }
});
