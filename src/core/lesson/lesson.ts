import { NO_MODIFIERS } from "../board/geometry";
import { hitTest } from "../board/hit-test";
import { GAME_CONTENT } from "../content/game";
import { PLACEHOLDER_LADDER } from "../content/ladder";
import { SHOP } from "../content/shop";
import { createPipeline, type EffectPipeline } from "../effects/pipeline";
import { currentLeg, type MatchEvent } from "../match/match";
import {
  DEFAULT_PLAY_TIMING,
  type HazardInfo,
  HUMAN_SEAT,
  type PlayConfig,
  type PlayEvent,
  type PlayInput,
  type PlayState,
  startPlay,
  stepPlay,
} from "../play/play";
import { createRng } from "../rng";
import { type RunState, startRun } from "../run/run";
import {
  closeShop,
  ownedEffects,
  type ShopAction,
  type ShopResult,
  type ShopView,
  shopAct,
  shopView,
} from "../run/shop";
import { DEFAULT_THROW_PARAMS, type ThrowParams } from "../throw/thrower";

/**
 * The lesson: a new player's first few minutes at the oche, one thing at a time. Each step waits for the
 * player to do what it is about, and a step that goes wrong is simply there again.
 *
 * It plays by the game's own rules. Every leg in it is a leg of `core/play`, with nobody in the other
 * seat, and the shop is the run's shop over a run that is never saved. Only the setting is fixed: what
 * the player starts on, what is on the counter, the gold in their pocket and the hazard that comes.
 * So nothing here knows what a bust or a treble is, it only watches for one.
 *
 * **Nobody gets stuck.** Every try that misses leaves the player a steadier hand (`HELP`), and after the
 * first look at the whole sway the hand is a calmer one than a run's (`HAND`). The clock is slower too, and
 * in the breath's own step letting go of the key is enough for a new breath: one is shorter than the line
 * that explains it.
 *
 * What a step says is the HUD's (`ui/lesson-model.ts`). This only knows how the step is going.
 */
export const LESSON_STEPS = [
  /** Put the ring on the 20. */
  "aim",
  /** Throw a dart into it. */
  "throw",
  /** The same with a hand that sways. */
  "sway",
  /** The same while holding the breath. */
  "breath",
  /** A visit of three darts, against the clock, from 501. */
  "visit",
  /** Another, at the treble. */
  "treble",
  /** Bust on purpose. */
  "bust",
  /** Check out from 40. */
  "double",
  /** Spend some gold. */
  "shop",
  /** A visit while a hazard is announced. */
  "hazard",
  /** Hit the 20 of the board as it turns. */
  "turning",
] as const;
export type LessonStep = (typeof LESSON_STEPS)[number];

/** What went wrong with the last try of a step. */
export type LessonTrouble =
  /** The dart, or the visit, wasn't what the step asks for. */
  | "missed"
  /** The dart left without a held breath. */
  | "no-breath"
  /** The clock ran out. */
  | "time"
  /** The visit bust on the way to a double. */
  | "bust";

export interface LessonView {
  readonly step: LessonStep;
  /** Whether the step is done, and the lesson is about to go on. */
  readonly done: boolean;
  /** What went wrong with the last try, or null before the first. */
  readonly trouble: LessonTrouble | null;
  /** The tries that went wrong so far. */
  readonly tries: number;
  /** Whether the visit is over, with its darts still in the board. */
  readonly over: boolean;
  /** Whether a dart of the visit on show is in a treble. */
  readonly treble: boolean;
  /** Whether they own something that slows a turning board. */
  readonly answered: boolean;
}

export interface Lesson {
  readonly config: PlayConfig;
  readonly state: PlayState;
  /** `shop` while the shop is open, `end` once the lesson is through, or null while a leg is on. */
  readonly screen: "shop" | "end" | null;
  readonly view: LessonView;
  /** The shop, as the HUD shows it, or null while it is closed. */
  readonly shop: ShopView | null;
  step(input: Omit<PlayInput, "rematch">, dtMs: number): readonly PlayEvent[];
  shopAction(action: ShopAction): ShopResult;
  leaveShop(): void;
}

/** The number the lesson aims at, at the top of the board. */
const TARGET = 20;
/** How long the ring has to rest on it, in milliseconds. */
export const AIM_MS = 450;
/**
 * How far the player has to have moved the ring before that counts, in millimetres. The mouse may well be
 * over the 20 as the lesson begins, and then they would have done nothing.
 */
export const LED_MM = 80;
/** How steady the breath must have the hand for a dart to count as thrown on it, from 0 to 1. */
export const HELD = 0.5;
/** The gold in the player's pocket as they go for the double: with what it pays, enough for the shop. */
export const POCKET = 40;
/** What the counter has, the answer to the hazard to come first. */
export const COUNTER = ["sea-legs", "wide-lane", "deep-lungs"] as const;
export const ANSWER = COUNTER[0];
export const HAZARD = "spinning-board";

/** The share of the hand's sway each step has: none to start with, all of it once, and then less. */
const HAND: Readonly<Record<LessonStep, number>> = {
  aim: 0,
  throw: 0,
  sway: 1,
  breath: 1,
  visit: 0.6,
  treble: 0.6,
  bust: 0.6,
  double: 0.6,
  shop: 0,
  hazard: 0.6,
  turning: 0.6,
};
/** What is left of that after each try that went wrong. */
export const HELP = [1, 0.6, 0.35, 0.15] as const;
/**
 * How long the hand takes from none of its sway to all of it, in milliseconds. The hand's place and its
 * drift also go on from one visit and one leg to the next (`keepHand`), so the ring never jumps.
 */
export const EASE_MS = 1500;

/** How long a step stays once it is done, for its last word, in milliseconds. A throw moves on sooner. */
const REST_MS: Readonly<Record<LessonStep, number>> = {
  aim: 900,
  throw: 1300,
  sway: 1300,
  breath: 4000,
  visit: 2200,
  treble: 2200,
  bust: 5000,
  double: 5000,
  shop: 0,
  hazard: 1600,
  turning: 2000,
};
/** How soon a throw moves on. */
export const MOVE_ON_MS = 500;
/** The same where the last word explains something new: what a bust does, and what winning a leg takes. */
export const EXPLAIN_MS = 2500;
const EXPLAINS: ReadonlySet<LessonStep> = new Set(["bust", "double"]);

/** The clock of the first legs, which isn't on show: an hour. */
const NO_CLOCK_MS = 3_600_000;
/** The clock from the first visit on: there is more to read than in a run. */
export const CLOCK_MS = 25_000;
/** How long the darts stay in the board while the last word on them stands. */
const STAY_MS = NO_CLOCK_MS;
/** The same after a visit that has to be thrown again, for the line on why. */
export const AGAIN_MS = 4500;

/** The leg each step starts, or null for one that goes on in the leg of the step before. */
const LEGS: Readonly<
  Record<
    LessonStep,
    {
      readonly startScore: number;
      readonly dartsPerVisit?: number;
      readonly visitTimeMs: number;
      readonly gold?: number;
    } | null
  >
> = {
  // The scoreboard isn't up yet, and nobody throws enough darts to get down from here.
  aim: { startScore: 10_000, visitTimeMs: NO_CLOCK_MS },
  throw: null,
  sway: null,
  // One dart a visit, so each has a whole breath.
  breath: { startScore: 10_000, dartsPerVisit: 1, visitTimeMs: NO_CLOCK_MS },
  visit: { startScore: 501, visitTimeMs: CLOCK_MS },
  treble: null,
  bust: { startScore: 12, visitTimeMs: CLOCK_MS },
  double: { startScore: 40, visitTimeMs: CLOCK_MS, gold: POCKET },
  shop: null,
  hazard: { startScore: 501, visitTimeMs: CLOCK_MS },
  turning: null,
};
/** The steps whose leg starts again after a visit that didn't do it. */
const AGAIN: ReadonlySet<LessonStep> = new Set(["bust", "double", "hazard"]);

const IDLE: PlayInput = Object.freeze({ aim: null, breathe: false, throw: false });

/**
 * Starts the lesson. The same darts at the same moments always go the same way. `usual` is the player's
 * hand before the lesson steadies it, a run's by default.
 */
export function createLesson(usual: ThrowParams = DEFAULT_THROW_PARAMS): Lesson {
  const rng = createRng("lesson");
  let at = 0;
  let done = false;
  let trouble: LessonTrouble | null = null;
  let tries = 0;
  let restMs = 0;
  let aimedMs = 0;
  /** How far the player has moved the ring, or null until it is where their hand was to begin with. */
  let ledMm: number | null = null;
  /** Whether the dart in the air left on a held breath. */
  let held = false;
  let treble = false;
  /** The share of its sway the hand has now, on its way to what the step gives it. */
  let share: number = HAND.aim;
  let screen: Lesson["screen"] = null;
  let run: RunState = { ...startRun("lesson", PLACEHOLDER_LADDER), hazards: [], choice: null };

  const now = (): LessonStep => LESSON_STEPS[at] ?? "turning";
  const shareNow = (): number => HAND[now()] * (HELP[Math.min(tries, HELP.length - 1)] ?? 1);
  const hand = () => {
    const { sway } = usual;
    return { ...usual, sway: { ...sway, amplitudeMm: sway.amplitudeMm * share } };
  };

  /** The hazard's effect with the player's upgrades, which only its leg is played with. */
  const effects = (): { readonly pipeline: EffectPipeline; readonly hazards: HazardInfo[] } => {
    const cap = 1;
    const hazard = GAME_CONTENT.createEffect(HAZARD, HAZARD, { cap, visitsPerLevel: 1 });
    return {
      pipeline: createPipeline([...ownedEffects(run, GAME_CONTENT), hazard]),
      hazards: [{ id: HAZARD, name: GAME_CONTENT.get(HAZARD).name, cap }],
    };
  };

  /** How the leg of the step is played. The hand and the pause are read anew, so a leg stays one leg. */
  const configOf = (step: LessonStep): PlayConfig => {
    const {
      startScore,
      dartsPerVisit = 3,
      visitTimeMs,
    } = LEGS[step] ?? {
      startScore: 501,
      visitTimeMs: CLOCK_MS,
    };
    const played = step === "hazard" ? effects() : null;
    return {
      ...DEFAULT_PLAY_TIMING,
      board: NO_MODIFIERS,
      get throw() {
        return hand();
      },
      ...(played === null ? {} : { effects: played.pipeline, hazards: played.hazards }),
      seats: [HUMAN_SEAT],
      match: { startScore, dartsPerVisit },
      visitTimeMs,
      get visitPauseMs() {
        if (done) return STAY_MS;
        return trouble === "time" || AGAIN.has(now()) ? AGAIN_MS : DEFAULT_PLAY_TIMING.visitPauseMs;
      },
    };
  };
  const startLeg = (): PlayState => {
    const gold = LEGS[now()]?.gold ?? run.gold;
    return startPlay(config, rng, [], undefined, { gold, score: run.score });
  };

  let config = configOf("aim");
  let state = startLeg();

  /** The leg of the step from its start, in the hand that threw the last one. */
  const nextLeg = (): PlayState => keepHand(startLeg(), state);

  const finish = (): void => {
    done = true;
    trouble = null;
    restMs = 0;
  };
  const fail = (why: LessonTrouble): void => {
    trouble = why;
    // A dart thrown without a breath says nothing about the hand.
    if (why !== "no-breath") tries++;
  };
  const enter = (): void => {
    done = false;
    trouble = null;
    tries = 0;
    treble = false;
  };
  /** On to the next step, and what the player sees of it: the darts of the last leg come out. */
  const goOn = (): readonly PlayEvent[] => {
    const cleared = state.darts.length > 0;
    at++;
    enter();
    if (at >= LESSON_STEPS.length) {
      at = LESSON_STEPS.length - 1;
      done = true;
      screen = "end";
      return [];
    }
    if (now() === "shop") {
      const { gold, score } = state.economy;
      run = { ...run, gold, score, shop: { offers: [...COUNTER], rerolls: 0 } };
      screen = "shop";
      return [];
    }
    if (LEGS[now()] === null) {
      // The same leg goes on. The darts of a visit that is over have been looked at for long enough.
      if (state.phase !== "visit-over") return [];
      const { visitPauseMs } = config;
      const played = stepPlay({ ...state, phaseMs: visitPauseMs }, config, IDLE, 0, rng);
      state = keepHand(played.state, state);
      return played.events;
    }
    config = configOf(now());
    state = nextLeg();
    return cleared ? [{ type: "cleared" }] : [];
  };

  /** Whether the ring is on the 20 of the board as it hangs. */
  const onTarget = (): boolean => hitTest(state.aim, state.geometry).segment === TARGET;

  /** Looks at what one step of play did for the step of the lesson. */
  const judge = (events: readonly PlayEvent[]): void => {
    const over = state.phase === "visit-over";
    for (const event of events) {
      if (event.type === "timedOut") {
        fail("time");
        return;
      }
      if (event.type !== "landed") continue;
      const { hit } = event.dart;
      const hitIt = hit.segment === TARGET;
      const did = (type: MatchEvent["type"]): boolean => event.match.some((m) => m.type === type);
      treble ||= hit.ring === "treble";
      switch (now()) {
        case "aim":
        case "shop":
          break;
        case "throw":
        case "sway":
        case "turning":
          if (hitIt) finish();
          else fail("missed");
          break;
        case "breath":
          if (!held) fail("no-breath");
          else if (hitIt) finish();
          else fail("missed");
          break;
        case "visit":
        case "treble":
        case "hazard":
          if (over) finish();
          break;
        case "bust":
          if (did("bust")) finish();
          else if (over) fail("missed");
          break;
        case "double":
          if (did("legWon")) finish();
          else if (did("bust")) fail("bust");
          else if (over) fail("missed");
          break;
      }
    }
  };

  return {
    get config() {
      return config;
    },
    get state() {
      return state;
    },
    get screen() {
      return screen;
    },
    get view() {
      return {
        step: now(),
        done,
        trouble,
        tries,
        over: state.phase === "visit-over",
        treble,
        answered: run.upgrades.includes(ANSWER),
      };
    },
    get shop() {
      return shopView(run, GAME_CONTENT, SHOP);
    },
    step(input, dtMs) {
      if (screen !== null) return [];
      // The dart that follows the ring finding the 20 is the next step's own.
      if (done && now() === "aim" && input.throw) goOn();
      if (done) {
        restMs += dtMs;
        const moveOnMs = EXPLAINS.has(now()) ? EXPLAIN_MS : MOVE_ON_MS;
        if (restMs >= REST_MS[now()] || (input.throw && restMs >= moveOnMs)) return goOn();
      }
      const most = dtMs / EASE_MS;
      share += Math.min(most, Math.max(-most, shareNow() - share));
      const { aim, thrower: hung } = state;
      const played = stepPlay(state, config, { ...input, throw: input.throw && !done }, dtMs, rng);
      state = played.state;
      const { events } = played;
      if (events.some((e) => e.type === "released")) {
        held = hung.breath.steadiness >= HELD;
        // Somebody who throws already has found the ring.
        if (now() === "aim") goOn();
      }
      if (now() === "aim" && !done) {
        if (ledMm !== null) ledMm += Math.hypot(state.aim.x - aim.x, state.aim.y - aim.y);
        else if (input.aim !== null) ledMm = 0;
        aimedMs = onTarget() ? aimedMs + dtMs : 0;
        if (aimedMs >= AIM_MS && (ledMm ?? 0) >= LED_MM) finish();
      }
      if (!done) judge(events);
      if (now() === "breath" && state.phase === "aiming" && !input.breathe) {
        const { thrower } = state;
        const leftMs = usual.breathe.budgetMs;
        state = { ...state, thrower: { ...thrower, breath: { ...thrower.breath, leftMs } } };
      }
      const over = events.some((e) => e.type === "legOver");
      const cleared = over || events.some((e) => e.type === "cleared");
      // The next visit has darts of its own, and maybe a leg.
      if (cleared && !done) {
        treble = false;
        const next = over || AGAIN.has(now()) ? startLeg() : state;
        state = keepHand(next, { aim: state.aim, thrower: hung });
      }
      // Nobody lost, so the end of a leg is nothing but the darts coming out.
      return over ? [...events.filter((e) => e.type !== "legOver"), { type: "cleared" }] : events;
    },
    shopAction(action) {
      if (screen !== "shop") return { ok: false, reason: "closed" };
      const result = shopAct(run, action, GAME_CONTENT, SHOP);
      if (result.ok) run = result.run;
      return result;
    },
    leaveShop() {
      if (screen !== "shop") return;
      run = closeShop(run);
      screen = null;
      goOn();
    },
  };
}

/**
 * `next`, a visit that has just begun, with the aim and the drift of the hand in `last` and a breath of its
 * own. Every visit of a run has a new drift, but there the ring is gone as it changes. In the lesson it is
 * what the player is looking at.
 */
function keepHand(next: PlayState, hand: Pick<PlayState, "aim" | "thrower">): PlayState {
  const { aim, thrower } = hand;
  const breath = { ...thrower.breath, leftMs: next.thrower.breath.leftMs };
  return { ...next, aim, thrower: { ...thrower, breath } };
}

/** What the player has left in the leg on show. */
export function leftIn(state: PlayState): number {
  return currentLeg(state.match).scores[0] ?? 0;
}
