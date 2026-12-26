import { GAME_CONTENT } from "../core/content/game";
import { type Ladder, PLACEHOLDER_LADDER } from "../core/content/ladder";
import { LEVEL_TIER } from "../core/content/tiers";
import { NO_EFFECTS } from "../core/effects/pipeline";
import { currentLeg } from "../core/match/match";
import { snapshotPlay, startPlay } from "../core/play/play";
import { createRng } from "../core/rng";
import { autoplayInput } from "../core/run/autoplay";
import { dealLeg } from "../core/run/deal";
import { chooseOpponent, PLAYER, type RunState, startRun } from "../core/run/run";
import { encodeRunSave } from "../core/run/save";
import { type RunSession, resumeRunSession, startRunSession } from "../core/run/session";
import { RUN_SLOT } from "../platform/run-save";
import { memorySaveStorage } from "../platform/save-slot";
import { createRunScene } from "../render/run-scene";
import type { SceneFactory } from "../render/view";
import { bed, visits } from "./legs";
import { choiceRun } from "./runs";
import { scripted } from "./scripted-input";

/**
 * The bosses and their house rules, and a habit at the oche, each at a moment that shows what it
 * does: a leg played on by the test player until then, which the game loads as it would any save.
 */

/** A run on leg `leg` (from 0) of the ladder, with the legs before it won. */
function runAt(seed: string, leg: number): RunState {
  const won = { won: true, darts: 15, scored: 501, bestVisit: 140, checkout: 40, tally: null };
  return {
    ...startRun(seed, PLACEHOLDER_LADDER, NO_EFFECTS, GAME_CONTENT, { tier: LEVEL_TIER }),
    leg,
    results: Array.from({ length: leg }, (_, i) => ({ leg: i, ...won })),
    gold: 40 * leg,
    score: 1200 * leg,
    ...dealLeg(PLACEHOLDER_LADDER, GAME_CONTENT, seed, leg),
  };
}

/** The place in the ladder, from 0, of the leg `id` waits at. */
function legOfBoss(id: string): number {
  const leg = PLACEHOLDER_LADDER.legs.findIndex((l) => l.opponent === id);
  if (leg < 0) throw new Error(`${id} is no boss`);
  return leg;
}

/** The boss `id` announced before their leg. */
export function announced(id: string): SceneFactory {
  const run = runAt(`boss-${id}`, legOfBoss(id));
  const storage = memorySaveStorage({ [RUN_SLOT]: encodeRunSave({ run, leg: null }) });
  return createRunScene({ storage, start: "play", profile: false });
}

/** The player's visit, with a dart in the board. */
const midVisit = ({ state }: RunSession): boolean =>
  state.phase === "aiming" && state.turn === PLAYER && state.darts.length === 1;

/** The state of a house rule in force. */
function rule({ state, quirk }: RunSession) {
  return state.inForce[quirk?.id ?? ""] as { rounds: number; taken: number; fed: boolean };
}

const MOMENTS = {
  /** Peg's trebles have cost the player some of the clock. */
  landlady: (s) => midVisit(s) && rule(s).taken >= 2,
  /** The quarter with the 20 is shut. */
  harbourmaster: (s) => midVisit(s) && rule(s).rounds === 3,
  /** Anselm throws, well fed. */
  "lodge-keeper": (s) =>
    s.state.phase === "aiming" && s.state.turn !== PLAYER && rule(s).fed && rule(s).rounds > 0,
  /** All three of Hortense's rules at once: the most the panel says. */
  chairwoman: (s) =>
    s.state.phase === "aiming" && s.state.turn !== PLAYER && rule(s).fed && rule(s).taken > 0,
} as const satisfies Record<string, (session: RunSession) => boolean>;

export type BossScenario = keyof typeof MOMENTS;

const NOTHING = { aim: null, breathe: false, throw: false };
const STEP_MS = 1000 / 60;
/** Far more steps than a leg takes. */
const MAX_STEPS = 40_000;

/**
 * `run`, played on by the test player to the moment `until` in the leg it is at. While `idle` says so
 * they let their visits run out, so that a leg goes on long enough to have it all.
 */
function playedTo(
  what: string,
  run: RunState,
  until: (session: RunSession) => boolean,
  idle: (session: RunSession) => boolean = () => false,
): RunSession {
  const session = resumeRunSession(
    { run, leg: null },
    { ladder: PLACEHOLDER_LADDER, content: GAME_CONTENT },
  );
  for (let i = 0; !until(session); i++) {
    if (i >= MAX_STEPS || session.between) throw new Error(`the leg never got to ${what}`);
    session.step(idle(session) ? NOTHING : autoplayInput(session), STEP_MS);
  }
  return session;
}

/** A seed for each boss whose leg gets to its moment (`bosses.test.ts` checks them). */
const SEEDS: Readonly<Record<BossScenario, string>> = {
  landlady: "rule-8",
  harbourmaster: "rule-7",
  "lodge-keeper": "rule-4",
  chairwoman: "rule-3",
};

/** The run of the boss `id`, played to the moment that shows their rule. */
export function bossSession(id: BossScenario, seed = SEEDS[id]): RunSession {
  const late = (s: RunSession) => id === "chairwoman" && rule(s).rounds < 2;
  return playedTo(id, runAt(seed, legOfBoss(id)), MOMENTS[id], late);
}

/** A leg under the house rule of the boss `id`. */
export function houseRule(id: BossScenario): SceneFactory {
  const storage = memorySaveStorage({ [RUN_SLOT]: encodeRunSave(bossSession(id).save()) });
  return createRunScene({ storage, start: "play", profile: false });
}

/** Nell's leg, with the number the player hit twice shut for this visit. */
export function habitSession(): RunSession {
  const run = chooseOpponent(choiceRun(), "riskier");
  return playedTo("a shut number", run, (s) => midVisit(s) && s.shut.length > 0);
}

export function habit(): SceneFactory {
  const storage = memorySaveStorage({ [RUN_SLOT]: encodeRunSave(habitSession().save()) });
  return createRunScene({ storage, start: "play", profile: false });
}

/** Habits at work: whose it is, the leg of the ladder it shows on, and the moment. */
const HABITS = {
  /** Percy's double is striped, and the player could use it soon. */
  "shuts-double": {
    opponent: "vice-chair",
    leg: 9,
    until: (s) => midVisit(s) && (currentLeg(s.state.match).scores[PLAYER] ?? 0) <= 120,
  },
  /** Ilse's window has been open for long, and the player's visits run out. */
  "ill-wind": {
    opponent: "mountain-guide",
    leg: 6,
    until: (s) => midVisit(s) && s.quirkNow.some((line) => line.startsWith("Blowing a gale")),
  },
} as const satisfies Record<
  string,
  { opponent: string; leg: number; until: (session: RunSession) => boolean }
>;

export type HabitScenario = keyof typeof HABITS;

/** A leg against somebody with the habit `id`, played to the moment that shows it. */
export function habitAtWork(id: HabitScenario): RunSession {
  const { opponent, leg, until } = HABITS[id];
  const foe = { opponent, average: 60, checkoutRate: 0.26, quirk: id, gold: 0 };
  const run = { ...runAt(`habit-${id}`, leg), foe, choice: null, deal: null };
  const blows = (s: RunSession) => s.quirkNow.some((line) => line.startsWith("Blowing a gale"));
  return playedTo(id, run, until, (s) => id === "ill-wind" && !blows(s));
}

export function habitLeg(id: HabitScenario): SceneFactory {
  const storage = memorySaveStorage({ [RUN_SLOT]: encodeRunSave(habitAtWork(id).save()) });
  return createRunScene({ storage, start: "play", profile: false });
}

/** A ladder of two legs, the first against a boss. */
const BOSS_FIRST: Ladder = {
  id: "boss-first",
  venues: [
    { id: "back-room", name: "The Back Room" },
    { id: "harbour-bar", name: "The Harbour Bar" },
  ],
  legs: [
    {
      venue: "back-room",
      strength: { average: 50, checkoutRate: 0.21 },
      opponent: "landlady",
      purse: 50,
    },
    {
      venue: "harbour-bar",
      strength: { average: 56, checkoutRate: 0.24 },
      opponent: "deckhand",
    },
  ],
};

/** The run's seed, with which the first dart at the double 20 goes in. */
const BEATEN_SEED = "final-1";

/** The player left 40 and the opponent 134, the player to throw, without a treble for the clock. */
const ON_40 = visits(`
  T20 T20 T20 | T20 S20 S5
  T20 T20 S20 | S20 T19 S1
  T20 S20 S1  | T20 T20 S3
  S20 S20 S20 | S20 T20 S1
`);

/** The player checks out 40 against a boss: the fanfare is theirs, and the run goes on. */
export function bossBeaten(): SceneFactory {
  return (ctx) => {
    const { run, config } = startRunSession(BEATEN_SEED, { ladder: BOSS_FIRST });
    const quirk = config.effects?.effects[0]?.id ?? "";
    // The boss has had four visits, and none of their trebles is still on the clock.
    const states = { [quirk]: { rounds: 4, taken: 0, fed: false } };
    const play = snapshotPlay(startPlay(config, createRng(BEATEN_SEED), ON_40, states));
    const numbers = { [quirk]: { ...GAME_CONTENT.get(quirk).effect.numbers } };
    const session = resumeRunSession(
      { run, leg: { draws: 8, numbers, play } },
      { ladder: BOSS_FIRST, content: GAME_CONTENT },
    );
    // Under way: a boss is announced only before their leg's first moment.
    session.step(NOTHING, STEP_MS);
    const storage = memorySaveStorage({ [RUN_SLOT]: encodeRunSave(session.save()) });
    const scene = scripted(
      createRunScene({ ladder: BOSS_FIRST, storage, start: "play", profile: false }),
      {
        aims: [{ fromMs: 0, at: bed("D20").aim }],
        breathe: { fromMs: 200, toMs: 1400 },
        throwsAtMs: [1200],
      },
    );
    return scene(ctx);
  };
}
