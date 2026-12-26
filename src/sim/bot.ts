import { checkoutSolver, findCheckout, findCheckoutAcross } from "../core/ai/checkout";
import { chooseAim } from "../core/ai/opponent";
import { expectedWith, spreadOf } from "../core/ai/spreads";
import type { Target } from "../core/ai/targets";
import type { BoardGeometry } from "../core/board/geometry";
import type { DartInfo } from "../core/effects/effect";
import { createPipeline, type EffectPipeline, NO_EFFECTS } from "../core/effects/pipeline";
import { currentLeg, currentPlayer } from "../core/match/match";
import { type HitScorer, scoredHit } from "../core/match/rules";
import { BULL_AIM, NO_AIM } from "../core/play/conditions";
import { coverOver } from "../core/play/cover";
import { blockerAt } from "../core/play/obstacles";
import {
  conditionsOf,
  leadAim,
  type PlayConfig,
  type PlayInput,
  type PlayState,
  type RoutePlan,
  routePlan,
  throwParamsOf,
} from "../core/play/play";
import { CUCKOO, cuckooOut } from "../core/play/startle";
import type { Rng } from "../core/rng";
import { PLAYER } from "../core/run/run";
import { reticleAt, stepThrower } from "../core/throw/thrower";
import type { Vec2 } from "../core/vec2";
import { type Planning, type SkillPolicy, TIMER_MARGIN_MS } from "./policy";

/**
 * The quick bot at the oche: it throws the player's darts through the real throw model, one fixed
 * step at a time. How well it times its throws and where it aims come from its skill's policy
 * (`policy.ts`, which documents both).
 *
 * It points at its target at once and throws after 0.3 to 1.5 seconds, so it never feels the visit
 * timer or a dragging aim. The simulator's own player is the human bot (`human.ts`), which does. This
 * one is kept to compare against, and both choose their targets here (`targetNow`).
 *
 * It is stateful (it remembers the dart it is lining up and a click on its way), so use one bot
 * per run. Its own randomness (reaction times) comes from its own `Rng`, so it never takes a number
 * from the game's streams: the same run seed and skill give the same run.
 */
export interface ThrowBot {
  /** What the player does this step, for the leg at the oche. */
  input(state: PlayState, config: PlayConfig): BotInput;
}

/** What a bot does, and for how long. */
export interface BotInput extends PlayInput {
  /**
   * How long nothing but time passes, in milliseconds: the bot would give this same input at every
   * step of it, so the simulator may take it in one step. One fixed step when left out.
   */
  readonly forMs?: number;
}

const IDLE: PlayInput = Object.freeze({ aim: null, breathe: false, throw: false });

interface Lining {
  /**
   * Which dart: the visits finished in the leg and the darts thrown in the visit in play. A new
   * dart also starts whenever play starts aiming afresh (`phaseMs` 0).
   */
  readonly key: string;
  /** The bed it aims at. */
  readonly target: Target;
  /**
   * Where it points to hit it, on the board at rest: the bed's aim point, off by this dart's aim
   * error. The bot takes this point for the bed, so it doesn't know it is off.
   */
  readonly point: Vec2;
  /** This dart's reaction time, in milliseconds. */
  readonly reactionMs: number;
  /** When the click lands, in the dart's aiming time (`phaseMs`), once it has decided. */
  clickAtMs: number | null;
}

export function createThrowBot(policy: SkillPolicy, rng: Rng): ThrowBot {
  let lining: Lining | null = null;
  return {
    input(state, config) {
      if (state.phase !== "aiming" || currentPlayer(state.match) !== PLAYER) return IDLE;
      const leg = currentLeg(state.match);
      const visit = leg.current;
      if (visit === null) return IDLE;
      const key = `${leg.visits.length}:${visit.darts.length}`;
      if (lining === null || lining.key !== key || state.phaseMs === 0) {
        const target = targetNow(policy, state, config);
        // It finds a bed it can't see less exactly: up to twice as far off when it is hidden.
        const hidden = coverOver(
          leadAim(state, config, target.aim),
          conditionsOf(state, config),
          state.timeMs,
        );
        const aimErrorMm = policy.aimErrorMm * (1 + hidden);
        lining = {
          key,
          target,
          point: {
            x: target.aim.x + rng.gaussian(0, aimErrorMm),
            y: target.aim.y + rng.gaussian(0, aimErrorMm),
          },
          reactionMs: Math.max(0, rng.gaussian(policy.reactionMs, policy.reactionJitterMs)),
          clickAtMs: null,
        };
      }
      return aimAndRelease(policy, lining, state, config);
    },
  };
}

/** The dart in the bot's hand, and how the leg's effects score a bed for it. */
export interface InHand {
  readonly remaining: number;
  readonly dartsLeft: number;
  readonly scorer: HitScorer;
  /** The same without the player's own upgrades: the rules on the wall. */
  readonly house: HitScorer;
  /** How the darts after it score. */
  readonly plan: RoutePlan;
}

/** The dart in the bot's hand. The player's visit must be in play. */
export function dartInHand(state: PlayState, config: PlayConfig): InHand {
  const leg = currentLeg(state.match);
  const visit = leg.current;
  if (visit === null) throw new Error("no visit is in play");
  const remaining = leg.scores[PLAYER] ?? 0;
  const info: DartInfo = {
    player: PLAYER,
    own: true,
    leg: leg.index,
    index: visit.darts.length,
    dartsAllowed: visit.dartsAllowed,
    remaining,
  };
  const pipeline = pipelineOf(config);
  const scorer = pipeline.scorer(state.effects, info);
  const house = houseRules(pipeline).scorer(state.effects, info);
  const plan = routePlan(pipeline, state.effects, info);
  return { remaining, dartsLeft: visit.dartsAllowed - visit.darts.length, scorer, house, plan };
}

/** Where the bot with `policy` aims the dart in its hand. The player's visit must be in play. */
export function targetNow(
  policy: Pick<SkillPolicy, "planning" | "aimSigmaMm">,
  state: PlayState,
  config: PlayConfig,
): Target {
  const { remaining, dartsLeft, scorer, house, plan } = dartInHand(state, config);
  const { openingAim } = conditionsOf(state, config);
  // It reads the twist: where it pays to open a visit, it opens there while no finish is near.
  if (openingAim !== NO_AIM && remaining > SCORING_ABOVE) {
    if (currentLeg(state.match).current?.darts.length === 0) {
      const label = openingAim === BULL_AIM ? "Bull" : `T${openingAim}`;
      const opener = checkoutSolver(state.geometry).targets.find((t) => t.label === label);
      if (opener !== undefined) return opener;
    }
  }
  return chooseTarget(policy, remaining, dartsLeft, state.geometry, scorer, house, plan);
}

function pipelineOf(config: PlayConfig): EffectPipeline {
  return config.effects ?? NO_EFFECTS;
}

const houses = new WeakMap<EffectPipeline, EffectPipeline>();

/** The leg's effects without the player's own upgrades: what a player reads off the wall. */
function houseRules(pipeline: EffectPipeline): EffectPipeline {
  let house = houses.get(pipeline);
  if (house === undefined) {
    house = createPipeline(pipeline.effects.filter((e) => e.owned !== true));
    houses.set(pipeline, house);
  }
  return house;
}

/** One step of lining up `lining`'s dart: where to point, whether to breathe, whether to click. */
function aimAndRelease(
  policy: SkillPolicy,
  lining: Lining,
  state: PlayState,
  config: PlayConfig,
): PlayInput {
  const conditions = conditionsOf(state, config);
  const params = throwParamsOf(state, config);
  // Where the bed will be when a dart released now sticks: ahead of a moving board.
  const aim = leadAim(state, config, lining.point);
  const now = state.phaseMs;
  const breatheHeld = (distance: number): boolean => {
    switch (policy.breathe) {
      case "never":
        return false;
      case "always":
        return true;
      case "near":
        return lining.clickAtMs !== null || distance <= policy.breatheWithinMm;
    }
  };

  const reticle = reticleAt(state.thrower, params, state.aim);
  const distanceNow = Math.hypot(reticle.x - aim.x, reticle.y - aim.y);
  if (lining.clickAtMs !== null) {
    return { aim, breathe: breatheHeld(distanceNow), throw: now >= lining.clickAtMs };
  }

  // Judge the distance where the reticle will be after the share of the reaction time it reads ahead.
  const aheadMs = policy.reactionMs * policy.anticipation;
  const breathe = breatheHeld(distanceNow);
  const ahead =
    aheadMs > 0
      ? reticleAt(stepThrower(state.thrower, params, breathe, aheadMs), params, state.aim)
      : reticle;
  const there = aheadMs > 0 ? leadAim(state, config, lining.point, aheadMs) : aim;
  const distance = Math.hypot(ahead.x - there.x, ahead.y - there.y);

  const visit = currentLeg(state.match).current;
  const dartsLeft = visit === null ? 1 : visit.dartsAllowed - visit.darts.length;
  const timeLeft = conditions.visitTimeMs - state.visitClockMs;
  const late = timeLeft - lining.reactionMs <= TIMER_MARGIN_MS * dartsLeft;
  const waited = now / policy.patienceMs;
  const tolerance = policy.toleranceMm * (1 + policy.relax * waited);
  if (!late && waitsFor(there, state, config, lining.reactionMs)) {
    return { aim, breathe: false, throw: false };
  }
  if (late || distance <= tolerance) {
    lining.clickAtMs = now + lining.reactionMs;
    return { aim, breathe, throw: lining.reactionMs <= 0 };
  }
  return { aim, breathe, throw: false };
}

/**
 * Where the bot aims its next dart, on the board at rest, by its policy's `planning` (see
 * `policy.ts`), with `remaining` to go and `dartsLeft` in the visit. `scorer` is how the leg's
 * effects score each bed for this dart, and `house` how they do without the player's own upgrades: the
 * rules on the wall. A naive bot forgets its upgrades but plays by the leg's rules. `plan` is how
 * the darts after this one score, so a bot that plans a route follows none that the darts
 * after the first wouldn't score. A dart that can win the leg from far up is taken by every bot that knows
 * its upgrades. No bot throws for score at a number that is shut.
 */
export function chooseTarget(
  policy: Pick<SkillPolicy, "planning" | "aimSigmaMm">,
  remaining: number,
  dartsLeft: number,
  geometry: BoardGeometry,
  scorer: HitScorer,
  house: HitScorer = scoredHit,
  plan: RoutePlan = { steps: [] },
): Target {
  const planning: Planning = policy.planning;
  if (planning !== "naive" && remaining > SCORING_ABOVE) {
    const win = findCheckout(remaining, 1, geometry, scorer)?.darts[0];
    if (win !== undefined) return win;
  }
  if (planning === "smart") {
    const sigma = policy.aimSigmaMm;
    if (remaining > SCORING_ABOVE) return bestPaying(geometry, sigma, scorer, house);
    return chooseAim(remaining, dartsLeft, geometry, { scoring: sigma, finishing: sigma }, scorer)
      .target;
  }
  const route =
    planning === "naive"
      ? findCheckout(remaining, dartsLeft, geometry, house, plan.dear)
      : findCheckoutAcross(remaining, dartsLeft, geometry, { ...plan, scorer });
  return route?.darts[0] ?? openTreble(geometry, planning === "naive" ? house : scorer, house);
}

/**
 * With more than this left no finish is near, so a smart bot only counts points. The highest
 * three-dart finish is 170, so the dart after next is soon enough to think about the leave.
 */
const SCORING_ABOVE = 230;

/** The beds worth aiming at for points: every treble, the outer bull and the bull. */
const PAYING: readonly Target["bed"][] = ["treble", "outer-bull", "bull"];

/**
 * The treble or bull that pays most on average with everything the player owns counted in: with the
 * right upgrades the bull is worth more than the treble 20, and a person would see that. Where a rule
 * makes the other beds worth more, it weighs those up too. The opponent AI has no upgrades to weigh up, so
 * `chooseAim` mostly ranks the trebles as they are.
 */
export function bestPaying(
  geometry: BoardGeometry,
  sigma: number,
  scorer: HitScorer,
  house: HitScorer,
): Target {
  const targets = checkoutSolver(geometry).targets;
  const usual = targets.filter(({ bed }) => PAYING.includes(bed));
  let best: { target: Target; total: number } | null = null;
  for (const target of turnsHeads(targets, house) ? targets : usual) {
    const total = expectedWith(spreadOf(target, sigma, geometry), scorer);
    if (best === null || total > best.total) best = { target, total };
  }
  return best?.target ?? treble20(geometry);
}

/** Whether by the rules on the wall some single or double scores as much as any treble. */
function turnsHeads(targets: readonly Target[], house: HitScorer): boolean {
  const most = (beds: readonly Target["bed"][]): number =>
    Math.max(0, ...targets.filter((t) => beds.includes(t.bed)).map((t) => worthOf(t, house)));
  return most(["single", "double"]) >= most(["treble"]);
}

const worthOf = (target: Target, scorer: HitScorer): number => scorer(target.hit).hit.score;

/** The treble 20, or the bed that scores most when a rule shuts its number or makes it worth less. */
function openTreble(geometry: BoardGeometry, scorer: HitScorer, house: HitScorer): Target {
  const targets = checkoutSolver(geometry).targets;
  const first = treble20(geometry);
  const bent = turnsHeads(targets, house);
  if (!bent && worthOf(first, scorer) > 0) return first;
  return targets
    .filter((t) => bent || t.bed === first.bed)
    .reduce((best, t) => (worthOf(t, scorer) > worthOf(best, scorer) ? t : best), first);
}

/**
 * Whether somebody who looks waits before they throw at `point`, in front of the board, with a dart that
 * leaves the hand in `aheadMs`: something is in the way, or the clock is about to call.
 */
export function waitsFor(
  point: Vec2,
  state: PlayState,
  config: PlayConfig,
  aheadMs: number,
): boolean {
  const conditions = conditionsOf(state, config);
  const { cuckoo } = conditions;
  const at = state.timeMs + aheadMs;
  if (cuckooOut(cuckoo, at) > 0.1 || cuckooOut(cuckoo, at + CUCKOO.jumpMs) > 0.1) return true;
  return blockerAt(point, conditions, at + config.flightMs) !== null;
}

/** The treble 20 wherever the board has it, or its first treble, or its first bed. */
function treble20(geometry: BoardGeometry): Target {
  const targets = checkoutSolver(geometry).targets;
  const found =
    targets.find((t) => t.label === "T20") ?? targets.find((t) => t.bed === "treble") ?? targets[0];
  if (found === undefined) throw new Error("the board has nothing to aim at");
  return found;
}
