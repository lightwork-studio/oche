import { boardTargets, type Target } from "../core/ai/targets";
import type { BoardGeometry } from "../core/board/geometry";
import { GAME_CONTENT } from "../core/content/game";
import { drawHazards, PLACEHOLDER_LADDER } from "../core/content/ladder";
import { shutNumbers } from "../core/content/quirks";
import type { DartInfo } from "../core/effects/effect";
import { NO_EFFECTS } from "../core/effects/pipeline";
import { currentLeg } from "../core/match/match";
import { scoredHit } from "../core/match/rules";
import type { PlayState } from "../core/play/play";
import { createRng } from "../core/rng";
import { PLAYER, type RunState, startRun } from "../core/run/run";
import { resumeRunSession } from "../core/run/session";
import { type AimChoice, chooseTarget, createThrowBot } from "./bot";
import { skillPolicy } from "./policy";
import { type LegLog, playLeg } from "./run";

/**
 * Does knowing somebody's quirk win legs? The same leg is played twice by the same bot, once as
 * somebody who has never read the card and once with the answer to it. Both throw as well as each
 * other, at the same person, from the same streams, so what is left is what the answer is worth.
 */

/** How the bot plays a leg against a quirk: as if it weren't there, or with its answer. */
export type Attitude = "ignores" | "answers";

export interface QuirkLeg {
  /** The quirk's content ID, of somebody who can be on any leg or of a boss. */
  readonly quirk: string | null;
  readonly seed: string;
  /** How good the bot is, and how strong the opponent. */
  readonly skill: number;
  readonly average: number;
  readonly checkoutRate: number;
}

/** The answer to a quirk: where to aim the next dart, or null to play on as ever. */
type Answer = (at: {
  readonly state: PlayState;
  /** The policy's own choice, by how every number scores now: one that is shut scores nothing. */
  readonly open: () => Target;
  readonly bed: (label: string) => Target;
  /** What the opponent has left. */
  readonly theirs: number;
  /** The bot's own score, and its darts left and thrown in the visit. */
  readonly mine: number;
  readonly dartsLeft: number;
  readonly visit: readonly { readonly segment: number | null }[];
}) => Target | null;

/** The highest score three darts can finish. */
const FINISH = 170;

/** The answers, each as simple as a person would play it who has read the card. */
export const QUIRK_ANSWERS: Readonly<Record<string, Answer>> = Object.freeze({
  // The last dart of a visit goes to a poor number between poor numbers, and they follow it there.
  copycat: ({ dartsLeft, mine, theirs, bed }) =>
    dartsLeft === 1 && mine > FINISH && theirs > FINISH ? bed("T6") : null,
  // One dart a visit in the 13, until there is one.
  "unlucky-number": ({ visit, mine, bed }) =>
    mine > FINISH && !visit.some((d) => d.segment === 13) ? bed("T13") : null,
  // All at one number, and the next visit at the best one that is still open.
  "shuts-number": ({ state, mine, open, bed }) => {
    if (mine <= FINISH) return open();
    const shut = shutNumbers(
      GAME_CONTENT.get("shuts-number"),
      state.effects["shuts-number"] ?? { shut: [] },
    );
    return bed(shut.includes(20) ? "T19" : "T20");
  },
  // Once they can finish, one dart a visit in the 16, until there is one.
  "same-old-double": ({ visit, mine, dartsLeft, theirs, bed }) => {
    const busy = visit.some((d) => d.segment === 16) || theirs > FINISH;
    const finishing = mine <= 40 && dartsLeft === 1;
    return busy || finishing || mine < 60 ? null : bed("T16");
  },
});

/** Plays the leg. Without its answer the bot throws as if the board and the rules were plain. */
export function playQuirkLeg(
  { quirk, seed, skill, average, checkoutRate }: QuirkLeg,
  attitude: Attitude,
): LegLog {
  const ladder = PLACEHOLDER_LADDER;
  const policy = skillPolicy(skill);
  const run: RunState = {
    ...startRun(seed, ladder),
    leg: 0,
    hazards: drawHazards(ladder, seed, 0),
    foe: { opponent: "regular", average, checkoutRate, quirk, gold: 0 },
    choice: null,
  };
  const session = resumeRunSession({ run, leg: null }, { ladder });
  const answer = attitude === "answers" ? QUIRK_ANSWERS[quirk ?? ""] : undefined;
  if (attitude === "answers" && answer === undefined) throw new RangeError(`no answer to ${quirk}`);

  const choose: AimChoice = (state, config) => {
    const leg = currentLeg(state.match);
    const visit = leg.current;
    const mine = leg.scores[PLAYER] ?? 0;
    const dartsLeft = visit === null ? 1 : visit.dartsAllowed - visit.darts.length;
    const plain = (): Target =>
      chooseTarget(policy, mine, dartsLeft, state.geometry, scoredHit, scoredHit);
    return (
      answer?.({
        state,
        open: () => {
          const info: DartInfo = {
            player: PLAYER,
            own: true,
            leg: leg.index,
            index: visit?.darts.length ?? 0,
            dartsAllowed: visit?.dartsAllowed ?? 1,
            remaining: mine,
          };
          const scorer = (config.effects ?? NO_EFFECTS).scorer(state.effects, info);
          return chooseTarget(policy, mine, dartsLeft, state.geometry, scorer, scorer);
        },
        bed: (label) => bedOf(state.geometry, label),
        theirs: leg.scores[1 - PLAYER] ?? 0,
        mine,
        dartsLeft,
        visit: (visit?.darts ?? []).map((d) => ({ segment: d.hit.segment })),
      }) ?? plain()
    );
  };
  const bot = createThrowBot(policy, createRng(`${seed}/bot/throw`), choose);
  if (session.between) session.nextLeg();
  return playLeg(session, bot);
}

function bedOf(geometry: BoardGeometry, label: string): Target {
  const found = boardTargets(geometry).find((t) => t.label === label);
  if (found === undefined) throw new RangeError(`the board has no ${label}`);
  return found;
}

/** Legs won out of `n` of a quirk each way, on the same seeds. */
export function quirkAnswerTest(
  leg: Omit<QuirkLeg, "seed">,
  base: string,
  n: number,
): Readonly<Record<Attitude, number>> {
  const won = { ignores: 0, answers: 0 };
  for (let i = 0; i < n; i++) {
    for (const attitude of ["ignores", "answers"] as const) {
      if (playQuirkLeg({ ...leg, seed: `${base}/${i}` }, attitude).won) won[attitude]++;
    }
  }
  return won;
}
