import type { EconomyTable } from "../content/economy";
import { createPipeline, type EffectPipeline, type EffectStates } from "../effects/pipeline";
import { DEFAULT_MATCH_CONFIG, type MatchEvent } from "../match/match";
import { checkoutScore, plainValue, plainVisit } from "../match/plain-score";
import { type EconomyState, earn, startEconomy } from "./economy";

/**
 * The base pay: the gold a leg's darts would have paid without the player's upgrades and set
 * bonuses. A leg keeps it beside its economy, and the run and the profile keep it for each leg
 * (`tally.ts`), so what is paid for playing one day can go by it, and gold upgrades don't pay twice.
 *
 * It is a second set of books, by the same rules (`earn`), with a crowd and a hot streak of its own,
 * that sees the leg as if the player owned nothing:
 * - only the effects the player doesn't own change a reward: the opponent card's twist counts, an
 *   upgrade or a set bonus doesn't (`Effect.owned`);
 * - a dart is worth its bed's plain value, so upgrades that change scores don't make a 180, or keep
 *   the streak going;
 * - a dart an upgrade added to the visit pays nothing and moves neither meter.
 *
 * The darts themselves are the ones that were thrown, and so is how the leg went: a checkout pays
 * for the score it was made from. Without upgrades, the base pay is exactly what the leg paid.
 */
export type BasePay = Omit<EconomyState, "score">;

/** The base pay at the start of a leg: nothing yet, and the meters as every leg starts them. */
export function startBasePay(table: EconomyTable): BasePay {
  const { gold, crowd, streak } = startEconomy(table);
  return { gold, crowd, streak };
}

export interface BasePayEnv {
  /** The match player whose pay this is, or null when no player earns. */
  readonly owner: number | null;
  /** Every effect of the leg, the player's own included. */
  readonly pipeline: EffectPipeline;
  /** The effects' state slots, as the dart's scoring saw them. */
  readonly states: EffectStates;
  /** The darts in a visit without any that are added to it as it is thrown (`visitDartsOf`). */
  readonly dartsPerVisit: number;
}

/** The base pay after `events`, the match events of one counted dart. */
export function earnBase(
  base: BasePay,
  table: EconomyTable,
  events: readonly MatchEvent[],
  env: BasePayEnv,
): BasePay {
  const own = env.dartsPerVisit - boughtDarts(env.pipeline, env.states);
  const plain = events.flatMap((event): MatchEvent[] => {
    if (event.type === "dartThrown") {
      if (event.index >= own) return [];
      const { dart } = event;
      if (dart.outcome === "bust" || dart.forgiven !== null) return [event];
      return [{ ...event, dart: { ...dart, scoreAfter: dart.scoreBefore - plainValue(dart.hit) } }];
    }
    if (event.type === "visitEnded") {
      const { visit } = event;
      const darts = visit.darts.slice(0, own);
      return [
        {
          ...event,
          visit: {
            ...visit,
            darts,
            scoreBefore: checkoutScore(visit),
            scored: plainVisit(visit, own),
          },
        },
      ];
    }
    return [event];
  });
  const { economy } = earn({ ...base, score: 0 }, table, plain, {
    owner: env.owner,
    pipeline: withoutOwned(env.pipeline),
    states: env.states,
  });
  return { gold: economy.gold, crowd: economy.crowd, streak: economy.streak };
}

/** Each leg's pipeline keeps the one made from it, so it isn't made again for every dart. */
const made = new WeakMap<EffectPipeline, EffectPipeline>();

/** The darts in every visit that the player's upgrades add to the leg's rules (`modifyMatch`). */
function boughtDarts(pipeline: EffectPipeline, states: EffectStates): number {
  if (!pipeline.effects.some((e) => e.owned === true && e.modifyMatch !== undefined)) return 0;
  const darts = (of: EffectPipeline): number => {
    const rules = of.match(DEFAULT_MATCH_CONFIG, states);
    return rules.ownDarts ?? rules.dartsPerVisit;
  };
  return darts(pipeline) - darts(withoutOwned(pipeline));
}

/** `pipeline` without the effects the player owns. */
function withoutOwned(pipeline: EffectPipeline): EffectPipeline {
  let without = made.get(pipeline);
  if (without === undefined) {
    const others = pipeline.effects.filter((e) => e.owned !== true);
    without = others.length === pipeline.effects.length ? pipeline : createPipeline(others);
    made.set(pipeline, without);
  }
  return without;
}
