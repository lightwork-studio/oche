import type { CrowdReaction } from "../../audio/cues";
import type { Rng } from "../../core/rng";
import { unit } from "../flicker";

/**
 * How the crowd moves, as plain data and pure functions. `CrowdMood` is what the crowd as a whole
 * is up to, moved on in the game's fixed steps, and `poseOf` says what one of them does about it.
 * Everybody has habits of their own (`habitsOf`), drawn once from the crowd's own random stream, so
 * the same moment always looks the same.
 *
 * - **At rest** they sway, look about and drink, more of it the fuller the crowd meter is.
 * - **When a finish is on** they lean in and go still.
 * - **They react** to the very `CrowdReaction` the sound plays: a cheer has them jumping with their
 *   arms up, applause has them clapping, a groan puts their hands to their heads.
 *
 * With reduced motion nobody jumps, sways or claps. They only change their pose, slowly.
 */

export interface CrowdMood {
  /** The reaction under way, or null. */
  readonly reaction: (CrowdReaction & { readonly ageMs: number }) | null;
  /** How far they lean in, from 0 to 1. */
  readonly lean: number;
  /** How lively they are, from 0 to 1: the crowd meter, eased. */
  readonly energy: number;
}

/** What the crowd would like to do while nothing happens. */
export interface CrowdDrift {
  /** How much a finish is on, from 0 (none) to 1 (this dart can win it). */
  readonly tension: number;
  /** How full the crowd meter is, from 0 to 1. */
  readonly energy: number;
}

export const CROWD_START: CrowdMood = Object.freeze({ reaction: null, lean: 0, energy: 0.3 });

/** How long each reaction lasts, in milliseconds: about as long as it is heard. */
export const REACTION_MS: Readonly<Record<CrowdReaction["kind"], number>> = Object.freeze({
  cheer: 3400,
  applause: 3000,
  groan: 2200,
});

/** How fast they lean in and sit back, and warm up, as time constants in milliseconds. */
const LEAN_MS = 450;
const ENERGY_MS = 900;

/** Starts a reaction. A new one takes over from the one before. */
export function react(mood: CrowdMood, reaction: CrowdReaction): CrowdMood {
  return { ...mood, reaction: { ...reaction, ageMs: 0 } };
}

export function stepCrowd(mood: CrowdMood, drift: CrowdDrift, dtMs: number): CrowdMood {
  const age = (mood.reaction?.ageMs ?? 0) + dtMs;
  return {
    reaction:
      mood.reaction === null || age >= REACTION_MS[mood.reaction.kind]
        ? null
        : { ...mood.reaction, ageMs: age },
    lean: towards(mood.lean, drift.tension, dtMs / LEAN_MS),
    energy: towards(mood.energy, drift.energy, dtMs / ENERGY_MS),
  };
}

function towards(from: number, to: number, share: number): number {
  const next = from + (to - from) * (1 - Math.exp(-share));
  return Math.abs(to - next) < 1e-4 ? to : next;
}

/** What one of them is like. */
export interface Habits {
  /** Where they are in their sway, and how fast they do things: 1 is average. */
  readonly phase: number;
  readonly pace: number;
  /** How they cheer. */
  readonly cheer: "both" | "fist" | "glass";
  /** The hand they do things with: -1 for the left, 1 for the right. */
  readonly hand: -1 | 1;
  /** Whether they have a drink in that hand. */
  readonly drinks: boolean;
  /** How easily they get carried away, from 0 to 1. */
  readonly keen: number;
  /** Their own number, for when they drink and look about. */
  readonly number: number;
}

export function habitsOf(rng: Rng, number: number): Habits {
  const phase = rng.next() * Math.PI * 2;
  const pace = 0.85 + rng.next() * 0.3;
  const hand = rng.next() < 0.3 ? -1 : 1;
  const drinks = rng.next() < 0.45;
  const pick = rng.next();
  const cheer = drinks && pick < 0.75 ? "glass" : pick < 0.55 ? "both" : "fist";
  return { phase, pace, cheer, hand, drinks, keen: rng.next(), number };
}

/** Where a hand is, from its shoulder, in metres at life size: out to its side, up, and forward. */
export interface HandAt {
  readonly out: number;
  readonly up: number;
  readonly forward: number;
  /** How far the elbow is lifted: under 0 it hangs, over 0 it is up beside the head. */
  readonly elbow: number;
}

/** What one of them does at a moment. Angles are in radians. */
export interface CrowdPose {
  /** How high off the ground they are, in metres at life size. */
  readonly hop: number;
  /** How far they lean to their right, and forward to the board. */
  readonly tilt: number;
  readonly lean: number;
  /** How far the head is turned to the right, and down. */
  readonly turn: number;
  readonly nod: number;
  readonly left: HandAt;
  readonly right: HandAt;
}

/** The arms hanging by their sides, or folded round a glass in front of them. */
const ASIDE: HandAt = { out: 0.05, up: -0.5, forward: 0.06, elbow: -0.45 };
const HOLDING: HandAt = { out: -0.02, up: -0.2, forward: 0.3, elbow: -0.45 };
const DRINKING: HandAt = { out: -0.13, up: 0.13, forward: 0.17, elbow: -0.45 };
const RAISED: HandAt = { out: 0.15, up: 0.47, forward: 0.06, elbow: -0.45 };
const PUNCH: HandAt = { out: 0.05, up: 0.49, forward: 0.1, elbow: -0.45 };
const CLAP: HandAt = { out: -0.1, up: 0.31, forward: 0.16, elbow: -0.45 };
/** On top of the head, with the elbows out. */
const DESPAIR: HandAt = { out: -0.1, up: 0.31, forward: -0.02, elbow: 0.7 };

/** How high they jump at the biggest cheer, in metres at life size, and how often, in hertz. */
const HOP_M = 0.1;
const HOP_HZ = 1.9;
const CLAP_HZ = 3.6;
/** How far they crane up and in when a finish is on. */
const CRANE_M = 0.045;
const LEAN_RAD = 0.2;

/** Drinking and looking about happen in slots of this long, each person in some of them. */
const SLOT_MS = 4200;

export function poseOf(
  habits: Habits,
  mood: CrowdMood,
  timeMs: number,
  reducedMotion: boolean,
): CrowdPose {
  const { phase, pace, hand, keen } = habits;
  const s = (timeMs / 1000) * pace;
  const { reaction } = mood;
  const kind = reaction?.kind;
  const how = reaction === null ? 0 : envelope(reaction, keen, reducedMotion);
  const moves = reducedMotion ? 0 : 1;
  // A crowd that holds its breath, or is busy cheering, doesn't fidget.
  const still = Math.max(mood.lean * 0.85, how);
  const idle = moves * (1 - still) * (0.45 + 0.75 * mood.energy);

  let hop = CRANE_M * mood.lean + 0.006 * idle * Math.sin(s * 2.1 + phase);
  let tilt = 0.035 * idle * Math.sin(s * 0.9 + phase);
  let lean = LEAN_RAD * mood.lean + 0.02 * idle * Math.sin(s * 0.6 + phase * 2);
  let turn = idle * glance(habits, timeMs);
  let nod = 0.03 * idle * Math.sin(s * 1.3 + phase * 3);
  let main = habits.drinks
    ? mix(HOLDING, DRINKING, idle > 0 ? sip(habits, timeMs) * (1 - still) : 0)
    : ASIDE;
  let other = ASIDE;

  if (reaction !== null) {
    const beat = reaction.ageMs / 1000;
    if (kind === "cheer") {
      const jump = Math.abs(Math.sin(Math.PI * HOP_HZ * pace * beat + phase));
      hop += moves * how * HOP_M * jump * (0.45 + 0.55 * keen);
      tilt += moves * how * 0.06 * Math.sin(Math.PI * HOP_HZ * beat + phase);
      nod -= 0.16 * how;
      const wave = moves * 0.05 * Math.sin(2 * Math.PI * HOP_HZ * pace * beat + phase);
      const up = (at: HandAt): HandAt => ({ ...at, up: at.up + wave, out: at.out + wave * 0.5 });
      main = mix(main, up(habits.cheer === "both" ? RAISED : PUNCH), how);
      if (habits.cheer === "both") other = mix(other, up(RAISED), how);
    } else if (kind === "applause") {
      const clap = moves * (0.5 + 0.5 * Math.cos(2 * Math.PI * CLAP_HZ * pace * beat + phase));
      const hands = { ...CLAP, out: CLAP.out + 0.07 * clap };
      // Somebody with a glass raises it instead.
      main = mix(main, habits.drinks ? DRINKING : hands, how);
      if (!habits.drinks) other = mix(other, hands, how);
      nod += moves * 0.03 * how * clap;
    } else {
      // A slump, and a slow shake of the head.
      hop -= 0.02 * how;
      nod += 0.22 * how;
      lean += 0.08 * how;
      turn += moves * how * 0.22 * Math.sin(2 * Math.PI * 0.7 * beat + phase);
      if (keen > 0.35) {
        if (!habits.drinks) main = mix(main, DESPAIR, how);
        if (keen > 0.6 || habits.drinks) other = mix(other, DESPAIR, how);
      }
    }
  }
  const [left, right] = hand < 0 ? [main, other] : [other, main];
  return { hop, tilt, lean, turn, nod, left, right };
}

/**
 * How far somebody is into a reaction, from 0 to 1. The keen ones are up first and sit down last.
 * With reduced motion it comes up slowly, and goes as slowly.
 */
function envelope(
  { kind, size, ageMs }: NonNullable<CrowdMood["reaction"]>,
  keen: number,
  reducedMotion: boolean,
): number {
  const total = REACTION_MS[kind];
  const wait = 170 * (1 - keen);
  const [into, out] = reducedMotion ? [700, 900] : [190, 800];
  const rise = smooth((ageMs - wait) / into);
  const fall = smooth((total - ageMs - 350 * (1 - keen)) / out);
  // A small reaction only moves some of them.
  const part = smooth((size - 0.35 * (1 - keen)) / 0.45);
  return Math.min(rise, fall) * part;
}

/** How far the glass is at their lips, from 0 to 1. */
function sip({ number, pace }: Habits, timeMs: number): number {
  return habit(number, 21, timeMs, 0.4, 1500 / pace).how;
}

/** How far they look round, in radians to the right. */
function glance({ number, pace }: Habits, timeMs: number): number {
  const { how, key } = habit(number, 22, timeMs, 0.45, 1900 / pace);
  return (unit(key, 23) < 0.5 ? -0.6 : 0.6) * how;
}

/**
 * Something somebody does once in a `share` of their slots, for `lasts` milliseconds: how far they
 * are at it now, from 0 to 1, and a number that is this time's own.
 */
function habit(
  number: number,
  salt: number,
  timeMs: number,
  share: number,
  lasts: number,
): { readonly how: number; readonly key: number } {
  // Everybody has slots of their own, so they don't all start at once.
  const at = timeMs + SLOT_MS * unit(number, salt + 10);
  const slot = Math.floor(at / SLOT_MS);
  const key = slot * 131 + number;
  const u = (at - slot * SLOT_MS) / lasts;
  if (u >= 1 || unit(key, salt) >= share) return { how: 0, key };
  return { how: smooth(Math.min(u, 1 - u) * 3), key };
}

function mix(a: HandAt, b: HandAt, t: number): HandAt {
  if (t <= 0) return a;
  return {
    out: a.out + (b.out - a.out) * t,
    up: a.up + (b.up - a.up) * t,
    forward: a.forward + (b.forward - a.forward) * t,
    elbow: a.elbow + (b.elbow - a.elbow) * t,
  };
}

/** From 0 to 1 with a soft start and end. Anything outside stays at the end it is past. */
export function smooth(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}
