import type { CrowdReaction, MissSurface, SoundCue } from "../audio/cues";
import type { MatchEvent, Visit } from "../core/match/match";
import { wonOutright } from "../core/match/plain-score";
import type { PlayEvent, Seat } from "../core/play/play";
import type { Rng } from "../core/rng";
import type { Vec2 } from "../core/vec2";
import { count } from "../ui/count";

/**
 * Juice: how the game reacts to what happens at the board, on top of the rules. Every dart that
 * lands thunks and shakes the view a little. Trebles, the bull, a 180, a bust and a checkout get a
 * sound and a callout, and the big moments a brief hit-stop, a few frozen frames. A dart that pays
 * the player gold floats a small "+N gold" up from where it landed.
 *
 * This file is plain data and pure functions, so the rules are tested without a browser:
 * - `cuesFor` reads the match events of one step and says what to play and show.
 * - `applyCues`, `stepJuice`, `shakeOffset` and `calloutView` keep the hit-stop, the shake and the
 *   callout over time. They move in the same fixed steps as the game, and the shake draws from its
 *   own seeded `Rng`, so a seed replays the same picture, frame for frame.
 *
 * Juice never changes the game. The scene skips game steps while a hit-stop lasts, so the leg
 * stands still for a moment, but it plays out the same way with or without it.
 */

export type CalloutTone = "treble" | "bull" | "shove" | "maximum" | "bust" | "checkout";

export interface Callout {
  readonly text: string;
  readonly tone: CalloutTone;
  /** Whether it is about the player at the keyboard, rather than the opponent. */
  readonly you: boolean;
}

/** What one step's events call for. */
export interface Cues {
  readonly sounds: readonly SoundCue[];
  /** The callout to show, the biggest moment's if there were several, or null. */
  readonly callout: Callout | null;
  /**
   * The place in the visit of the dart that made the 180 or the checkout called out, or null for any
   * other callout. It needn't be the one that just landed: more may follow the one that made 180.
   */
  readonly madeBy: number | null;
  /** How long the game stands still, in milliseconds. */
  readonly hitStopMs: number;
  /** How hard the view shakes: 0 for none, 1 for a dart in a single. */
  readonly shake: number;
  /** The gold the step's dart paid, with its bonuses, and where it landed, or null for none. */
  readonly gold: { readonly amount: number; readonly at: Vec2 } | null;
  /**
   * How the crowd reacts, the biggest moment's if there were several, or null. Whatever shows or
   * sounds the crowd takes it from here, so what is seen and heard always agree.
   */
  readonly crowd: CrowdReaction | null;
}

/** Hit-stop lengths: three frames for a treble or the bull, more for a 180 and a checkout. */
export const HIT_STOP_MS = Object.freeze({ hit: 50, maximum: 120, checkout: 150 });

/** Shake strength by the ring a dart lands in, and for the big moments. */
export const SHAKE = Object.freeze({
  miss: 0.6,
  single: 1,
  double: 1.3,
  treble: 1.6,
  "outer-bull": 1.4,
  bull: 2,
  maximum: 2.6,
  checkout: 3,
  bust: 1,
});

/** The callout for a visit of 180. */
export const MAXIMUM_TEXT = "ONE HUNDRED AND EIGHTY";

const ONES =
  "ZERO ONE TWO THREE FOUR FIVE SIX SEVEN EIGHT NINE TEN ELEVEN TWELVE THIRTEEN FOURTEEN FIFTEEN SIXTEEN SEVENTEEN EIGHTEEN NINETEEN".split(
    " ",
  );
const TENS = "TWENTY THIRTY FORTY FIFTY SIXTY SEVENTY EIGHTY NINETY".split(" ");

/** `total` as a caller says it, `TWO HUNDRED AND FORTY`: a whole number from 1. From 1,000, digits. */
export function calledTotal(total: number): string {
  if (total >= 1000) return count(total);
  const hundreds = Math.floor(total / 100);
  const rest = total % 100;
  const below =
    rest < 20
      ? ONES[rest]
      : [TENS[Math.floor(rest / 10) - 2], ...(rest % 10 === 0 ? [] : [ONES[rest % 10]])].join("-");
  if (hundreds === 0) return below ?? "";
  return `${ONES[hundreds]} HUNDRED${rest === 0 ? "" : ` AND ${below}`}`;
}

const PRIORITY: Readonly<Record<CalloutTone, number>> = {
  treble: 1,
  bull: 1,
  bust: 2,
  shove: 2,
  maximum: 3,
  checkout: 4,
};

/**
 * The biggest callout since the last darts were pulled out, after a step with `events` and `cues`, or
 * null for none. What makes way for a callout stays away until the visit is over, so that it doesn't
 * come back for the moment between the callout's end and the darts'.
 */
export function calledInVisit(
  called: CalloutTone | null,
  events: readonly PlayEvent[],
  cues: Pick<Cues, "callout">,
): CalloutTone | null {
  const before = events.some((e) => e.type === "cleared") ? null : called;
  const tone = cues.callout?.tone ?? null;
  if (before === null || tone === null) return tone ?? before;
  return PRIORITY[tone] > PRIORITY[before] ? tone : before;
}

/**
 * How the crowd takes the big moments: it is the player's crowd. It cheers their 180s and
 * checkouts, claps politely for the opponent's, and groans at a bust, louder at the player's.
 */
export const CROWD_REACTIONS: Readonly<
  Record<
    "bust" | "maximum" | "checkout",
    { readonly you: CrowdReaction; readonly them: CrowdReaction }
  >
> = Object.freeze({
  bust: { you: { kind: "groan", size: 0.8 }, them: { kind: "groan", size: 0.2 } },
  maximum: { you: { kind: "cheer", size: 0.85 }, them: { kind: "applause", size: 0.7 } },
  checkout: { you: { kind: "cheer", size: 1 }, them: { kind: "applause", size: 0.8 } },
});

/** At the end of a leg that won the run, 1.4 seconds after its checkout, they all cheer again. */
export const RUN_WON_REACTION: CrowdReaction = Object.freeze({ kind: "cheer", size: 1 });

/** A beaten boss: they all cheer again, and the house rings its bell for it. */
export const BOSS_BEATEN_REACTION: CrowdReaction = Object.freeze({ kind: "cheer", size: 0.95 });

/** `cues` for the step in which the player won a boss's leg, and the run goes on. */
export function withBossBeaten(cues: Cues): Cues {
  return {
    ...cues,
    sounds: [...cues.sounds, { name: "boss-beaten" }],
    crowd: BOSS_BEATEN_REACTION,
  };
}

/** `cues` for the step in which the player won the run. */
export function withRunWon(cues: Cues): Cues {
  return { ...cues, crowd: RUN_WON_REACTION };
}

export const NO_CUES: Cues = Object.freeze({
  sounds: Object.freeze([]),
  callout: null,
  madeBy: null,
  hitStopMs: 0,
  shake: 0,
  gold: null,
  crowd: null,
});

/**
 * What the events of one step call for. A dart the visit timer counted as a miss was never thrown, so
 * it makes no sound. The visit it ends is still called.
 *
 * - `dartThrown`: a thunk and a shake by ring. A treble or the bull that scores also gets a
 *   callout ("TREBLE 20", "BULLSEYE") and a hit-stop.
 * - `bust`: the bust sound and "BUST".
 * - `visitEnded` with a total of 180, or with 180 from its first three darts when it has more: the
 *   maximum sound, the visit's total in words ("ONE HUNDRED AND EIGHTY", or "TWO HUNDRED AND FORTY"
 *   after a fourth treble 20) and a longer hit-stop. `madeBy` is the dart that took it to 180.
 * - `legWon`: the checkout sound, "CHECKOUT 96" with the score the visit finished from, and the
 *   longest hit-stop.
 * - `shoved`: "THEY GO BACK UP 20", in the colour of whose score goes up. A 180 that shoves is still the
 *   180's callout: "180: THEY GO BACK UP 20".
 *
 * When one step has several moments, the callout is the biggest: checkout, then 180, then a bust or a shove,
 * then a treble or the bull, and the crowd reacts to the same one (`CROWD_REACTIONS`). The gold a
 * landed dart paid, with its visit's bonuses, floats up from the dart. `surfaceAt` says what a dart
 * that missed hit, for its thunk. Wood when left out.
 */
export function cuesFor(
  events: readonly PlayEvent[],
  seats: readonly Seat[],
  surfaceAt: (landing: Vec2) => MissSurface = () => "wood",
): Cues {
  const sounds: SoundCue[] = [];
  let callout = null as Callout | null;
  let madeBy: number | null = null;
  let hitStopMs = 0;
  let shake = 0;
  let gold: Cues["gold"] = null;
  const you = (player: number): boolean => seats[player]?.kind === "human";
  const show = (next: Callout, by: number | null): void => {
    if (callout !== null && PRIORITY[next.tone] <= PRIORITY[callout.tone]) return;
    callout = next;
    madeBy = by;
  };

  for (const event of events) {
    if (event.type !== "landed" && event.type !== "timedOut") continue;
    const dart = event.type === "landed" ? event.dart : null;
    const paid = event.rewards.reduce((sum, r) => sum + r.gold, 0);
    if (paid > 0 && dart !== null) gold = { amount: paid, at: dart.landing };
    for (const m of event.match) {
      if (m.type === "shoved") {
        const mine = you(m.player);
        const text = `${mine ? "YOU" : "THEY"} GO BACK UP ${m.points}`;
        // Only what was called out for this very visit can be a maximum.
        if (callout?.tone === "maximum")
          callout = { ...callout, text: `${count(m.scored)}: ${text}` };
        else show({ text, tone: "shove", you: mine }, null);
        continue;
      }
      if (dart === null && m.type !== "visitEnded") continue;
      const cue = matchCue(m);
      if (cue === null) continue;
      if (cue.sound !== null) {
        sounds.push(
          cue.sound.name === "thunk" && cue.sound.ring === "miss" && dart !== null
            ? { ...cue.sound, surface: surfaceAt(dart.landing) }
            : cue.sound,
        );
      }
      if (cue.callout !== null) show({ ...cue.callout, you: you(cue.player) }, cue.madeBy ?? null);
      hitStopMs = Math.max(hitStopMs, cue.hitStopMs);
      shake = Math.max(shake, cue.shake);
    }
  }
  if (sounds.length === 0 && callout === null && gold === null) return NO_CUES;
  return { sounds, callout, madeBy, hitStopMs, shake, gold, crowd: crowdFor(callout) };
}

/** The crowd's reaction to the moment that was called out, or null for the smaller ones. */
function crowdFor(callout: Callout | null): CrowdReaction | null {
  if (callout === null) return null;
  const { tone } = callout;
  if (tone === "treble" || tone === "bull" || tone === "shove") return null;
  return CROWD_REACTIONS[tone][callout.you ? "you" : "them"];
}

/**
 * The place of the dart that made a visit a 180, or null for a visit that isn't one: 180 in all, or
 * with its first three darts.
 */
function maximumBy({ darts, scored, scoreBefore }: Visit): number | null {
  const made = darts.findIndex((d) => scoreBefore - d.scoreAfter === 180);
  const third = darts[2];
  const inThree = third !== undefined && scoreBefore - third.scoreAfter === 180;
  return made >= 0 && (scored === 180 || inThree) ? made : null;
}

interface MatchCue {
  readonly player: number;
  readonly sound: SoundCue | null;
  readonly callout: Omit<Callout, "you"> | null;
  /** `Cues.madeBy`, for a 180 and a checkout. */
  readonly madeBy?: number;
  readonly hitStopMs: number;
  readonly shake: number;
}

function matchCue(event: MatchEvent): MatchCue | null {
  switch (event.type) {
    case "dartThrown": {
      const { hit, outcome } = event.dart;
      const big = outcome === "scored" && (hit.ring === "treble" || hit.ring === "bull");
      return {
        player: event.player,
        sound: { name: "thunk", ring: hit.ring, dart: event.index },
        callout: !big
          ? null
          : hit.ring === "bull"
            ? { text: "BULLSEYE", tone: "bull" }
            : { text: `TREBLE ${hit.segment}`, tone: "treble" },
        hitStopMs: big ? HIT_STOP_MS.hit : 0,
        shake: SHAKE[hit.ring],
      };
    }
    case "bust":
      return {
        player: event.player,
        sound: { name: "bust" },
        callout: { text: "BUST", tone: "bust" },
        hitStopMs: 0,
        shake: SHAKE.bust,
      };
    case "visitEnded": {
      const { visit } = event;
      const madeBy = maximumBy(visit);
      if (visit.bust !== null || visit.checkout || madeBy === null) return null;
      return {
        player: visit.player,
        sound: { name: "maximum" },
        callout: { text: calledTotal(visit.scored), tone: "maximum" },
        madeBy,
        hitStopMs: HIT_STOP_MS.maximum,
        shake: SHAKE.maximum,
      };
    }
    case "legWon": {
      const last = event.result.visits[event.result.visits.length - 1];
      return {
        player: event.result.winner,
        sound: { name: "checkout" },
        callout: {
          text:
            last === undefined
              ? "CHECKOUT"
              : wonOutright(last)
                ? "SHANGHAI"
                : `CHECKOUT ${last.scoreBefore}`,
          tone: "checkout",
        },
        ...(last === undefined ? {} : { madeBy: last.darts.length - 1 }),
        hitStopMs: HIT_STOP_MS.checkout,
        shake: SHAKE.checkout,
      };
    }
    default:
      return null;
  }
}

/** How long a callout shows, and how long it takes to come in and to go. */
export const CALLOUT_MS = Object.freeze({ total: 1300, enter: 160, leave: 280 });

/** How long a shake lasts, in milliseconds, and its size: radians of view per unit of strength. */
export const SHAKE_MS = 220;
export const SHAKE_RAD = 0.0007;
/** How fast the view shakes, in hertz, across and up and down. */
const SHAKE_HZ = { x: 23, y: 29 } as const;

export interface JuiceState {
  /** Time the game still stands still, in milliseconds. */
  readonly hitStopMs: number;
  readonly shake: {
    readonly strength: number;
    readonly ageMs: number;
    /** Drawn from the shake's seeded `Rng` when it starts: the phase of each axis, in radians. */
    readonly phase: { readonly x: number; readonly y: number };
  } | null;
  readonly callout: (Callout & { readonly id: number; readonly ageMs: number }) | null;
  /** Callouts shown so far, which numbers each one. */
  readonly callouts: number;
  /** The "+N gold" floating up, or null. */
  readonly gold: {
    readonly id: number;
    readonly amount: number;
    readonly at: Vec2;
    readonly ageMs: number;
  } | null;
  /** Gold floats shown so far, which numbers each one. */
  readonly golds: number;
}

export const JUICE_START: JuiceState = Object.freeze({
  hitStopMs: 0,
  shake: null,
  callout: null,
  callouts: 0,
  gold: null,
  golds: 0,
});

/**
 * Starts what `cues` call for. With reduced motion there is no hit-stop and no shake, but the
 * shake's `Rng` is drawn from all the same, so switching the setting never changes later shakes.
 */
export function applyCues(
  state: JuiceState,
  cues: Cues,
  options: { readonly reducedMotion: boolean; readonly shakeRng: Rng },
): JuiceState {
  let next = state;
  if (cues.shake > 0) {
    const phase = {
      x: options.shakeRng.next() * 2 * Math.PI,
      y: options.shakeRng.next() * 2 * Math.PI,
    };
    if (!options.reducedMotion) {
      // A new impact takes over unless the shake still running is the bigger one.
      const current = next.shake === null ? 0 : shakeEnvelope(next.shake) * next.shake.strength;
      if (cues.shake >= current)
        next = { ...next, shake: { strength: cues.shake, ageMs: 0, phase } };
    }
  }
  if (!options.reducedMotion && cues.hitStopMs > next.hitStopMs) {
    next = { ...next, hitStopMs: cues.hitStopMs };
  }
  if (cues.callout !== null) {
    const id = next.callouts + 1;
    next = { ...next, callout: { ...cues.callout, id, ageMs: 0 }, callouts: id };
  }
  if (cues.gold !== null) {
    const id = next.golds + 1;
    next = { ...next, gold: { ...cues.gold, id, ageMs: 0 }, golds: id };
  }
  return next;
}

/** Below this, a hit-stop has run out. Fixed steps of 1000/60 ms don't add up exactly. */
const EPSILON_MS = 1e-6;

/** Whether the game stands still this step. */
export function frozen(state: JuiceState): boolean {
  return state.hitStopMs > EPSILON_MS;
}

/** How long a "+N gold" floats, in milliseconds. How far it rises is the HUD's (`hud.css`). */
export const GOLD_FLOAT_MS = 1100;

/** Moves the hit-stop, the shake, the callout and the gold float on by `dtMs`. */
export function stepJuice(state: JuiceState, dtMs: number): JuiceState {
  if (
    state.hitStopMs === 0 &&
    state.shake === null &&
    state.callout === null &&
    state.gold === null
  ) {
    return state;
  }
  const hitStopMs = Math.max(0, state.hitStopMs - dtMs);
  const shakeAge = state.shake === null ? 0 : state.shake.ageMs + dtMs;
  const calloutAge = state.callout === null ? 0 : state.callout.ageMs + dtMs;
  const goldAge = state.gold === null ? 0 : state.gold.ageMs + dtMs;
  return {
    ...state,
    hitStopMs: hitStopMs > EPSILON_MS ? hitStopMs : 0,
    shake:
      state.shake === null || shakeAge >= SHAKE_MS ? null : { ...state.shake, ageMs: shakeAge },
    callout:
      state.callout === null || calloutAge >= CALLOUT_MS.total
        ? null
        : { ...state.callout, ageMs: calloutAge },
    gold:
      state.gold === null || goldAge >= GOLD_FLOAT_MS ? null : { ...state.gold, ageMs: goldAge },
  };
}

/** How much of the shake is left, from 1 at the impact to 0 when it ends. */
function shakeEnvelope(shake: NonNullable<JuiceState["shake"]>): number {
  const left = 1 - shake.ageMs / SHAKE_MS;
  return left <= 0 ? 0 : left * left;
}

/** How far the view turns from rest now, in radians: yaw (`x`) and pitch (`y`). */
export function shakeOffset(state: JuiceState): { readonly x: number; readonly y: number } {
  const { shake } = state;
  if (shake === null) return { x: 0, y: 0 };
  const size = SHAKE_RAD * shake.strength * shakeEnvelope(shake);
  const t = shake.ageMs / 1000;
  return {
    x: size * Math.sin(2 * Math.PI * SHAKE_HZ.x * t + shake.phase.x),
    y: size * Math.sin(2 * Math.PI * SHAKE_HZ.y * t + shake.phase.y),
  };
}

/** A callout as the HUD draws it. */
export interface CalloutView extends Callout {
  /** Changes for every new callout, even with the same text. */
  readonly id: number;
  /** How far it has come in, 0 to 1, eased. */
  readonly enter: number;
  /** How far it has popped: like `enter`, but overshoots a little before it settles at 1. */
  readonly pop: number;
  /** How far it has gone, 0 to 1, eased. */
  readonly leave: number;
}

export function calloutView(state: JuiceState): CalloutView | null {
  const c = state.callout;
  if (c === null) return null;
  const into = clamp01(c.ageMs / CALLOUT_MS.enter);
  const out = clamp01((c.ageMs - (CALLOUT_MS.total - CALLOUT_MS.leave)) / CALLOUT_MS.leave);
  return {
    text: c.text,
    tone: c.tone,
    you: c.you,
    id: c.id,
    enter: easeOut(into),
    pop: easeOutBack(into),
    leave: out * out,
  };
}

/** A gold float as the HUD draws it. */
export interface GoldView {
  /** Changes for every new float, even with the same amount. */
  readonly id: number;
  readonly text: string;
  /** Where the dart landed, in board millimetres. */
  readonly at: Vec2;
  /** How far it has risen, 0 to 1, eased. */
  readonly rise: number;
  /** How visible it is, 0 to 1: it comes in at once and fades over its last third. */
  readonly opacity: number;
}

export function goldView(state: JuiceState): GoldView | null {
  const g = state.gold;
  if (g === null) return null;
  const t = clamp01(g.ageMs / GOLD_FLOAT_MS);
  return {
    id: g.id,
    text: `+${count(g.amount)} gold`,
    at: g.at,
    rise: easeOut(t),
    opacity: 1 - clamp01((t - 2 / 3) * 3),
  };
}

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

function easeOut(x: number): number {
  return 1 - (1 - x) ** 3;
}

/** Overshoots by about 10% before settling at 1. */
function easeOutBack(x: number): number {
  const c = 1.7;
  return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2;
}
