import type { Ladder } from "../../core/content/ladder";
import { PLACEHOLDER_LADDER } from "../../core/content/ladder";
import type { MatchEvent } from "../../core/match/match";
import type { PlayEvent } from "../../core/play/play";
import { createRng, type Rng } from "../../core/rng";
import { PLAYER } from "../../core/run/run";
import { decodeRunSave, encodeRunSave } from "../../core/run/save";
import { type RunSession, resumeRunSession } from "../../core/run/session";
import type { Hand } from "./hand";

/**
 * One run played twice at once: `straight` goes on without ever being loaded, and `saved` is saved
 * and loaded again after every step that saves, and now and then in between, as the game does while
 * the player aims or leaves. Both get the same input. The first difference between them throws,
 * and so does a save that is refused.
 */
export interface Twins {
  readonly straight: RunSession;
  /** Takes a step in both. */
  step(hand: Hand, dtMs?: number): void;
  /** Does the same in both, such as something in the shop, and saves and loads after it. */
  both(act: (session: RunSession) => void): void;
}

/** What came up while legs were played, so that a test can tell it really had it. */
export interface Seen {
  saves: number;
  legs: number;
  readonly things: Map<string, number>;
}

export function nothingSeen(): Seen {
  return { saves: 0, legs: 0, things: new Map() };
}

/** Steps between two saves the game takes while the player aims, on average. */
const STEPS_PER_STRAY_SAVE = 150;
export const STEP_MS = 1000 / 60;

export function playTwins(
  start: RunSession,
  seed: string,
  seen: Seen,
  ladder: Ladder = PLACEHOLDER_LADDER,
): Twins {
  const rng: Rng = createRng(`${seed}/stray-saves`);
  const straight = start;
  let steps = 0;

  /** The save, loaded, after checking that the straight run would have saved the same. */
  const reload = (session: RunSession): RunSession => {
    const text = encodeRunSave(session.save());
    if (text !== encodeRunSave(straight.save())) {
      throw new Error(`the saves differ at step ${steps}: ${firstDifference(session, straight)}`);
    }
    seen.saves++;
    let loaded: RunSession;
    try {
      loaded = resumeRunSession(decodeRunSave(text, ladder), { ladder });
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      throw new Error(`the save at step ${steps} (${situation(straight)}) is refused: ${why}`);
    }
    // Between legs a loaded run shows the leg to come, and not the finished one.
    if (!straight.between && shown(loaded) !== shown(straight)) {
      throw new Error(
        `the loaded leg shows ${shown(loaded)} at step ${steps}, not ${shown(straight)}`,
      );
    }
    return loaded;
  };

  let saved = reload(straight);
  return {
    straight,
    step(hand, dtMs = STEP_MS) {
      steps++;
      const input = hand.input(straight);
      const a = straight.step(input, dtMs);
      const b = saved.step(input, dtMs);
      if (a.events.length + b.events.length > 0) {
        const [want, got] = [JSON.stringify(a.events), JSON.stringify(b.events)];
        if (want !== got) throw new Error(`step ${steps} gave ${got}, not ${want}`);
        look(straight, a.events, seen);
      }
      if (a.checkpoint) hand.next();
      if (a.checkpoint || rng.next() < 1 / STEPS_PER_STRAY_SAVE) saved = reload(saved);
    },
    both(act) {
      act(straight);
      act(saved);
      saved = reload(saved);
    },
  };
}

/** The most steps a leg takes, about an hour of play. */
const ENDLESS = 200_000;

/** Plays the leg at the oche to its end. */
export function playLeg(twins: Twins, hand: Hand, seen: Seen, dtMs?: number): void {
  for (let i = 0; !twins.straight.between; i++) {
    if (i === ENDLESS) throw new Error("the leg never ends");
    twins.step(hand, dtMs);
  }
  seen.legs++;
}

/** What the player is shown of the leg that isn't in the save as it is. */
function shown(s: RunSession): string {
  return JSON.stringify([s.leg, s.between, s.twist, s.foe, s.quirk, s.quirkNow, s.shut, s.card]);
}

function situation({ run, state }: RunSession): string {
  const scores = state.match.legs.at(-1)?.scores.join(" to ");
  return `leg ${run.leg + 1}, ${run.shop === null ? state.phase : "in the shop"}, ${scores}`;
}

/** The first field in which two saves differ, with both values. */
function firstDifference(a: RunSession, b: RunSession): string {
  const find = (x: unknown, y: unknown, path: string): string | null => {
    if (JSON.stringify(x) === JSON.stringify(y)) return null;
    if (typeof x === "object" && typeof y === "object" && x !== null && y !== null) {
      for (const key of new Set([...Object.keys(x), ...Object.keys(y)])) {
        const inside = find(
          (x as Record<string, unknown>)[key],
          (y as Record<string, unknown>)[key],
          `${path}.${key}`,
        );
        if (inside !== null) return inside;
      }
    }
    return `${path} is ${JSON.stringify(x)}, not ${JSON.stringify(y)}`;
  };
  return find(a.save(), b.save(), "save") ?? "in the order of their fields";
}

/** Counts what `events` and the state after them had in them. */
function look({ state }: RunSession, events: readonly PlayEvent[], seen: Seen): void {
  const count = (thing: string): void => {
    seen.things.set(thing, (seen.things.get(thing) ?? 0) + 1);
  };
  const who = (player: number): string => (player === PLAYER ? "player" : "rival");
  const inMatch = (event: MatchEvent): void => {
    if (event.type === "bust") count(`${who(event.player)} bust`);
    if (event.type !== "dartThrown") return;
    if (event.dart.forgiven !== null) count("forgiven bust");
    if (event.dart.addedDarts > 0) count("extra dart");
  };
  for (const event of events) {
    if (event.type === "landed" || event.type === "timedOut") {
      event.match.forEach(inMatch);
      if (event.type === "timedOut") count("timeout");
    }
    if (event.type === "legOver") count(`${who(event.winner)} won`);
  }
  state.match.legs.at(-1)?.scores.forEach((left, player) => {
    if (left === 1) count(`${who(player)} on 1`);
  });
}
