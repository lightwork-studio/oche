import type { CareerApi } from "../../core/career/api";
import { hasNewLeg } from "../../core/career/api";
import { careerApi } from "../../core/career/career";
import { phaseOf } from "../../core/career/match/match";
import { restoreMatch, snapshotMatch } from "../../core/career/match/save";
import { encodeCareer } from "../../core/career/save/save";
import { careerManager } from "../../core/career/testing/manager";
import { TOUR } from "../../core/career/testing/tour";
import type { Career } from "../../core/career/types";
import { createRng } from "../../core/rng";
import { botStep, careerBot } from "./practise";

/**
 * `pnpm sim:careers [skill] [seasons] [seed]`: a whole career of a test player, season by season. The
 * human bot of that skill throws the player's darts in some matches of every season, and what it threw
 * decides how the others are simulated, as it is for a player who doesn't play everything.
 */
const [skill = 3, seasons = 10] = process.argv.slice(2, 4).map(Number);
const seed = process.argv[4] ?? "career";
/** Every how many weeks the bot plays a match itself. */
const PLAYED_EVERY = Number(process.argv[5] ?? 6);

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
  options: { difficulty: "professional", size: "normal", training: "normal" },
});
const cells = (...all: readonly (string | number)[]): string =>
  all.map((c) => String(c).padStart(9)).join("");
console.log(`skill ${skill}, seed ${seed}`);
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
