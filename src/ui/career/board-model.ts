import { type LegRecord, type MatchView, viewOf } from "../../core/career/match/match";
import { PLAYER, type Side } from "../../core/career/match/score";
import type { MatchStats } from "../../core/career/match/tally";
import type { BullNow, CareerNow } from "../../render/career-game";
import type { HudModel } from "../hud-model";
import { average, lengthText, percent } from "./format";

/** What stands beside the board in a career's match, as plain data. `board-hud.ts` only draws it. */
export interface BoardModel {
  /** `Floor Event 3`, and `Last 64 · Best of 11 legs`. */
  readonly event: string;
  readonly round: string;
  /** The player's row first. */
  readonly rows: readonly [BoardRow, BoardRow];
  /** Whether the match has sets, which then have a column. */
  readonly sets: boolean;
  readonly visit: BoardVisit | null;
  /** The way out for the player's own visit, `T20 D16`, or null. */
  readonly checkout: readonly string[] | null;
  /** Whole seconds left of the player's visit, once they are few. */
  readonly seconds: number | null;
  /** One line under the board for what is going on, or null. */
  readonly line: string | null;
  /** The card of a break or of the end. */
  readonly card: BoardCard | null;
  /** The heart at the edge of the picture: how dark it gets now, from 0 to 1. */
  readonly pulse: number;
  readonly canSkip: boolean;
}

export interface BoardRow {
  readonly name: string;
  readonly you: boolean;
  readonly sets: number;
  readonly legs: number;
  readonly left: number;
  readonly average: string;
  /** Whether it is their visit on show, and whether they threw first in this leg. */
  readonly active: boolean;
  readonly first: boolean;
}

export interface BoardVisit {
  readonly you: boolean;
  /** `T20`, `…` for one in the air, or "" for one still to come. */
  readonly slots: readonly string[];
  readonly total: string;
}

export interface BoardCard {
  readonly kind: "set" | "match";
  readonly won: boolean;
  readonly title: string;
  readonly score: string;
  readonly names: readonly [string, string];
  readonly rows: readonly { readonly label: string; readonly values: readonly [string, string] }[];
  readonly action: string;
  /** What went wrong with saving it, or null. */
  readonly problem: string | null;
}

export function boardModel(now: CareerNow, model: HudModel): BoardModel {
  const { match, names, bull, event, round } = now;
  const view = viewOf(match);
  const { setup } = match;
  const visit = model.visit;
  const seconds = model.timer?.urgent === true ? model.timer.seconds : null;
  const row = (side: Side): BoardRow => ({
    name: names[side],
    you: side === PLAYER,
    sets: view.sets?.[side] ?? 0,
    legs: view.legs[side],
    left: match.play.match.legs.at(-1)?.scores[side] ?? 0,
    average: view.stats[side].darts === 0 ? "–" : average(view.stats[side].average),
    active: bull === null ? match.play.turn === side : bullTurn(bull) === side,
    first: bull === null && view.starter === side,
  });
  return {
    event: event.name,
    round: `${round} · ${lengthText(setup.length)}`,
    rows: [row(0), row(1)],
    sets: view.sets !== null,
    visit:
      bull === null
        ? {
            you: visit.you,
            slots: visit.slots,
            total: visit.status === "bust" ? "Bust" : String(visit.total),
          }
        : null,
    checkout: bull === null ? model.checkout : null,
    seconds,
    line: now.won === "match" ? null : lineOf(now, view, seconds !== null),
    card: cardOf(now, view),
    pulse: now.heart.strength * (0.35 + 0.65 * now.heart.beat),
    canSkip: now.canSkip,
  };
}

function bullTurn({ stage }: BullNow): Side | null {
  return stage === "yours" ? 0 : stage === "theirs" ? 1 : null;
}

function lineOf(now: CareerNow, view: MatchView, hurry: boolean): string | null {
  const { bull, names, match, won } = now;
  const [, them] = names;
  if (bull !== null) {
    if (bull.stage === "yours") return "One dart at the bull. The nearer one starts.";
    if (bull.stage === "theirs") return `${them} at the bull`;
    if (bull.starter === null) return "Nothing in it. Both again.";
    return bull.starter === PLAYER ? "You throw first" : `${them} throws first`;
  }
  const last = match.legs.at(-1);
  if (won === "leg" && last !== undefined) {
    const { darts, checkout } = last.tallies[last.winner];
    const out = checkout === null ? "" : `, out from ${checkout}`;
    return `Leg to ${last.winner === PLAYER ? "you" : them}: ${darts} darts${out}`;
  }
  if (won !== null) return null;
  const { turn, timeMs, darts, match: leg } = match.play;
  if (timeMs === 0) return null;
  const visits = leg.legs.at(-1)?.visits ?? [];
  const stakes = stakesOf(view, them);
  const simulated = simulatedText(match.legs);
  // A player who joins reads it until they throw, however fast the opponent before them is. It gives way to
  // their last seconds, which stand beside it.
  if (simulated !== "" && stakes !== null) {
    const thrown = visits.some((v) => v.player === PLAYER) || (turn === PLAYER && darts.length > 0);
    return thrown || hurry ? null : simulated + stakes;
  }
  // Said for the first visit of a leg, and then not again: the bar has the marks.
  if (visits.length > 0) return null;
  if (stakes !== null) return stakes;
  if (match.legs.length === 0 && view.starter === PLAYER && turn === PLAYER) {
    return "You throw first";
  }
  return null;
}

/** What the leg about to begin can do to the match, or null. */
function stakesOf(view: MatchView, them: string): string | null {
  if (view.decidingLeg) return "This leg decides it";
  if (view.matchLegFor.includes(PLAYER)) return "This leg wins you the match";
  return view.matchLegFor.length > 0 ? `${them} plays for the match` : null;
}

/** Where the score comes from, for a player who has just joined the match, or "". */
function simulatedText(legs: readonly LegRecord[]): string {
  if (legs.length === 0 || legs.some((l) => l.played)) return "";
  return legs.length === 1
    ? "The first leg was simulated. "
    : `The first ${legs.length} legs were simulated. `;
}

function cardOf(now: CareerNow, view: MatchView): BoardCard | null {
  const { won, names, match } = now;
  if (won !== "set" && won !== "match") return null;
  const winner = match.legs.at(-1)?.winner ?? PLAYER;
  const you = winner === PLAYER;
  const score = view.sets ?? view.legs;
  return {
    kind: won,
    won: you,
    title:
      won === "set"
        ? you
          ? "Your set"
          : `Set to ${names[1]}`
        : you
          ? "You win"
          : `${names[1]} wins`,
    score: `${score[0]}–${score[1]}`,
    names,
    rows: statRows(view.stats),
    action: won === "set" ? "Back to the board" : "On to the result",
    problem: now.problem,
  };
}

function statRows([you, them]: readonly [MatchStats, MatchStats]): BoardCard["rows"] {
  const row = (label: string, of: (s: MatchStats) => string): BoardCard["rows"][number] => ({
    label,
    values: [of(you), of(them)],
  });
  return [
    row("Average", (s) => average(s.average)),
    row("Doubles", (s) => `${s.doublesHit} of ${s.doubles} (${percent(s.finishing)})`),
    row("180s", (s) => String(s.s180)),
    row("Highest finish", (s) => (s.highestFinish === null ? "–" : String(s.highestFinish))),
  ];
}
