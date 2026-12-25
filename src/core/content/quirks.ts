import { STANDARD_ORDER } from "../board/geometry";
import type { Hit } from "../board/hit-test";
import {
  defineEffect,
  type EffectState,
  type LegSoFar,
  type StateContext,
} from "../effects/effect";
import type { ScoredHit } from "../match/rules";
import { BULL_AIM, NO_AIM, type OcheConditions } from "../play/conditions";
import { type ContentDef, defineFactory, type EffectFactory } from "./schema";

/**
 * Quirks: what makes the person across the board more than an average. A character of the cast names
 * theirs (`Character.quirk`), and it is active in the leg they play.
 *
 * - A **habit** (`kind: "habit"`) is how somebody plays. Anyone can have one, on any leg. The player
 *   can notice it and has an answer to it that wins legs (`src/sim/quirk-answers.test.ts` holds each
 *   to at least 5 legs more in 100).
 * - A **house rule** (`kind: "rule"`) is a boss's, and changes the leg for the player. All of them
 *   come from one factory, `houseRule`, which has a few pieces, each switched on by the round it
 *   starts in. So a new boss is a new set of numbers.
 *
 * Quirks run after everything else (`QUIRK_PRIORITY`), so a number that is shut stays shut whatever
 * the player's upgrades make of it. **None makes a leg impossible:** a shut number opens again, three
 * quarters of the board are always open, the clock keeps its least (`leastVisitMs`), and a rival who won't
 * finish for a visit does so in the next (`quirks.test.ts`).
 *
 * Their state follows the darts of the leg, and takes hold when the darts are pulled out, as every
 * effect's does. As with the twists, a description holds no number of its own: the numbers are in
 * `effect.numbers`, and `quirkDescription`, `quirkDetail` and `quirkStatus` show them.
 */
export const QUIRK_PRIORITY = 500;

const SEGMENTS = 20;
/** The numbers a house rule shuts at a time. */
export const SHUT_QUARTER = 5;
const QUARTERS = SEGMENTS / SHUT_QUARTER;

// The board's numbers and rounds as factories take them.
const SEGMENT = { min: 1, max: SEGMENTS, integer: true } as const;
const ROUND = { min: 0, max: 50, integer: true } as const;

/** The number `hit` is in as the copycat sees it: 1 to 20, `BULL_AIM` for either bull, or `NO_AIM`. */
function aimOf(hit: Hit): number {
  if (hit.segment !== null) return hit.segment;
  return hit.ring === "miss" ? NO_AIM : BULL_AIM;
}

/** The player's darts of the leg, in order. */
function dartsOf(leg: LegSoFar): readonly { readonly hit: Hit }[] {
  return [...leg.visits.flatMap((v) => v.darts), ...leg.darts];
}

/** The numbers, 1 to 20, that `darts` hit at least `times` times, in the order they got there. */
export function crowded(darts: readonly { readonly hit: Hit }[], times = 2): readonly number[] {
  const hits = new Map<number, number>();
  const found: number[] = [];
  for (const { hit } of darts) {
    if (hit.segment === null) continue;
    const n = (hits.get(hit.segment) ?? 0) + 1;
    hits.set(hit.segment, n);
    if (n === times) found.push(hit.segment);
  }
  return found;
}

/**
 * Copycat's state: what the player's last dart hit, as `aimOf` says, or `WISE` from the end of a visit
 * in which the rival copied them to the end of the rival's next.
 */
export type CopycatState = { readonly last: number };

/** `CopycatState.last` while the rival is wise to it, and copies nothing. */
export const WISE = -1;

/** How wide the copycat's darts at the player's number scatter: narrower, as they have just been shown how. */
const COPYING = 0.8;

/**
 * How many darts of a visit the copycat throws at the player's number, from the first. The card says it in words.
 * It isn't one of the effect's numbers, because a leg in play is saved with those and one from before had none.
 */
const COPIED = 2;

/**
 * Copycat: when playing for score, the rival throws the first `COPIED` darts of a visit at whatever number the
 * player's last dart hit, and straighter than usual (`COPYING`), so it costs the player something to end a
 * visit on a good one. The rest of the visit is their own: a whole visit at a poor number would hand a strong
 * rival's legs away for one cheap dart. They do it every other visit: once they have, they are wise to it for
 * the next one.
 */
export const copycat = defineFactory({
  type: "copycat",
  priority: QUIRK_PRIORITY,
  scope: "player",
  numbers: {},
  create: ({ id, priority, scope }) =>
    defineEffect<CopycatState>({
      id,
      priority,
      scope,
      initialState: { last: NO_AIM },
      modifyConditions: (c, { state }) => ({
        ...c,
        rivalAim: state.last === WISE ? NO_AIM : state.last,
        rivalAimScatter: state.last === WISE ? 1 : COPYING,
        rivalAimDarts: COPIED,
      }),
      assertState: (state, leg) => {
        const { last } = fieldsOf(state, ["last"], "copycat");
        const dart = dartsOf(leg).at(-1);
        const wanted = dart === undefined ? NO_AIM : aimOf(dart.hit);
        // Wise or just over it, whatever the last dart hit: which visits they copied isn't in the leg.
        const over = leg.rival.visits.length > 0 && (last === WISE || last === NO_AIM);
        if (last !== wanted && !over) throw new RangeError(`last must be ${wanted}: ${last}`);
      },
      onDartLanded: (dart, { state, dart: info }) =>
        info.own && state.last !== WISE ? { last: aimOf(dart.hit) } : state,
      onVisitEnd: (visit, { state, owner, followedAim }) => {
        if (visit.player === owner || state.last === NO_AIM) return state;
        if (state.last === WISE) return { last: NO_AIM };
        // A rival who went for a finish all visit copied nothing, so they aren't wise to anything.
        return followedAim?.() === true ? { last: WISE } : state;
      },
      onLegEnd: () => ({ last: NO_AIM }),
    }),
});

/** Whether the player has done to the rival what a habit answers to, for the rival's next visit. */
export type FlagState = { readonly on: boolean };

const OFF: FlagState = Object.freeze({ on: false });

/**
 * The state of a habit that the player's dart in `segment` answers: on from that dart until the
 * rival's next visit is over.
 */
function answeredBy(segment: number, what: string) {
  return {
    initialState: OFF,
    assertState: (state: EffectState, leg: LegSoFar): void => {
      const { on } = fieldsOf(state, ["on"], what);
      if (typeof on !== "boolean") throw new RangeError(`on must be true or false: ${String(on)}`);
      if (on && !dartsOf(leg).some((d) => d.hit.segment === segment)) {
        throw new RangeError(`on needs a dart in the ${segment}`);
      }
    },
    onDartLanded: (
      dart: { readonly hit: Hit },
      { state, dart: info }: StateContext<FlagState> & { readonly dart: { readonly own: boolean } },
    ): FlagState => (info.own && dart.hit.segment === segment ? { on: true } : state),
    onVisitEnd: (
      visit: { readonly player: number },
      { state, owner }: StateContext<FlagState> & { readonly owner: number | null },
    ): FlagState => (visit.player === owner ? state : OFF),
    onLegEnd: (): FlagState => OFF,
  };
}

/**
 * Unlucky number: a dart of the player's in `segment`, in any of its rings, makes the rival's darts
 * scatter `scatter` times as wide in their next visit.
 */
export const unluckyNumber = defineFactory({
  type: "unlucky-number",
  priority: QUIRK_PRIORITY,
  scope: "player",
  numbers: { segment: SEGMENT, scatter: { min: 1, max: 4 } },
  create: ({ id, priority, scope, numbers }) =>
    defineEffect<FlagState>({
      id,
      priority,
      scope,
      ...answeredBy(numbers.segment, "an unlucky number"),
      modifyConditions: (c, { state }) =>
        state.on ? { ...c, rivalScatter: c.rivalScatter * numbers.scatter } : c,
    }),
});

/** The state of `shutsNumber`: the numbers that are shut. */
export type ShutState = { readonly shut: readonly number[] };

const ALL_OPEN: ShutState = Object.freeze({ shut: Object.freeze([]) });

/** Shuts a number: every number the player hits twice in a visit scores nothing in their next. */
export const shutsNumber = defineFactory({
  type: "shuts-number",
  priority: QUIRK_PRIORITY,
  scope: "player",
  numbers: { hits: { min: 2, max: 3, integer: true } },
  create: ({ id, priority, scope, numbers }) =>
    defineEffect<ShutState>({
      id,
      priority,
      scope,
      initialState: ALL_OPEN,
      changesPoints: true,
      scoreHit: (scored, { state }) =>
        scored.hit.segment !== null && state.shut.includes(scored.hit.segment)
          ? shutOut(scored)
          : scored,
      assertState: (state, leg) => {
        const { shut } = fieldsOf(state, ["shut"], "a shut number");
        const wanted = JSON.stringify(crowded(leg.visits.at(-1)?.darts ?? [], numbers.hits));
        if (JSON.stringify(shut) !== wanted) {
          throw new RangeError(`shut must be ${wanted}: ${JSON.stringify(shut)}`);
        }
      },
      onVisitEnd: (visit, { state, owner }) =>
        visit.player === owner ? { shut: crowded(visit.darts, numbers.hits) } : state,
      onLegEnd: () => ALL_OPEN,
    }),
});

/**
 * Same old double's state: whether the player put the rival off their next finish, or `BRACED` from the
 * end of a visit they were put off for to the end of their next.
 */
export type PutOffState = { readonly on: boolean | typeof BRACED };

/** `PutOffState.on` while the rival has braced themselves, and nothing puts them off. */
export const BRACED = "braced";

const NOT_OFF: PutOffState = Object.freeze({ on: false });

/**
 * Same old double: while the rival has enough left to finish on the double of `segment`, they finish
 * on nothing else. A dart of the player's in it, in any of its rings, keeps them from finishing at
 * all in their next visit, but not twice running: once put off, they are braced for the visit after.
 * With less left, any finish the rules allow will do, so they are never stuck.
 */
export const sameOldDouble = defineFactory({
  type: "same-old-double",
  priority: QUIRK_PRIORITY,
  scope: "everyone",
  numbers: { segment: SEGMENT },
  create: ({ id, priority, scope, numbers }) =>
    defineEffect<PutOffState>({
      id,
      priority,
      scope,
      initialState: NOT_OFF,
      assertState: (state, leg) => {
        const { on } = fieldsOf(state, ["on"], "a favourite double");
        if (typeof on !== "boolean" && on !== BRACED) {
          throw new RangeError(`on must be true, false or ${BRACED}: ${String(on)}`);
        }
        if (on === BRACED && leg.rival.visits.length === 0) {
          throw new RangeError("nobody is braced before their first visit");
        }
        if (on !== false && !dartsOf(leg).some((d) => d.hit.segment === numbers.segment)) {
          throw new RangeError(`on needs a dart in the ${numbers.segment}`);
        }
      },
      onDartLanded: (dart, { state, dart: info }) =>
        info.own && dart.hit.segment === numbers.segment && state.on !== BRACED
          ? { on: true }
          : state,
      onVisitEnd: (visit, { state, owner }) => {
        if (visit.player === owner || state.on === false) return state;
        return { on: state.on === BRACED ? false : BRACED };
      },
      onLegEnd: () => NOT_OFF,
      scoreSteps: [2 * numbers.segment - 1],
      scoreHit: (scored, { state, dart }) => {
        if (dart.own || !scored.canFinish) return scored;
        const favourite =
          dart.remaining < 2 * numbers.segment || scored.hit.segment === numbers.segment;
        return favourite && state.on !== true ? scored : { ...scored, canFinish: false };
      },
    }),
});

/** A house rule's state. */
export type HouseRuleState = {
  /** The rival's visits finished this leg. The round in play is one more. */
  readonly rounds: number;
  /** Trebles' worth of time off the player's clock. */
  readonly taken: number;
  /** Whether the player's last visit fed the rival. */
  readonly fed: boolean;
};

const HOUSE_RULE_START: HouseRuleState = Object.freeze({ rounds: 0, taken: 0, fed: false });

/** Whether a piece that starts in round `from` (0 for never) is in play after `rounds` of them. */
function started(from: number, rounds: number): boolean {
  return from > 0 && rounds >= from - 1;
}

/** The numbers a house rule has shut in round `from` of it on, after `rounds` rounds. None before. */
function quarterShut(from: number, rounds: number): readonly number[] {
  if (!started(from, rounds)) return [];
  // The quarter after the 20's first, so the best number is open for the first three rounds: for the
  // player's first three visits, or their first two when the rival throws first.
  const quarter = (rounds - (from - 1) + 1) % QUARTERS;
  return STANDARD_ORDER.slice(quarter * SHUT_QUARTER, (quarter + 1) * SHUT_QUARTER);
}

/**
 * A boss's house rule, made of pieces. Each has the round it starts in, from 1, or 0 to leave it
 * out. A round is over when the rival's visit is.
 * - **Clock** (`clockFrom`): every scoring treble of the rival's takes `clockMs` off the player's
 *   visits, up to `clockMost` trebles' worth, and every one of the player's wins one back. When the
 *   player has less than all of that to lose above the visit's least time, every treble is worth an
 *   equal share of what there is, so each still counts, both ways.
 * - **Shut quarter** (`shutFrom`): five neighbouring numbers of a regulation board score nothing for
 *   anyone, and every round the next five. The bull stays open.
 * - **Feeding** (`feedFrom`): when the player's visit has `feedHits` darts in one number, the rival
 *   scatters `feedScatter` times as wide in their next, which is narrower.
 */
export const houseRule = defineFactory({
  type: "house-rule",
  priority: QUIRK_PRIORITY,
  scope: "everyone",
  numbers: {
    clockFrom: ROUND,
    clockMs: { min: 0, max: 5000 },
    clockMost: { min: 0, max: 20, integer: true },
    shutFrom: ROUND,
    feedFrom: ROUND,
    feedHits: { min: 2, max: 3, integer: true },
    feedScatter: { min: 0.3, max: 1 },
  },
  create: ({ id, priority, scope, numbers: n }) =>
    defineEffect<HouseRuleState>({
      id,
      priority,
      scope,
      initialState: HOUSE_RULE_START,
      changesPoints: n.shutFrom > 0,
      scoreHit: (scored, { state }) =>
        scored.hit.segment !== null &&
        quarterShut(n.shutFrom, state.rounds).includes(scored.hit.segment)
          ? shutOut(scored)
          : scored,
      modifyConditions: (c, { state }) => ({
        ...c,
        visitTimeMs: c.visitTimeMs - state.taken * trebleMs(n, c),
        rivalScatter: state.fed ? c.rivalScatter * n.feedScatter : c.rivalScatter,
      }),
      assertState: (state, leg) => {
        const { rounds, taken, fed } = fieldsOf(state, ["rounds", "taken", "fed"], "a house rule");
        const { visits, darts } = leg.rival;
        if (rounds !== visits.length) {
          throw new RangeError(`rounds must be ${visits.length}: ${String(rounds)}`);
        }
        const clocked = n.clockFrom === 0 ? [] : visits.slice(n.clockFrom - 1);
        const trebles = [
          ...clocked.flatMap((v) => v.darts),
          ...(started(n.clockFrom, rounds) ? darts : []),
        ].filter((d) => d.hit.ring === "treble").length;
        assertWhole(taken, Math.min(n.clockMost, trebles), "taken");
        if (typeof fed !== "boolean") {
          throw new RangeError(`fed must be true or false: ${String(fed)}`);
        }
        if (fed && !started(n.feedFrom, rounds)) {
          throw new RangeError(`fed can't be before round ${n.feedFrom}`);
        }
        if (fed && crowded(leg.visits.at(-1)?.darts ?? [], n.feedHits).length === 0) {
          throw new RangeError(`fed needs a visit with ${n.feedHits} darts in one number`);
        }
      },
      onDartLanded: (dart, { state, dart: info }) => {
        const { ring } = dart.hit;
        if (ring !== "treble" || !started(n.clockFrom, state.rounds)) return state;
        const taken = state.taken + (info.own ? -1 : 1);
        return { ...state, taken: Math.min(n.clockMost, Math.max(0, taken)) };
      },
      onVisitEnd: (visit, { state, owner }) =>
        visit.player === owner
          ? {
              ...state,
              fed: started(n.feedFrom, state.rounds) && crowded(visit.darts, n.feedHits).length > 0,
            }
          : { ...state, rounds: state.rounds + 1, fed: false },
      onLegEnd: () => HOUSE_RULE_START,
    }),
});

/**
 * What a treble takes off a visit's time, in milliseconds: `clockMs`, or less when `clockMost` of
 * them would go below the least there is for it (`OcheConditions.leastVisitMs`).
 */
function trebleMs(
  { clockMs, clockMost }: { readonly clockMs: number; readonly clockMost: number },
  { visitTimeMs, leastVisitMs }: OcheConditions,
): number {
  if (clockMost === 0) return 0;
  return Math.min(clockMs, Math.max(0, visitTimeMs - leastVisitMs) / clockMost);
}

/**
 * `scored` as a miss: the dart's number is shut. So nothing that counts beds or points counts it, and
 * it earns nothing an earlier effect gave it for landing there: no more darts. It can't bust either,
 * so it has no bust to forgive.
 */
export function shutOut(scored: ScoredHit): ScoredHit {
  return {
    ...scored,
    hit: { ring: "miss", segment: null, score: 0 },
    canFinish: false,
    forgiveBust: false,
    extraDarts: 0,
  };
}

function assertWhole(value: unknown, most: number, name: string): void {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > most) {
    throw new RangeError(`${name} must be a whole number from 0 to ${most}: ${String(value)}`);
  }
}

/** `state` as an object with exactly `fields`. */
function fieldsOf<const F extends string>(
  state: EffectState,
  fields: readonly F[],
  what: string,
): Readonly<Record<F, EffectState>> {
  if (typeof state !== "object" || state === null || Array.isArray(state)) {
    throw new RangeError(`the state of ${what} must be an object`);
  }
  const extra = Object.keys(state).find((k) => !(fields as readonly string[]).includes(k));
  if (extra !== undefined) throw new RangeError(`${extra} isn't a field of the state of ${what}`);
  const missing = fields.find((k) => !Object.hasOwn(state, k));
  if (missing !== undefined) throw new RangeError(`the state of ${what} has no ${missing}`);
  return state as Readonly<Record<F, EffectState>>;
}

export const QUIRK_FACTORIES: readonly EffectFactory[] = Object.freeze([
  copycat,
  unluckyNumber,
  shutsNumber,
  sameOldDouble,
  houseRule,
]);

/** A house rule with every piece left out, for a boss to switch some on. */
const NO_PIECES = Object.freeze({
  clockFrom: 0,
  clockMs: 0,
  clockMost: 0,
  shutFrom: 0,
  feedFrom: 0,
  feedHits: 2,
  feedScatter: 1,
});

const CLOCK = Object.freeze({ clockFrom: 1, clockMs: 1000, clockMost: 7 });
const FEEDING = Object.freeze({ feedFrom: 1, feedHits: 2, feedScatter: 0.75 });

/**
 * The habits, then the bosses' house rules. Names and copy are our own. A description has a number of
 * its effect's in braces: `{segment}` (`quirkDescription`).
 */
export const QUIRK_CONTENT: readonly ContentDef[] = Object.freeze([
  {
    id: "copycat",
    kind: "habit",
    name: "Copycat",
    description:
      "Every other visit, when playing for score, throws the first two darts at the number your last one hit, and straighter.",
    rarity: "common",
    tags: ["aim"],
    effect: { type: "copycat", numbers: {} },
  },
  {
    id: "unlucky-number",
    kind: "habit",
    name: "Unlucky Number",
    description: "Goes to pieces for a visit when you hit the unlucky {segment}.",
    rarity: "common",
    tags: ["nerves"],
    effect: { type: "unlucky-number", numbers: { segment: 13, scatter: 1.6 } },
  },
  {
    id: "shuts-number",
    kind: "habit",
    name: "Shuts Up Shop",
    description: "Hit a number twice in one visit, and it scores nothing in your next.",
    rarity: "common",
    tags: ["board"],
    effect: { type: "shuts-number", numbers: { hits: 2 } },
  },
  {
    id: "same-old-double",
    kind: "habit",
    name: "Same Old Double",
    description:
      "Holds out for double {segment}. Hit that number, and there's no finish next visit. Not twice running.",
    rarity: "common",
    tags: ["finish"],
    effect: { type: "same-old-double", numbers: { segment: 16 } },
  },
  {
    id: "last-orders",
    kind: "rule",
    name: "Last Orders",
    description:
      "Every treble the landlady hits takes time off your visits. Every treble of yours wins some back.",
    rarity: "legendary",
    tags: ["timer"],
    effect: { type: "house-rule", numbers: { ...NO_PIECES, ...CLOCK } },
  },
  {
    id: "closed-for-inspection",
    kind: "rule",
    name: "Closed for Inspection",
    description:
      "A quarter of the board is shut and scores nothing, for you both. Every round it moves on.",
    rarity: "legendary",
    tags: ["board"],
    effect: { type: "house-rule", numbers: { ...NO_PIECES, shutFrom: 1 } },
  },
  {
    id: "second-helpings",
    kind: "rule",
    name: "Second Helpings",
    description:
      "Two of your darts in the same number feed the lodge keeper, who then throws far better.",
    rarity: "legendary",
    tags: ["nerves"],
    effect: { type: "house-rule", numbers: { ...NO_PIECES, ...FEEDING } },
  },
  {
    id: "any-other-business",
    kind: "rule",
    name: "Any Other Business",
    description:
      "One after another, the chair brings back the rules of every house you have played in.",
    rarity: "legendary",
    tags: ["board", "nerves", "timer"],
    effect: {
      type: "house-rule",
      numbers: { ...NO_PIECES, ...CLOCK, ...FEEDING, shutFrom: 1, feedFrom: 2, clockFrom: 3 },
    },
  },
]);

/** What a quirk does, with its numbers filled in: for the card and the HUD. */
export function quirkDescription({ description, effect }: ContentDef): string {
  return description.replace(/\{(\w+)\}/g, (_, name: string) => String(effect.numbers[name]));
}

/** What to do about a quirk, or what is coming, with its numbers: for the card and the HUD. */
export function quirkDetail(def: ContentDef): string {
  const n = def.effect.numbers;
  switch (def.effect.type) {
    case "copycat":
      return "End your visits on a low number";
    case "unlucky-number":
      return `Put a dart in the ${n.segment}`;
    case "shuts-number":
      return "Spread your darts, or switch numbers";
    case "same-old-double":
      return `Put a dart in the ${n.segment} when it matters`;
    case "house-rule":
      return houseRuleDetail(n);
    default:
      return quirkDescription(def);
  }
}

function houseRuleDetail(n: Readonly<Record<string, number>>): string {
  const pieces = [
    {
      from: n.shutFrom ?? 0,
      alone: "The bull is always open",
      name: "a quarter of the board shuts",
    },
    {
      from: n.feedFrom ?? 0,
      alone: "Spread your darts",
      name: "two darts in a number feed your rival",
    },
    {
      from: n.clockFrom ?? 0,
      alone: `Up to ${seconds(n.clockMs ?? 0)} a treble, ${seconds((n.clockMs ?? 0) * (n.clockMost ?? 0))} in all`,
      name: "trebles move your clock",
    },
  ]
    .filter((p) => p.from > 0)
    .sort((a, b) => a.from - b.from);
  const only = pieces.length === 1 ? pieces[0] : undefined;
  if (only !== undefined) return only.alone;
  // The HUD shows no round, so they are in their order rather than by number.
  return `First ${pieces.map((p) => p.name).join(", then ")}`;
}

/** What a quirk's status needs to know of the leg, beside its own state. */
export interface QuirkAtPlay {
  /** Whether the rival would throw at the number the quirk gives them (`followsAim`). */
  readonly follows: boolean;
  /** How much of the player's visit the quirk takes now, in milliseconds. */
  readonly lostMs: number;
}

/**
 * What a quirk is doing now, in short lines for the HUD. `inForce` is its state slot in force and
 * `now` the slot as it is, which a dart in hand's visit has already changed (`PlayState.inForce`).
 */
export function quirkStatus(
  def: ContentDef,
  inForce: EffectState,
  now: EffectState,
  { follows, lostMs }: QuirkAtPlay,
): string[] {
  const n = def.effect.numbers;
  switch (def.effect.type) {
    case "copycat": {
      const { last } = now as CopycatState;
      if (last === WISE) return ["Wise to you for a visit"];
      // Once they can finish they go for that, whatever the player hit.
      if (last === NO_AIM || !follows) return [];
      return [`First two darts at ${last === BULL_AIM ? "the bull" : `the ${last}`}`];
    }
    case "unlucky-number":
      return (now as FlagState).on ? ["Rattled for a visit"] : [];
    case "same-old-double": {
      const { on } = now as PutOffState;
      if (on === BRACED) return ["Braced for a visit"];
      return on ? ["Put off: no finish"] : [];
    }
    case "shuts-number": {
      const { shut } = inForce as ShutState;
      if (shut.length === 0) return [];
      return [`The ${shut.join(" and the ")} ${shut.length === 1 ? "is" : "are"} shut`];
    }
    case "house-rule": {
      const { rounds } = inForce as HouseRuleState;
      const lines: string[] = [];
      const shut = quarterShut(n.shutFrom ?? 0, rounds);
      if (shut.length > 0) lines.push(`Shut: ${shut.join(", ")}`);
      if ((now as HouseRuleState).fed) lines.push("Well fed: throws far better");
      if (lostMs >= 50) lines.push(`${seconds(lostMs)} off your clock`);
      return lines;
    }
    default:
      return [];
  }
}

/**
 * The numbers, 1 to 20, that a quirk with `state` in force has shut for whoever throws: the player
 * when `yours`, or else their opponent, whom a habit shuts nothing for.
 */
export function shutNumbers(def: ContentDef, state: EffectState, yours = true): readonly number[] {
  if (def.effect.type === "shuts-number") {
    const { shut } = state as ShutState;
    return yours ? shut : [];
  }
  if (def.effect.type === "house-rule") {
    return quarterShut(def.effect.numbers.shutFrom ?? 0, (state as HouseRuleState).rounds);
  }
  return [];
}

/** Milliseconds as words: `1 second`, `2.5 seconds`. */
function seconds(ms: number): string {
  const s = Math.round(ms / 100) / 10;
  return s === 1 ? "1 second" : `${s} seconds`;
}
