import { describe, expect, it } from "vitest";
import { createBoardGeometry, NO_MODIFIERS } from "../board/geometry";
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
import { maxLevel } from "./schema";
import { type Gear, STYLES } from "./styles";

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

/** The effects of a run with `gear` that owns `ids`, those in `levels` at theirs. */
function pipelineOf(gear: Gear, ids: readonly string[], levels: Record<string, number> = {}) {
  const upgrades = { upgrades: ids, levels };
  return createPipeline([...gearEffects(gear), ...ownedEffects(upgrades, GAME_CONTENT)]);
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

/**
 * Plays legs of the player's alone with the effects of `pipeline`, and tells everything a player
 * could notice, dart by dart: the hand, the clock and the board's motion, the bed, what it scored,
 * what the rules made of it and what it paid. Not where in its bed a dart is, nor what an effect
 * keeps in its state.
 */
function* legsWith(pipeline: EffectPipeline): Generator<string> {
  const rough = { ...calmConditions(15_000), spinDegPerS: 14, aimLagMs: 200 };
  const env = { rng: createRng("upgrades"), owner: 0 };
  for (let leg = 0; leg < 60; leg++) {
    // From the start, from the middle of a leg, and with one bed left to finish on.
    const startScore = [501, 90 + leg, LAST_BEDS[leg % LAST_BEDS.length]][leg % 3] ?? 501;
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
      const at = own ? (points.next().value as Vec2) : { x: 0, y: 300 };
      const hit = hitTest(pipeline.landing(at, states, dart, env.rng, board), board);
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
    for (const def of UPGRADES) {
      // A visit of 180 is out of two darts' reach until something makes them score more.
      const company =
        def.id === "encore" && gear.darts < 3 ? ["brass-barrels", "needle-point"] : [];
      for (let level = 1; level <= maxLevel(def); level++) {
        const levels = level > 1 ? { [def.id]: level } : {};
        const before =
          level > 1
            ? pipelineOf(gear, [def.id], level > 2 ? { [def.id]: level - 1 } : {})
            : pipelineOf(gear, company);
        const after = pipelineOf(gear, [...company, def.id], levels);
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
