import type { CareerApi } from "../../core/career/api";
import { hasNewLeg } from "../../core/career/api";
import { careerApi } from "../../core/career/career";
import { phaseOf } from "../../core/career/match/match";
import { restoreMatch, snapshotMatch } from "../../core/career/match/save";
import { DIFFICULTIES } from "../../core/career/player/hand";
import { encodeCareer } from "../../core/career/save/save";
import { careerManager } from "../../core/career/testing/manager";
import { TOUR } from "../../core/career/testing/tour";
import type { Career } from "../../core/career/types";
import { createRng } from "../../core/rng";
import { botStep, careerBot, PRACTISED, type Thrower } from "./practise";

/**
 * `pnpm sim:careers [skill] [seasons] [difficulty] [seed]`: a whole career of a test player, season by
 * season. The bot of that skill (1 to 5, or `practised`) throws the player's darts in a match every few
 * weeks, and what it threw decides how the others are simulated, as it is for a player who doesn't play
 * everything.
 */
const [, , who = "3", length = "10", level = "professional", seed = "career"] = process.argv;
const skill: Thrower = who === PRACTISED ? PRACTISED : Number(who);
const seasons = Number(length);
const difficulty = DIFFICULTIES.find((d) => d === level);
if (difficulty === undefined || !(seasons > 0) || (skill !== PRACTISED && !(skill >= 1))) {
  throw new RangeError(`use: sim:careers [1..5|practised] [seasons] [${DIFFICULTIES.join("|")}]`);
}
/** Every how many weeks the bot plays a match itself. */
const PLAYED_EVERY = 6;

const api: CareerApi = careerApi(TOUR);

/** The bot plays the match at the board to its end, kept after every leg as the game does. */
function playWith(career: Career): Career {
  if (career.match === null) return career;
  const { snapshot } = career.match;
  let { match } = restoreMatch(snapshot);
  const { rng } = restoreMatch(snapshot);
  const bot = careerBot(skill, createRng(`${snapshot.rng.seed}/bot`));
  let next = career;
  while (next.match !== null) {
    match = botStep(match, bot, rng).match;
    if (hasNewLeg(next, match) || phaseOf(match) === "match-over") {
      next = api.keepMatch(next, snapshotMatch(match, rng));
    }
  }
  return next;
}

let lastPlayed = -1;
const manager = careerManager(api, {
  matches: ({ world }) => {
    const now = world.season * 52 + world.week;
    if (now < lastPlayed + PLAYED_EVERY) return "simulate";
    lastPlayed = now;
    return "play";
  },
  play: playWith,
});

const begun = performance.now();
let career = api.create({
  seed: `${seed}-${skill}`,
  first: "Sam",
  last: "Tester",
  nickname: "",
  country: "ENG",
  age: 18,
  look: { face: "sam", shirt: "#224466", walkOn: "#cc9933", hand: "right" },
  options: { difficulty, size: "normal", training: "normal" },
});
const cells = (...all: readonly (string | number)[]): string =>
  all.map((c) => String(c).padStart(9)).join("");
console.log(`skill ${skill}, ${difficulty}, seed ${seed}`);
console.log(
  cells(
    "season",
    "overall",
    "average",
    "doubles",
    "won",
    "lost",
    "place",
    "card",
    "prize",
    "account",
    "size kB",
  ),
  "  best",
);
let most = 0;
while (career.world.season <= seasons) {
  const { season } = career.world;
  career = manager.step(career);
  if (career.world.season !== season) {
    const h = career.history.at(-1);
    if (h === undefined) throw new Error("no season was recorded");
    const size = encodeCareer(career).length;
    most = Math.max(most, size);
    const best = h.best === null ? "" : `${h.best.event} ${h.best.round}`;
    const card = h.card ? "yes" : "";
    console.log(
      cells(
        h.season,
        h.overall,
        h.average.toFixed(1),
        `${((h.finishing ?? 0) * 100).toFixed(0)}%`,
        h.won,
        h.lost,
        h.place ?? "-",
        card,
        h.prize,
        h.account,
        (size / 1000).toFixed(0),
      ),
      ` ${best}; ${h.titles.length} titles`,
    );
  }
}
console.log(
  `${career.step} steps in ${((performance.now() - begun) / 1000).toFixed(1)} s, largest save ${most}`,
);
