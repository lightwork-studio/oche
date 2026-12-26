import type { Target } from "../core/ai/targets";
import { NO_MODIFIERS, turnPoint } from "../core/board/geometry";
import { currentLeg, currentPlayer } from "../core/match/match";
import { inFront } from "../core/play/board-motion";
import { coverOver } from "../core/play/cover";
import {
  boardPose,
  conditionsOf,
  type PlayConfig,
  type PlayInput,
  type PlayState,
  poseAfter,
  throwParamsOf,
} from "../core/play/play";
import { againstDrag } from "../core/play/tide";
import type { Rng } from "../core/rng";
import { PLAYER } from "../core/run/run";
import { reticleAt, stepThrower } from "../core/throw/thrower";
import type { Vec2 } from "../core/vec2";
import { lightLevel } from "../render/flicker";
import { type AimChoice, answering } from "./answers";
import { type BotInput, type ThrowBot, waitsFor } from "./bot";
import { MAX_SKILL, MIN_SKILL, type SkillPolicy } from "./policy";

/**
 * The human bot: it throws the player's darts the way a person at the mouse does, so that what works
 * on time, sway, breath or sight changes its results as it would change theirs.
 *
 * **One dart.**
 * 1. **Look.** It finds its bed and makes up its mind. This takes most of a dart's time, `lookMs`
 *    give or take (log-normal, `lookSpread`), and less for the bed it threw at last.
 * 2. **Move.** The mouse travels to the bed, longer for a longer way (Fitts's law), and ends up a
 *    little off it (`aimErrorMm`), which the bot doesn't know.
 * 3. **Watch.** It sees the reticle drift and steers against it every `STEER_EVERY_MS`, a reaction
 *    late and only part of the way (`steer`), holds its breath by its habit, and after `settleMs`
 *    waits for the reticle to come within `toleranceMm`. The longer it waits, the less fussy it gets.
 * 4. **Click.** The click lands a reaction time later, so the reticle has moved on by then.
 *
 * **The clock.** With less than `hurryMs` left for each dart of the visit it hurries: it looks for
 * less long, settles for less and aims worse, the more the less time there is. It throws a dart it
 * isn't happy with when the time runs out, but it only glances at the clock (`clockErrorMs`), and now
 * and then its mind wanders (`lapseChance`), so sometimes a dart is lost to the timer.
 *
 * **What it feels, and where.**
 * - The visit time (Last Call, Closing Time, the Gold Watch): the clock, above.
 * - A dragging aim (Sticky Floor): the move arrives late, and its steering overshoots, because it
 *   corrects what it sees before the last correction has arrived.
 * - The sway, its pace and the breath: the watch. The breath runs out, and is wasted by habit.
 * - A board that turns or swings (Merry-Go-Round, Heavy Swell): it follows the bed by eye, but leads
 *   it by only `lead` of the way and times it a little wrong. It also has to find a number that has
 *   turned away from its usual place.
 * - Failing lights (Power Cut): in a dip it neither steers nor clicks unless time is running out, and
 *   a mouse set down in the dark is further off.
 * - A covered bed (Smoke Break, Spotlight): it sets the mouse down further off the less it sees of
 *   the bed. A bed that is mostly hidden it can't line up with, so it neither steers nor clicks until
 *   the smoke has passed, unless time is running out. The dark around the pool of light never hides
 *   a bed that far, so there it throws on.
 * - Narrower beds, a quicker hand and less breath (Black Ice, Jukebox, Thin Air) need no rule of
 *   their own: the board, the sway and the breath it throws with are the leg's.
 * - Moved numbers (Wrong Numbers): it has to find a number that isn't in its usual place.
 * - An opponent's habit and a boss's house rule: it has read them, and aims by them (`answers.ts`). The
 *   landlady's clock is the clock, above.
 *
 * Its target, its shopping and its cards come from the skill's policy (`policy.ts`), like the quick
 * bot's. `docs/simulator.md` says how the numbers below were set and which of them are guesses.
 */
export interface HumanThrow {
  readonly skill: number;
  /** The median time to look at a new bed, in milliseconds, and the log-normal spread around it. */
  readonly lookMs: number;
  readonly lookSpread: number;
  /** How far off the bed's middle the mouse is set down, per axis, as a standard deviation. */
  readonly aimErrorMm: number;
  /** The share of the drift it sees that each correction takes back, from 0 to 1. */
  readonly steer: number;
  /** The least time it watches the drift before it is ready to click, in milliseconds. */
  readonly settleMs: number;
  /** How close to its point the reticle must be to click, before any waiting. */
  readonly toleranceMm: number;
  /** After this long in the watch the tolerance has doubled. */
  readonly patienceMs: number;
  /** The time from deciding to clicking, and its standard deviation. */
  readonly reactionMs: number;
  readonly reactionJitterMs: number;
  /** The share of the reaction time it reads the sway ahead when it decides, from 0 to 1. */
  readonly anticipation: number;
  readonly breath: BreathHabit;
  /** It hurries once it has less than this for each dart left in the visit, in milliseconds. */
  readonly hurryMs: number;
  /** How much worse it aims with no time left at all: 1 doubles the aim error. */
  readonly hurryError: number;
  /** How wrong its idea of the time left is, as a standard deviation in milliseconds. */
  readonly clockErrorMs: number;
  /** The chance that its mind wanders over a dart. */
  readonly lapseChance: number;
  /** The share of the lead a moving board needs that it gives, from 0 to 1. */
  readonly lead: number;
  /** How long it takes to find a number that has moved, in milliseconds. */
  readonly searchMs: number;
}

/**
 * When it holds its breath:
 * - `early`: from the moment the mouse moves until the breath runs out, so most of it is wasted and
 *   the later darts get none;
 * - `watching`: from the start of the watch, until the breath runs out;
 * - `sharing`: from the start of the watch, but no more than the dart's share of what is left.
 */
export type BreathHabit = "early" | "watching" | "sharing";

/** How often it corrects its aim: people correct a tracked target two to three times a second. */
export const STEER_EVERY_MS = 380;
/** A look at the bed it threw at last takes this share of a look at a new one. */
const REPEAT_LOOK = 0.75;
/** The move by Fitts's law: a start and a time for each doubling of the way. */
const MOVE_BASE_MS = 160;
const MOVE_PER_BIT_MS = 90;
const MOVE_WIDTH_MM = 20;
/** How much of its look a bot with no time left drops. */
const HURRY_LOOK = 0.65;
/** The least a dart gets for its look, however late it is. */
const MIN_LOOK_MS = 120;
/** What it keeps for each dart after this one, in milliseconds of the clock. */
const KEEP_PER_DART_MS = 1100;
/** How far ahead of the end it means to have clicked. */
const CLICK_MARGIN_MS = 350;
/** How long its mind wanders: from the first to the second, evenly. */
const LAPSE_MS = [2500, 9000] as const;
/** How far off it judges when a moving bed is where, as a standard deviation in milliseconds. */
const LEAD_ERROR_MS = 90;
/** Below this share of the light it can't see the reticle against the board. */
const TOO_DARK = 0.6;
/** A bed this covered it can't line up with. More than the dark takes, less than thick smoke. */
const TOO_HIDDEN = 0.5;
/** How much further off the mouse is set down on a bed it can't see at all: 1 doubles the error. */
const BLIND_ERROR = 1;

/** The human bot at each skill, from 1 to 5. */
export const HUMANS: readonly HumanThrow[] = Object.freeze([
  {
    skill: 1,
    lookMs: 2010,
    lookSpread: 0.42,
    aimErrorMm: 30.8,
    steer: 0.25,
    settleMs: 500,
    toleranceMm: 11,
    patienceMs: 1200,
    reactionMs: 260,
    reactionJitterMs: 90,
    anticipation: 0,
    breath: "early",
    hurryMs: 4800,
    hurryError: 0.9,
    clockErrorMs: 700,
    lapseChance: 0.02,
    lead: 0.3,
    searchMs: 1100,
  },
  {
    skill: 2,
    lookMs: 1800,
    lookSpread: 0.38,
    aimErrorMm: 18.8,
    steer: 0.35,
    settleMs: 480,
    toleranceMm: 8,
    patienceMs: 1400,
    reactionMs: 230,
    reactionJitterMs: 75,
    anticipation: 0.15,
    breath: "watching",
    hurryMs: 4400,
    hurryError: 0.8,
    clockErrorMs: 600,
    lapseChance: 0.015,
    lead: 0.45,
    searchMs: 900,
  },
  {
    skill: 3,
    lookMs: 1520,
    lookSpread: 0.34,
    aimErrorMm: 13.3,
    steer: 0.45,
    settleMs: 460,
    toleranceMm: 6.5,
    patienceMs: 1600,
    reactionMs: 210,
    reactionJitterMs: 60,
    anticipation: 0.4,
    breath: "watching",
    hurryMs: 4000,
    hurryError: 0.7,
    clockErrorMs: 500,
    lapseChance: 0.01,
    lead: 0.6,
    searchMs: 750,
  },
  {
    skill: 4,
    lookMs: 1620,
    lookSpread: 0.3,
    aimErrorMm: 10.6,
    steer: 0.5,
    settleMs: 400,
    toleranceMm: 5,
    patienceMs: 1800,
    reactionMs: 190,
    reactionJitterMs: 42,
    anticipation: 0.65,
    breath: "sharing",
    hurryMs: 3600,
    hurryError: 0.6,
    clockErrorMs: 400,
    lapseChance: 0.006,
    lead: 0.75,
    searchMs: 600,
  },
  {
    skill: 5,
    lookMs: 1640,
    lookSpread: 0.26,
    aimErrorMm: 9.15,
    steer: 0.55,
    settleMs: 350,
    toleranceMm: 4.5,
    patienceMs: 2000,
    reactionMs: 175,
    reactionJitterMs: 32,
    anticipation: 0.8,
    breath: "sharing",
    hurryMs: 3300,
    hurryError: 0.5,
    clockErrorMs: 300,
    lapseChance: 0.004,
    lead: 0.85,
    searchMs: 500,
  },
] satisfies HumanThrow[]);

/** The human bot's throw at `skill`. Throws a `RangeError` for a skill outside 1 to 5. */
export function humanThrow(skill: number): HumanThrow {
  const found = HUMANS.find((h) => h.skill === skill);
  if (found === undefined) {
    throw new RangeError(
      `skill must be a whole number from ${MIN_SKILL} to ${MAX_SKILL}: ${skill}`,
    );
  }
  return found;
}

/**
 * `human` with everything it does about the clock `factor` times as strong: when it starts to hurry,
 * how much worse it aims then and how wrong it is about the time left. All three are guesses.
 */
export function hurriedBy(human: HumanThrow, factor: number): HumanThrow {
  return {
    ...human,
    hurryMs: human.hurryMs * factor,
    hurryError: human.hurryError * factor,
    clockErrorMs: human.clockErrorMs * factor,
  };
}

/** One dart from the first look to the click, planned when it starts. Times are its `phaseMs`. */
interface Plan {
  readonly key: string;
  readonly target: Target;
  /** How far off the bed the mouse is set down. Drawn at the start, so the draws keep their order. */
  readonly offX: number;
  readonly offY: number;
  readonly pressure: number;
  readonly lead: number;
  readonly leadOffMs: number;
  readonly reactionMs: number;
  readonly moveFrom: number;
  readonly watchFrom: number;
  /** When it throws whatever the reticle shows. */
  readonly latest: number;
  readonly start: Vec2;
  /** The point it goes for, on the board at rest, once it knows how dark it is. */
  point: Vec2 | null;
  /** How far it has steered off that point, against the sway. */
  steered: Vec2;
  /** A correction on its way to the hand, and when it gets there. */
  correction: { readonly at: number; readonly to: Vec2 } | null;
  nextLook: number;
  /** Breath this dart may use, once it holds it. */
  breathTo: number | null;
  clickAt: number | null;
}

/**
 * A human bot with this throw, planning with `policy`. Like the quick bot it is stateful, so use one
 * per run, and it draws only from its own `rng`. `choose` is where it aims.
 */
export function createHumanBot(
  human: HumanThrow,
  policy: Pick<SkillPolicy, "planning" | "aimSigmaMm">,
  rng: Rng,
  choose: AimChoice = answering,
): ThrowBot {
  let plan: Plan | null = null;
  let mouse: Vec2 = { x: 0, y: 0 };
  let last: { readonly bed: string; readonly visit: number } | null = null;

  const planDart = (key: string, visit: number, state: PlayState, config: PlayConfig): Plan => {
    const target = choose(policy, state, config);
    const dart = currentLeg(state.match).current;
    const dartsLeft = dart === null ? 1 : dart.dartsAllowed - dart.darts.length;
    const conditions = conditionsOf(state, config);
    const timeLeft = conditions.visitTimeMs - state.visitClockMs;
    const pressure = clamp01(1 - timeLeft / dartsLeft / human.hurryMs);

    // Always the same draws in the same order, so two legs of one seed stay side by side.
    const lookDraw = Math.exp(rng.gaussian(0, human.lookSpread));
    const errorScale = human.aimErrorMm * (1 + human.hurryError * pressure);
    const offX = rng.gaussian(0, errorScale);
    const offY = rng.gaussian(0, errorScale);
    const reactionMs = Math.max(60, rng.gaussian(human.reactionMs, human.reactionJitterMs));
    const clockOff = rng.gaussian(0, human.clockErrorMs);
    const lead = clamp01(rng.gaussian(human.lead, 0.2));
    const leadOffMs = rng.gaussian(0, LEAD_ERROR_MS);
    const wanders = rng.next() < human.lapseChance;
    const lapse = LAPSE_MS[0] + (LAPSE_MS[1] - LAPSE_MS[0]) * rng.next();

    const latest =
      timeLeft - KEEP_PER_DART_MS * (dartsLeft - 1) - CLICK_MARGIN_MS - reactionMs + clockOff;
    const far = Math.hypot(target.aim.x - mouse.x, target.aim.y - mouse.y);
    const moveMs =
      (MOVE_BASE_MS + MOVE_PER_BIT_MS * Math.log2(far / MOVE_WIDTH_MM + 1)) * (1 - 0.4 * pressure);
    let look = human.lookMs * lookDraw * (1 - HURRY_LOOK * pressure);
    if (last?.bed === target.label) look *= REPEAT_LOOK;
    if (last?.bed !== target.label || last.visit !== visit) {
      look += searchFor(human, target, state.spinDeg);
    }
    // It cuts the look short when it is late, unless its mind is elsewhere.
    look = Math.max(MIN_LOOK_MS, Math.min(look, latest - moveMs)) + (wanders ? lapse : 0);
    last = { bed: target.label, visit };
    return {
      key,
      target,
      offX,
      offY,
      pressure,
      lead,
      leadOffMs,
      reactionMs,
      moveFrom: look,
      watchFrom: look + moveMs,
      latest,
      start: mouse,
      point: null,
      steered: { x: 0, y: 0 },
      correction: null,
      nextLook: look + moveMs,
      breathTo: null,
      clickAt: null,
    };
  };

  return {
    input(state, config) {
      if (state.phase !== "aiming" || currentPlayer(state.match) !== PLAYER) return IDLE;
      const leg = currentLeg(state.match);
      if (leg.current === null) return IDLE;
      const key = `${leg.index}:${leg.visits.length}:${leg.current.darts.length}`;
      if (plan === null || plan.key !== key || state.phaseMs === 0) {
        plan = planDart(key, leg.visits.length, state, config);
      }
      const input = throwDart(human, plan, state, config);
      if (input.aim !== null) mouse = input.aim;
      return input;
    },
  };
}

const IDLE: BotInput = Object.freeze({ aim: null, breathe: false, throw: false });

/** One step of `plan`. */
function throwDart(human: HumanThrow, plan: Plan, state: PlayState, config: PlayConfig): BotInput {
  const now = state.phaseMs;
  const conditions = conditionsOf(state, config);
  if (now < plan.moveFrom) {
    const look: PlayInput = { aim: plan.start, breathe: false, throw: false };
    // Nothing happens until the move, so the look is one long step. A breath still fading out from
    // the last dart is stepped, because its fade bends the sway's clock.
    const left = Math.min(plan.moveFrom - now, conditions.visitTimeMs - state.visitClockMs);
    return state.thrower.breath.steadiness === 0 && left > 0 ? { ...look, forMs: left } : look;
  }

  const light = lightLevel(state.timeMs, conditions.flicker, false);
  const pose = boardPose(state, config);
  if (plan.point === null) {
    const seen = light * (1 - coverOver(inFront(plan.target.aim, pose), conditions, state.timeMs));
    const blind = 1 + BLIND_ERROR * (1 - seen);
    plan.point = {
      x: plan.target.aim.x + plan.offX * blind,
      y: plan.target.aim.y + plan.offY * blind,
    };
  }
  const point = plan.point;
  // Where it thinks the bed will be when a dart thrown in `delayMs` sticks.
  const bedIn = (delayMs: number): Vec2 => {
    const aheadMs = (delayMs + config.flightMs) * plan.lead + plan.leadOffMs;
    const there = inFront(point, poseAfter(state, conditions, aheadMs));
    // It aims as much too low in high water as it leads a moving bed too little.
    const higher = againstDrag(there, conditions.tide, state.timeMs + delayMs + config.flightMs);
    return { x: there.x, y: there.y + (higher.y - there.y) * plan.lead };
  };
  const bed = bedIn(0);
  const breath = state.thrower.breath;
  const holding = (from: boolean): boolean => {
    if (!from) return false;
    if (plan.breathTo === null) {
      const visit = currentLeg(state.match).current;
      const dartsLeft = visit === null ? 1 : visit.dartsAllowed - visit.darts.length;
      const share = human.breath === "sharing" ? breath.leftMs / dartsLeft : breath.leftMs;
      plan.breathTo = breath.leftMs - share;
    }
    return breath.leftMs > plan.breathTo;
  };

  if (now < plan.watchFrom) {
    const t = smooth((now - plan.moveFrom) / (plan.watchFrom - plan.moveFrom));
    const aim = {
      x: plan.start.x + (bed.x - plan.start.x) * t,
      y: plan.start.y + (bed.y - plan.start.y) * t,
    };
    return { aim, breathe: holding(human.breath === "early"), throw: false };
  }

  if (plan.correction !== null && now >= plan.correction.at) {
    plan.steered = plan.correction.to;
    plan.correction = null;
  }
  const aim = { x: bed.x + plan.steered.x, y: bed.y + plan.steered.y };
  const breathe = holding(true);
  if (plan.clickAt !== null) return { aim, breathe, throw: now >= plan.clickAt };

  const late = now >= plan.latest;
  const unseen =
    light < TOO_DARK || coverOver(inFront(point, pose), conditions, state.timeMs) > TOO_HIDDEN;
  if (unseen && !late) return { aim, breathe, throw: false };
  // It saves its breath until the way is clear and the bird is in.
  if (!late && waitsFor(bed, state, config, plan.reactionMs)) {
    return { aim, breathe: false, throw: false };
  }

  // It reads the sway ahead by a share of its reaction time, to steer and to click. Its hand goes on
  // following a moving bed until then, so the sway off the bed is the same as with both where they are now.
  const params = throwParamsOf(state, config);
  const aheadMs = human.reactionMs * human.anticipation;
  const thrower =
    aheadMs > 0 ? stepThrower(state.thrower, params, breathe, aheadMs) : state.thrower;
  const reticle = reticleAt(thrower, params, state.aim);
  if (now >= plan.nextLook && plan.correction === null) {
    plan.nextLook = now + STEER_EVERY_MS;
    plan.correction = {
      at: now + human.reactionMs,
      to: {
        x: plan.steered.x - human.steer * (reticle.x - bed.x),
        y: plan.steered.y - human.steer * (reticle.y - bed.y),
      },
    };
  }

  const patience = human.patienceMs * (1 - HURRY_LOOK * plan.pressure);
  const tolerance = human.toleranceMm * (1 + plan.pressure + (now - plan.watchFrom) / patience);
  const ready = now - plan.watchFrom >= human.settleMs * (1 - HURRY_LOOK * plan.pressure);
  if (late || (ready && Math.hypot(reticle.x - bed.x, reticle.y - bed.y) <= tolerance)) {
    plan.clickAt = now + plan.reactionMs;
    // The hand is on the button: it steers no more.
    plan.correction = null;
  }
  return { aim, breathe, throw: false };
}

/** The extra time to find the target's number when it isn't where a dartboard has it. */
function searchFor(human: HumanThrow, target: Target, spinDeg: number): number {
  if (target.segment === null) return 0;
  const at = turnPoint(target.aim, spinDeg);
  const angle = Math.atan2(at.x, at.y);
  const usual = USUAL_ANGLES.get(target.segment);
  return usual !== undefined && Math.cos(angle - usual) > USUAL ? 0 : human.searchMs;
}

/** A number within about half a segment of its usual place is where it is looked for. */
const USUAL = Math.cos(Math.PI / 20);

/** Where each number is on a dartboard, as the angle of its segment's middle from the top. */
const USUAL_ANGLES: ReadonlyMap<number, number> = new Map(
  NO_MODIFIERS.order.map((segment, i) => [segment, (i * Math.PI) / 10]),
);

/** From 0 to 1 along a move that starts and ends at rest. */
function smooth(t: number): number {
  const u = clamp01(t);
  return u * u * u * (10 - 15 * u + 6 * u * u);
}

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}
