import type {
  DrawRound,
  EventDraw,
  EventKind,
  EventPlan,
  MatchLength,
  RoundPlan,
  TourMatch,
} from "../../core/career/tour/types";
import type { Person, PersonId } from "../../core/career/world/types";
import type { Rng } from "../../core/rng";

/** A made-up calendar and made-up draws for the test scenarios of the career's screens. */

interface Shape {
  readonly names: readonly string[];
  /** What losing each round pays, the first round first, and what winning pays. */
  readonly pays: readonly number[];
  readonly winner: number;
  readonly lengths: readonly MatchLength[];
  /** The days the rounds are on. */
  readonly days: readonly number[];
  readonly size: number;
  readonly total: number;
  readonly ranking?: false;
  readonly stage?: true;
}

const ROUNDS = ["Last 128", "Last 64", "Last 32", "Last 16", "Quarter-finals", "Semi-finals", "Final"];
const best = (n: number): MatchLength => ({ legs: (n + 1) / 2 });
const sets = (n: number): MatchLength => ({ sets: n, legs: 3 });

const FLOOR: Shape = {
  names: ROUNDS,
  pays: [0, 1250, 2000, 3000, 4000, 6500, 10_000],
  winner: 15_000,
  lengths: [...Array(6).fill(best(11)), best(15)],
  days: Array(7).fill(4),
  size: 128,
  total: 150_000,
};

function stage(
  pays: readonly number[],
  winner: number,
  lengths: readonly MatchLength[],
  days: readonly number[],
  size: number,
  total: number,
): Shape {
  return {
    names: size === 48 ? ["Last 48", ...ROUNDS.slice(2)] : ROUNDS.slice(ROUNDS.length - pays.length),
    pays,
    winner,
    lengths,
    days,
    size,
    total,
    stage: true,
  };
}

const CONTINENTAL = stage(
  [2000, 3500, 5000, 8000, 10_000, 15_000],
  35_000,
  [best(11), best(11), best(11), best(11), best(13), best(15)],
  [4, 5, 5, 6, 6, 6],
  48,
  230_000,
);

const MAJOR32 = (pays: readonly number[], winner: number, total: number): Shape =>
  stage(pays, winner, [best(11), best(19), best(19), best(21), best(21)], [3, 4, 5, 6, 6], 32, total);

function plan(
  season: number,
  kind: EventKind,
  key: string,
  name: string,
  week: number,
  shape: Shape,
  day = 0,
): EventPlan {
  return {
    id: `${season}:${key}`,
    kind,
    name,
    season,
    week,
    rounds: shape.names.map(
      (round, i): RoundPlan => ({
        name: round,
        week: kind === "world" ? Math.floor(i / 3) : 0,
        day: (shape.days[i] ?? 0) + day,
        length: shape.lengths[i] ?? best(11),
        loser: shape.pays[i] ?? 0,
      }),
    ),
    size: shape.size,
    winner: shape.winner,
    total: shape.total,
    ranking: shape.ranking ?? true,
    stage: shape.stage ?? false,
  };
}

const SMALL: Shape = {
  ...FLOOR,
  names: ROUNDS.slice(1),
  pays: [0, 100, 200, 300, 500, 1000],
  winner: 2500,
  lengths: Array(6).fill(best(9)),
  days: Array(6).fill(5),
  size: 64,
  total: 15_000,
  ranking: false,
};

const OPEN: Shape = {
  ...SMALL,
  names: ROUNDS.slice(2),
  pays: [0, 0, 40, 80, 150],
  winner: 400,
  lengths: Array(5).fill(best(5)),
  days: Array(5).fill(6),
  size: 32,
  total: 1030,
};

/** A season of the made-up tour. */
export function seasonOf(season: number): readonly EventPlan[] {
  const events: EventPlan[] = [];
  const two = (n: number): string => String(n).padStart(2, "0");
  // Seventeen trips of two Floor Events, on Friday and Saturday.
  [6, 8, 11, 14, 16, 18, 20, 22, 24, 26, 32, 34, 36, 38, 40, 42, 43].forEach((week, trip) => {
    for (const second of [0, 1]) {
      const n = trip * 2 + second + 1;
      events.push(
        plan(season, "floor", `floor-${two(n)}`, `Floor Event ${n}`, week, FLOOR, second),
      );
    }
  });
  [7, 9, 13, 15, 17, 19, 21, 23, 25, 27, 33, 35, 37, 39, 41].forEach((week, i) => {
    events.push(
      plan(season, "continental", `cont-${two(i + 1)}`, `Continental ${i + 1}`, week, CONTINENTAL),
    );
  });
  [5, 10, 15, 21, 28, 34, 40, 44].forEach((week, i) => {
    events.push(
      plan(season, "challenge", `chal-${two(i + 1)}`, `Challenge Series ${i + 1}`, week, SMALL),
      plan(season, "next", `next-${two(i + 1)}`, `Next Series ${i + 1}`, week, SMALL, 1),
    );
  });
  [4, 12, 19, 26, 31, 37, 46].forEach((week, i) => {
    const name = ["Cellar", "Harbour", "Station", "Mill", "Market", "Bridge", "Lantern"][i] ?? "";
    events.push(plan(season, "open", `open-${two(i + 1)}`, `${name} Open`, week, OPEN));
  });
  const masters = MAJOR32([5000, 10_000, 17_500, 30_000, 50_000], 100_000, 500_000);
  const seaside = MAJOR32([12_500, 22_500, 35_000, 65_000, 125_000], 225_000, 1_000_000);
  const seventy = MAJOR32([7500, 20_000, 35_000, 50_000, 80_000], 150_000, 750_000);
  const doubleIn = {
    ...seventy,
    lengths: [2, 3, 3, 5, 6].map((n): MatchLength => ({ ...sets(n), doubleIn: true })),
  };
  events.push(
    plan(season, "winter-masters", "winter-masters", "The Winter Masters", 5, masters),
    plan(season, "open-draw", "open-draw", "The Open Draw", 10, {
      ...FLOOR,
      pays: [0, 3000, 7500, 12_500, 20_000, 35_000, 60_000],
      winner: 120_000,
      total: 750_000,
      days: [4, 4, 5, 5, 6, 6, 6],
      stage: true,
    }),
    plan(season, "thursday", "thursday-01", "The Thursday Eight, night 1", 6, {
      ...OPEN,
      names: ["The night"],
      pays: [0],
      winner: 0,
      total: 0,
      days: [3],
      lengths: [best(11)],
      size: 8,
      stage: true,
    }),
    plan(season, "seaside", "seaside", "The Seaside Matchplay", 29, seaside),
    plan(season, "double-in", "double-in", "The Double-In", 41, doubleIn),
    plan(season, "continental-finals", "cont-finals", "The Continental Finals", 44, seventy),
    plan(season, "groups", "groups", "The Group of Four", 46, {
      ...seaside,
      names: ["Group stage 1", "Group stage 2", "Group stage 3", ...ROUNDS.slice(3)],
      pays: [0, 0, 0, 20_000, 35_000, 60_000, 100_000],
      winner: 200_000,
      lengths: [best(9), best(9), best(9), best(19), best(31), best(31), best(31)],
      days: [0, 1, 2, 3, 4, 5, 6],
    }),
    plan(season, "floor-finals", "floor-finals", "The Floor Finals", 47, {
      ...FLOOR,
      names: ROUNDS.slice(1),
      pays: [4000, 7000, 15_000, 27_500, 40_000, 70_000],
      winner: 130_000,
      total: 750_000,
      size: 64,
      stage: true,
    }),
    plan(season, "world", "world", "The World Championship", 50, {
      ...FLOOR,
      pays: [15_000, 25_000, 35_000, 60_000, 100_000, 200_000, 400_000],
      winner: 1_000_000,
      total: 5_000_000,
      lengths: [3, 3, 4, 4, 5, 6, 7].map(sets),
      days: [3, 4, 5, 0, 2, 5, 0],
      stage: true,
    }),
  );
  return events.sort(
    (a, b) => a.week - b.week || (a.rounds[0]?.day ?? 0) - (b.rounds[0]?.day ?? 0),
  );
}

/** How a made-up draw comes out. */
export interface DrawWish {
  readonly field: readonly PersonId[];
  readonly seeds: number;
  /** How many rounds are played. */
  readonly played: number;
  /** Somebody who wins this many matches and then loses, whoever they meet. */
  readonly who?: PersonId;
  readonly wins?: number;
}

/** Draws `plan` for `wish.field` and plays its first rounds, from everybody's averages. */
export function drawn(
  rng: Rng,
  plan: EventPlan,
  person: (id: PersonId) => Person,
  wish: DrawWish,
): EventDraw {
  const { field, seeds, played } = wish;
  const groups = plan.kind === "groups";
  const rounds: DrawRound[] = [];
  let won = 0;
  const play = (a: PersonId, b: PersonId, length: MatchLength): TourMatch => {
    const [x, y] = [person(a).average, person(b).average];
    let aWins = rng.next() < 1 / (1 + Math.exp((y - x) / 3.5));
    if (a === wish.who || b === wish.who) {
      const theirs = won < (wish.wins ?? 0);
      if (theirs) won++;
      aWins = theirs === (a === wish.who);
    }
    const to = length.sets ?? length.legs;
    const less = Math.min(to - 1, Math.floor(rng.next() * to));
    const score = aWins ? ([to, less] as const) : ([less, to] as const);
    const day = (average: number, up: boolean): number =>
      average + (rng.next() - 0.5) * 12 + (up ? 2 : -2);
    return { a, b, result: { score, legs: score, averages: [day(x, aWins), day(y, !aWins)] } };
  };
  const winner = ({ a, b, result }: TourMatch): PersonId | null =>
    result === null ? null : result.score[0] > result.score[1] ? a : b;

  let coming: (PersonId | null)[];
  let start = 0;
  if (groups) {
    // Everybody meets everybody in groups of four. The two with the most wins go on.
    const wins = new Map<PersonId, number>();
    for (const pairs of [
      [0, 3, 1, 2],
      [0, 2, 3, 1],
      [0, 1, 2, 3],
    ] as const) {
      const matches: TourMatch[] = [];
      for (let g = 0; g < field.length; g += 4) {
        const at = (i: number): PersonId => field[g + i] as PersonId;
        matches.push(play(at(pairs[0]), at(pairs[1]), best(9)));
        matches.push(play(at(pairs[2]), at(pairs[3]), best(9)));
      }
      for (const m of matches) {
        const w = winner(m);
        if (w !== null) wins.set(w, (wins.get(w) ?? 0) + 1);
      }
      rounds.push({ kind: "group", matches });
    }
    coming = [];
    for (let g = 0; g < field.length; g += 4) {
      const four = field.slice(g, g + 4).sort((a, b) => (wins.get(b) ?? 0) - (wins.get(a) ?? 0));
      coming.push(four[0] ?? null, four[1] ?? null);
    }
    start = 3;
  } else {
    coming = bracket(rng, field, seeds, plan);
  }
  // Where the seeds begin in the second round, the first is as wide as it.
  const waiting = !groups && field.length === 48 ? field.slice(0, 16) : null;
  for (let r = start; r < Math.max(played, start + 1); r++) {
    const length = plan.rounds[r]?.length ?? best(11);
    const matches: TourMatch[] = [];
    for (let i = 0; i < coming.length; i += 2) {
      const [a, b] = [coming[i] ?? null, coming[i + 1] ?? null];
      matches.push(
        r < played && a !== null && b !== null ? play(a, b, length) : { a, b, result: null },
      );
    }
    rounds.push({ kind: "tree", matches });
    coming = matches.map(winner);
    if (r === start && waiting !== null) {
      const order = seedOrder(16);
      coming = coming.flatMap((id, i) => [waiting[(order[i] ?? 1) - 1] ?? null, id]);
    }
  }
  if (coming.length > 1 && coming.every((id) => id !== null)) {
    rounds.push({
      kind: "tree",
      matches: Array.from({ length: coming.length / 2 }, (_, i) => ({
        a: coming[i * 2] ?? null,
        b: coming[i * 2 + 1] ?? null,
        result: null,
      })),
    });
  }
  return { id: plan.id, kind: plan.kind, field, seeds, rounds };
}

/** The first round from the top: the seeds apart, the others where the draw puts them. */
function bracket(
  rng: Rng,
  field: readonly PersonId[],
  seeds: number,
  plan: EventPlan,
): (PersonId | null)[] {
  if (field.length === 48) return shuffled(rng, field.slice(16));
  const size = plan.size;
  const rest = shuffled(rng, field.slice(seeds));
  const order = seedOrder(size / 2);
  return order.flatMap((seed) => [
    seed <= seeds ? (field[seed - 1] ?? null) : (rest.pop() ?? null),
    rest.pop() ?? null,
  ]);
}

/** Where the seeds stand from the top, so the best meet last: 1, 8, 5, 4, ... */
function seedOrder(places: number): readonly number[] {
  let order = [1];
  while (order.length < places) {
    const next = order.length * 2 + 1;
    order = order.flatMap((seed) => [seed, next - seed]);
  }
  return order;
}

function shuffled<T>(rng: Rng, from: readonly T[]): T[] {
  const out = [...from];
  for (let i = out.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}
