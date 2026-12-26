import { boardTargets } from "../core/ai/targets";
import { type BoardGeometry, createBoardGeometry } from "../core/board/geometry";
import type { QuizState, SecondedState } from "../core/content/boss-rules";
import type { Answer } from "./answers";

/**
 * What the human bot does about the house rules in `content/boss-rules.ts`, as in `answers.ts`:
 *
 * - **Quiz Night**: goes for the number the board asks for until it has it.
 * - **Tide Table**: looks how wide the rings are. For points it goes at the bull when that pays more than
 *   a narrow treble.
 * - **Snowed Under**: nothing here. No bot aims for points at a buried number (`chooseTarget`), and going
 *   round the others digs it out.
 * - **Seconded**: the big single of the 20 first, and then its treble.
 *
 * With `FINISH` or less to go it plays its own finish, but for a question no finish is in the way of.
 */

/** The highest score three darts can finish. */
const FINISH = 170;
/** With less than this left, a dart at any number may bust or spoil the finish. */
const SAFE = 62;

export const BOSS_ANSWERS: Readonly<Record<string, Answer>> = Object.freeze({
  "quiz-night": ({ state, remaining, bed }) => {
    const { asks, answer, waits } = state.effects["quiz-night"] as QuizState;
    return answer === "open" && waits === 0 && remaining > SAFE ? bed(`T${asks}`) : null;
  },
  "tide-table": ({ remaining, richest }) => (remaining > FINISH ? richest() : null),
  seconded: ({ state, remaining, bed }) => {
    if (remaining <= SAFE) return null;
    const { seconded, waits } = state.effects.seconded as SecondedState;
    if (waits > 0) return null;
    if (!seconded.includes(20)) return bed("S20");
    return remaining > FINISH ? bed("T20") : null;
  },
});

/** The board as somebody sees it who doesn't look how wide the rings are. */
export function plainRings(geometry: BoardGeometry): BoardGeometry {
  return createBoardGeometry({
    ringScale: { bull: 1, outerBull: 1, treble: 1, double: 1 },
    rotationDeg: geometry.rotationDeg,
    order: geometry.segments.map((s) => s.segment),
    segmentValues: Object.fromEntries(geometry.segments.map((s) => [s.segment, s.value])),
  });
}

/** The bed of `geometry` that `label` names, or null when it hasn't it. */
export const bedOn = (geometry: BoardGeometry, label: string) =>
  boardTargets(geometry).find((t) => t.label === label) ?? null;
