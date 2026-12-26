import type { EconomyTable } from "../content/economy";
import { type EffectPipeline, type EffectStates, NO_EFFECTS } from "../effects/pipeline";
import type { Dart, MatchEvent, Visit } from "../match/match";
import { checkoutScore, wonOutright } from "../match/plain-score";

/**
 * The economy: what the player's darts earn in a leg. The numbers are data (`content/economy.ts`);
 * these are the rules that read them.
 *
 * - **Gold per hit.** A dart of the player's that scores pays its ring's gold, times the hot
 *   streak. A dart that scores nothing pays nothing: a miss, a bust, a forgiven bust, or a dart an
 *   effect scored at 0.
 * - **Bonuses.** A visit of 180 or more (`maximum.atLeast`) pays the maximum bonus, and a checkout
 *   pays the checkout bonus, which grows with the score checked out from. Both are times the crowd. A
 *   leg won by a Shanghai (`wonOutright`) pays as a 170 checkout, and no maximum.
 * - **A visit** pays nothing of its own. It is offered to the effects as a reward of 0 when it ends
 *   without a bust, so an upgrade can pay for a good one, and is a reward only once one does.
 * - **The crowd** is a meter from 0 to `crowd.max` that starts each leg at `crowd.start`. Each of
 *   the player's darts moves it by its ring, a dart that busts by `crowd.bust` instead, and a 180
 *   lifts it by `crowd.maximum` once its bonus is paid. Its multiplier runs from ×1 when it is
 *   empty to ×`crowd.full` when it is full.
 * - **The hot streak** counts the player's scoring visits in a row, from 0 to `streak.cap`, and
 *   starts each leg at 0. A visit of `streak.minVisit` points or more with no miss adds a level
 *   when it ends. A miss puts it back to 0 at once, so the rest of that visit pays without it, and
 *   a bust or a visit under `streak.minVisit` puts it back to 0 when the visit ends. Its multiplier
 *   is `1 + streak.step × level`.
 * - **The run score** is a total for the leaderboard (M6). Each dart that scores adds its points
 *   (`hit.scorePerPoint` per point) times the hot streak and the crowd, and each bonus adds its
 *   score times the crowd.
 *
 * Every reward goes through the effects' `modifyReward` hooks (`effects/pipeline.ts`), which may
 * change its gold and score, and is then rounded to whole numbers. Gold and run score stop at
 * `WALLET_MAX`, far past anything a run earns, so a save always holds them, and a reward there
 * reports only what the wallet took. Only the player earns: the
 * opponent's darts pay nothing and move neither meter. A forgiven bust is as if the dart scored
 * nothing: it pays nothing and moves neither meter.
 *
 * **A bust keeps what the visit's earlier darts paid.** This is deliberate: each dart pays when it
 * sticks, and the bust is punished through the meters (the crowd turns, the streak resets), not by
 * taking pay back. So the gold and the run score include points that the match then threw away
 * with the bust.
 *
 * The economy is plain data, part of the leg's state, and the same events always give the same
 * economy. It draws no random numbers.
 */
export type RewardKind = "dart" | "visit" | "maximum" | "checkout";

/** What one reward pays. */
export interface Reward {
  readonly kind: RewardKind;
  readonly gold: number;
  readonly score: number;
}

/** What the run carries from leg to leg: the player's gold and run score. */
export interface Wallet {
  readonly gold: number;
  readonly score: number;
}

/** The economy of a leg: the wallet, which the leg adds to, and the meters, which it starts fresh. */
export interface EconomyState extends Wallet {
  /** The crowd meter, a whole number from 0 to the table's `crowd.max`. */
  readonly crowd: number;
  /** The hot streak's level, from 0 to the table's `streak.cap`. */
  readonly streak: number;
}

export const EMPTY_WALLET: Wallet = Object.freeze({ gold: 0, score: 0 });

/** The most gold, and the highest run score, a run holds. Saves check against it. */
export const WALLET_MAX = 1_000_000_000;

/** The economy at the start of a leg: `wallet` as it is, the crowd at its start, no streak. */
export function startEconomy(table: EconomyTable, wallet: Wallet = EMPTY_WALLET): EconomyState {
  return { gold: wallet.gold, score: wallet.score, crowd: table.crowd.start, streak: 0 };
}

/** The crowd's multiplier: ×1 when the crowd is empty, up to ×`crowd.full` when it is full. */
export function crowdMultiplier(table: EconomyTable, crowd: number): number {
  return 1 + ((table.crowd.full - 1) * crowd) / table.crowd.max;
}

/** The hot streak's multiplier: `1 + streak.step × level`. */
export function streakMultiplier(table: EconomyTable, streak: number): number {
  return 1 + table.streak.step * streak;
}

export interface EarnEnv {
  /** The match player whose economy this is, or null when no player earns. */
  readonly owner: number | null;
  /** The effects whose `modifyReward` hooks change each reward. None when left out. */
  readonly pipeline?: EffectPipeline;
  /** The effects' state slots, as the dart's scoring saw them. */
  readonly states?: EffectStates;
}

export interface Earned {
  readonly economy: EconomyState;
  /** The rewards paid, in order, each as much as the wallet took of it. */
  readonly rewards: readonly Reward[];
}

/**
 * The economy after `events`, the match events of one counted dart (or of a whole replayed leg),
 * and the rewards they paid, in order.
 */
export function earn(
  economy: EconomyState,
  table: EconomyTable,
  events: readonly MatchEvent[],
  env: EarnEnv,
): Earned {
  const pipeline = env.pipeline ?? NO_EFFECTS;
  const states = env.states ?? {};
  let next = economy;
  const rewards: Reward[] = [];
  const crowdBy = (change: number): number =>
    Math.min(table.crowd.max, Math.max(0, next.crowd + change));
  const pay = (base: Reward, dart: Dart, visit: Visit | null): void => {
    const reward = pipeline.reward(base, states, {
      dart,
      visit,
      economy: Object.freeze({ ...next }),
    });
    const gold = Math.min(WALLET_MAX, next.gold + reward.gold);
    const score = Math.min(WALLET_MAX, next.score + reward.score);
    if (base.kind === "visit" && gold === next.gold && score === next.score) return;
    // At the wallet's top, the reward says what the wallet took, not what it would have paid.
    rewards.push({ ...reward, gold: gold - next.gold, score: score - next.score });
    next = { ...next, gold, score };
  };

  for (const event of events) {
    if (event.type === "dartThrown") {
      if (event.player !== env.owner) continue;
      const { dart } = event;
      if (dart.forgiven !== null) continue;
      if (dart.outcome === "bust") {
        next = { ...next, crowd: crowdBy(table.crowd.bust), streak: 0 };
        continue;
      }
      const { ring } = dart.hit;
      const points = dart.scoreBefore - dart.scoreAfter;
      if (points > 0) {
        const streak = streakMultiplier(table, next.streak);
        const crowd = crowdMultiplier(table, next.crowd);
        pay(
          {
            kind: "dart",
            gold: table.hit.gold[ring] * streak,
            score: points * table.hit.scorePerPoint * streak * crowd,
          },
          dart,
          null,
        );
      }
      next = {
        ...next,
        crowd: crowdBy(table.crowd.hit[ring]),
        streak: ring === "miss" ? 0 : next.streak,
      };
    } else if (event.type === "visitEnded") {
      const { visit } = event;
      const last = visit.darts[visit.darts.length - 1];
      if (visit.player !== env.owner || last === undefined) continue;
      if (visit.bust === null) {
        pay({ kind: "visit", gold: 0, score: 0 }, last, visit);
        if (visit.scored >= table.maximum.atLeast && !wonOutright(visit)) {
          pay(bonus("maximum", table.maximum, visit.scored, table, next), last, visit);
          next = { ...next, crowd: crowdBy(table.crowd.maximum) };
        }
        if (visit.checkout) {
          pay(bonus("checkout", table.checkout, checkoutScore(visit), table, next), last, visit);
        }
      }
      const scoring =
        visit.bust === null &&
        visit.scored >= table.streak.minVisit &&
        visit.darts.every((d) => d.hit.ring !== "miss");
      next = { ...next, streak: scoring ? Math.min(table.streak.cap, next.streak + 1) : 0 };
    }
  }
  return { economy: next, rewards };
}

function bonus(
  kind: RewardKind,
  b: EconomyTable["checkout"],
  points: number,
  table: EconomyTable,
  economy: EconomyState,
): Reward {
  const crowd = crowdMultiplier(table, economy.crowd);
  return {
    kind,
    gold: (b.gold + b.goldPerPoint * points) * crowd,
    score: (b.score + b.scorePerPoint * points) * crowd,
  };
}

/** The economy as the HUD and the test hook read it. */
export interface EconomySummary {
  readonly gold: number;
  readonly score: number;
  readonly crowd: { readonly level: number; readonly max: number; readonly multiplier: number };
  readonly streak: { readonly level: number; readonly cap: number; readonly multiplier: number };
}

export function summarizeEconomy(table: EconomyTable, economy: EconomyState): EconomySummary {
  return {
    gold: economy.gold,
    score: economy.score,
    crowd: {
      level: economy.crowd,
      max: table.crowd.max,
      multiplier: crowdMultiplier(table, economy.crowd),
    },
    streak: {
      level: economy.streak,
      cap: table.streak.cap,
      multiplier: streakMultiplier(table, economy.streak),
    },
  };
}
