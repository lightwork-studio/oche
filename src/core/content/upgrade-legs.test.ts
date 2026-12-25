import { describe, expect, it } from "vitest";
import { boardTargets } from "../ai/targets";
import { NO_MODIFIERS } from "../board/geometry";
import type { Hit } from "../board/hit-test";
import { createPipeline } from "../effects/pipeline";
import { currentLeg } from "../match/match";
import { aimedPoints } from "../play/aimed-points";
import {
  countHit,
  DEFAULT_PLAY_TIMING,
  HUMAN_SEAT,
  leadAim,
  type PlayConfig,
  type PlayState,
  restorePlay,
  snapshotPlay,
  startPlay,
  stepPlay,
  summarizePlay,
} from "../play/play";
import { createRng, type Rng } from "../rng";
import { ownedEffects } from "../run/shop";
import { gearEffects } from "../run/style";
import { DEFAULT_THROW_PARAMS } from "../throw/thrower";
import type { Vec2 } from "../vec2";
import { ECONOMY } from "./economy";
import { GAME_CONTENT } from "./game";
import { maxLevel } from "./schema";
import { STYLES } from "./styles";
import { UPGRADE_CONTENT } from "./upgrades";

/**
 * Legs with a random case of upgrades at random levels, on a random style, with random hazards, a twist
 * and a quirk, played through play itself to the end: none stops, runs on for ever or runs away with
 * the gold, and no dart does anything but what the number at the pointer and the checkout hint said.
 */

const CASES = 200;
const STEP = 50;
/** Four darts, one for the road, one owed and three of the Spare Flight's. */
const LONGEST_VISIT = 9;
/** Gold on hand at the start, enough for the Tip Jar to pay its most. */
const GOLD = 400;
const IDLE = { aim: null, breathe: false, throw: false };

interface Case {
  readonly what: string;
  readonly config: PlayConfig;
  readonly gold: number;
}

const pick = <T>(rng: Rng, from: readonly T[]): T => from[rng.int(0, from.length - 1)] as T;
const idsOf = (kind: Parameters<typeof GAME_CONTENT.ofKind>[0]): string[] =>
  GAME_CONTENT.ofKind(kind).map((d) => d.id);

function randomCase(rng: Rng, n: number): Case {
  const { id: style, gear } = pick(rng, STYLES);
  const pool = UPGRADE_CONTENT.map((d) => d.id);
  // Every upgrade comes up at least a few times: the first slot goes through them in turn.
  const first = pool.splice(n % pool.length, 1);
  const more = Array.from({ length: gear.slots - 1 }, () =>
    pool.splice(rng.int(0, pool.length - 1), 1),
  );
  const upgrades = [first, ...more].flat();
  const levels: Record<string, number> = {};
  for (const id of upgrades) {
    const level = rng.int(1, maxLevel(GAME_CONTENT.get(id)));
    if (level > 1) levels[id] = level;
  }
  const hazardPool = idsOf("hazard");
  const hazards = Array.from({ length: rng.int(0, 2) }, () =>
    hazardPool.splice(rng.int(0, hazardPool.length - 1), 1),
  ).flat();
  const twist = pick(rng, [null, ...idsOf("twist")]);
  const quirk = pick(rng, [null, ...idsOf("habit"), ...idsOf("rule")]);
  const cap = 4;
  const effects = createPipeline([
    ...gearEffects(gear),
    ...ownedEffects({ upgrades, levels }, GAME_CONTENT),
    ...hazards.map((id) => GAME_CONTENT.createEffect(id, id, { cap }, gear.hazards)),
    ...[twist, quirk].flatMap((id) => (id === null ? [] : [GAME_CONTENT.createEffect(id)])),
  ]);
  return {
    what: JSON.stringify({ n, style, upgrades, levels, hazards, twist, quirk }),
    config: {
      ...DEFAULT_PLAY_TIMING,
      board: NO_MODIFIERS,
      throw: DEFAULT_THROW_PARAMS,
      effects,
      hazards: hazards.map((id) => ({ id, name: GAME_CONTENT.get(id).name, cap })),
      seats: [
        HUMAN_SEAT,
        { kind: "ai", id: "regular", name: "Rival", profile: { average: 45, checkoutRate: 0.15 } },
      ],
      match: { startScore: 501 },
      economy: ECONOMY,
    },
    gold: GOLD,
  };
}

/** Where the player throws: down the hint, now and then somewhere odd, else at what scores most. */
function aimOf(state: PlayState, config: PlayConfig, rng: Rng): Vec2 {
  const beds = boardTargets(state.geometry);
  const hint = summarizePlay(state, config).checkout?.[0]?.label;
  const hinted = beds.find((t) => t.label === hint);
  if (rng.next() < 0.15) return pick(rng, beds).aim;
  if (hinted !== undefined) return hinted.aim;
  const scored = beds.map((t) => ({ t, ...countHit(state, config, t.hit) }));
  const best = scored
    .filter((s) => s.outcome !== "bust")
    .reduce((a, b) => (b.points > a.points ? b : a), scored[0] as (typeof scored)[number]);
  return best.t.aim;
}

const NOTHING: Hit = { ring: "miss", segment: null, score: 0 };

describe("legs with a random case of upgrades", { timeout: 120_000 }, () => {
  it("all end, pay a bounded amount, and score every dart as the pointer said", () => {
    const rng = createRng("upgrade-legs");
    let finished = 0;
    let checked = 0;
    for (let n = 0; n < CASES; n++) {
      const { what, config, gold } = randomCase(rng, n);
      const play = createRng(`leg-${n}`);
      let state = startPlay(config, play, [], {}, { gold, score: 0 });
      /** What each bed would do, by the state the dart left the hand in. */
      let before: PlayState | null = null;
      let hintWins: string | null = null;
      for (let i = 0; state.phase !== "leg-over"; i++) {
        expect(i, `${what} never ends`).toBeLessThan(60_000);
        let input: Parameters<typeof stepPlay>[2] = IDLE;
        if (state.phase === "aiming" && state.turn === 0 && state.phaseMs >= 300) {
          // A leg saved and read back goes on as it was, whatever the upgrades remember.
          if (rng.next() < 0.1) {
            const saved = JSON.parse(JSON.stringify(snapshotPlay(state)));
            expect(restorePlay(config, saved).effects, what).toEqual(state.effects);
          }
          const aim = leadAim(state, config, aimOf(state, config, rng));
          before = state;
          const route = summarizePlay(state, config).checkout;
          hintWins = route?.length === 1 ? (route[0]?.label ?? null) : null;
          input = { aim, breathe: false, throw: true };
        }
        const step = stepPlay(state, config, input, STEP, play);
        for (const event of step.events) {
          if (event.type !== "landed" || before === null) continue;
          const thrown = event.match.find((m) => m.type === "dartThrown");
          if (thrown?.type !== "dartThrown" || thrown.player !== 0) continue;
          const { dart } = thrown;
          const landed = step.state.darts.at(-1)?.hit ?? NOTHING;
          const said = aimedPoints(before, config, landed);
          if (said !== null) {
            checked++;
            const bust = dart.outcome === "bust" || dart.forgiven !== null;
            expect({ points: bust ? 0 : dart.hit.score, bust }, `${what} at ${dart.scoreBefore}`)
              // A bust is said before Lucky Bounce forgives it.
              .toEqual({ points: said.points, bust: said.bust || dart.forgiven !== null });
          }
          const bed = boardTargets(before.geometry).find(
            (t) => t.hit.ring === landed.ring && t.hit.segment === landed.segment,
          );
          if (hintWins !== null && bed?.label === hintWins) {
            expect(step.state.match.winner ?? dart.scoreAfter, `${what}: ${hintWins}`).toBe(0);
          }
        }
        state = step.state;
      }
      const leg = currentLeg(state.match);
      const mine = leg.visits.filter((v) => v.player === 0);
      if (state.match.winner === 0) finished++;
      expect(Math.max(...mine.map((v) => v.darts.length)), what).toBeLessThanOrEqual(LONGEST_VISIT);
      expect(leg.visits.length, what).toBeLessThan(200);
      const earned = state.economy.gold - gold;
      expect(earned, what).toBeGreaterThanOrEqual(0);
      expect(earned, what).toBeLessThan(700);
    }
    // Both players win some, and the pointer had something to say about thousands of darts.
    expect(finished).toBeGreaterThan(CASES / 4);
    expect(finished).toBeLessThan(CASES);
    expect(checked).toBeGreaterThan(1000);
  });
});
