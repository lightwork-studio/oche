import { hasNewLeg } from "../../core/career/api";
import { restoreDrill } from "../../core/career/drills/drill";
import { CAREER as api } from "../../core/career/game";
import { phaseOf } from "../../core/career/match/match";
import { restoreMatch, snapshotMatch } from "../../core/career/match/save";
import { DIFFICULTIES, type Difficulty } from "../../core/career/player/hand";
import { encodeCareer } from "../../core/career/save/save";
import {
  careerManager,
  type ManagerOptions,
  plainManager,
} from "../../core/career/testing/manager";
import { planOf } from "../../core/career/tour/calendar";
import type { EventPlan } from "../../core/career/tour/types";
import type { Career, DrillResult, SeasonRecord } from "../../core/career/types";
import { createRng } from "../../core/rng";
import { playOnWith } from "./drilling";
import { botStep, careerBot, PRACTISED, type Thrower } from "./practise";

/**
 * `pnpm sim:careers [skill] [seasons] [difficulty] [seed] [drills]`: a whole career of a test player, season by
 * season. The bot of that skill (1 to 5, or `practised`) throws the player's darts in a match every few
 * weeks, and what it threw decides how the others are simulated, as it is for a player who doesn't play
 * everything. The training goes by itself, unless `drills` says otherwise: with `played` the bot also plays
 * every drill at the board, and with `best` every one goes as well as it can.
 *
 * `pnpm sim:careers table [seasons] [difficulty] [seed]`: when players of skill 2 to 5 get there, and
 * when one of skill 3 does who thinks about nothing (`plainManager`), for the table over the training
 * speeds (`core/career/week/training.ts`).
 */
const [, , who = "3", length = "10", level = "professional", seed = "career", drills = "alone"] =
  process.argv;
const skill: Thrower = who === PRACTISED ? PRACTISED : Number(who);
const seasons = Number(length);
const difficulty = DIFFICULTIES.find((d) => d === level);
if (
  difficulty === undefined ||
  !(seasons > 0) ||
  (typeof skill === "number" && !(skill >= 1) && who !== "table")
) {
  throw new RangeError(
    `use: sim:careers [1..5|practised|table] [seasons] [${DIFFICULTIES.join("|")}] [seed]`,
  );
}
/** Every how many weeks the bot plays a match itself. */
const PLAYED_EVERY = 6;

/** The bot plays the match at the board to its end, kept after every leg as the game does. */
function playWith(thrower: Thrower, career: Career): Career {
  if (career.match === null) return career;
  const { snapshot } = career.match;
  let { match } = restoreMatch(snapshot);
  const { rng } = restoreMatch(snapshot);
  const bot = careerBot(thrower, createRng(`${snapshot.rng.seed}/bot`));
  let next = career;
  while (next.match !== null) {
    match = botStep(match, bot, rng).match;
    if (hasNewLeg(next, match) || phaseOf(match) === "match-over") {
      next = api.keepMatch(next, snapshotMatch(match, rng));
    }
  }
  return next;
}

/** The bot plays the drill at the board. */
function drillWith(thrower: Thrower, { drill }: Career): DrillResult | null {
  if (drill === null) return null;
  if (drills === "best" || thrower === PRACTISED) return { score: 1, quality: 1 };
  const { score, quality } = playOnWith(thrower as number, restoreDrill(drill));
  return { score, quality };
}

interface SeasonOver {
  readonly record: SeasonRecord;
  /** The save's size at its end. */
  readonly size: number;
}

/** A career's seasons, one after the other. */
function* seasonsOf(thrower: Thrower, on: Difficulty, plain = false): Generator<SeasonOver> {
  let lastPlayed = -1;
  const options: ManagerOptions = {
    matches: ({ world }) => {
      const now = world.season * 52 + world.week;
      if (now < lastPlayed + PLAYED_EVERY) return "simulate";
      lastPlayed = now;
      return "play";
    },
    play: (career) => playWith(thrower, career),
    ...(drills === "alone" ? {} : { drill: (career) => drillWith(thrower, career) }),
  };
  const manager = plain ? plainManager(api, options) : careerManager(api, options);
  let career = api.create({
    seed: `${seed}-${thrower}`,
    first: "Sam",
    last: "Tester",
    nickname: "",
    country: "ENG",
    age: 18,
    look: { face: "sam", shirt: "#224466", walkOn: "#cc9933", hand: "right" },
    options: { difficulty: on, size: "normal", training: "normal" },
  });
  while (career.world.season <= seasons) {
    const { season } = career.world;
    career = manager.step(career);
    const record = career.history.at(-1);
    if (career.world.season !== season && record !== undefined) {
      yield { record, size: encodeCareer(career).length };
    }
  }
}

const cells = (...all: readonly (string | number)[]): string =>
  all.map((c) => String(c).padStart(9)).join("");

function printCareer(thrower: Thrower, on: Difficulty): void {
  console.log(`skill ${thrower}, ${on}, seed ${seed}`);
  const names = "season overall average doubles won lost place card prize account kB".split(" ");
  console.log(cells(...names), "  best");
  for (const { record: h, size } of seasonsOf(thrower, on)) {
    const best = h.best === null ? "" : `${h.best.event} ${h.best.round}`;
    console.log(
      cells(
        h.season,
        h.overall,
        h.average.toFixed(1),
        `${((h.finishing ?? 0) * 100).toFixed(0)}%`,
        h.won,
        h.lost,
        h.place ?? "-",
        h.card ? "yes" : "",
        h.prize,
        h.account,
        (size / 1000).toFixed(0),
      ),
      ` ${best}; ${h.titles.length} titles`,
    );
  }
}

const TOLD = [1, 2, 4, 6, 8, 10] as const;

/** The first season a big event was won, or the World Championship alone. */
const won = (all: readonly SeasonRecord[], is: (plan: EventPlan) => boolean): number | string =>
  all.find((h) => h.titles.some((id) => is(planOf(id))))?.season ?? "-";
const isBig = ({ stage, ranking, kind }: EventPlan): boolean =>
  stage && ranking && kind !== "continental";

/**
 * The end of the first season with the card and in the top 64, 32 and 8, the first big title and the
 * first World Championship, and averages on the way. A career ends with that championship.
 */
function printTable(on: Difficulty): void {
  console.log(`${on}, seed ${seed}`);
  const averages = TOLD.filter((n) => n <= seasons);
  const names = ["skill", "card", "top 64", "top 32", "top 8", "big title", "world"];
  console.log(cells(...names, ...averages.map((n) => `after ${n}`)));
  for (const [name, thrower, plain] of [
    ["2", 2, false],
    ["3", 3, false],
    ["3 plain", 3, true],
    ["4", 4, false],
    ["5", 5, false],
  ] as const) {
    const all: SeasonRecord[] = [];
    const isWorld = ({ kind }: EventPlan): boolean => kind === "world";
    for (const { record } of seasonsOf(thrower, on, plain)) {
      all.push(record);
      if (won(all, isWorld) !== "-") break;
    }
    const first = (is: (h: SeasonRecord) => boolean): number | string =>
      all.find(is)?.season ?? "-";
    const within = (place: number) => first((h) => h.place !== null && h.place <= place);
    const places = [64, 32, 8].map(within);
    const thrown = averages.map((n) => all[n - 1]?.average.toFixed(1) ?? "");
    const titles = [won(all, isBig), won(all, isWorld)];
    console.log(
      cells(
        name,
        first((h) => h.card),
        ...places,
        ...titles,
        ...thrown,
      ),
    );
  }
}

if (who === "table") printTable(difficulty);
else printCareer(skill, difficulty);
