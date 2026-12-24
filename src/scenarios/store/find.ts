import { writeFileSync } from "node:fs";
import { GAME_CONTENT } from "../../core/content/game";
import { PLACEHOLDER_LADDER } from "../../core/content/ladder";
import { SHOP } from "../../core/content/shop";
import { LEVEL_TIER } from "../../core/content/tiers";
import { currentPlayer } from "../../core/match/match";
import { createRng } from "../../core/rng";
import { awaitsChoice, PLAYER } from "../../core/run/run";
import { encodeRunSave } from "../../core/run/save";
import { resumeRunSession, startRunSession } from "../../core/run/session";
import { createBot, DEFAULT_BOT } from "../../sim/bots";
import { goShopping, pickCard } from "../../sim/choices";
import { skillPolicy } from "../../sim/policy";
import { couldShow, playVisit, STORE_MOMENTS, type StoreMomentName, startsVisit } from "./moments";

/**
 * `pnpm store:runs`: looks for the store's moments (`moments.ts`) in runs that the balance simulator's best bot
 * plays from the first leg on, shops and opponent cards included, and writes the save of each to `runs.json`. So
 * what the store shows is a state a player's run can be in. It takes about three minutes.
 *
 * Run it when the game's rules changed so much that `runs.test.ts` fails: a moment's save no longer loads, or
 * its darts land elsewhere. Then draw the pictures and film the trailer again. With names of moments it looks
 * for those alone and keeps the others.
 */
const SKILL = 5;
const MAX_RUNS = 5000;
const options = { ladder: PLACEHOLDER_LADDER, content: GAME_CONTENT, shop: SHOP };

const [file = "", ...only] = process.argv.slice(2);
const kept = only.length === 0 ? {} : (await import("./runs.json")).default;
const found = new Map<string, string>(Object.entries(kept));
const names = Object.keys(STORE_MOMENTS) as StoreMomentName[];
const wanted = new Set(only.length === 0 ? names : names.filter((n) => only.includes(n)));

for (let i = 0; wanted.size > 0; i++) {
  if (i >= MAX_RUNS) throw new Error(`no run has ${[...wanted].join(", ")}`);
  search(`store-${i}`);
}
const saves = names.map((n) => [n, found.get(n)]);
writeFileSync(file, `${JSON.stringify(Object.fromEntries(saves), null, 2)}\n`);

/** Plays the run of `seed` to its end, and keeps the first of each moment still wanted, one a run. */
function search(seed: string): void {
  const policy = skillPolicy(SKILL);
  const session = startRunSession(seed, options, { tier: LEVEL_TIER });
  const bot = createBot(DEFAULT_BOT, SKILL, createRng(`${seed}/throw`));
  const shopRng = createRng(`${seed}/shop`);
  const cardRng = createRng(`${seed}/card`);
  while (session.run.status === "playing") {
    if (session.between) {
      if (session.run.shop !== null) {
        const act = (action: Parameters<typeof session.shop>[0]) => session.shop(action);
        goShopping(session.run, act, policy, GAME_CONTENT, SHOP, shopRng);
        session.leaveShop();
      }
      if (awaitsChoice(session.run)) session.choose(pickCard(policy, cardRng));
      session.nextLeg();
    }
    if (startsVisit(session)) {
      const name = [...wanted].find((n) => couldShow(n, session));
      if (name !== undefined) {
        const save = session.save();
        if (STORE_MOMENTS[name].shows(playVisit(name, resumeRunSession(save, options)))) {
          found.set(name, encodeRunSave(save));
          wanted.delete(name);
          console.log(`${name}: ${seed}, leg ${session.leg + 1}`);
          return;
        }
      }
    }
    const { state, config } = session;
    if (state.phase === "aiming" && currentPlayer(state.match) === PLAYER) {
      const input = bot.input(state, config);
      session.step(input, input.forMs ?? 1000 / 60);
    } else {
      session.step({ aim: null, breathe: false, throw: false }, 1000 / 60);
    }
  }
}
