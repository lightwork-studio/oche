import { describe, expect, it } from "vitest";
import { BULLS, createBoardGeometry, NO_MODIFIERS } from "../board/geometry";
import { hitTest } from "../board/hit-test";
import type { DartInfo } from "../effects/effect";
import { createPipeline, type EffectPipeline } from "../effects/pipeline";
import { currentLeg, reduce, startMatch } from "../match/match";
import { calmConditions } from "../play/conditions";
import { createRng } from "../rng";
import { earn, startEconomy } from "../run/economy";
import { ownedEffects } from "../run/shop";
import { gearEffects } from "../run/style";
import { DEFAULT_THROW_PARAMS } from "../throw/thrower";
import type { Vec2 } from "../vec2";
import { ECONOMY } from "./economy";
import { GAME_CONTENT } from "./game";
import { levelOf, maxLevel } from "./schema";
import { SHOP } from "./shop";
import { type Gear, STYLES } from "./styles";
import { TRAIT_DEFS } from "./traits";

/**
 * Every upgrade with every starting style: a style bends the board, the hand and the visit before the
 * upgrades do, and none may leave an upgrade in the shop that does nothing for the one who buys it.
 */

const UPGRADES = GAME_CONTENT.ofKind("upgrade");
const RINGS = ["treble", "double", "outerBull", "bull"] as const;

/** The upgrades that widen a ring, each at its top level: together the widest rings there are. */
const WIDENERS = UPGRADES.filter(({ effect }) => {
  const { width = 1 } = effect.numbers;
  return effect.type === "ring-scale" && RINGS.some((r) => (effect.numbers[r] ?? width) > 1);
}).map((d) => d.id);

/** The upgrades the shop offers a run with `gear`: not those that need more darts than it throws. */
const offeredTo = (gear: Gear) =>
  UPGRADES.filter((d) => gear.darts >= (SHOP.leastDarts?.[d.id] ?? 0));

/** The effects of a run with `gear` that owns `ids`, those in `levels` at theirs, on a leg with a hazard. */
function pipelineOf(gear: Gear, ids: readonly string[], levels: Record<string, number> = {}) {
  const upgrades = { upgrades: ids, levels };
  return createPipeline([
    ...gearEffects(gear),
    ...ownedEffects(upgrades, GAME_CONTENT),
    GAME_CONTENT.createEffect("spinning-board"),
  ]);
}

const topLevels = (ids: readonly string[]): Record<string, number> =>
  Object.fromEntries(
    ids.map((id) => [id, maxLevel(GAME_CONTENT.get(id))] as const).filter(([, l]) => l > 1),
  );

/** What a double 20, a treble 20, an outer bull and a bull leave nothing of. */
const LAST_BEDS = [40, 60, 25, 50] as const;

/** Where the darts go: close around the beds players aim at, just outside the wires included. */
function* aims(seed: string): Generator<Vec2> {
  const rng = createRng(seed);
  for (let visit = 0; ; visit++) {
    const [ring, reach] = (
      [
        [103, 24],
        [103, 2],
        [166, 24],
        [10, 30],
      ] as const
    )[visit % 4] ?? [0, 0];
    const turn = visit % 4 === 3 ? 360 : 14;
    for (let i = 0; i < 6; i++) {
      const r = Math.abs(ring + (rng.next() * 2 - 1) * reach);
      const deg = ((rng.next() - 0.5) * turn * Math.PI) / 180;
      yield { x: r * Math.sin(deg), y: r * Math.cos(deg) };
    }
  }
}

const at = (r: number, deg = 0): Vec2 => {
  const rad = (deg * Math.PI) / 180;
  return { x: r * Math.sin(rad), y: r * Math.cos(rad) };
};
const OFF = at(300);
/** The 20, the 5 and the 1 beside it, and the 18, on a regulation board. */
const S20 = at(135);
const T20 = at(103);
const D20 = at(166);
const [S5, S1, S18] = [at(135, -18), at(135, 18), at(135, 36)];

/**
 * Legs of visits that something waits for: what is left in a visit after its darts is missed. The rival
 * scores 120 in each of theirs.
 */
const SCRIPTS: readonly (readonly (readonly Vec2[])[])[] = [
  // 26, 38 and 45, then a dart after a bull, and one in a lower number.
  [[S20, S5, S1], [S20, S18], [S20, S20, S5], [], [at(0), S20], [S20, S18]],
  // Darts just outside the treble ring after one in it, by how far, on rings as narrow as they get.
  ...[3.2, 4.2, 5.2].flatMap((out) => [4, 6, 8, 10].map((half) => [[T20, at(103 + half + out)]])),
  // A visit to answer, and a single, a double and a treble of one number.
  [[S20], [T20, T20], [S20, D20, T20]],
  // 26 in two darts: a double 4 and a single 18.
  [[S18, at(166, 54)]],
];

/**
 * Plays the scripted legs, then 60 of the player's alone, with the effects of `pipeline`, and tells everything
 * a player could notice, dart by dart: the hand, the clock and the board's motion, the bed, what it
 * scored, what the rules made of it and what it paid. Not where in its bed a dart is, nor what an effect
 * keeps in its state.
 */
function* legsWith(pipeline: EffectPipeline): Generator<string> {
  const rough = { ...calmConditions(15_000), spinDegPerS: 14, aimLagMs: 200 };
  const env = { rng: createRng("upgrades"), owner: 0 };
  for (let leg = -SCRIPTS.length; leg < 60; leg++) {
    const script = SCRIPTS[leg + SCRIPTS.length];
    // From the start, from the middle of a leg, and with one bed left to finish on.
    const startScore = script
      ? 501
      : ([501, 90 + leg, LAST_BEDS[leg % LAST_BEDS.length]][leg % 3] ?? 501);
    const rules = pipeline.match({ startScore, dartsPerVisit: 3 }, pipeline.initialStates());
    const visitDarts = [rules.ownDarts ?? rules.dartsPerVisit];
    let match = startMatch({ firstStarter: 0, startScore, visitDarts }).state;
    let states = pipeline.initialStates();
    let economy = startEconomy(ECONOMY, { gold: 100, score: 0 });
    const points = aims(`leg ${leg}`);
    for (let i = 0; i < 300 && match.winner === null; i++) {
      const now = currentLeg(match);
      const visit = now.current;
      if (visit === null) throw new Error("no visit in play");
      const own = visit.player === 0;
      const dart: DartInfo = {
        player: visit.player,
        own,
        leg: now.index,
        index: visit.darts.length,
        dartsAllowed: visit.dartsAllowed,
        remaining: now.scores[visit.player] ?? 0,
      };
      const board = createBoardGeometry(pipeline.board(NO_MODIFIERS, states, own));
      const visits = now.visits.filter((v) => v.player === 0).length;
      if (script !== undefined && visits > script.length) break;
      const scripted = own ? script?.[visits]?.[dart.index] : script && dart.index < 2 ? T20 : null;
      const aim = script || !own ? (scripted ?? OFF) : (points.next().value as Vec2);
      const hit = hitTest(pipeline.landing(aim, states, dart, env.rng, board), board);
      const canWin = (): boolean => dart.remaining <= 40;
      const hand = own
        ? pipeline.throwParams(DEFAULT_THROW_PARAMS, states, dart, canWin, economy.crowd)
        : null;
      const scored = pipeline.score(hit, states, dart);
      const step = reduce(match, { type: "throw", hit: scored.hit, rules: scored });
      const earned = earn(economy, ECONOMY, step.events, { owner: 0, pipeline, states });
      if (own) {
        yield JSON.stringify([
          hand,
          pipeline.conditions(rough, states),
          scored.hit,
          currentLeg(step.state).scores,
          currentLeg(step.state).current?.dartsAllowed ?? null,
          step.state.winner,
          earned.rewards.map((r) => r.gold),
        ]);
      }
      states = pipeline.afterDart(step.events, states, dart, env, scored.sources);
      economy = earned.economy;
      match = step.state;
    }
  }
}

/** Whether legs with `a` and with `b` are ever different. */
function differ(a: EffectPipeline, b: EffectPipeline): boolean {
  const other = legsWith(b);
  for (const one of legsWith(a)) if (one !== other.next().value) return true;
  return other.next().done !== true;
}

/** Many legs each, which take their time on a busy machine. */
const LIMIT = { timeout: 60_000 };

describe("every upgrade changes something with every starting style", LIMIT, () => {
  it.each(STYLES.map((s) => [s.id, s.gear] as const))("%s, at every level", (_, gear) => {
    const nothing: string[] = [];
    for (const def of offeredTo(gear)) {
      for (let level = 1; level <= maxLevel(def); level++) {
        const levels = level > 1 ? { [def.id]: level } : {};
        const before =
          level > 1
            ? pipelineOf(gear, [def.id], level > 2 ? { [def.id]: level - 1 } : {})
            : pipelineOf(gear, []);
        const after = pipelineOf(gear, [def.id], levels);
        if (!differ(after, before)) nothing.push(`${def.id} at level ${level}`);
      }
    }
    expect(nothing).toEqual([]);
  });

  it.each(STYLES.map((s) => [s.id, s.gear] as const))(
    "%s, on the widest rings the other upgrades make",
    (_, gear) => {
      expect(WIDENERS).toEqual(
        expect.arrayContaining(["fat-wire", "wide-lane", "dinner-plate", "bullseye-lens"]),
      );
      const boards = UPGRADES.filter(({ effect }) => /^ring-(scale|pull)$/.test(effect.type));
      const nothing: string[] = [];
      for (const { id } of boards) {
        const others = WIDENERS.filter((w) => w !== id);
        const all = [...others, id];
        const before = pipelineOf(gear, others, topLevels(others));
        const after = pipelineOf(gear, all, topLevels(all));
        if (!differ(after, before)) nothing.push(id);
      }
      expect(nothing).toEqual([]);
    },
  );
});

/** Upgrades and their levels. */
type Build = Readonly<Record<string, number>>;

/** The upgrades that make rings wider or narrower. */
const RING_UPGRADES = UPGRADES.filter((d) => /^(ring-scale|treble-trade)$/.test(d.effect.type));

/** Two other upgrades of each trait with a bonus that widens rings, to have it with any of the above. */
const FOR_BONUSES = TRAIT_DEFS.filter((t) =>
  t.bonuses.some((b) => b.effect.type === "ring-scale"),
).flatMap((t) =>
  UPGRADES.filter((d) => d.traits?.includes(t.id) && !RING_UPGRADES.includes(d)).slice(0, 2),
);

/** Every set of those that fits in a case with `slots`, at every level of the ring upgrades. */
function ringBuilds(slots: number): Build[] {
  let builds: Build[] = [{}];
  for (const def of new Set([...RING_UPGRADES, ...FOR_BONUSES])) {
    const levels = RING_UPGRADES.includes(def) ? maxLevel(def) : 1;
    const room = builds.filter((b) => Object.keys(b).length < slots);
    const added = Array.from({ length: levels }, (_, i) =>
      room.map((b): Build => ({ ...b, [def.id]: i + 1 })),
    );
    builds = [...builds, ...added.flat()];
  }
  return builds;
}

/** The rings with `gear` and `build`: the widths they ask for and those they get, as in `RINGS`. */
function ringsOf(gear: Gear, build: Build) {
  const levels = Object.fromEntries(Object.entries(build).filter(([, level]) => level > 1));
  const board = pipelineOf(gear, Object.keys(build), levels).board(NO_MODIFIERS, {});
  const { rings } = createBoardGeometry(board);
  const plain = createBoardGeometry().rings;
  return {
    rings,
    asked: RINGS.map((r) => (plain[r].outer - plain[r].inner) * board.ringScale[r]),
    got: RINGS.map((r) => rings[r].outer - rings[r].inner),
  };
}

describe("each level of a ring upgrade widens every ring it names", LIMIT, () => {
  it.each(STYLES.map((s) => [s.id, s.gear] as const))("%s, beside any others", (_, gear) => {
    const builds = ringBuilds(gear.slots);
    const boards = new Map(builds.map((b) => [JSON.stringify(b), ringsOf(gear, b)] as const));
    const wrong: string[] = [];
    let raises = 0;
    for (const [build, after] of boards) {
      const owned: Build = JSON.parse(build);
      for (const [id, level] of Object.entries(owned)) {
        const def = GAME_CONTENT.get(id);
        if (def.effect.type !== "ring-scale") continue;
        const { [id]: _raised, ...others } = owned;
        const less = level > 1 ? { ...owned, [id]: level - 1 } : others;
        const before = boards.get(JSON.stringify(less));
        if (before === undefined) throw new Error(`no board for ${JSON.stringify(less)}`);
        const at = (l: number) =>
          l > 0 ? { ...def.effect.numbers, ...levelOf(def, l).numbers } : {};
        const [now, last]: Record<string, number>[] = [at(level), at(level - 1)];
        RINGS.forEach((ring, i) => {
          const named = (now?.[ring] ?? 1) > (last?.[ring] ?? 1);
          const gain = (after.got[i] ?? 0) - (before.got[i] ?? 0);
          // A tenth of a millimetre for a ring it names, and nothing taken from any other.
          if (named) raises += 1;
          if (gain < (named ? 0.1 : -1e-9)) wrong.push(`${id} in ${build}: ${ring} by ${gain} mm`);
        });
      }
    }
    expect(raises).toBeGreaterThan(gear.slots > 3 ? 4000 : 1000);
    expect(wrong.slice(0, 5), `${wrong.length} wrong`).toEqual([]);
  });

  it.each(STYLES.map((s) => [s.id, s.gear] as const))("%s, by what it says", (_, gear) => {
    const wrong: string[] = [];
    for (const build of ringBuilds(gear.slots)) {
      const { rings, asked, got } = ringsOf(gear, build);
      const [, , outerBull = 0, bull = 0] = asked;
      const crowded = bull + outerBull > BULLS.easeFrom;
      RINGS.forEach((ring, i) => {
        if (crowded && ring === "outerBull") return; // the one ring that can get less
        const off = Math.abs((got[i] ?? 0) - (asked[i] ?? 0));
        if (off > 1e-9) wrong.push(`${JSON.stringify(build)}: ${ring} off by ${off} mm`);
      });
      // There is always a single bed left inside the treble.
      const left = rings.treble.inner - rings.outerBull.outer;
      if (left < 5) wrong.push(`${JSON.stringify(build)}: ${left} mm of single bed`);
    }
    expect(wrong.slice(0, 5), `${wrong.length} wrong`).toEqual([]);
  });
});
