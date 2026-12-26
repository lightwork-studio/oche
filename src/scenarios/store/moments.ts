import { PLACEHOLDER_LADDER } from "../../core/content/ladder";
import { currentLeg, currentPlayer } from "../../core/match/match";
import type { PlayInput, ThrownDart } from "../../core/play/play";
import { hazardLevel } from "../../core/play/play";
import { autoplayInput } from "../../core/run/autoplay";
import { PLAYER } from "../../core/run/run";
import type { RunSession } from "../../core/run/session";

/**
 * The moments of a run that the store's pictures and the trailer show at the oche: where in the run each is,
 * and what the player's next darts do there. `find.ts` looks for them in whole runs and keeps the saves in
 * `runs.json`, and `runs.ts` plays on from those.
 */
export interface StoreMoment {
  /** The legs of the ladder it can be in, from 1. */
  readonly legs: readonly number[];
  /** Who the leg is against, by ID, where that matters. */
  readonly opponent?: string;
  /** A hazard that has built up at least so far. */
  readonly hazard?: { readonly id: string; readonly level: number };
  /** How long the player aims before the visit's first dart, and before each other one, in milliseconds. */
  readonly firstMs: number;
  readonly nextMs: number;
  /** Whether the visit is the one to show. */
  readonly shows: (visit: PlayedVisit) => boolean;
}

/** A visit of the player's, played from its first moment. */
export interface PlayedVisit {
  readonly before: RunSession["state"];
  readonly after: RunSession["state"];
  /** The darts of it that landed, in order. */
  readonly darts: readonly ThrownDart[];
}

const label = ({ hit }: ThrownDart): string =>
  `${{ treble: "T", double: "D", single: "S", miss: "-", bull: "B", "outer-bull": "O" }[hit.ring]}${hit.segment ?? ""}`;
/** Three treble 20s that count what they always do, whatever the run's upgrades add elsewhere. */
const maximum = ({ darts }: PlayedVisit): boolean =>
  darts.map(label).join() === "T20,T20,T20" &&
  darts.every((d) => d.points === 60 && d.outcome !== "bust");
const trebles = ({ darts }: PlayedVisit): number =>
  darts.filter((d) => d.hit.ring === "treble").length;
/** Three darts that all count, at least one of them a treble. */
const fair = (visit: PlayedVisit): boolean =>
  visit.darts.length === 3 &&
  visit.darts.every((d) => (d.points ?? 0) > 0 && d.outcome !== "bust") &&
  trebles(visit) > 0;
/** The first dart wins the leg, on a double. */
const wins = ({ darts }: PlayedVisit): boolean =>
  darts.length === 1 && darts[0]?.outcome === "checkout" && darts[0].hit.ring === "double";

export const STORE_MOMENTS = {
  /** A 180 in the first leg, before an upgrade changes the board: it opens the trailer. */
  "maximum-back-room": { legs: [1], firstMs: 800, nextMs: 400, shows: maximum },
  /** The throw itself, at a board without a dart. */
  throw: {
    legs: [1, 2],
    firstMs: 1200,
    nextMs: 700,
    shows: (visit) => fair(visit) && visit.darts[0]?.hit.ring === "treble",
  },
  /** Two trebles or more, and the hot streak goes up to its third or fourth level. */
  streak: {
    legs: [1, 2, 4, 5],
    firstMs: 700,
    nextMs: 400,
    shows: (visit) =>
      fair(visit) &&
      trebles(visit) >= 2 &&
      visit.before.economy.streak >= 2 &&
      visit.after.economy.streak > visit.before.economy.streak,
  },
  "maximum-harbour-bar": { legs: [4, 5], firstMs: 700, nextMs: 400, shows: maximum },
  "maximum-league-final": { legs: [10, 11, 12], firstMs: 700, nextMs: 400, shows: maximum },
  /** One dart from winning a leg, for a while, and then it goes in. */
  "checkout-ski-lodge": { legs: [7, 8], firstMs: 2400, nextMs: 700, shows: wins },
  "smoke-bank": {
    legs: [1, 2],
    hazard: { id: "smoke-bank", level: 2 },
    firstMs: 1100,
    nextMs: 700,
    shows: fair,
  },
  "heavy-swell": {
    legs: [4, 5],
    hazard: { id: "heavy-swell", level: 3 },
    firstMs: 900,
    nextMs: 600,
    shows: fair,
  },
  "iced-rings": {
    legs: [7, 8],
    hazard: { id: "iced-rings", level: 3 },
    firstMs: 900,
    nextMs: 600,
    shows: fair,
  },
  spotlight: {
    legs: [10, 11, 12],
    hazard: { id: "spotlight", level: 3 },
    firstMs: 900,
    nextMs: 600,
    shows: fair,
  },
  /** The dart that wins the run, against Hortense, whom the trailer announces. */
  "last-leg": {
    legs: [PLACEHOLDER_LADDER.legs.length],
    opponent: "chairwoman",
    firstMs: 1200,
    nextMs: 700,
    shows: wins,
  },
} as const satisfies Record<string, StoreMoment>;

export type StoreMomentName = keyof typeof STORE_MOMENTS;

/** Whether `session` is right before a visit of the player's in which the moment `name` could come. */
export function couldShow(name: StoreMomentName, session: RunSession): boolean {
  const { legs, hazard, opponent }: StoreMoment = STORE_MOMENTS[name];
  const { state } = session;
  if (!legs.includes(session.leg + 1) || !startsVisit(session)) return false;
  if (opponent !== undefined && session.foe.opponent !== opponent) return false;
  return hazard === undefined || hazardLevel(state.inForce[hazard.id]) >= hazard.level;
}

/** Whether the player is about to throw the first dart of a visit, and hasn't aimed yet. */
export function startsVisit({ state }: RunSession): boolean {
  return (
    state.phase === "aiming" &&
    currentPlayer(state.match) === PLAYER &&
    (currentLeg(state.match).current?.darts.length ?? 0) === 0 &&
    state.visitClockMs === 0
  );
}

/** The player's input at the moment `name`: the test player's, at the moment's pace. */
export function inputAt(
  name: StoreMomentName,
  session: Pick<RunSession, "state" | "config">,
): PlayInput {
  const { firstMs, nextMs } = STORE_MOMENTS[name];
  return autoplayInput(session, session.state.darts.length === 0 ? firstMs : nextMs);
}

const STEP_MS = 1000 / 60;

/** Plays the visit that starts in `session`, as the scene does. */
export function playVisit(name: StoreMomentName, session: RunSession): PlayedVisit {
  const before = session.state;
  const darts: ThrownDart[] = [];
  while (session.state.phase === "aiming" || session.state.phase === "flight") {
    const { events } = session.step(inputAt(name, session), STEP_MS);
    for (const event of events) if (event.type === "landed") darts.push(event.dart);
  }
  return { before, after: session.state, darts };
}
