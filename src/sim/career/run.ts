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
import { wonWhenReady } from "../../core/career/testing/opens";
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
 * `pnpm sim:careers table [seasons] [difficulty] [seed] [row]`: when players of skill 2 to 5 get there, and
 * when one of skill 3 does who thinks about nothing (`plainManager`), for the table over the training
 * speeds (`core/career/week/training.ts`).
 *
 * `pnpm sim:careers first [careers] [difficulty] [seed] [skill]`: how that many careers begin, of skill
 * 2 and 3 when left out: how much they win of the first ten matches, all thrown by the bot, and of the
 * pub league's as they come.
 *
 * `pnpm sim:careers opens [matches] [difficulty] [seed]`: how often players win their first match at an
 * open they have just become ready for, for `OPEN_NEEDS` (`core/career/week/entries.ts`).
 */
const [, , who = "3", length = "10", level = "professional", seed = "career", row] = process.argv;
/** Whether the drills are played at the board, for a single career. */
const drills = row === "played" || row === "best" ? row : "alone";
const skill: Thrower = who === PRACTISED ? PRACTISED : Number(who);
const seasons = Number(length);
const difficulty = DIFFICULTIES.find((d) => d === level);
if (
  difficulty === undefined ||
  !(seasons > 0) ||
  (typeof skill === "number" && !(skill >= 1) && !["table", "first", "opens"].includes(who))
) {
  throw new RangeError(
    `use: sim:careers [1..5|practised|table|first|opens] [seasons] [${DIFFICULTIES.join("|")}] [seed]`,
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

const newCareer = (from: string, on: Difficulty): Career =>
  api.create({
    seed: from,
    first: "Sam",
    last: "Tester",
    nickname: "",
    country: "ENG",
    age: 18,
    look: { face: "sam", shirt: "#224466", walkOn: "#cc9933", hand: "right" },
    options: { difficulty: on, size: "normal", training: "normal" },
  });

interface SeasonOver {
  readonly record: SeasonRecord;
  /** The save's size at its end. */
  readonly size: number;
  /** The best place in the World Ranking up to then. */
  readonly best: number | null;
  /** The season's average in the matches the bot threw, and in those that were simulated. */
  readonly thrown: number;
  readonly simulated: number;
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
  let career = newCareer(`${seed}-${thrower}`, on);
  let { matches } = career;
  while (career.world.season <= seasons) {
    const { season } = career.world;
    if (career.matches.length > 0) matches = career.matches;
    career = manager.step(career);
    const record = career.history.at(-1);
    if (career.world.season !== season && record !== undefined) {
      const mean = (simulated: boolean): number => {
        const all = matches.filter((m) => m.simulated === simulated);
        return all.reduce((sum, m) => sum + m.average, 0) / all.length;
      };
      yield {
        record,
        size: encodeCareer(career).length,
        best: career.bests.place,
        thrown: mean(false),
        simulated: mean(true),
      };
    }
  }
}

const cells = (...all: readonly (string | number)[]): string =>
  all.map((c) => String(c).padStart(9)).join("");

function printCareer(thrower: Thrower, on: Difficulty): void {
  console.log(`skill ${thrower}, ${on}, seed ${seed}`);
  const names =
    "season overall average thrown simulated doubles won lost place card prize account kB".split(
      " ",
    );
  console.log(cells(...names), "  best");
  for (const { record: h, size, thrown, simulated } of seasonsOf(thrower, on)) {
    const best = h.best === null ? "" : `${h.best.event} ${h.best.round}`;
    console.log(
      cells(
        h.season,
        h.overall,
        h.average.toFixed(1),
        thrown.toFixed(1),
        simulated.toFixed(1),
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

const TOLD = [1, 2, 3, 5, 8, 10] as const;

/** The first season a big event was won, or the World Championship alone. */
const won = (all: readonly SeasonRecord[], is: (plan: EventPlan) => boolean): number | string =>
  all.find((h) => h.titles.some((id) => is(planOf(id))))?.season ?? "-";
const isBig = ({ stage, ranking, kind }: EventPlan): boolean =>
  stage && ranking && kind !== "continental";

/**
 * The end of the first season with the card and in the top 64, 32 and 8, the first big title and the
 * first World Championship, and the averages of some seasons. World number 1 counts from the first day.
 */
function printTable(on: Difficulty): void {
  console.log(`${on}, seed ${seed}`);
  const averages = TOLD.filter((n) => n <= seasons);
  const names = ["skill", "card", "top 64", "top 32", "top 8", "no. 1", "big title", "world"];
  console.log(cells(...names, ...averages.map((n) => `in ${n}`)));
  for (const [name, thrower, plain] of [
    ["2", 2, false],
    ["3", 3, false],
    ["plain", 3, true],
    ["4", 4, false],
    ["5", 5, false],
  ] as const) {
    if (row !== undefined && row !== name) continue;
    const all: SeasonRecord[] = [];
    let top: number | string = "-";
    const isWorld = ({ kind }: EventPlan): boolean => kind === "world";
    for (const { record, best } of seasonsOf(thrower, on, plain)) {
      all.push(record);
      if (best === 1 && top === "-") top = record.season;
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
        top,
        ...titles,
        ...thrown,
      ),
    );
  }
}

/** How a career is begun: by who plans well, or by who never touches the plan, with the opens in it or not. */
const BEGINNINGS = ["planned", "untouched", "with opens"] as const;

/** A career's first season, with its first ten matches and all in the pub thrown by the bot. */
function firstSeason(
  thrower: Thrower,
  on: Difficulty,
  how: (typeof BEGINNINGS)[number],
  n: number,
) {
  const options: ManagerOptions = {
    matches: ({ matches, world: { due } }) =>
      matches.length < 10 || (due !== null && planOf(due.event).kind === "pub")
        ? "play"
        : "simulate",
    play: (career) => playWith(thrower, career),
  };
  const manager =
    how === "planned"
      ? careerManager(api, options)
      : plainManager(api, { ...options, untouched: true });
  let career = newCareer(`${seed}-${thrower}-${n}`, on);
  if (how === "with opens") career = api.setPlan(career, { enter: ["pub", "open"] });
  let ready: number | null = null;
  let matches = career.matches;
  while (career.world.season === 1) {
    if (ready === null && api.openTip(career)?.ready) ready = career.world.week;
    career = manager.step(career);
    if (career.matches.length > 0) matches = career.matches;
  }
  return { matches, ready };
}

function printFirst(careers: number, on: Difficulty): void {
  console.log(`${on}, seed ${seed}, ${careers} careers a line`);
  console.log(
    "of the first ten: won, careers that lost them all, week of the tenth; then what was won by week",
  );
  const names = ["won", "lost all", "10th in", "pub 3-4", "6-10", "38-48", "opens", "ready in"];
  console.log("skill, plan".padEnd(16) + cells(...names));
  for (const thrower of row === undefined ? [2, 3] : [Number(row)]) {
    for (const how of BEGINNINGS) {
      const all = Array.from({ length: careers }, (_, n) => firstSeason(thrower, on, how, n));
      const firsts = all.map(({ matches }) => matches.slice(0, 10));
      const played = all.flatMap(({ matches }) => matches);
      const share = (of: Career["matches"]): string =>
        of.length === 0
          ? "-"
          : `${Math.round((100 * of.filter((m) => m.won).length) / of.length)}%`;
      const pub = (from: number, to: number): string =>
        share(played.filter((m) => m.kind === "pub" && m.week >= from && m.week <= to));
      const middle = (weeks: readonly number[]): number | string =>
        [...weeks].sort((a, b) => a - b)[Math.floor(weeks.length / 2)] ?? "-";
      console.log(
        `${thrower}, ${how}`.padEnd(16) +
          cells(
            share(firsts.flat()),
            firsts.filter((ms) => ms.every((m) => !m.won)).length,
            middle(firsts.map((ms) => ms.at(-1)?.week ?? 0)),
            pub(3, 4),
            pub(6, 10),
            pub(38, 48),
            share(played.filter((m) => m.kind === "open")),
            middle(all.flatMap(({ ready }) => (ready === null ? [] : [ready]))),
          ),
      );
    }
  }
}

/** How often players win their first match at an open for which they have just become ready. */
function printOpens(matches: number, on: Difficulty): void {
  console.log(`${on}, seed ${seed}, ${matches} first matches a line`);
  console.log(cells("players", "average", "won"));
  for (const size of [32, 64, 128]) {
    const { won, average } = wonWhenReady(api, size, on, matches, seed);
    console.log(cells(size, average.toFixed(1), `${Math.round((100 * won) / matches)}%`));
  }
}

if (who === "table") printTable(difficulty);
else if (who === "first") printFirst(seasons, difficulty);
else if (who === "opens") printOpens(seasons, difficulty);
else printCareer(skill, difficulty);
