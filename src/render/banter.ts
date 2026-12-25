import { type BanterEvent, findCharacter } from "../core/content/cast";
import { type QuirkRemark, remarkOn } from "../core/content/quirk-lines";
import type { MatchEvent } from "../core/match/match";
import type { PlayEvent, Seat } from "../core/play/play";
import { createRng } from "../core/rng";

/**
 * Banter: what the opponent says about the leg. A good visit, a bust and the end of the leg each
 * get one short line of the opponent's own (`core/content/cast.ts`), on show for a few seconds by
 * their portrait. The last line of a leg stays for the result card.
 *
 * Somebody's quirk that begins to act gets a line too (`core/content/quirk-lines.ts`).
 *
 * Like the juice (`juice.ts`) this is plain data and pure functions, and it never changes the game:
 * - `banterMoment` reads the events of one step and says who speaks about what, if anyone.
 * - `say`, `stepBanter` and `banterView` pick the line and keep it over time, in the same fixed
 *   steps as the game.
 *
 * Which line comes up is drawn from the page's seed and the moment alone (`lineFor`), never from
 * the game's random stream, so no dart lands elsewhere because somebody spoke, and a seed replays
 * the same words.
 */
export interface BanterMoment {
  /** The character who speaks. */
  readonly speaker: string;
  readonly event: BanterEvent | "quirk";
  /** What their quirk does, for the event `"quirk"`. */
  readonly remark?: QuirkRemark;
}

/** The player's visit of this many points, or more, is worth a word. */
export const YOUR_GOOD_VISIT = 100;

/**
 * The points that make a good visit for an opponent who averages `average`: half as much again as
 * usual, so a pub regular is pleased with 60 and a county player isn't, up to a ton.
 */
export function goodVisitFor(average: number): number {
  return Math.min(100, Math.max(60, average * 1.5));
}

const PRIORITY: Readonly<Record<BanterEvent, number>> = {
  goodVisit: 1,
  yourGoodVisit: 1,
  bust: 2,
  yourBust: 2,
  win: 3,
  lose: 3,
};

/**
 * The moment in one step's events the opponent has something to say about, the biggest if there are
 * several, or null. The opponent speaks about their own visits and the player's: the first seat
 * with a character in the cast that isn't the player's.
 */
export function banterMoment(
  events: readonly PlayEvent[],
  seats: readonly Seat[],
): (BanterMoment & { readonly event: BanterEvent }) | null {
  const at = seats.findIndex((s) => s.kind === "ai" && findCharacter(s.id) !== null);
  const seat = seats[at];
  if (seat?.kind !== "ai" || seat.id === undefined) return null;
  let best: BanterEvent | null = null;
  for (const event of events) {
    if (event.type !== "landed" && event.type !== "timedOut") continue;
    for (const m of event.match) {
      const next = eventOf(m, at, goodVisitFor(seat.profile.average));
      if (next !== null && (best === null || PRIORITY[next] > PRIORITY[best])) best = next;
    }
  }
  return best === null ? null : { speaker: seat.id, event: best };
}

/** Whether a visit ends in one step's events, which is when a quirk begins to act. */
export function endsVisit(events: readonly PlayEvent[]): boolean {
  return events.some(
    (e) =>
      (e.type === "landed" || e.type === "timedOut") &&
      e.match.some((m) => m.type === "visitEnded"),
  );
}

/**
 * What `foe` has something to say about at the end of a visit: their quirk, when the HUD says it does
 * something `now` that it didn't when the visit `before` ended, or else `moment`. A bust and the end of
 * the leg are bigger than that, and a good visit isn't.
 */
export function withQuirk(
  moment: BanterMoment | null,
  foe: { readonly id: string; readonly quirk: { readonly id: string } | null } | null,
  before: readonly string[],
  now: readonly string[],
): BanterMoment | null {
  if (moment !== null && moment.event !== "quirk" && PRIORITY[moment.event] > 1) return moment;
  if (foe === null || foe.quirk === null) return moment;
  const remark = remarkOn(foe.quirk.id, before, now);
  return remark === null ? moment : { speaker: foe.id, event: "quirk", remark };
}

/** What `event` is to the opponent, who is player `at`, or null if it is nothing to speak of. */
function eventOf(event: MatchEvent, at: number, goodVisit: number): BanterEvent | null {
  switch (event.type) {
    case "legWon":
      return event.result.winner === at ? "win" : "lose";
    case "bust":
      return event.player === at ? "bust" : "yourBust";
    case "visitEnded": {
      const { visit } = event;
      if (visit.bust !== null || visit.checkout) return null;
      if (visit.player === at) return visit.scored >= goodVisit ? "goodVisit" : null;
      return visit.scored >= YOUR_GOOD_VISIT ? "yourGoodVisit" : null;
    }
    default:
      return null;
  }
}

/**
 * The line `speaker` says the `nth` time (from 0) `event` comes up: they go through their lines in a
 * shuffled order, all of them before any comes again, and never the same one twice running.
 */
export function lineFor(seed: string, moment: BanterMoment, nth: number): string | null {
  // Nobody says the same thing about their quirk twice.
  if (moment.event === "quirk") return moment.remark?.lines[nth] ?? null;
  const lines = findCharacter(moment.speaker)?.banter[moment.event] ?? [];
  if (lines.length === 0) return null;
  const round = Math.floor(nth / lines.length);
  const order = shuffled(seed, moment, round, lines);
  // A round that would open with the last one's closing line starts with its second instead. Nobody
  // has fewer than three lines (`CAST_LIMITS`), so that never changes how a round ends.
  const before = round === 0 ? undefined : shuffled(seed, moment, round - 1, lines).at(-1);
  const at = nth % lines.length;
  return order[order[0] === before && at < 2 ? 1 - at : at] ?? null;
}

function shuffled(
  seed: string,
  { speaker, event }: BanterMoment,
  round: number,
  lines: readonly string[],
): string[] {
  const rng = createRng(`${seed}/banter/${speaker}/${event}/${round}`);
  const left = [...lines];
  const order: string[] = [];
  while (left.length > 0) order.push(...left.splice(rng.int(0, left.length - 1), 1));
  return order;
}

/**
 * How a line shows, in milliseconds. It waits a moment, so the callout is read first, and stays
 * long enough to read twice.
 */
export const BANTER_MS = Object.freeze({ delay: 450, enter: 180, total: 3900, leave: 260 });

export interface BanterState {
  /** The line being said, or null. */
  readonly line: (BanterMoment & { readonly text: string; readonly ageMs: number }) | null;
  /** Lines said so far, which numbers each one. */
  readonly said: number;
  /** How often each speaker had something to say about each event, as `<speaker>/<event>`. */
  readonly times: Readonly<Record<string, number>>;
}

export const BANTER_START: BanterState = Object.freeze({
  line: null,
  said: 0,
  times: Object.freeze({}),
});

/**
 * Has `moment`'s speaker say their next line about it, in place of a line still on show. When they have
 * none left, as about a quirk, they speak of `otherwise`.
 */
export function say(
  state: BanterState,
  moment: BanterMoment | null,
  seed: string,
  otherwise: BanterMoment | null = null,
): BanterState {
  if (moment === null) return otherwise === null ? state : say(state, otherwise, seed);
  const about = moment.remark === undefined ? "" : `/${moment.remark.when}`;
  const key = `${moment.speaker}/${moment.event}${about}`;
  const nth = state.times[key] ?? 0;
  const text = lineFor(seed, moment, nth);
  if (text === null) return say(state, otherwise, seed);
  return {
    line: { ...moment, text, ageMs: 0 },
    said: state.said + 1,
    times: { ...state.times, [key]: nth + 1 },
  };
}

/** Whether `event` ends the leg. Its line then stays, for the result card. */
function isLast(event: BanterMoment["event"]): boolean {
  return event === "win" || event === "lose";
}

/** Moves the line on by `dtMs`, and takes it away once it has been on show long enough. */
export function stepBanter(state: BanterState, dtMs: number): BanterState {
  const { line } = state;
  if (line === null) return state;
  const ageMs = line.ageMs + dtMs;
  if (ageMs < BANTER_MS.total) return { ...state, line: { ...line, ageMs } };
  // The last word stands still once it has come in.
  if (isLast(line.event)) return state;
  return { ...state, line: null };
}

/** Takes the line away: the leg it was about is over and done with. */
export function quiet(state: BanterState): BanterState {
  return state.line === null ? state : { ...state, line: null };
}

/** The line as the HUD draws it. */
export interface BanterView {
  /** Changes for every new line, even with the same words. */
  readonly id: number;
  readonly speaker: string;
  readonly event: BanterMoment["event"];
  readonly text: string;
  /** Whether it is the leg's last word, which the result card shows. */
  readonly last: boolean;
  /** How far it has come in, 0 to 1. */
  readonly enter: number;
  /** How far it has gone, 0 to 1. */
  readonly leave: number;
}

/** The line on show, or null while nobody speaks or the line still waits for the callout. */
export function banterView(state: BanterState): BanterView | null {
  const { line } = state;
  if (line === null || line.ageMs < BANTER_MS.delay) return null;
  const last = isLast(line.event);
  const in01 = Math.min(1, (line.ageMs - BANTER_MS.delay) / BANTER_MS.enter);
  const left = BANTER_MS.total - line.ageMs;
  return {
    id: state.said,
    speaker: line.speaker,
    event: line.event,
    text: line.text,
    last,
    enter: 1 - (1 - in01) ** 2,
    leave: last ? 0 : Math.min(1, Math.max(0, 1 - left / BANTER_MS.leave)),
  };
}
