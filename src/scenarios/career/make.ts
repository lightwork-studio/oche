import { writeFileSync } from "node:fs";
import { CAREER } from "../../core/career/game";
import { attributesOf } from "../../core/career/player/attributes";
import { encodeCareer } from "../../core/career/save/save";
import { careerManager, type Manager, plainManager } from "../../core/career/testing/manager";
import type { Career, NewCareer } from "../../core/career/types";
import { faceText } from "../../ui/career/face";

/**
 * Plays the careers the test scenarios open, and writes them to the folder it is given. They are saved
 * because playing three seasons takes seconds. After a change of the career's save or of its world, make
 * them again:
 *
 *     pnpm exec vite build --ssr src/scenarios/career/make.ts --outDir test-results/make-careers
 *     node test-results/make-careers/make.js src/scenarios/career/saved
 *
 * Those that were made by an older version of the save are kept in `core/career/save/fixtures`.
 */
const ADA: NewCareer = {
  seed: "ada",
  first: "Ada",
  last: "Fernley",
  nickname: "The Chalk",
  country: "ENG",
  age: 18,
  look: {
    face: faceText({
      head: "long",
      build: "slim",
      skin: "warm",
      hair: "bob",
      hairColour: "chestnut",
      brows: "cocked",
      eyes: "dots",
      nose: "button",
      mouth: "wry",
      beard: "none",
      glasses: "none",
    }),
    shirt: "#8f2f36",
    walkOn: "#d49a35",
    hand: "right",
  },
  options: { difficulty: "professional", size: "normal", training: "normal" },
};

/** Goes on, by itself, to the plan of a week. */
function playTo(manager: Manager, from: Career, season: number, week: number): Career {
  let career = from;
  while (career.world.season < season || career.world.week < week || career.week.stage !== "plan") {
    career = manager.step(career);
  }
  return career;
}

const [, , folder] = process.argv;
if (folder === undefined) throw new Error("say which folder the careers go to");
const start = CAREER.create(ADA);
/** Somebody new, a few nights into the pub league, who has changed nothing of the plan. */
const pub = playTo(plainManager(CAREER, { untouched: true }), start, 1, 6);
/**
 * With the hand of somebody who has trained for years they win a card, and this is their season with it,
 * near the places that keep one.
 */
const strong = { ...start, attributes: attributesOf(() => 85) };
const tour = playTo(careerManager(CAREER), strong, 3, 11);
for (const [name, career] of Object.entries({ pub, tour })) {
  writeFileSync(`${folder}/${name}.txt`, encodeCareer(career));
}
