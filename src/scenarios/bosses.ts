import {
  FIRST_QUESTION,
  type QuizState,
  type SecondedState,
  type SnowState,
} from "../core/content/boss-rules";
import { GAME_CONTENT } from "../core/content/game";
import { drawPeople, type Ladder, PLACEHOLDER_LADDER } from "../core/content/ladder";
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
import type { LegTally } from "../core/run/tally";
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

/** What a run of the scenes keeps of a leg won against `opponent`. */
const tallyOf = (opponent: string, leg: number): LegTally => ({
  ...{ venue: PLACEHOLDER_LADDER.legs[leg]?.venue ?? "", opponent, risk: null },
  ...{ bestVisit: 140, tons: 1, maximums: 0, trebles: 5, doubles: 1, bulls: 0, misses: 0 },
  ...{ busts: 0, finish: "D20", gold: 0, basePay: 0 },
});

/** A run on leg `leg` (from 0) of the ladder, with the legs before it won, those of bosses against `met`. */
function runAt(seed: string, leg: number, met: readonly string[] = []): RunState {
  const won = { won: true, darts: 15, scored: 501, bestVisit: 140, checkout: 40 };
  const bossOf = (i: number) => PLACEHOLDER_LADDER.legs[i]?.waiting?.find((id) => met.includes(id));
  return {
    ...startRun(seed, PLACEHOLDER_LADDER, NO_EFFECTS, GAME_CONTENT, { tier: LEVEL_TIER }),
    leg,
    results: Array.from({ length: leg }, (_, i) => {
      const boss = bossOf(i);
      return { leg: i, ...won, tally: boss === undefined ? null : tallyOf(boss, i) };
    }),
    gold: 40 * leg,
    score: 1200 * leg,
    ...dealLeg(PLACEHOLDER_LADDER, GAME_CONTENT, seed, leg),
  };
}

/** The place in the ladder, from 0, of the leg `id` waits at. */
function legOfBoss(id: string): number {
  const leg = PLACEHOLDER_LADDER.legs.findIndex((l) => l.waiting?.includes(id));
  if (leg < 0) throw new Error(`${id} is no boss`);
  return leg;
}

/** Whether a run with `seed` meets the boss `id`. */
export const meets = (seed: string, id: string): boolean =>
  drawPeople(PLACEHOLDER_LADDER, seed)[legOfBoss(id)]?.own === id;

/** The first of `boss-<id>`, `boss-<id>-1`, `boss-<id>-2` and so on whose run meets the boss `id`. */
function meetingSeed(id: string): string {
  for (let i = 0; i < 1000; i++) {
    const seed = i === 0 ? `boss-${id}` : `boss-${id}-${i}`;
    if (meets(seed, id)) return seed;
  }
  throw new Error(`no seed of 1000 meets ${id}`);
}

/** The boss `id` announced before their leg. */
export function announced(id: string): SceneFactory {
  const run = runAt(meetingSeed(id), legOfBoss(id));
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

/** The state of a house rule with the darts of the visit in play counted. */
const now = <T>({ state, quirk }: RunSession) => state.effects[quirk?.id ?? ""] as T;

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
  /** Dot's second question, not answered yet. */
  "quiz-host": (s) => {
    const { asks, answer } = now<QuizState>(s);
    return midVisit(s) && asks !== FIRST_QUESTION && answer === "open";
  },
  /** Low water for Osric: the doubles are wide. */
  "tide-caller": (s) => midVisit(s) && rule(s).rounds === 1,
  /** Odile has the snow on two numbers. */
  "avalanche-warden": (s) => midVisit(s) && now<SnowState>(s).buried.length === 2,
  /** Enid has a seconder, so one treble counts. */
  "rule-keeper": (s) => {
    const { seconded, waits } = now<SecondedState>(s);
    return midVisit(s) && waits === 0 && seconded.length > 0;
  },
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
  "lodge-keeper": "rule-5",
  chairwoman: "rule-12",
  "quiz-host": "rule-3",
  "tide-caller": "rule-1",
  "avalanche-warden": "rule-34",
  "rule-keeper": "rule-2",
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

/** The bosses met before Hortense whose rules came later than hers. */
const MET_NEW = ["quiz-host", "tide-caller", "avalanche-warden"];

/** Hortense's leg of a run that met those, with the trebles wide, a number buried and a question asked. */
export function newBusinessSession(seed = "rule-1"): RunSession {
  const all = (s: RunSession) =>
    midVisit(s) && s.marks.asked !== null && s.marks.buried.length > 0 && s.quirkNow.length > 2;
  return playedTo("all three rules", runAt(seed, legOfBoss("chairwoman"), MET_NEW), all);
}

export function newBusiness(): SceneFactory {
  const storage = memorySaveStorage({ [RUN_SLOT]: encodeRunSave(newBusinessSession().save()) });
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
      waiting: ["landlady"],
      purse: 50,
    },
    {
      venue: "harbour-bar",
      strength: { average: 56, checkoutRate: 0.24 },
      waiting: ["deckhand"],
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
