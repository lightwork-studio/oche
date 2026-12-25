import { findCharacter } from "../core/content/cast";
import { GAME_CONTENT } from "../core/content/game";
import { everyoneOn, PLACEHOLDER_LADDER } from "../core/content/ladder";
import type { Rarity } from "../core/content/schema";
import { gearLines, hasStyle, STYLES, styleOf } from "../core/content/styles";
import { TIERS } from "../core/content/tiers";
import { ACHIEVEMENTS } from "../core/meta/achievements";
import type { Profile } from "../core/meta/profile";
import {
  favouriteDouble,
  lifetimeAverage,
  type Progress,
  progressOf,
  statOf,
} from "../core/meta/stats";
import { isOpen, UNLOCKS } from "../core/meta/unlocks";
import { count } from "./count";
import { dailyPage, type HudDailyInput, type HudDailyPage } from "./daily-model";
import { GAME_NAME } from "./game-name";

/**
 * What the player reads of their profile (`core/meta/`), as plain data: the record book with its
 * three pages, what they just earned, and what a run earned them. `progress-panel.ts` and `hud.ts`
 * only draw it.
 */

/** The profile as the HUD gets it from the run. */
export interface HudProgressInput {
  readonly profile: Profile;
  /** The number of the run at the oche. */
  readonly run: number;
  /** Whether what happens in that run still counts. */
  readonly counts: boolean;
  /** Why nothing earned now is kept, or null while it is. */
  readonly unsaved: "newer" | "locked" | "storage" | null;
  /** What was just earned and shows for a moment. */
  readonly toasts: readonly {
    readonly key: number;
    readonly kind: "unlock" | "achievement";
    readonly id: string;
  }[];
}

/** Something just earned, on show at the oche for a moment. */
export interface HudEarned {
  readonly key: number;
  readonly kind: "unlock" | "achievement";
  readonly id: string;
  /** `Unlocked` or `Achievement`. */
  readonly tag: string;
  readonly name: string;
  /** What it takes, or where to find it. */
  readonly detail: string;
}

/** The pages of the record book, in order. */
export const BOOK_PAGES = ["stats", "unlocks", "achievements", "daily"] as const;
export type BookPage = (typeof BOOK_PAGES)[number];

export interface HudBook {
  readonly kind: "book";
  readonly title: string;
  /** Why what is earned now isn't kept, or null. */
  readonly note: string | null;
  /** How the stats count. */
  readonly statsLine: string;
  readonly stats: readonly HudStatGroup[];
  readonly unlocks: HudGoals;
  readonly achievements: HudGoals;
  /** The days of the daily run, or null where there is none. */
  readonly daily: HudDailyPage | null;
}

export interface HudStatGroup {
  readonly title: string;
  readonly rows: readonly { readonly label: string; readonly value: string }[];
}

/** A page of things to earn, the ones still to do first. */
export interface HudGoals {
  /** `3 of 16`. */
  readonly count: string;
  readonly line: string;
  readonly goals: readonly HudGoal[];
}

export interface HudGoal {
  readonly id: string;
  readonly name: string;
  /** What to do for it. */
  readonly how: string;
  /** What it gives, for an unlock. */
  readonly gives: string | null;
  readonly rarity: Rarity | null;
  readonly done: boolean;
  /** How far the player is: `30 of 40`, or `Done`. */
  readonly progress: string;
  /** The same from 0 to 1, for the bar. */
  readonly fraction: number;
}

/** What the title and the record book say while the profile isn't saved, by why. */
export const PROGRESS_NOT_SAVING: Readonly<
  Record<NonNullable<HudProgressInput["unsaved"]>, string>
> = {
  newer: `Your record book is from a newer version of ${GAME_NAME}, so it is kept as it is and what you earn here isn't saved.`,
  locked: `Your record book can't be read right now, so it is kept as it is. ${GAME_NAME} keeps trying, and adds what you earn once it can.`,
  storage: `${GAME_NAME} can't write your record book here, so what you earn isn't kept.`,
};

/** What each notice about the profile's file says. */
export const PROGRESS_NOTICES = {
  "progress-newer": `Your record book is from a newer version of ${GAME_NAME}. It is kept as it is, and what you earn here won't be saved.`,
  "progress-unreadable":
    "Your record book couldn't be read, so your stats, unlocks and achievements start again. The damaged file is kept.",
  "progress-unreadable-lost": `Your record book couldn't be read, so your stats, unlocks and achievements start again. ${GAME_NAME} couldn't keep a copy of the damaged file.`,
  "progress-backup": `Your latest record book couldn't be read, so ${GAME_NAME} went back to the one before it.`,
  "progress-locked": `Your record book can't be read right now. Another program, such as a virus scanner, may be using it. You can play on: ${GAME_NAME} keeps trying, and adds what you earn once it can.`,
} as const;

export type ProgressNoticeKind = keyof typeof PROGRESS_NOTICES;

/**
 * How long the question before a reset ignores its answers once it is up, in milliseconds. Of real time, since the
 * game may be paused behind the settings.
 */
export const RESET_GUARD_MS = 300;

/** The unfinished runs a reset is about: nothing of them counts after it (`resetProfile`). */
export interface ResetRuns {
  /** Whether the player is in one now. */
  readonly inRun: boolean;
  /** How many others are saved, which the title goes on with. */
  readonly saved: number;
}

/** The question before a reset. */
export function resetQuestion({ inRun, saved }: ResetRuns): string {
  const question = "Clear your stats, unlocks, achievements and daily scores for good?";
  if (inRun) {
    const runs = saved === 0 ? "The run you're in goes" : "The run you're in and your saved one go";
    return `${question} ${runs} on, but won't count.`;
  }
  if (saved === 0) return question;
  return `${question} Your saved ${saved === 1 ? "run" : "runs"} can be played on, but won't count.`;
}

/** The record book. */
export function bookOf(
  { profile, unsaved }: HudProgressInput,
  daily: HudDailyInput | null = null,
): HudBook {
  return {
    kind: "book",
    title: "Record book",
    note: unsaved === null ? null : PROGRESS_NOT_SAVING[unsaved],
    statsLine:
      "Visits count by their first three darts, at the board's own values, whatever your upgrades add.",
    stats: statGroups(profile),
    unlocks: goalsOf(
      UNLOCKS.map((u) => {
        const done = isOpen(profile, u.kind, u.id);
        const goal = (name: string): HudGoal =>
          goalOf(u.id, name, u.how, done, progressOf(profile, u.condition));
        if (u.kind === "style") {
          const { name, gear } = styleOf(u.id);
          const gives = gearLines(gear).map((l) => l.text);
          return { ...goal(name), gives: `A starting style. ${gives.join(", ")}.` };
        }
        const def = GAME_CONTENT.get(u.id);
        return { ...goal(def.name), gives: def.description, rarity: def.rarity };
      }),
      "Styles to start with, and upgrades the shop can offer, from your next run on.",
    ),
    achievements: goalsOf(
      ACHIEVEMENTS.map((a) =>
        goalOf(
          a.id,
          a.name,
          a.how,
          profile.achievements.some((e) => e.id === a.id),
          progressOf(profile, a.condition),
        ),
      ),
      "Feats for the league's wall. Win or lose, every leg counts.",
    ),
    daily: daily === null ? null : dailyPage(daily),
  };
}

export function goalOf(
  id: string,
  name: string,
  how: string,
  done: boolean,
  at: Progress,
): HudGoal {
  // One earned stays earned, whatever the stats say now.
  const progress = done
    ? "Done"
    : at.value === null
      ? "Not yet"
      : `${count(at.value)} of ${count(at.goal)}`;
  return {
    id,
    name,
    how,
    gives: null,
    rarity: null,
    done,
    // A best leg has no way to go: the best so far says more than `15 of 12`.
    progress: !done && at.value !== null && at.value > at.goal ? `Best ${at.value}` : progress,
    fraction: done ? 1 : at.fraction,
  };
}

/** The ones still to do first, as the player comes to see what is next. Each group in the game's order. */
function goalsOf(goals: readonly HudGoal[], line: string): HudGoals {
  const done = goals.filter((g) => g.done);
  return {
    count: `${done.length} of ${goals.length}`,
    line,
    goals: [...goals.filter((g) => !g.done), ...done],
  };
}

function statGroups(profile: Profile): HudStatGroup[] {
  const { totals, bests } = profile;
  const double = favouriteDouble(profile);
  const best = (value: number): string => (value === 0 ? "–" : count(value));
  const opponents = Object.entries(profile.opponents).flatMap(([id, record]) => {
    const name = findCharacter(id)?.name;
    return name === undefined ? [] : [{ name, ...record }];
  });
  const most = (what: "won" | "lost"): string => {
    const [top] = [...opponents].sort((a, b) => b[what] - a[what]);
    return top === undefined || top[what] === 0 ? "–" : `${top.name}, ${legs(top[what])}`;
  };
  const everyone = everyoneOn(PLACEHOLDER_LADDER).length;
  return [
    {
      title: "Runs",
      rows: [
        { label: "Runs started", value: count(totals.runs) },
        { label: "Runs won", value: count(totals.runsWon) },
        { label: "Most legs won in a run", value: best(bests.run) },
        { label: "Best run score", value: best(bests.score) },
        { label: "Legs won", value: count(totals.legsWon) },
        { label: "Legs lost", value: count(totals.legsLost) },
        { label: "Gold earned", value: count(totals.gold) },
        { label: "Most gold held", value: best(bests.purse) },
      ],
    },
    {
      title: "Bests",
      rows: [
        { label: "Best visit", value: best(bests.visit) },
        { label: "Highest checkout", value: best(bests.checkout) },
        { label: "Best leg of 501", value: bests.leg === null ? "–" : `${bests.leg} darts` },
        { label: "Average", value: totals.darts === 0 ? "–" : lifetimeAverage(profile).toFixed(2) },
        {
          label: "Favourite double",
          value:
            double === null
              ? "–"
              : `${double.bed === "BULL" ? "Bull" : double.bed}, ${legs(double.legs)}`,
        },
        { label: "Doubles won on", value: `${statOf(profile, "doubles-used")} of 21` },
      ],
    },
    {
      title: "Darts",
      rows: [
        { label: "Darts thrown", value: count(totals.darts) },
        { label: "Points scored", value: count(totals.scored) },
        { label: "Visits of 180", value: count(totals.maximums) },
        { label: "Visits of 100 or more", value: count(totals.tons) },
        { label: "Trebles", value: count(totals.trebles) },
        { label: "Doubles", value: count(totals.doubles) },
        { label: "Bulls and outer bulls", value: count(totals.bulls) },
        { label: "Misses and shut numbers", value: count(totals.misses) },
        { label: "Busts", value: count(totals.busts) },
      ],
    },
    {
      title: "Runs won by style",
      rows: STYLES.map(({ id, name }) => ({ label: name, value: styleRecord(profile, id) ?? "–" })),
    },
    {
      title: "Runs won by night",
      rows: TIERS.map(({ id, name }) => ({ label: name, value: record(profile.tiers, id) ?? "–" })),
    },
    {
      title: "Opponents",
      rows: [
        { label: "Beaten so far", value: `${statOf(profile, "opponents-beaten")} of ${everyone}` },
        { label: "Beaten most", value: most("won") },
        { label: "Lost to most", value: most("lost") },
        { label: "Riskier ones beaten", value: count(totals.riskyWins) },
      ],
    },
  ];
}

/** The runs finished with a style: `2 of 9`, or null before the first. */
export function styleRecord(profile: Profile, id: string): string | null {
  return record(profile.styles, id);
}

/** The runs won of those finished with `id`: `2 of 9`, or null before the first. */
function record(tallies: Profile["styles"], id: string): string | null {
  const tally = Object.hasOwn(tallies, id) ? tallies[id] : undefined;
  const runs = tally === undefined ? 0 : tally.won + tally.lost;
  return tally === undefined || runs === 0 ? null : `${count(tally.won)} of ${count(runs)}`;
}

function legs(n: number): string {
  return `${count(n)} ${n === 1 ? "leg" : "legs"}`;
}

/** What was just earned, as it shows at the oche. What the game doesn't know is left out. */
export function toastsOf(progress: HudProgressInput): HudEarned[] {
  return progress.toasts.flatMap(({ key, kind, id }): HudEarned[] => {
    if (kind === "unlock") {
      const name = unlockName(id);
      if (name === null) return [];
      const detail = hasStyle(id)
        ? "To start your next run with"
        : "In the shop from your next run";
      return [{ key, kind, id, tag: "Unlocked", name, detail }];
    }
    const def = ACHIEVEMENTS.find((a) => a.id === id);
    return def === undefined
      ? []
      : [{ key, kind, id, tag: "Achievement", name: def.name, detail: def.how }];
  });
}

/** The name of an unlocked style or upgrade, or null for one the game doesn't know. */
function unlockName(id: string): string | null {
  if (hasStyle(id)) return styleOf(id).name;
  return GAME_CONTENT.has(id) ? GAME_CONTENT.get(id).name : null;
}

/** The most names the summary lists of each kind. */
export const SUMMARY_NAMES = 4;

/** What the run at the oche earned the player, for its summary: a line for each kind, or none. */
export function earnedInRun({ profile, run }: HudProgressInput): HudStatGroup["rows"] {
  const line = (label: string, names: readonly string[]) => {
    if (names.length === 0) return [];
    const more = names.length - SUMMARY_NAMES;
    const shown = more > 0 ? [...names.slice(0, SUMMARY_NAMES), `and ${more} more`] : names;
    // Some names have a comma of their own.
    return [{ label, value: shown.join(" · ") }];
  };
  const ids = (list: Profile["unlocks"]): string[] =>
    list.filter((e) => e.run === run).map((e) => e.id);
  return [
    ...line(
      "Unlocked",
      ids(profile.unlocks).flatMap((id) => unlockName(id) ?? []),
    ),
    ...line(
      "Achieved",
      ids(profile.achievements).flatMap((id) => {
        const def = ACHIEVEMENTS.find((a) => a.id === id);
        return def === undefined ? [] : [def.name];
      }),
    ),
  ];
}
