import { type Ladder, PLACEHOLDER_LADDER } from "../../core/content/ladder";
import type { MatchEvent } from "../../core/match/match";
import { type PlayEvent, summarizePlay } from "../../core/play/play";
import { createRng, type Rng } from "../../core/rng";
import { PLAYER } from "../../core/run/run";
import { decodeRunSave, encodeRunSave } from "../../core/run/save";
import { type RunSession, resumeRunSession } from "../../core/run/session";
import { createHand, type Hand } from "./hand";

/**
 * One run played twice at once: `straight` goes on without ever being loaded, and `saved` is saved
 * and loaded again after every step that saves, and now and then in between, as the game does while
 * the player aims or leaves. Both get the same input. The first difference between them throws,
 * and so does a save that is refused.
 */
export interface Twins {
  readonly straight: RunSession;
  /** Takes a step in both. */
  step(hand: Hand): void;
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
      throw new Error(
        `the saves differ at step ${steps}: ${firstDifference(session.save(), straight.save(), "save")}`,
      );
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
    if (!straight.between) {
      const [want, got] = [shown(straight), shown(loaded)];
      if (want !== got) {
        const where = firstDifference(JSON.parse(got), JSON.parse(want));
        throw new Error(`the loaded leg shows another ${where} at step ${steps}`);
      }
    }
    return loaded;
  };

  let saved = reload(straight);
  return {
    straight,
    step(hand) {
      steps++;
      const input = hand.input(straight);
      const a = straight.step(input, STEP_MS);
      const b = saved.step(input, STEP_MS);
      if (a.events.length + b.events.length > 0) {
        const [want, got] = [JSON.stringify(a.events), JSON.stringify(b.events)];
        if (want !== got) throw new Error(`step ${steps} gave ${got}, not ${want}`);
        look(straight, a.events, seen);
      }
      if (a.checkpoint !== b.checkpoint) {
        throw new Error(`step ${steps} says ${b.checkpoint} to a save, not ${a.checkpoint}`);
      }
      if (a.checkpoint) hand.next();
      // The player's clicks are held off for a moment as a leg starts, and a save keeps that too.
      const held = straight.state.guardMs > 0 && steps % 10 === 0;
      const stray = rng.next() < 1 / STEPS_PER_STRAY_SAVE;
      if (a.checkpoint || held || stray) saved = reload(saved);
    },
    both(act) {
      act(straight);
      act(saved);
      saved = reload(saved);
    },
  };
}

/** `straight` alone, never saved, which is far quicker. It goes the way it goes as one of the twins. */
function playAlone(straight: RunSession): Twins {
  return {
    straight,
    step(hand) {
      if (straight.step(hand.input(straight), STEP_MS).checkpoint) hand.next();
    },
    both(act) {
      act(straight);
    },
  };
}

/** The most steps a leg takes, about an hour of play. */
const ENDLESS = 200_000;

/** Plays the leg at the oche to its end. */
export function playLeg(twins: Twins, hand: Hand, seen: Seen): void {
  for (let i = 0; !twins.straight.between; i++) {
    if (i === ENDLESS) throw new Error("the leg never ends");
    twins.step(hand);
  }
  seen.legs++;
}

/** How long the game holds the player's clicks off as a leg starts. */
const GUARD_MS = 500;

export interface Playing {
  /** The legs to finish. All that the run has when left out. */
  readonly legs?: number;
  /** Without the twin that is saved and loaded, to find out how a run goes before it is worth one. */
  readonly alone?: boolean;
  /** The hand throws with the Flick controls. */
  readonly flick?: boolean;
}

export interface Played {
  readonly run: RunSession["run"];
  readonly legs: number;
}

/**
 * Plays a run from where `start` is as twins, through every shop and all the cards, until it is over
 * or has finished `legs` legs. A failure names the seed, which decides all of it.
 */
export function playRun(
  start: RunSession,
  seed: string,
  ladder: Ladder,
  { legs = Number.POSITIVE_INFINITY, alone = false, flick = false }: Playing = {},
): Played {
  const seen = nothingSeen();
  const luck = createRng(`${seed}/shopping`);
  try {
    const twins = alone ? playAlone(start) : playTwins(start, seed, seen, ladder);
    const { straight } = twins;
    for (;;) {
      if (straight.between) toNextLeg(twins, luck);
      playLeg(twins, createHand(`${seed}/${straight.leg}`, "plain", flick), seen);
      // A run that started while the profile couldn't be read gets its number once it can.
      if (straight.run.provisional) twins.both((s) => s.renumber(s.run.number + 1));
      if (straight.run.status !== "playing" || seen.legs === legs) {
        return { run: straight.run, legs: seen.legs };
      }
    }
  } catch (error) {
    throw new Error(`the run with the seed "${seed}"`, { cause: error });
  }
}

/**
 * Takes the twins from the end of a leg, or from the shop or the cards, to the start of the next. After a
 * leg lost with a spare left that is the same leg again, without a shop or cards.
 */
function toNextLeg({ straight, both }: Twins, luck: Rng): void {
  if (straight.run.shop !== null) {
    for (let i = 0; i < 6; i++) {
      const action = browse(luck, straight.run.upgrades);
      both((s) => s.shop(action));
    }
    both((s) => s.leaveShop());
  }
  if (straight.run.choice?.picked === null) {
    const risk = luck.next() < 0.5 ? "riskier" : "safer";
    both((s) => s.choose(risk));
  }
  both((s) => {
    // A run loaded between two legs, with nobody to pick, is in the next leg at once. The game holds
    // the clicks off there too.
    if (s.between) s.nextLeg(GUARD_MS);
    else s.guard(GUARD_MS);
  });
}

/** Something to do in the shop: buy, raise, sell or reroll, whether it can be done or not. */
function browse(luck: Rng, upgrades: readonly string[]): Parameters<RunSession["shop"]>[0] {
  const roll = luck.next();
  if (roll < 0.6) return { type: "buy", item: { offer: luck.int(0, 2) } };
  if (roll < 0.7) return { type: "buy", item: { staple: "fresh-flights" } };
  if (roll < 0.85) return { type: "reroll" };
  const first = upgrades[0];
  return roll < 0.92 && first !== undefined
    ? { type: "raise", id: first }
    : { type: "sell", slot: 0 };
}

/** What the player is shown of the leg that isn't in the save as it is. */
function shown(s: RunSession): string {
  return JSON.stringify({
    ...{ leg: s.leg, between: s.between, twist: s.twist, foe: s.foe, card: s.card },
    ...{ quirk: s.quirk, quirkNow: s.quirkNow, shut: s.shut },
    ...{ marks: s.marks, shutDoubles: s.shutDoubles },
    ...{ record: s.record(), play: summarizePlay(s.state, s.config) },
  });
}

function situation({ run, state }: RunSession): string {
  const scores = state.match.legs.at(-1)?.scores.join(" to ");
  return `leg ${run.leg + 1}, ${run.shop === null ? state.phase : "in the shop"}, ${scores}`;
}

/** The first field in which two things differ, with both values. */
function firstDifference(a: unknown, b: unknown, name = ""): string {
  const find = (x: unknown, y: unknown, path: string): string | null => {
    if (JSON.stringify(x) === JSON.stringify(y)) return null;
    if (typeof x === "object" && typeof y === "object" && x !== null && y !== null) {
      for (const key of new Set([...Object.keys(x), ...Object.keys(y)])) {
        const inside = find(
          (x as Record<string, unknown>)[key],
          (y as Record<string, unknown>)[key],
          path === "" ? key : `${path}.${key}`,
        );
        if (inside !== null) return inside;
      }
    }
    return `${path} is ${JSON.stringify(x)}, not ${JSON.stringify(y)}`;
  };
  return find(a, b, name) ?? "in the order of their fields";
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
