import { type BoardModifiers, scaleRing } from "../board/geometry";
import type { Hit } from "../board/hit-test";
import { defineEffect, type EffectState, type LegSoFar } from "../effects/effect";
import { dartsOf, fieldsOf, QUIRK_PRIORITY } from "./quirk-parts";
import { assertWhole, shutOut } from "./quirks";
import { type ContentDef, defineFactory, type EffectFactory } from "./schema";

/**
 * The house rules that aren't made of `houseRule`'s pieces (`quirks.ts`): one factory each, for the
 * second boss of every venue. The same holds for them as for every quirk: they run last, start each
 * leg afresh, shut nothing for good and are said in words here, the numbers filled in from the data.
 *
 * - **Quiz Night** asks the player for a number every visit. A right answer throws the rival, and a
 *   wrong one is as good as a tip to her.
 * - **Tide Table** turns every round: the trebles are wide and the doubles narrow, and then the other
 *   way round.
 * - **Snowed Under** buries a number the player has hit three times until they have hit three others.
 * - **Seconded** counts the player's trebles, from its first round on, as singles before a single of the same
 *   number in the visit.
 *
 * Unlike the older rules, burying and seconding take hold with the dart that does it and not when the
 * darts are pulled out, so digging a number out pays with the next dart. The marks on the board
 * (`boardMarks`) follow the same state, so they always show what the next dart scores.
 *
 * Seconded starts in a later round (`from`), as do some of the others that the last boss's own rule brings
 * back (`old-business.ts`).
 */

const SEGMENTS = 20;
const ALL_NUMBERS: readonly number[] = Object.freeze(
  Array.from({ length: SEGMENTS }, (_, i) => i + 1),
);

/** The number Dot asks for in the leg's first round: an easy one to start with. */
export const FIRST_QUESTION = 20;

/** Whether the player answered this round's question: not yet, right, or wrong once their visit is over. */
export const ANSWERS_GIVEN = Object.freeze(["open", "right", "wrong"] as const);
type Answer = (typeof ANSWERS_GIVEN)[number];

export type QuizState = {
  readonly asks: number;
  readonly answer: Answer;
  /** The rival's visits until the first question is asked. */
  readonly waits: number;
};

/** The round a rule starts in, from 1. A round is over when the rival's visit is. */
const FROM = { min: 1, max: 9, integer: true } as const;

/** The rival's visits until a rule that starts in round `from` does, after `rounds` of them. */
const waitsFor = (from: number, rounds: number): number => Math.max(0, from - 1 - rounds);

function assertWaits(waits: EffectState, from: number, { rival }: LegSoFar): void {
  const wanted = waitsFor(from, rival.visits.length);
  if (waits !== wanted) throw new RangeError(`waits must be ${wanted}: ${String(waits)}`);
}

const hits = (darts: readonly { readonly hit: Hit }[], segment: number): boolean =>
  darts.some((d) => d.hit.segment === segment);

/**
 * Quiz Night: every round the board asks the player for a number, never the same twice running. Once a
 * dart of theirs is in it, in any ring, the rival scatters `stumped` times as wide in their next
 * visit, and `sure` times, which is narrower, when none of the visit was. The next question comes
 * from the leg's stream, when the rival's visit is over, for a number that another rule hasn't shut or
 * buried. One the player had no visit for stays: so the first is theirs also when the rival throws first.
 */
export const quizNight = defineFactory({
  type: "quiz-night",
  priority: QUIRK_PRIORITY,
  scope: "player",
  numbers: { stumped: { min: 1, max: 4 }, sure: { min: 0.3, max: 1 }, from: FROM },
  create: ({ id, priority, scope, numbers }) => {
    const start: QuizState = Object.freeze({
      asks: FIRST_QUESTION,
      answer: "open",
      waits: waitsFor(numbers.from, 0),
    });
    return defineEffect<QuizState>({
      id,
      priority,
      scope,
      initialState: start,
      modifyConditions: (c, { state }) => {
        if (state.answer === "open") return c;
        const by = state.answer === "right" ? numbers.stumped : numbers.sure;
        return { ...c, rivalScatter: c.rivalScatter * by };
      },
      assertState: (state, leg) => {
        const { asks, answer, waits } = fieldsOf(state, ["asks", "answer", "waits"], "a quiz");
        assertWaits(waits, numbers.from, leg);
        assertWhole(asks, SEGMENTS, "asks");
        if (asks === 0) throw new RangeError("asks must be a number of the board: 0");
        // A rule that starts later asks its first from the stream as well.
        const first =
          waits !== 0 ||
          (numbers.from === 1 && (leg.visits.length === 0 || leg.rival.visits.length === 0));
        if (first && asks !== FIRST_QUESTION) {
          throw new RangeError(`the first question asks for the ${FIRST_QUESTION}, not ${asks}`);
        }
        const wanted = waits === 0 ? answersAfter(leg, asks as number) : ANSWERS_GIVEN.slice(0, 1);
        if (!wanted.includes(answer as Answer)) {
          throw new RangeError(`answer must be ${wanted.join(" or ")}: ${String(answer)}`);
        }
      },
      onDartLanded: (dart, { state, dart: info }) =>
        info.own && state.waits === 0 && state.answer === "open" && dart.hit.segment === state.asks
          ? { ...state, answer: "right" }
          : state,
      onVisitEnd: (visit, { state, owner, rng, counts = () => true }) => {
        if (visit.player === owner) {
          const over = state.waits === 0 && state.answer === "open";
          return over ? { ...state, answer: "wrong" } : state;
        }
        if (state.waits > 1) return { ...state, waits: state.waits - 1 };
        if (state.waits === 0 && state.answer === "open") return state;
        // One of the other nineteen, or of those of them that can be hit.
        const others = ALL_NUMBERS.filter((n) => n !== state.asks);
        const open = others.filter(counts);
        const from = open.length > 0 ? open : others;
        return { asks: from[rng.int(0, from.length - 1)] ?? state.asks, answer: "open", waits: 0 };
      },
      onLegEnd: () => start,
    });
  },
});

/**
 * What the answer to `asks` can be after `leg`: given by the darts of the player's visit in play, or by
 * their last one until the rival's next is over. With as many visits thrown by both and none in play
 * it depends on who started, which the leg doesn't say.
 */
function answersAfter({ visits, darts, rival }: LegSoFar, asks: number): readonly Answer[] {
  const last = visits.at(-1);
  const inPlay: Answer = hits(darts, asks) ? "right" : "open";
  if (last === undefined || darts.length > 0) return [inPlay];
  const given: Answer = hits(last.darts, asks) ? "right" : "wrong";
  if (rival.darts.length > 0 || visits.length > rival.visits.length) return [given];
  return visits.length < rival.visits.length ? [inPlay] : [inPlay, given];
}

/** The rival's visits finished this leg. The round in play is one more. */
export type TideState = { readonly rounds: number };

const TIDE_START: TideState = Object.freeze({ rounds: 0 });

/** Whether the trebles are wide in the round after `rounds` of them, and the doubles narrow. */
const highWater = ({ rounds }: TideState): boolean => rounds % 2 === 0;

/**
 * Tide Table: at high water the trebles are `wide` times as wide and the doubles `narrow` times, and at
 * low water the other way round. The tide turns every round, which is
 * over when the rival's visit is. It is high in the first. The rival lives by it, and scatters `rival`
 * times as wide as their strength says, which is narrower.
 */
export const tideTable = defineFactory({
  type: "tide-table",
  priority: QUIRK_PRIORITY,
  scope: "everyone",
  numbers: {
    wide: { min: 1, max: 3 },
    narrow: { min: 0.2, max: 1 },
    rival: { min: 0.3, max: 1 },
  },
  create: ({ id, priority, scope, numbers: { wide, narrow, rival } }) =>
    defineEffect<TideState>({
      id,
      priority,
      scope,
      initialState: TIDE_START,
      modifyBoard: (m: BoardModifiers, { state }) => {
        const [treble, double] = highWater(state) ? [wide, narrow] : [narrow, wide];
        return scaleRing(scaleRing(m, "treble", treble), "double", double);
      },
      modifyConditions: (c) => ({ ...c, rivalScatter: c.rivalScatter * rival }),
      assertState: (state, leg) => {
        const { rounds } = fieldsOf(state, ["rounds"], "a tide table");
        const wanted = leg.rival.visits.length;
        if (rounds !== wanted) throw new RangeError(`rounds must be ${wanted}: ${String(rounds)}`);
      },
      onVisitEnd: (visit, { state, owner }) =>
        visit.player === owner ? state : { rounds: state.rounds + 1 },
      onLegEnd: () => TIDE_START,
    }),
});

/** A buried number, and the others that were hit since. */
export type Buried = { readonly number: number; readonly dug: readonly number[] };

/** How deep the snow lies: how often each number was hit since it was last buried, and what is buried. */
export type SnowState = {
  readonly hits: readonly (readonly [number: number, times: number])[];
  readonly buried: readonly Buried[];
  /** The rival's visits until it starts to snow. */
  readonly waits: number;
};

interface SnowNumbers {
  /** Hits that bury a number. */
  readonly buries: number;
  /** Other numbers that dig it out again. */
  readonly digs: number;
}

/** `state` after a dart of the player's that counted for `segment`, or for no number. */
function snowed(state: SnowState, segment: number | null, n: SnowNumbers): SnowState {
  // A dart in a buried number counts for none: it digs nothing out.
  if (segment === null || state.waits > 0) return state;
  const buried = state.buried
    .map(({ number, dug }) => ({
      number,
      dug: dug.includes(segment) ? dug : [...dug, segment],
    }))
    .filter(({ dug }) => dug.length < n.digs);
  const times = (state.hits.find(([s]) => s === segment)?.[1] ?? 0) + 1;
  const others = state.hits.filter(([s]) => s !== segment);
  return times >= n.buries
    ? { ...state, hits: others, buried: [...buried, { number: segment, dug: [] }] }
    : { ...state, hits: [...others, [segment, times]], buried };
}

/**
 * What of `state` can still change what a dart scores with `more` darts before it: the counts that they can
 * fill, in order of number. A route has hundreds of ways to the same few of these, and is planned once
 * for each (`Effect.stateAfter`).
 */
function settled(state: SnowState, more: number, n: SnowNumbers): SnowState {
  return {
    waits: state.waits,
    hits: state.hits.filter(([, times]) => times + more >= n.buries).sort(([a], [b]) => a - b),
    buried: state.buried
      .map(({ number, dug }) => ({
        number,
        dug: dug.length + more >= n.digs ? [...dug].sort((a, b) => a - b) : [],
      }))
      .sort((a, b) => a.number - b.number),
  };
}

/**
 * Snowed Under: once the player has hit a number `buries` times, in any of its rings and over any number
 * of visits, it is buried and scores nothing for them until they have hit `digs` other numbers. Then
 * its count starts again. The bull is never buried, and digs nothing out. The rival is at home in it, and
 * scatters `rival` times as wide as their strength says, which is narrower.
 */
export const snowedUnder = defineFactory({
  type: "snowed-under",
  priority: QUIRK_PRIORITY,
  scope: "player",
  numbers: {
    buries: { min: 2, max: 9, integer: true },
    digs: { min: 1, max: 3, integer: true },
    rival: { min: 0.3, max: 1 },
    from: FROM,
  },
  create: ({ id, priority, scope, numbers }) => {
    const start: SnowState = Object.freeze({
      hits: Object.freeze([]),
      buried: Object.freeze([]),
      waits: waitsFor(numbers.from, 0),
    });
    return defineEffect<SnowState>({
      id,
      priority,
      scope,
      initialState: start,
      changesPoints: true,
      scoreHit: (scored, { state }) =>
        state.buried.some((b) => b.number === scored.hit.segment) ? shutOut(scored) : scored,
      modifyConditions: (c) => ({ ...c, rivalScatter: c.rivalScatter * numbers.rival }),
      assertState: (state, leg) => {
        const { waits } = fieldsOf(state, ["hits", "buried", "waits"], "the snow");
        assertWaits(waits, numbers.from, leg);
        // The player's visits before it started: the leg doesn't say who threw first.
        const wanted = [numbers.from - 1, Math.max(0, numbers.from - 2)].map((before) => {
          const darts = waits === 0 ? dartsOf({ ...leg, visits: leg.visits.slice(before) }) : [];
          const open = { hits: [], buried: [], waits: 0 };
          const { hits, buried } = darts.reduce(
            (s: SnowState, { hit }) => snowed(s, hit.segment, numbers),
            open,
          );
          return JSON.stringify({ hits, buried });
        });
        // Field by field, so that the order the save has them in makes no difference.
        const { hits, buried } = state as SnowState;
        const plain = {
          hits,
          buried: Array.isArray(buried)
            ? buried.map((b: Buried | null) => ({ number: b?.number, dug: b?.dug }))
            : buried,
        };
        if (!wanted.includes(JSON.stringify(plain))) {
          throw new RangeError(`the snow must be ${wanted[0]}: ${JSON.stringify(plain)}`);
        }
      },
      // With nothing buried and nothing counted.
      atBest: { ...start, waits: 0 },
      stateAfter: ({ segment }, { state, dart }) =>
        settled(snowed(state, segment, numbers), dart.dartsAllowed - dart.index - 2, numbers),
      onDartLanded: (dart, { state, dart: info }) =>
        info.own ? snowed(state, dart.hit.segment, numbers) : state,
      onVisitEnd: (visit, { state, owner }) =>
        visit.player !== owner && state.waits > 0 ? { ...state, waits: state.waits - 1 } : state,
      onLegEnd: () => start,
    });
  },
});

export type SecondedState = {
  /** The numbers whose single the player has hit in the visit in play. */
  readonly seconded: readonly number[];
  /** The rival's visits until trebles need one. */
  readonly waits: number;
};

const NONE_SECONDED: SecondedState = Object.freeze({ seconded: Object.freeze([]), waits: 0 });
const ALL_SECONDED: SecondedState = Object.freeze({ seconded: ALL_NUMBERS, waits: 0 });

function secondedBy(state: SecondedState, { ring, segment }: Hit): SecondedState {
  if (ring !== "single" || segment === null || state.seconded.includes(segment)) return state;
  return { ...state, seconded: [...state.seconded, segment] };
}

/**
 * Seconded: a treble of the player's scores as the single of its number, with all that their upgrades make
 * of a single, until a dart of theirs in the same visit has hit that single. It is a treble still, so it
 * seconds nothing. The rule starts in round `from`, and every treble counts before that.
 */
export const seconded = defineFactory({
  type: "seconded",
  priority: QUIRK_PRIORITY,
  scope: "player",
  numbers: { from: FROM },
  create: ({ id, priority, scope, numbers: { from } }) => {
    const start: SecondedState = Object.freeze({ ...NONE_SECONDED, waits: waitsFor(from, 0) });
    return defineEffect<SecondedState>({
      id,
      priority,
      scope,
      initialState: start,
      changesPoints: true,
      scoresAs: (hit, { state }) => {
        const { ring, segment, score } = hit;
        const alone = ring === "treble" && segment !== null && !state.seconded.includes(segment);
        return alone && state.waits === 0 ? { ring: "single", segment, score: score / 3 } : hit;
      },
      assertState: (state, leg) => {
        const { seconded, waits } = fieldsOf(state, ["seconded", "waits"], "a motion");
        assertWaits(waits, from, leg);
        const wanted = JSON.stringify(
          leg.darts.reduce((s, { hit }) => secondedBy(s, hit), NONE_SECONDED).seconded,
        );
        if (JSON.stringify(seconded) !== wanted) {
          throw new RangeError(`seconded must be ${wanted}: ${JSON.stringify(seconded)}`);
        }
      },
      atBest: ALL_SECONDED,
      // In order of number: a route that seconds the same two either way round is planned once.
      stateAfter: (hit, { state }) => ({
        ...state,
        seconded: [...secondedBy(state, hit).seconded].sort((a, b) => a - b),
      }),
      onDartLanded: (dart, { state, dart: info }) =>
        info.own ? secondedBy(state, dart.hit) : state,
      onVisitEnd: (visit, { state, owner }) => ({
        ...NONE_SECONDED,
        waits: Math.max(0, state.waits - (visit.player === owner ? 0 : 1)),
      }),
      onLegEnd: () => start,
    });
  },
});

export const BOSS_RULE_FACTORIES: readonly EffectFactory[] = Object.freeze([
  quizNight,
  tideTable,
  snowedUnder,
  seconded,
]);

/** The house rules of the venues' second bosses, in the venues' order. Names and copy are our own. */
export const BOSS_RULE_CONTENT: readonly ContentDef[] = Object.freeze([
  {
    id: "quiz-night",
    kind: "rule",
    name: "Quiz Night",
    description:
      "Every visit the board asks you for a number. Hit it and she is stumped. Miss it and she throws far better.",
    rarity: "legendary",
    tags: ["aim", "nerves"],
    effect: { type: "quiz-night", numbers: { stumped: 1.2, sure: 0.65, from: 1 } },
  },
  {
    id: "tide-table",
    kind: "rule",
    name: "Tide Table",
    description:
      "High and low water take turns. High: wide trebles, narrow doubles. Low: wide doubles, narrow trebles. He knows it by heart.",
    rarity: "legendary",
    tags: ["board"],
    effect: { type: "tide-table", numbers: { wide: 1.2, narrow: 0.35, rival: 0.88 } },
  },
  {
    id: "snowed-under",
    kind: "rule",
    name: "Snowed Under",
    description:
      "Hit a number three times and snow buries it: nothing for you there until you hit three others. She is at home in it.",
    rarity: "legendary",
    tags: ["board"],
    effect: { type: "snowed-under", numbers: { buries: 3, digs: 3, rival: 0.94, from: 1 } },
  },
  {
    id: "seconded",
    kind: "rule",
    name: "Seconded",
    description:
      "Once she has thrown twice, your trebles count as singles until a single of that number, in the same visit, has seconded them.",
    rarity: "legendary",
    tags: ["board"],
    effect: { type: "seconded", numbers: { from: 3 } },
  },
]);

/** A rival who scatters at most this many times as wide throws far better, and not only better. */
const FAR = 0.75;

/** What to do about one of these rules, for the card and the HUD. Null for any other quirk. */
export function bossRuleDetail({ effect }: ContentDef): string | null {
  switch (effect.type) {
    case "quiz-night":
      return "Any ring of the number will do";
    case "tide-table":
      return "Score at high water, finish at low";
    case "snowed-under":
      return "Go round the board, or dig it out";
    case "seconded":
      return "First the big single, then the treble";
    default:
      return null;
  }
}

/**
 * What one of these rules is doing now, in short lines for the HUD. Null for any other quirk. `brief` leaves
 * out what can wait, for a rule that shares the panel with others.
 */
export function bossRuleStatus(
  { effect }: ContentDef,
  inForce: EffectState,
  now: EffectState,
  brief = false,
): string[] | null {
  switch (effect.type) {
    case "quiz-night": {
      const { asks, answer, waits } = now as QuizState;
      if (waits > 0) return [];
      if (answer === "open") return [`The question: ${asks}`];
      if (answer === "right") return ["Right: stumped for a visit"];
      return [
        (effect.numbers.sure ?? 1) > FAR ? "Wrong: throws better" : "Wrong: throws far better",
      ];
    }
    case "tide-table":
      return highWater(inForce as TideState)
        ? ["High water: wide trebles, thin doubles"]
        : ["Low water: wide doubles, thin trebles"];
    case "snowed-under": {
      const { hits, buried } = now as SnowState;
      const { buries = 0, digs = 0 } = effect.numbers;
      // The one that was buried first is the first to come free.
      const first = buried[0];
      const next = hits.filter(([, times]) => times === buries - 1).map(([number]) => number);
      return [
        ...(first === undefined ? [] : [`Buried: ${buried.map((b) => b.number).join(", ")}`]),
        ...(first === undefined || brief
          ? []
          : [`${first.number} is free after ${digs - first.dug.length} more`]),
        // The latest are the ones the player is likely to hit again.
        ...(next.length === 0 ? [] : [`One more buries: ${next.slice(-3).join(", ")}`]),
      ];
    }
    case "seconded": {
      const { seconded, waits } = now as SecondedState;
      if (waits > 0) return ["Every treble still counts"];
      return seconded.length === 0
        ? ["No treble seconded yet"]
        : [`Seconded: ${seconded.join(", ")}`];
    }
    default:
      return null;
  }
}

/** What a house rule marks on the board for whoever's visit is on show. */
export interface BoardMarks {
  /** The number it asks for, or null when it asks for none, or has its answer. */
  readonly asked: number | null;
  /** The numbers under the snow, which score nothing. */
  readonly buried: readonly number[];
  /** The numbers whose treble is worth no more than the single. */
  readonly noTreble: readonly number[];
}

export const NO_MARKS: BoardMarks = Object.freeze({
  asked: null,
  buried: Object.freeze([]),
  noTreble: Object.freeze([]),
});

/** The marks of several rules on one board. */
export function allMarks(marks: readonly BoardMarks[]): BoardMarks {
  const [only = NO_MARKS, ...more] = marks;
  if (more.length === 0) return only;
  return {
    asked: marks.find((m) => m.asked !== null)?.asked ?? null,
    buried: marks.flatMap((m) => m.buried),
    noTreble: marks.flatMap((m) => m.noTreble),
  };
}

/** The marks of a quirk with the state `now`, in the player's visit when `yours`. */
export function boardMarks({ effect }: ContentDef, now: EffectState, yours: boolean): BoardMarks {
  // They are all rules for the player's darts alone.
  if (!yours) return NO_MARKS;
  switch (effect.type) {
    case "quiz-night": {
      const { asks, answer, waits } = now as QuizState;
      return answer === "open" && waits === 0 ? { ...NO_MARKS, asked: asks } : NO_MARKS;
    }
    case "snowed-under":
      return { ...NO_MARKS, buried: (now as SnowState).buried.map((b) => b.number) };
    case "seconded": {
      const { seconded, waits } = now as SecondedState;
      if (waits > 0) return NO_MARKS;
      return { ...NO_MARKS, noTreble: ALL_NUMBERS.filter((n) => !seconded.includes(n)) };
    }
    default:
      return NO_MARKS;
  }
}
