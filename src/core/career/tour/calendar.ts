import { matchLength } from "./lengths";
import type { EventId, EventKind, EventPlan, RoundPlan } from "./types";

/**
 * The season: every event with its week, days, rounds and prize money. It is the same every year
 * and follows from the season's number alone, so a world saves only the events' IDs.
 *
 * Within a week the floor events are on Monday and Tuesday, qualifiers on Monday or Wednesday, the
 * invitational on Thursday, and the big events, the series and the opens towards the weekend. So
 * somebody can play several in a week, and only the weekend's events are in each other's way.
 */

export const WEEKS = 52;

const [MON, TUE, WED, THU, FRI, SAT, SUN] = [0, 1, 2, 3, 4, 5, 6] as const;

/** Weeks through all seasons, so that two years are 104 of them. */
export function weekIndex(season: number, week: number): number {
  return season * WEEKS + week - 1;
}

/** The season and week of a `weekIndex`. */
export function weekOf(index: number): { readonly season: number; readonly week: number } {
  const season = Math.floor(index / WEEKS);
  return { season, week: index - season * WEEKS + 1 };
}

const FLOOR_WEEKS = [6, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25, 27, 31, 33, 35, 37, 39];
const CONTINENTAL_WEEKS = [8, 12, 14, 16, 18, 20, 22, 24, 26, 28, 32, 34, 36, 38, 40];
const CHALLENGE_WEEKS = [3, 9, 15, 21, 27, 33, 37, 42];
const NEXT_WEEKS = [5, 11, 17, 23, 29, 35, 39, 44];
const THURSDAY_WEEKS = [5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21];
/** The league begins in autumn, so the first of these is in the middle of the list below. */
export const PUB_AUTUMN = [38, 39, 41, 42, 44, 45, 47, 48];
export const PUB_SPRING = [3, 4, 6, 7, 9, 10];

const OPENS =
  "Harbour Railway Miners' Millstone Lantern Old-Bridge Haystack Boathouse Market Foundry Quayside Weavers' Cornmill Lighthouse Greyhound Signal-Box Orchard Bandstand Canal Slate Windmill Ferry Tannery Steelworks Moorland Brickyard Riverside Allotment Pithead Carnival Turnpike Regatta Dockers' Hopfield Saltmarsh Viaduct Drovers' Copper Fishwives' Limekiln Shepherds' Bonfire Coalyard Toffee Fogbound Snowdrop Yuletide"
    .split(" ")
    .map((word) => word.replace("-", " "));

function roundName(playersLeft: number): string {
  if (playersLeft === 2) return "Final";
  if (playersLeft === 4) return "Semi-finals";
  if (playersLeft === 8) return "Quarter-finals";
  return `Last ${playersLeft}`;
}

type Draft = Omit<EventPlan, "id" | "season" | "rounds"> & {
  readonly key: string;
  /** Names of the rounds, with their day, and their week where the event takes several. */
  readonly when: readonly (readonly [name: string, day: number, week?: number])[];
  /** What the losers of each round get, the final last. */
  readonly losers: readonly number[];
};

/** A plain knockout of `size` down to the final, with a day for each round. */
const knockout = (size: number, days: readonly number[]): Draft["when"] =>
  days.map((day, i) => [roundName(size / 2 ** i), day]);

const NO_MONEY = { winner: 0, total: 0, ranking: false, stage: false } as const;
const DAY = { ranking: true, stage: false } as const;
const MAJOR = { ranking: true, stage: true } as const;

const nn = (n: number): string => String(n).padStart(2, "0");

function qualifier(
  feeds: string,
  name: string,
  week: number,
  day: number,
  size: number,
  places: number,
  losers: readonly number[],
  total = 0,
): Draft {
  return {
    ...NO_MONEY,
    ranking: total > 0,
    key: `${feeds}-qualifier`,
    kind: "qualifier",
    name: `${name}: Qualifier`,
    week,
    size,
    when: losers.map((_, i) => [`Qualifying round ${i + 1}`, day]),
    losers,
    total,
    feeds,
    places,
  };
}

/** A season without the season's number: events in no order yet. */
function drafts(): Draft[] {
  const list: Draft[] = [];

  for (let n = 1; n <= 3; n++) {
    list.push({
      ...NO_MONEY,
      key: `school-first-${n}`,
      kind: "school-first",
      name: `Card School: First Stage, Day ${n}`,
      week: 1,
      size: 256,
      places: 16,
      when: [256, 128, 64, 32].map((left) => [roundName(left), FRI + n - 1]),
      losers: [0, 0, 0, 0],
    });
  }
  for (let n = 1; n <= 4; n++) {
    list.push({
      ...NO_MONEY,
      key: `school-final-${n}`,
      kind: "school-final",
      name: `Card School: Final Stage, Day ${n}`,
      week: 2,
      size: 128,
      when: knockout(128, new Array(7).fill(THU + n - 1)),
      losers: new Array(7).fill(0),
    });
  }

  FLOOR_WEEKS.forEach((week, trip) => {
    for (const day of [MON, TUE]) {
      const n = 2 * trip + day + 1;
      list.push({
        ...DAY,
        key: `floor-${nn(n)}`,
        kind: "floor",
        name: `Floor Event ${n}`,
        week,
        size: 128,
        when: knockout(128, new Array(7).fill(day)),
        losers: [0, 1250, 2000, 3000, 4000, 6500, 10_000],
        winner: 15_000,
        total: 150_000,
      });
    }
  });

  CONTINENTAL_WEEKS.forEach((week, i) => {
    const key = `continental-${nn(i + 1)}`;
    const name = `Passport Tour ${i + 1}`;
    list.push(qualifier(key, name, week, WED, 128, 16, [0, 0, 0]));
    list.push({
      ...MAJOR,
      key,
      kind: "continental",
      name,
      week,
      size: 48,
      when: [["Last 48", FRI], ...knockout(32, [SAT, SUN, SUN, SUN, SUN])],
      losers: [2000, 3500, 5000, 8000, 10_000, 15_000],
      winner: 35_000,
      total: 230_000,
    });
  });

  for (const [weeks, kind, name, size, losers, winner, total] of [
    [
      CHALLENGE_WEEKS,
      "challenge",
      "Chalkboard Series",
      128,
      [0, 75, 150, 300, 500, 900, 1500],
      2500,
      15_000,
    ],
    [NEXT_WEEKS, "next", "Fledgling Series", 64, [0, 75, 150, 300, 500, 900], 1500, 7000],
  ] as const) {
    weeks.forEach((week, trip) => {
      for (const day of [FRI, SAT, SUN]) {
        const n = 3 * trip + day - FRI + 1;
        list.push({
          key: `${kind}-${nn(n)}`,
          kind,
          name: `${name} ${n}`,
          week,
          size,
          when: knockout(size, new Array(losers.length).fill(day)),
          losers,
          winner,
          total,
          ranking: false,
          stage: false,
        });
      }
    });
  }

  list.push(
    qualifier("winter-masters", "The Winter Masters", 4, MON, 104, 8, [0, 0, 2000, 3500], 60_000),
    {
      ...MAJOR,
      key: "winter-masters",
      kind: "winter-masters",
      name: "The Winter Masters",
      week: 4,
      size: 32,
      when: knockout(32, [THU, FRI, SAT, SUN, SUN]),
      losers: [5000, 10_000, 17_500, 30_000, 50_000],
      winner: 100_000,
      total: 440_000,
    },
    {
      ...MAJOR,
      key: "open-draw",
      kind: "open-draw",
      name: "The Open Draw",
      week: 10,
      size: 160,
      when: [
        ["Last 160", FRI],
        ["Last 128", FRI],
        ["Last 96", FRI],
        ...knockout(64, [FRI, SAT, SAT, SUN, SUN, SUN]),
      ],
      losers: [0, 1250, 2000, 3000, 7500, 12_500, 20_000, 35_000, 60_000],
      winner: 120_000,
      total: 750_000,
    },
    {
      ...MAJOR,
      key: "seaside",
      kind: "seaside",
      name: "The Seaside Classic",
      week: 30,
      size: 32,
      when: knockout(32, [THU, FRI, SAT, SUN, SUN]),
      losers: [12_500, 22_500, 35_000, 65_000, 125_000],
      winner: 225_000,
      total: 1_000_000,
    },
    {
      ...MAJOR,
      key: "double-in",
      kind: "double-in",
      name: "The Double-In",
      week: 41,
      size: 32,
      when: knockout(32, [THU, FRI, SAT, SUN, SUN]),
      losers: [7500, 20_000, 35_000, 50_000, 80_000],
      winner: 150_000,
      total: 750_000,
    },
    {
      ...MAJOR,
      key: "continental-finals",
      kind: "continental-finals",
      name: "The Passport Finals",
      week: 43,
      size: 32,
      when: knockout(32, [THU, FRI, SAT, SUN, SUN]),
      losers: [7500, 20_000, 35_000, 50_000, 80_000],
      winner: 150_000,
      total: 750_000,
    },
    qualifier("groups", "The Group of Four", 46, MON, 96, 8, [0, 0, 0, 0]),
    {
      ...MAJOR,
      key: "groups",
      kind: "groups",
      name: "The Group of Four",
      week: 46,
      size: 32,
      when: [
        ["Group stage 1", THU],
        ["Group stage 2", THU],
        ["Group stage 3", FRI],
        ...knockout(16, [SAT, SAT, SUN, SUN]),
      ],
      losers: [0, 0, 0, 20_000, 35_000, 60_000, 100_000],
      winner: 200_000,
      total: 1_000_000,
    },
    {
      ...MAJOR,
      key: "floor-finals",
      kind: "floor-finals",
      name: "The Floor Finals",
      week: 48,
      size: 64,
      when: knockout(64, [FRI, FRI, SAT, SAT, SUN, SUN]),
      losers: [4000, 7000, 15_000, 27_500, 40_000, 70_000],
      winner: 130_000,
      total: 750_000,
    },
    qualifier("world", "The World Championship", 49, MON, 192, 48, [0, 0]),
    {
      ...MAJOR,
      key: "world",
      kind: "world",
      name: "The World Championship",
      week: 50,
      size: 128,
      when: [
        ["Last 128", TUE, 0],
        ["Last 64", SAT, 0],
        ["Last 32", TUE, 1],
        ["Last 16", SAT, 1],
        ["Quarter-finals", TUE, 2],
        ["Semi-finals", THU, 2],
        ["Final", SAT, 2],
      ],
      losers: [15_000, 25_000, 35_000, 60_000, 100_000, 200_000, 400_000],
      winner: 1_000_000,
      total: 5_000_000,
    },
  );

  THURSDAY_WEEKS.forEach((week, i) => {
    list.push({
      key: `thursday-${nn(i + 1)}`,
      kind: "thursday",
      name: `The Thursday Eight: Night ${i + 1}`,
      week,
      size: 8,
      when: knockout(8, [THU, THU, THU]),
      losers: [0, 0, 0],
      winner: 10_000,
      total: 10_000,
      ranking: false,
      stage: true,
    });
  });
  list.push({
    key: "thursday-final",
    kind: "thursday-final",
    name: "The Thursday Eight: Last Night",
    week: 22,
    size: 4,
    when: knockout(4, [THU, THU]),
    losers: [85_000, 125_000],
    winner: 275_000,
    // With what places 5 to 8 of the table get.
    total: 840_000,
    ranking: false,
    stage: true,
  });

  for (const week of [...PUB_SPRING, ...PUB_AUTUMN]) {
    list.push({
      ...NO_MONEY,
      key: `pub-${nn(week)}`,
      kind: "pub",
      name: "Pub League",
      week,
      size: 32,
      when: [["League night", TUE]],
      losers: [0],
    });
  }

  const series = new Set([...CHALLENGE_WEEKS, ...NEXT_WEEKS]);
  for (let week = 3, n = 0; week <= 49; week++, n++) {
    const size = series.has(week) ? 32 : week % 4 === 0 ? 128 : 64;
    const money = OPEN_MONEY[size];
    list.push({
      key: `open-${nn(week)}`,
      kind: "open",
      name: `${OPENS[n]} Open`,
      week,
      size,
      when: knockout(
        size,
        money.losers.map((_, i) => (size === 128 && i > 2 ? SUN : SAT)),
      ),
      ...money,
      ranking: false,
      stage: false,
    });
  }
  return list;
}

const OPEN_MONEY = {
  32: { losers: [0, 0, 0, 50, 100], winner: 200, total: 400 },
  64: { losers: [0, 0, 0, 50, 100, 200], winner: 400, total: 1000 },
  128: { losers: [0, 0, 0, 50, 100, 250, 500], winner: 1000, total: 2800 },
} as const;

/** Who is served first on the same day: the bigger event. */
const ORDER: readonly EventKind[] = [
  "world",
  "groups",
  "seaside",
  "double-in",
  "continental-finals",
  "floor-finals",
  "open-draw",
  "winter-masters",
  "thursday-final",
  "thursday",
  "continental",
  "qualifier",
  "floor",
  "school-final",
  "school-first",
  "challenge",
  "next",
  "open",
  "pub",
];
const rankOf = new Map(ORDER.map((kind, i) => [kind, i]));

const firstDay = (plan: Pick<EventPlan, "week" | "rounds">): number =>
  plan.week * 7 + (plan.rounds[0]?.day ?? 0);

/** All events of a season, in the order they start. */
export function calendar(season: number): readonly EventPlan[] {
  return seasonOf(season).events;
}

/** One round of one event: what a week is made of. */
export interface Session {
  readonly plan: EventPlan;
  readonly round: number;
}

interface Season {
  readonly events: readonly EventPlan[];
  readonly byId: ReadonlyMap<EventId, EventPlan>;
  /** By week from 1, in the order they are played. */
  readonly sessions: readonly (readonly Session[])[];
}

const seasons = new Map<number, Season>();

function seasonOf(season: number): Season {
  const known = seasons.get(season);
  if (known !== undefined) return known;
  const made = makeSeason(season);
  // A look-up only: any season can be made again.
  if (seasons.size > 8) seasons.clear();
  seasons.set(season, made);
  return made;
}

/**
 * What an event paid, as a share of what it pays in the career's own seasons. The two before it
 * still have the smaller purses of real years past, so the rankings a career starts with are as
 * high as the real ones, and rise in its first two seasons. Only ranking events had smaller ones.
 */
export function purseOf({ season, kind, ranking }: Pick<EventPlan, "season" | "kind" | "ranking">) {
  if (season > 0 || !ranking) return 1;
  if (kind === "world") return season === 0 ? 1 : 0.5;
  return 0.8;
}

function makeSeason(season: number): Season {
  const events = drafts()
    .map(({ key, when, losers, feeds, ...plan }): EventPlan => {
      const purse = purseOf({ ...plan, season });
      const rounds = when.map(
        ([name, day, week = 0], i): RoundPlan => ({
          name,
          week,
          day,
          length: matchLength(plan.kind, i, when.length),
          loser: purse * (losers[i] ?? 0),
        }),
      );
      const target = feeds === undefined ? {} : { feeds: `${season}:${feeds}` };
      return {
        ...plan,
        ...target,
        id: `${season}:${key}`,
        season,
        rounds,
        winner: purse * plan.winner,
        total: purse * plan.total,
      };
    })
    .sort(
      (a, b) => firstDay(a) - firstDay(b) || (rankOf.get(a.kind) ?? 0) - (rankOf.get(b.kind) ?? 0),
    );
  const sessions: Session[][] = Array.from({ length: WEEKS + 1 }, () => []);
  for (const plan of events) {
    for (const [round, r] of plan.rounds.entries()) {
      sessions[plan.week + r.week]?.push({ plan, round });
    }
  }
  for (const week of sessions) {
    // Sorting keeps the order of what is equal: the event served first, and its rounds in a row.
    week.sort((a, b) => dayOf(a) - dayOf(b));
  }
  return { events, byId: new Map(events.map((e) => [e.id, e])), sessions };
}

const dayOf = ({ plan, round }: Session): number => plan.rounds[round]?.day ?? 0;

/** The sessions of a week in the order they are played. */
export function sessionsOf(season: number, week: number): readonly Session[] {
  return seasonOf(season).sessions[week] ?? [];
}

/** An event by its ID. Throws for one no season has. */
export function planOf(id: EventId): EventPlan {
  const season = Number(id.slice(0, id.indexOf(":")));
  const plan = Number.isInteger(season) ? seasonOf(season).byId.get(id) : undefined;
  if (plan === undefined) throw new RangeError(`no event ${id}`);
  return plan;
}

/**
 * The season of an event's ID, and the same event of season 1. Null for an ID no season has. For
 * IDs from outside: unlike `planOf` it never works out a season, however many it is asked about.
 */
export function eventOf(id: string): { readonly season: number; readonly like: EventPlan } | null {
  const [, season, key] = /^(0|-?[1-9]\d{0,3}):(.+)$/.exec(id) ?? [];
  const like = seasonOf(1).byId.get(`1:${key}`);
  return like === undefined ? null : { season: Number(season), like };
}

/** The kinds that are only for people without a card. */
export const WITHOUT_CARD: ReadonlySet<EventKind> = new Set([
  "pub",
  "open",
  "challenge",
  "next",
  "school-first",
  "school-final",
]);

/** The days an event takes, counted through its season. As many as it takes slots of a week. */
export function daysOf(plan: EventPlan): readonly number[] {
  return [...new Set(plan.rounds.map((r) => (plan.week + r.week) * 7 + r.day))];
}

/** Whether two events of a season have a day in common. */
export function sameDays(a: EventPlan, b: EventPlan): boolean {
  if (a.season !== b.season) return false;
  const days = new Set(daysOf(a));
  return daysOf(b).some((day) => days.has(day));
}

/**
 * Events that are entered and left together: the days of the School, the nights of the
 * invitational. Null for one that stands alone.
 */
export function groupOf(plan: EventPlan): string | null {
  if (plan.kind === "school-first" || plan.kind === "school-final") return "school";
  if (plan.kind === "thursday" || plan.kind === "thursday-final") return "thursday";
  return null;
}
