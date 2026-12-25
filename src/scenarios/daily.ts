import { GAME_CONTENT } from "../core/content/game";
import { PLACEHOLDER_LADDER } from "../core/content/ladder";
import { SHOP } from "../core/content/shop";
import { tierOf } from "../core/content/tiers";
import type { DailyDay } from "../core/meta/daily";
import { legLost, legWon, runWith } from "../core/meta/fixtures";
import { countRun, type Profile } from "../core/meta/profile";
import { encodeProfile } from "../core/meta/profile-save";
import { pick } from "../core/run/choice";
import { contentVersion, DAILY_TIER, dailyRun, dayOf } from "../core/run/daily";
import { encodeDailySave } from "../core/run/daily-save";
import type { RunState } from "../core/run/run";
import { encodeRunSave } from "../core/run/save";
import { PROFILE_SLOT } from "../platform/profile-save";
import { DAILY_SLOT, RUN_SLOT } from "../platform/run-save";
import { memorySaveStorage } from "../platform/save-slot";
import { createDailyGame } from "../render/daily-game";
import { createRunScene } from "../render/run-scene";
import { ocheScene } from "../render/throw-scene";
import type { SceneFactory } from "../render/view";
import { regular } from "./progress";
import { choiceRun, numbered, SCENARIO_NOW } from "./runs";

/** The daily run in the menus: its entry on the title, the question about an unfinished one, and its summary. */

const TODAY = dayOf(SCENARIO_NOW());
const YESTERDAY = "2026-12-23";
const CONTENT = contentVersion(PLACEHOLDER_LADDER, GAME_CONTENT, SHOP);

/** The player's daily run of `day` after `won` legs, and lost on the next when it is `over`. */
function dailyOf(
  day: string,
  number: number,
  [won, score]: readonly [won: number, score: number],
  { over = true, eased = false } = {},
): RunState {
  const { seed, start } = dailyRun(day, CONTENT);
  // Twenty darts a leg, and one more leg lost than the night forgives.
  const legs = Array.from({ length: won }, () => legWon({ darts: 20 }));
  const { spares } = tierOf(DAILY_TIER);
  const lost = over ? Array.from({ length: spares + 1 }, () => legLost()) : [];
  const run = runWith([...legs, ...lost], { ...start, number }, seed);
  // The leg it was lost on was played against the safer card.
  const choice = over && run.choice !== null ? pick(run.choice, "safer") : run.choice;
  return { ...run, choice, score, daily: { ...start.daily, eased } };
}

/** `profile` after the days of a player who comes back to the daily run now and then. */
export function withDays(profile: Profile): Profile {
  const old: DailyDay = {
    ...{ day: "2025-12-30", content: "0badc0de", tries: 1 },
    best: { won: false, legs: 2, points: 2140, eased: false },
  };
  const runs = [
    dailyOf("2026-12-19", 8, [4, 5210]),
    dailyOf("2026-12-21", 9, [7, 11840], { eased: true }),
    dailyOf(YESTERDAY, 10, [3, 4460]),
    dailyOf(TODAY, 11, [2, 2980]),
    dailyOf(TODAY, 12, [5, 8105], { eased: true }),
  ];
  const { daily } = profile;
  const before = { ...profile, daily: { ...daily, days: [old, ...daily.days] } };
  return runs.reduce<Profile>((p, run) => countRun(p, run, GAME_CONTENT), before);
}

/** A regular's title: a run to go on with, and today's daily run played twice. */
export function dailyTitle(): SceneFactory {
  const storage = memorySaveStorage({
    [RUN_SLOT]: encodeRunSave({ run: numbered(choiceRun(), 7), leg: null }),
    [PROFILE_SLOT]: encodeProfile(withDays(regular())),
  });
  return createRunScene({ storage, start: "title", now: SCENARIO_NOW });
}

/** The files of a player whose daily run is `run`. */
const filesOf = (run: RunState) =>
  memorySaveStorage({
    [DAILY_SLOT]: encodeDailySave({ run, leg: null }),
    [PROFILE_SLOT]: encodeProfile(withDays(regular())),
  });

/** Yesterday's daily run, still at its fourth leg. */
export const unfinishedDaily = (): RunState => dailyOf(YESTERDAY, 13, [3, 4825], { over: false });

/** A third try at today's daily run, with the sway assist, which fell short of the best. */
export const lostDaily = (): RunState => dailyOf(TODAY, 13, [4, 6240], { eased: true });

/** The player starts today's daily run with `unfinishedDaily` in the slot. */
export function dailyQuestion(): SceneFactory {
  return (ctx) => {
    const storage = filesOf(unfinishedDaily());
    const game = createDailyGame(ctx.seed, { storage, now: SCENARIO_NOW });
    game.startDaily();
    return ocheScene(ctx, game);
  };
}

/** The summary of `lostDaily`. */
export function dailySummary(): SceneFactory {
  const storage = filesOf(lostDaily());
  return createRunScene({ storage, start: "daily", now: SCENARIO_NOW });
}
