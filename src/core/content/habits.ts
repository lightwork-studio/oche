import { defineEffect, type EffectState, type LegSoFar } from "../effects/effect";
import type { Dart } from "../match/match";
import { BULL_AIM, NO_AIM } from "../play/conditions";
import { aimOf, type FlagState, fieldsOf, OFF, QUIRK_PRIORITY, SEGMENT } from "./quirk-parts";
import { type ContentDef, defineFactory, type EffectFactory } from "./schema";

/**
 * More habits, beside the first four in `quirks.ts`, which says what a habit is: one who needs quiet, one
 * who leaves the window open, one who has seen it all, and one who has a double booked.
 */

/** What a quirk says beyond its description, for `quirkDetail` and `quirkStatus`. */
export interface QuirkWords {
  /** What to do about it, with its numbers. */
  detail(numbers: Readonly<Record<string, number>>): string;
  /** What it is doing now, with its state in force and as it is. */
  status(
    inForce: EffectState,
    now: EffectState,
    numbers: Readonly<Record<string, number>>,
  ): string[];
}

/** What a quirk reads of a visit. */
type VisitDarts = { readonly darts: readonly Pick<Dart, "hit" | "outcome">[] };

/** Whether a visit ended on a dart in a double or in either bull. */
function endedLoud({ darts }: VisitDarts): boolean {
  const ring = darts.at(-1)?.hit.ring;
  return ring === "double" || ring === "bull" || ring === "outer-bull";
}

/**
 * Quiet, please: a double or either bull with the last dart of the player's visit makes the rival's darts
 * scatter `scatter` times as wide in their next. A treble doesn't count: whoever plays for score hits
 * enough of those by chance, and the habit would ask for nothing.
 */
export const quietPlease = defineFactory({
  type: "quiet-please",
  priority: QUIRK_PRIORITY,
  scope: "player",
  numbers: { scatter: { min: 1, max: 4 } },
  create: ({ id, priority, scope, numbers }) =>
    defineEffect<FlagState>({
      id,
      priority,
      scope,
      ...offForAVisit(endedLoud, "a rival who needs quiet"),
      modifyConditions: (c, { state }) =>
        state.on ? { ...c, rivalScatter: c.rivalScatter * numbers.scatter } : c,
    }),
});

/**
 * The state of somebody whom a visit of the player's that `does` it puts off: on from the end of that
 * visit until the end of the rival's next, also when the player throws again before it.
 */
export function offForAVisit(does: (visit: VisitDarts) => boolean, what: string) {
  return {
    initialState: OFF,
    assertState: (state: EffectState, leg: LegSoFar): void => {
      const { on } = fieldsOf(state, ["on"], what);
      if (typeof on !== "boolean") throw new RangeError(`on must be true or false: ${String(on)}`);
      if (on && !leg.visits.some(does)) {
        throw new RangeError(`on needs a visit that puts off ${what}`);
      }
    },
    onVisitEnd: (
      visit: VisitDarts & { readonly player: number },
      { state, owner }: { readonly state: FlagState; readonly owner: number | null },
    ): FlagState => {
      if (visit.player !== owner) return OFF;
      return does(visit) ? { on: true } : state;
    },
    onLegEnd: (): FlagState => OFF,
  };
}

/**
 * The wind's state: how far it has got up, from 0 for none, or `SHUT` from a dart in the bull to the end of
 * the player's next visit.
 */
export type WindState = { readonly level: number };

/** `WindState.level` while the player has the window shut. */
export const SHUT = -1;

const CALM: WindState = Object.freeze({ level: 0 });
/** The wind at each level above 0, as the HUD says it. */
const WINDS = ["A draught", "A breeze", "A proper wind", "Blowing a gale"] as const;

const hitBull = ({ darts }: VisitDarts): boolean => darts.some((d) => aimOf(d.hit) === BULL_AIM);

/**
 * Ill wind: every visit of the player's without a dart in either bull raises the wind a level, up to
 * `cap`. One in it shuts the window for the player's next visit, and the wind starts over after that. The
 * player's hand sways `perLevel` wider at each level.
 */
export const illWind = defineFactory({
  type: "ill-wind",
  priority: QUIRK_PRIORITY,
  scope: "player",
  numbers: {
    cap: { min: 1, max: WINDS.length, integer: true },
    perLevel: { min: 0, max: 0.5 },
  },
  create: ({ id, priority, scope, numbers: { cap, perLevel } }) => {
    const after = ({ level }: WindState, visit: VisitDarts): WindState => ({
      level: hitBull(visit) ? SHUT : Math.min(cap, level + 1),
    });
    return defineEffect<WindState>({
      id,
      priority,
      scope,
      initialState: CALM,
      // The hand goes by the wind in force, so it never jumps while the reticle is on show.
      modifySway: (p, { inForce: { level } }) => ({
        ...p,
        sway: { ...p.sway, amplitudeMm: p.sway.amplitudeMm * (1 + perLevel * Math.max(0, level)) },
      }),
      assertState: (state, leg) => {
        const { level } = fieldsOf(state, ["level"], "the wind");
        // `leg.darts` is the visit in play, and shuts the window at once.
        const wanted = hitBull(leg) ? SHUT : leg.visits.reduce(after, CALM).level;
        if (level !== wanted) throw new RangeError(`level must be ${wanted}: ${String(level)}`);
      },
      onDartLanded: (dart, { state, dart: { own } }) =>
        own && aimOf(dart.hit) === BULL_AIM ? { level: SHUT } : state,
      onVisitEnd: (visit, { state, owner }) =>
        visit.player === owner ? after(state, visit) : state,
      onLegEnd: () => CALM,
    });
  },
});

/** What the rival made of the player's last visit. */
export type SeenState = { readonly mood: "steady" | "thrown" | "even" };

const EVEN: SeenState = Object.freeze({ mood: "even" });

/** What one who has seen it all makes of a visit. Either bull counts as a number of its own. */
function moodAfter({ darts }: VisitDarts): SeenState["mood"] {
  const all = darts.map((d) => aimOf(d.hit));
  const hit = all.filter((n) => n !== NO_AIM);
  if (new Set(hit).size < hit.length) return "steady";
  return hit.length === all.length && hit.length > 1 ? "thrown" : "even";
}

/**
 * Seen it before: when the player's visit has two darts in one number, the rival scatters `steady`
 * times as wide in their next, which is narrower. When every dart of it hit a different one, they scatter
 * `thrown` times as wide.
 */
export const seenItBefore = defineFactory({
  type: "seen-it-before",
  priority: QUIRK_PRIORITY,
  scope: "player",
  numbers: { steady: { min: 0.3, max: 1 }, thrown: { min: 1, max: 4 } },
  create: ({ id, priority, scope, numbers }) =>
    defineEffect<SeenState>({
      id,
      priority,
      scope,
      initialState: EVEN,
      modifyConditions: (c, { state: { mood } }) =>
        mood === "even" ? c : { ...c, rivalScatter: c.rivalScatter * numbers[mood] },
      assertState: (state, leg) => {
        const { mood } = fieldsOf(state, ["mood"], "one who has seen it before");
        if (mood !== "even" && !leg.visits.some((v) => moodAfter(v) === mood)) {
          throw new RangeError(`no visit left the mood ${String(mood)}`);
        }
      },
      onVisitEnd: (visit, { state, owner }) => {
        if (visit.player !== owner) return EVEN;
        const mood = moodAfter(visit);
        return mood === "even" ? state : { mood };
      },
      onLegEnd: () => EVEN,
    }),
});

/** Shuts a double: the double of `segment` scores as ever, but doesn't finish the player's leg. */
export const shutsDouble = defineFactory({
  type: "shuts-double",
  priority: QUIRK_PRIORITY,
  scope: "player",
  numbers: { segment: SEGMENT },
  create: ({ id, priority, scope, numbers: { segment } }) =>
    defineEffect<null>({
      id,
      priority,
      scope,
      initialState: null,
      scoreHit: (scored) =>
        scored.hit.ring === "double" && scored.hit.segment === segment
          ? { ...scored, canFinish: false }
          : scored,
    }),
});

export const HABIT_FACTORIES: readonly EffectFactory[] = Object.freeze([
  quietPlease,
  illWind,
  seenItBefore,
  shutsDouble,
]);

export const HABIT_CONTENT: readonly ContentDef[] = Object.freeze([
  {
    id: "quiet-please",
    kind: "habit",
    name: "Quiet, Please",
    description:
      "Jumps at a cheer. Goes wide for a visit when your last dart hits a double or the bull, inner or outer.",
    rarity: "common",
    tags: ["nerves"],
    effect: { type: "quiet-please", numbers: { scatter: 1.55 } },
  },
  {
    id: "ill-wind",
    kind: "habit",
    name: "Ill Wind",
    description:
      "Leaves the window open. Your aim sways more every visit, until you hit the bull, inner or outer.",
    rarity: "common",
    tags: ["aim"],
    effect: { type: "ill-wind", numbers: { cap: 4, perLevel: 0.25 } },
  },
  {
    id: "seen-it-before",
    kind: "habit",
    name: "Seen It Before",
    description:
      "Settles when you repeat a number in a visit. Goes wide when every dart hits a different one.",
    rarity: "common",
    tags: ["nerves"],
    effect: { type: "seen-it-before", numbers: { steady: 0.94, thrown: 1.18 } },
  },
  {
    id: "shuts-double",
    kind: "habit",
    name: "Double Booked",
    description:
      "Has double {segment} reserved. It scores for you as ever, but won't finish the leg.",
    rarity: "common",
    tags: ["finish"],
    effect: { type: "shuts-double", numbers: { segment: 20 } },
  },
]);

/** The words of each habit here, by its factory's type. */
export const HABIT_WORDS: Readonly<Record<string, QuirkWords>> = Object.freeze({
  "quiet-please": {
    detail: () => "Send your last dart at the bull",
    status: (_, now) => ((now as FlagState).on ? ["Put off for a visit"] : []),
  },
  "ill-wind": {
    detail: () => "Hit the bull or the 25 to shut it",
    status: (inForce, now) => {
      const { level } = inForce as WindState;
      if ((now as WindState).level === SHUT) return ["The window is shut"];
      return level > 0 ? [`${WINDS[level - 1]}: your aim sways`] : [];
    },
  },
  "seen-it-before": {
    detail: () => "Go round: 20, 19, 18",
    status: (_, now) => {
      const { mood } = now as SeenState;
      if (mood === "even") return [];
      return [mood === "steady" ? "Seen that: steadier for a visit" : "Thrown for a visit"];
    },
  },
  "shuts-double": {
    detail: (n) => `Striped on the board. ${2 * (n.segment ?? 0)} takes two darts`,
    status: () => [],
  },
});
