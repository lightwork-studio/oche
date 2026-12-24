import type { DailyDay } from "../core/meta/daily";
import { compareDaily, type DailyScore } from "../core/run/daily";
import { GAME_NAME } from "./game-name";
import type { HudNoticeKind, HudUnsaved } from "./hud-model";

/**
 * What the player reads of the daily run (`core/run/daily.ts`), as plain data: the entry on the title, the
 * question about an unfinished one, its lines in the run's summary, and the page of the record book.
 * `daily-panel.ts`, `progress-panel.ts` and `hud.ts` only draw it.
 */

/** The daily run as the HUD gets it from the game (`render/daily-game.ts`). */
export interface HudDailyInput {
  /** Today, on the player's clock, as `2026-12-24`. */
  readonly day: string;
  /** The game's content version. A score of another one is shown, and marked. */
  readonly content: string;
  /** The player's tries and best of today, or null before the first. */
  readonly today: DailyDay | null;
  /** The last days played. */
  readonly days: readonly DailyDay[];
  /** The unfinished daily run, which may be another day's, or null. */
  readonly inPlay: { readonly day: string; readonly leg: number; readonly legs: number } | null;
  readonly unsaved: HudUnsaved | null;
  readonly notice: HudNoticeKind | null;
  /** Whether the daily run is the one that is on, rather than the other run. */
  readonly on: boolean;
  /** The day the player asked to play, while the game asks about an unfinished one. */
  readonly asked: string;
  /** The daily run at the oche, or null: its day, its score so far, and what is kept of that day. */
  readonly run: {
    readonly day: string;
    /** Null while no leg has ended. */
    readonly score: DailyScore | null;
    readonly kept: DailyDay | null;
    /**
     * What it still counts for: `day` is only the day's best, after the profiles of two PCs were joined, and
     * `nothing` a run from before a reset, or of a day that isn't kept any more.
     */
    readonly counts: "all" | "day" | "nothing";
  } | null;
}

/** The title's one entry for the daily run. */
export interface HudDailyEntry {
  /** The day it plays, which goes back to the game with the press. */
  readonly day: string;
  readonly name: string;
  /** The date, and how it went so far: `24 December · best 5 legs`. */
  readonly line: string;
  /** That the player's saved run is safe, or null without one. */
  readonly safe: string | null;
}

/** An unfinished daily run is in the way: go on with it, or start one. */
export interface HudDailyAsk {
  readonly kind: "daily";
  readonly title: string;
  readonly line: string;
  /** What the unfinished run doesn't count for any more, or null when it does (`dailyUncounted`). */
  readonly uncounted: string | null;
  readonly start: string;
}

/** A line of the run's summary. */
interface HudRow {
  readonly label: string;
  readonly value: string;
}

/** The record book's page of the days played. */
export interface HudDailyPage {
  readonly line: string;
  /** The latest day first. */
  readonly rows: readonly {
    readonly day: string;
    readonly best: string;
    readonly tries: string;
    /** What sets it apart, or null: its score is of an earlier version of the game. */
    readonly note: string | null;
  }[];
}

const MONTHS =
  "January February March April May June July August September October November December".split(
    " ",
  );

/** `day` as it reads: `24 December`, and with its year when that isn't `today`'s. */
export function dayName(day: string, today: string): string {
  const [year = "", month = "", date = ""] = day.split("-");
  const name = `${Number(date)} ${MONTHS[Number(month) - 1] ?? ""}`;
  return today.startsWith(`${year}-`) ? name : `${name} ${Number(year)}`;
}

/** A number as it reads: `12,345`. The same everywhere, whatever the system's language. */
export function count(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+$)/g, ",");
}

/** `line` with its numbers on the same line as the words they count, where it wraps. */
export const keepNumbers = (line: string): string =>
  line.replace(/(?<=\d) (?=[A-Za-z])| (?=\d)/g, "\u00a0");

/** What a score says of a sway that was eased. */
const EASED = "sway assist";

const legsLine = (legs: number): string => `${legs} ${legs === 1 ? "leg" : "legs"}`;

/** A score in one line, as it is compared: `5 legs, run score 8,100`. */
export function scoreLine({ won, legs, points, eased }: DailyScore): string {
  return [
    won ? "run won" : legsLine(legs),
    `run score ${count(points)}`,
    ...(eased ? [EASED] : []),
  ].join(", ");
}

/** The day's best on the title, which leaves the run score to the summary and the record book. */
function bestLine({ won, legs, eased }: DailyScore): string {
  return `${won ? "won" : `best ${legsLine(legs)}`}${eased ? `, ${EASED}` : ""}`;
}

/** The points' `rows` in the summary of a daily run (`scoreRows`), written like the day's best under them. */
export function pointsRows(rows: readonly HudRow[], { eased }: DailyScore): readonly HudRow[] {
  return rows.map(({ label, value }) => {
    const counted = value.replace(/^\d+/, (points) => count(Number(points)));
    return { label, value: eased && label === "Run score" ? `${counted}, ${EASED}` : counted };
  });
}

/** The date, where an unfinished run of it stands, and the day's best. */
export function dailyLine(
  day: string,
  inPlay: HudDailyInput["inPlay"],
  best: DailyScore | null,
): string {
  const parts = [dayName(day, day)];
  if (inPlay !== null) {
    parts.push(
      inPlay.day === day
        ? `on leg ${inPlay.leg + 1} of ${inPlay.legs}`
        : `${dayName(inPlay.day, day)}'s isn't finished`,
    );
  }
  if (best !== null) parts.push(bestLine(best));
  return parts.join(" · ");
}

export function dailyEntry(
  { day, today, inPlay }: HudDailyInput,
  savedRun: boolean,
): HudDailyEntry {
  return {
    day,
    name: "Daily run",
    line: dailyLine(day, inPlay, today?.best ?? null),
    safe: savedRun ? "Your saved run waits while you play it." : null,
  };
}

/**
 * What the player has to know of a daily run that no longer counts for all a run does, or null. `keepsScores`
 * says whether the record book is saved: while it isn't, no score is promised.
 */
export function dailyUncounted(run: HudDailyInput["run"], keepsScores: boolean): string | null {
  switch (run?.counts) {
    case "nothing":
      return "This run no longer counts, not even for the day's best.";
    case "day":
      return keepsScores ? "This run now only counts for the day's best." : null;
    default:
      return null;
  }
}

/**
 * The question about the unfinished daily run, which stands at `where`. `keepsScores` says whether the record
 * book is saved.
 */
export function dailyAsk(
  { day, asked, run }: HudDailyInput,
  where: string,
  keepsScores: boolean,
): HudDailyAsk {
  const unfinished = run?.day ?? asked;
  // Not before a leg has ended. And not once a reset has let go of it: the day's best is another run's then.
  const [score, best] = [run?.score ?? null, run?.kept?.best ?? null];
  const isKept =
    keepsScores &&
    run?.counts !== "nothing" &&
    score !== null &&
    best !== null &&
    compareDaily(best, score) >= 0;
  const kept = isKept ? " The score it got to is kept either way." : "";
  return {
    kind: "daily",
    title: "Daily run",
    line: `${dayName(unfinished, day)}: ${where}${kept}`,
    uncounted: dailyUncounted(run, keepsScores),
    start: unfinished === asked ? "Start again" : `Start ${dayName(asked, day)}'s`,
  };
}

/** What the summary of a daily run says after its own score: the day's best, and the tries. */
export function dailyRows({ run }: HudDailyInput): readonly HudRow[] {
  const kept = run?.kept ?? null;
  if (run === null || run.score === null || kept === null || kept.best === null) return [];
  // Not of a run that counts for nothing. The best it had reached before may still be the day's.
  const isBest = run.counts !== "nothing" && compareDaily(run.score, kept.best) === 0;
  return [
    { label: "Best of the day", value: isBest ? "This one" : scoreLine(kept.best) },
    { label: "Tries", value: count(kept.tries) },
  ];
}

/** The page of the days played, or null without a daily run. */
export function dailyPage({ day: today, content, days }: HudDailyInput): HudDailyPage {
  // The last played first, and then by date, since a clock that was set back mixes the two.
  const latest = [...days].reverse().sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
  return {
    line:
      latest.length === 0
        ? "One run a day, the same for everybody. You haven't played one yet: it is on the title."
        : "One run a day, the same for everybody. The legs won count first, then the run score.",
    rows: latest.map(({ day, content: played, tries, best }) => ({
      day: dayName(day, today),
      best: best === null ? "–" : sentence(scoreLine(best)),
      tries: `${count(tries)} ${tries === 1 ? "try" : "tries"}`,
      note: played === content ? null : "Earlier version of the game",
    })),
  };
}

const sentence = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * What the notices about a run's save say when it is the daily run's. `KEPT_NOTICES` have more to say while
 * the record book, which has the scores, is saved.
 */
export const DAILY_NOTICES = {
  newer: `Your daily run is from a newer version of ${GAME_NAME}. It is kept as it is, and one you play here can't be gone on with later.`,
  unreadable: "Your daily run couldn't be read. The damaged save is kept.",
  "unreadable-lost": `Your daily run couldn't be read. ${GAME_NAME} couldn't keep a copy of the damaged save.`,
  backup: "Your daily run's last save couldn't be read, so it goes on from the save before it.",
  locked: `Your daily run can't be read right now. Another program may be using it. ${GAME_NAME} keeps trying, and leaves the save as it is.`,
} as const;

const KEPT_NOTICES: Partial<Record<HudNoticeKind, string>> = {
  unreadable: "Your scores are kept too.",
  "unreadable-lost": "Your scores are kept.",
};

/** `locked` once a daily run plays all the same. */
const LOCKED_IN_RUN = `This daily run can't be gone on with later. The one before it couldn't be read, so ${GAME_NAME} leaves that as it is.`;

/** What a notice about the daily run's file says, before a run or in one. */
export function dailyNotice(
  kind: keyof typeof DAILY_NOTICES,
  inRun: boolean,
  keepsScores: boolean,
): string {
  const [text, kept] =
    kind === "locked" && inRun
      ? [LOCKED_IN_RUN, "Your score still counts."]
      : [DAILY_NOTICES[kind], KEPT_NOTICES[kind]];
  return keepsScores && kept !== undefined ? `${text} ${kept}` : text;
}

/** The question before a daily run that can't be saved. */
export function dailyLockedAsk(keepsScores: boolean): string {
  const text =
    "Your daily run can't be read right now. It is kept as it is, and a new one can't be gone on with later.";
  return keepsScores ? `${text} Its score still counts.` : text;
}

/** What the title and the pause menu say while daily runs aren't saved, by why. */
export const DAILY_NOT_SAVING: Readonly<Record<HudUnsaved, string>> = {
  newer: `Your daily run is from a newer version of ${GAME_NAME}, so it is kept as it is and one you play here isn't saved.`,
  locked:
    "Your daily run can't be read right now, so it is kept as it is and one you play here isn't saved.",
  storage: `${GAME_NAME} can't write its saves here, so the runs you play aren't kept.`,
};
