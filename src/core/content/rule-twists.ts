import type { Hit } from "../board/hit-test";
import {
  defineEffect,
  type EffectState,
  type LegSoFar,
  PRIORITY,
  type RouteContext,
} from "../effects/effect";
import type { ScoredHit } from "../match/rules";
import { BULL_AIM } from "../play/conditions";
import { QUIRK_PRIORITY, shutOut } from "./quirks";
import { type ContentDef, defineFactory, type EffectFactory } from "./schema";

/**
 * Seven more rule twists (`twists.ts` says what a twist is): these change what is worth throwing at, or
 * who throws next, more than what a leg pays. All of them bind both players, and the opponent AI plays by
 * them: it goes for a double to get in, for the bull to open with, for the fat singles when those count.
 *
 * None can make a leg impossible. A number that counts nothing counts again a visit later, a double gets a
 * player in for good, with little left any double still ends the leg, and a shove is always less than the
 * visit it takes.
 */

/** The state of a twist that keeps none. */
const STATELESS = {
  initialState: null,
  assertState: (state: EffectState): void => {
    if (state !== null) throw new RangeError("this twist keeps no state");
  },
} as const;

/** Runs before the upgrades, so what they add comes on top of what the leg makes of the beds. */
const BOARD_VALUE = PRIORITY.add - 50;

/**
 * What a setup dart in a treble, a double or the bull costs the checkout hint on top where singles can count double. Of 0 to 14 this shows the
 * fewest routes that a good hand makes less than half as often as the best one (`hint-chances.test.ts`).
 */
const DEAR_SETUPS = 12;

function times(scored: ScoredHit, factor: number): ScoredHit {
  return { ...scored, hit: { ...scored.hit, score: scored.hit.score * factor } };
}

/**
 * Knock first: everyone starts on `startScore`, and scores nothing until they have hit a double or the
 * bull, which counts already. A player who is in never has `startScore` left again.
 */
export const knockFirst = defineFactory({
  type: "knock-first",
  priority: QUIRK_PRIORITY,
  scope: "everyone",
  numbers: { startScore: { min: 101, max: 1001, integer: true } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    changesPoints: true,
    scoreSteps: [numbers.startScore - 1],
    modifyMatch: (rules) => ({ ...rules, startScore: numbers.startScore }),
    scoreHit: (scored, { dart }) => {
      const { ring } = scored.hit;
      const knocks = ring === "double" || ring === "bull";
      return dart.remaining < numbers.startScore || knocks ? scored : shutOut(scored);
    },
  }),
});

/** The hot potato's state: the visits each side has finished this leg. */
export type HotPotatoState = { readonly own: number; readonly rival: number };

const NOBODY_THREW: HotPotatoState = Object.freeze({ own: 0, rival: 0 });

/** Whether the hot potato counts double on a side's next visit. If not, it counts nothing. */
export function potatoIsHot(state: HotPotatoState, own: boolean): boolean {
  return (own ? state.own : state.rival) % 2 === 0;
}

/**
 * Hot potato: `segment` counts double in the first visit of each player, nothing in their second, double
 * in their third and so on.
 */
export const hotPotato = defineFactory({
  type: "hot-potato",
  priority: QUIRK_PRIORITY,
  scope: "everyone",
  numbers: { segment: { min: 1, max: 20, integer: true } },
  create: ({ id, priority, scope, numbers }) =>
    defineEffect<HotPotatoState>({
      id,
      priority,
      scope,
      initialState: NOBODY_THREW,
      changesPoints: true,
      dearSetups: DEAR_SETUPS,
      scoreHit: (scored, { state, dart }) => {
        if (scored.hit.segment !== numbers.segment) return scored;
        return potatoIsHot(state, dart.own) ? times(scored, 2) : shutOut(scored);
      },
      assertState: (state, leg) => {
        const wanted = { own: leg.visits.length, rival: leg.rival.visits.length };
        const { own, rival, ...more } = asObject(state, "a hot potato");
        if (own !== wanted.own || rival !== wanted.rival || Object.keys(more).length > 0) {
          throw new RangeError(
            `the visits must be ${wanted.own} and ${wanted.rival}: ${JSON.stringify(state)}`,
          );
        }
      },
      onVisitEnd: (visit, { state, owner }) =>
        visit.player === owner
          ? { ...state, own: state.own + 1 }
          : { ...state, rival: state.rival + 1 },
      onLegEnd: () => NOBODY_THREW,
    }),
});

/** Eye opener's state: whether the visit in play was opened on the bull. */
export type EyeOpenerState = { readonly open: boolean };

const SHUT_EYE: EyeOpenerState = Object.freeze({ open: false });
const WIDE_EYE: EyeOpenerState = Object.freeze({ open: true });

const isBull = (ring: string): boolean => ring === "bull" || ring === "outer-bull";

/** Eye opener: a visit whose first dart is in the bull or the 25 counts `factor` times for the rest of it. */
export const eyeOpener = defineFactory({
  type: "eye-opener",
  priority: QUIRK_PRIORITY,
  scope: "everyone",
  numbers: { factor: { min: 2, max: 3, integer: true } },
  create: ({ id, priority, scope, numbers }) =>
    defineEffect<EyeOpenerState>({
      id,
      priority,
      scope,
      initialState: SHUT_EYE,
      changesPoints: true,
      modifyConditions: (c) => ({ ...c, openingAim: BULL_AIM }),
      scoreHit: (scored, { state }) => (state.open ? times(scored, numbers.factor) : scored),
      assertState: (state, leg) => {
        const { open, ...more } = asObject(state, "an eye opener");
        if (typeof open !== "boolean" || Object.keys(more).length > 0) {
          throw new RangeError(`open must be true or false: ${JSON.stringify(state)}`);
        }
        if (open !== openedNow(leg)) throw new RangeError(`open must be ${!open}`);
      },
      dearSetups: DEAR_SETUPS,
      opensOnBull: true,
      stateAfter: opened,
      atBest: WIDE_EYE,
      onDartLanded: (landed, { state, dart }) => opened(landed.hit, { state, dart }),
      onVisitEnd: () => SHUT_EYE,
      onLegEnd: () => SHUT_EYE,
    }),
});

/** The eye opener's state after a dart that is counted as `hit`. */
function opened(
  { ring }: Pick<Hit, "ring">,
  { state, dart }: RouteContext<EyeOpenerState>,
): EyeOpenerState {
  return dart.index === 0 && isBull(ring) ? WIDE_EYE : state;
}

function openedNow({ darts, rival }: LegSoFar): boolean {
  const first = darts[0] ?? rival.darts[0];
  return first !== undefined && isBull(first.hit.ring);
}

/** After you: whoever has the most left throws next, `visits` times running at most. */
export const afterYou = defineFactory({
  type: "after-you",
  priority: PRIORITY.set,
  scope: "everyone",
  numbers: { visits: { min: 1, max: 5, integer: true } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    modifyMatch: (rules) => ({ ...rules, trailingVisits: numbers.visits }),
  }),
});

/** Elbow room: a visit of `from` or more puts `points` back on the other player. */
export const elbowRoom = defineFactory({
  type: "elbow-room",
  priority: PRIORITY.set,
  scope: "everyone",
  numbers: {
    from: { min: 60, max: 180, integer: true },
    points: { min: 1, max: 50, integer: true },
  },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    modifyMatch: (rules) => ({ ...rules, shoveFrom: numbers.from, shoveBy: numbers.points }),
  }),
});

/**
 * Topsy-turvy: a single counts `single` times its number, and a treble just the number. With `plainFrom`
 * or less left a single counts only its number: nobody can get off an odd score without a single or a treble
 * that counts odd, and the trebles are too small to wait for.
 */
export const topsyTurvy = defineFactory({
  type: "topsy-turvy",
  priority: BOARD_VALUE,
  scope: "everyone",
  numbers: {
    single: { min: 1, max: 3, integer: true },
    // At 3, a player whose trebles score more needs the 1 to leave a double.
    plainFrom: { min: 3, max: 100, integer: true },
  },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    changesPoints: true,
    scoreSteps: [numbers.plainFrom],
    scoreHit: (scored, { dart }) => {
      if (scored.hit.ring === "single") {
        return dart.remaining <= numbers.plainFrom ? scored : times(scored, numbers.single);
      }
      return scored.hit.ring === "treble" ? times(scored, 1 / 3) : scored;
    },
  }),
});

/** Dead centre: only the 25 or the bull ends the leg, but with less than 25 left any finish will do. */
export const deadCentre = defineFactory({
  type: "dead-centre",
  priority: QUIRK_PRIORITY,
  scope: "everyone",
  numbers: {},
  create: ({ id, priority, scope }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    scoreSteps: [OUTER_BULL - 1],
    scoreHit: (scored, { dart }) =>
      dart.remaining < OUTER_BULL ? scored : { ...scored, canFinish: isBull(scored.hit.ring) },
  }),
});

const OUTER_BULL = 25;

function asObject(state: EffectState, what: string): Readonly<Record<string, EffectState>> {
  if (typeof state !== "object" || state === null || Array.isArray(state)) {
    throw new RangeError(`the state of ${what} must be an object`);
  }
  return state as Readonly<Record<string, EffectState>>;
}

export const RULE_TWIST_FACTORIES: readonly EffectFactory[] = Object.freeze([
  knockFirst,
  hotPotato,
  eyeOpener,
  afterYou,
  elbowRoom,
  topsyTurvy,
  deadCentre,
]);

/** Names and copy are our own. As with every twist, a description never names a number of the effect's. */
export const RULE_TWIST_CONTENT: readonly ContentDef[] = Object.freeze([
  {
    id: "knock-first",
    kind: "twist",
    name: "Knock First",
    description:
      "A short leg, but nobody walks straight in. You both score nothing until you hit the outer ring or the bull.",
    rarity: "common",
    tags: ["rules"],
    effect: { type: "knock-first", numbers: { startScore: 301 } },
  },
  {
    id: "hot-potato",
    kind: "twist",
    name: "Hot Potato",
    description:
      "Tonight's number is too hot to hold. It counts extra for a visit, then nothing for a visit, for you both.",
    rarity: "common",
    tags: ["rules", "bet"],
    effect: { type: "hot-potato", numbers: { segment: 20 } },
  },
  {
    id: "eye-opener",
    kind: "twist",
    name: "Eye Opener",
    description:
      "Open a visit on the bull or its ring, and the rest of that visit counts extra. Your rival knows it too.",
    rarity: "common",
    tags: ["rules", "bet"],
    effect: { type: "eye-opener", numbers: { factor: 2 } },
  },
  {
    id: "after-you",
    kind: "twist",
    name: "After You",
    description:
      "Good manners tonight. Whoever has more left throws next, even if they have only just thrown.",
    rarity: "common",
    tags: ["rules", "order"],
    effect: { type: "after-you", numbers: { visits: 2 } },
  },
  {
    id: "elbow-room",
    kind: "twist",
    name: "Elbow Room",
    description: "It's tight at the oche. A big visit shoves the other player's score back up.",
    rarity: "common",
    tags: ["rules"],
    effect: { type: "elbow-room", numbers: { from: 100, points: 20 } },
  },
  {
    id: "topsy-turvy",
    kind: "twist",
    name: "Topsy-Turvy",
    description:
      "The scorer has it backwards. Singles count extra and trebles only their number, for you both.",
    rarity: "common",
    tags: ["rules", "board"],
    effect: { type: "topsy-turvy", numbers: { single: 2, plainFrom: 20 } },
  },
  {
    id: "dead-centre",
    kind: "twist",
    name: "Dead Centre",
    description:
      "The leg ends in the middle of the board, for you both. Leave yourself right for it.",
    rarity: "common",
    tags: ["rules", "finish"],
    effect: { type: "dead-centre", numbers: {} },
  },
]);

/** `twistDetail` for these twists, or null for another. */
export function ruleTwistDetail(type: string, n: Readonly<Record<string, number>>): string | null {
  switch (type) {
    case "knock-first":
      return `${n.startScore}. A double or the bull to get in`;
    case "hot-potato":
      return `The ${n.segment}: double, then nothing`;
    case "eye-opener":
      return `Bull or 25 first: the rest ×${n.factor}`;
    case "after-you":
      return `At most ${n.visits} visits running`;
    case "elbow-room":
      return `Score ${n.from}: they go back up ${n.points}`;
    case "topsy-turvy":
      return `Singles ×${n.single} above ${n.plainFrom}, trebles ×1`;
    case "dead-centre":
      return "25 or bull; any double under 25";
    default:
      return null;
  }
}

/** What a twist has to say about the visit on show. */
export interface TwistNow {
  /** The twist's state slot when the visit began, and as it is now. */
  readonly inForce: EffectState;
  readonly state: EffectState;
  readonly numbers: Readonly<Record<string, number>>;
  /** Whether the visit is the player's. */
  readonly yours: boolean;
  /** What the one who throws has left. */
  readonly remaining: number;
}

/** One line on where a twist stands in the visit on show, for the HUD, or null when it has none. */
export function twistStatus(type: string, now: TwistNow): string | null {
  const { inForce, state, numbers: n, yours, remaining } = now;
  switch (type) {
    case "knock-first":
      if (remaining < (n.startScore ?? 0)) return null;
      return yours ? "Hit a double or the bull to get in" : "They aren't in yet";
    case "hot-potato":
      return potatoIsHot(inForce as HotPotatoState, yours)
        ? `The ${n.segment} counts double this visit`
        : `The ${n.segment} counts nothing this visit`;
    case "topsy-turvy":
      return remaining <= (n.plainFrom ?? 0) ? "Singles count plain from here" : null;
    case "eye-opener":
      return (state as EyeOpenerState).open ? `This visit counts ×${n.factor}` : null;
    default:
      return null;
  }
}

/** The numbers a twist has shut for the visit on show. */
export function twistShut(
  type: string,
  { inForce, numbers, yours }: Pick<TwistNow, "inForce" | "numbers" | "yours">,
): readonly number[] {
  if (type !== "hot-potato" || potatoIsHot(inForce as HotPotatoState, yours)) return [];
  return [numbers.segment ?? 0];
}
