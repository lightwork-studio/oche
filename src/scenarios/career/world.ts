import { calendar, planOf, weekIndex } from "../../core/career/tour/calendar";
import type { EventDraw, EventKind, EventPlan } from "../../core/career/tour/types";
import type { MatchLine } from "../../core/career/types";
import { createPeople } from "../../core/career/world/people";
import { typicalFinishing } from "../../core/career/world/strength";
import {
  type EventResult,
  type Person,
  type PersonId,
  type PubLeague,
  type Title,
  WORLD_VERSION,
  type World,
} from "../../core/career/world/types";
import { createRng } from "../../core/rng";
import { drawn, paymentsOf, winnerOf } from "./events";

/**
 * A made-up world for the test scenarios of the career's screens: the real people and the real
 * calendar, with two seasons and a bit rolled in one go. Only what the screens show is in it.
 */
export interface SampleWorld {
  readonly world: World;
  /** The player's matches, oldest first, with those of the seasons before. */
  readonly matches: readonly MatchLine[];
}

export interface WorldWish {
  readonly seed: string;
  /** The season and week it stops at, before the week's events. */
  readonly season: number;
  readonly week: number;
  readonly player: Pick<
    Person,
    "first" | "last" | "nickname" | "country" | "age" | "average" | "nerve"
  >;
  /** The season the player won their card in, or null. */
  readonly card: number | null;
}

const FIELDS: Readonly<Partial<Record<EventKind, { size: number; seeds: number; from: number }>>> =
  {
    // The strongest `from` have a chance of a place.
    floor: { size: 128, seeds: 32, from: 128 },
    continental: { size: 48, seeds: 16, from: 90 },
    "winter-masters": { size: 32, seeds: 16, from: 44 },
    "open-draw": { size: 160, seeds: 0, from: 160 },
    seaside: { size: 32, seeds: 16, from: 40 },
    "double-in": { size: 32, seeds: 16, from: 40 },
    "continental-finals": { size: 32, seeds: 16, from: 44 },
    groups: { size: 32, seeds: 8, from: 44 },
    "floor-finals": { size: 64, seeds: 32, from: 80 },
    world: { size: 128, seeds: 32, from: 150 },
    challenge: { size: 128, seeds: 0, from: 170 },
    next: { size: 64, seeds: 0, from: 64 },
    open: { size: 0, seeds: 0, from: 0 },
  };

/** What the player gets out of the events of this season, so the screens have something to show. */
const WINS: Readonly<Record<string, number>> = {
  "floor-01": 1,
  "floor-02": 0,
  "floor-03": 3,
  "floor-04": 1,
  "floor-05": 2,
  "floor-06": 4,
  "continental-01": 2,
};

export function sampleWorld(wish: WorldWish): SampleWorld {
  const { seed, season, week } = wish;
  const { people: others, nextId } = createPeople(seed);
  const byAverage = [...others].sort((a, b) => b.average - a.average);
  const cards = new Set(byAverage.slice(0, wish.card === null ? 128 : 127).map((p) => p.id));
  const you: PersonId = nextId;
  const player: Person = {
    id: you,
    ...wish.player,
    finishing: typicalFinishing(wish.player.average),
    talent: wish.player.average,
    form: 1.5,
    style: "steady",
    double: 16,
    card: wish.card === null ? null : { since: wish.card, until: wish.card + 1 },
    retired: null,
    earned: 0,
    seasons: [],
  };
  const start: readonly Person[] = [
    ...others.map((p) =>
      cards.has(p.id) ? { ...p, card: { since: -(p.id % 7), until: season + (p.id % 2) } } : p,
    ),
    player,
  ];
  const known = new Map(start.map((p) => [p.id, p]));
  const person = (id: PersonId): Person => {
    const p = known.get(id);
    if (p === undefined) throw new RangeError(`no person ${id}`);
    return p;
  };

  const results: EventResult[] = [];
  const draws: EventDraw[] = [];
  const matches: MatchLine[] = [];
  const now = weekIndex(season, week);
  for (const plan of [season - 2, season - 1, season].flatMap((s) => calendar(s))) {
    const at = plan.week + (plan.rounds.at(-1)?.week ?? 0);
    if (weekIndex(plan.season, at) >= now || weekIndex(plan.season, at) < now - 105) continue;
    const field = fieldOf(plan, start, you, seed);
    if (field === null) continue;
    const key = plan.id.slice(plan.id.indexOf(":") + 1);
    const wins = plan.season === season ? WINS[key] : undefined;
    const draw = drawn(createRng(`${seed}|${plan.id}`), plan, person, {
      field,
      seeds: FIELDS[plan.kind]?.seeds ?? 0,
      ...(wins === undefined ? {} : { who: you, wins }),
    });
    const final = draw.rounds.at(-1)?.matches[0];
    const winner = final === undefined ? null : winnerOf(final);
    results.push({
      id: plan.id,
      kind: plan.kind,
      at: weekIndex(plan.season, at),
      winner,
      finalist: (winner === final?.a ? final?.b : final?.a) ?? null,
      through: [],
      payments: paymentsOf(plan, draw),
    });
    const stays =
      weekIndex(plan.season, at) > now - 6 || (plan.stage && plan.season === season - 1);
    if (stays && (plan.stage || plan.season === season)) draws.push(draw);
    matches.push(...linesOf(plan, draw, you));
  }
  const earned = new Map<PersonId, Map<number, number>>();
  for (const { id, payments } of results) {
    const s = planOf(id).season;
    for (const [who, amount] of payments) {
      const mine = earned.get(who) ?? new Map<number, number>();
      mine.set(s, (mine.get(s) ?? 0) + amount);
      earned.set(who, mine);
    }
  }
  const people = start.map((p): Person => {
    const mine = earned.get(p.id) ?? new Map<number, number>();
    const all = [...mine.values()].reduce((a, b) => a + b, 0);
    return {
      ...p,
      earned: all * (p.id === you ? 1 : 1 + (p.age % 9) / 3),
      seasons:
        p.card === null
          ? []
          : [season - 2, season - 1]
              .filter((s) => s >= 1 || p.id !== you)
              .map((s) => ({
                season: s,
                average: p.average - (season - s) * 0.5 + (p.id % 5) / 5,
                place: Math.max(1, byAverage.indexOf(p) + 1 + ((p.id * s) % 9) - 4),
                earned: mine.get(s) ?? 0,
                titles: results.filter((r) => r.winner === p.id && planOf(r.id).season === s)
                  .length,
              })),
    };
  });
  return {
    world: {
      version: WORLD_VERSION,
      seed,
      season,
      week,
      session: 0,
      people,
      nextId: nextId + 1,
      playerId: you,
      entries: [],
      running: [],
      due: null,
      draws: draws.slice(-24),
      results,
      titles: titlesOf(results),
      school: { first: [], final: [] },
      thursday: [],
      pub: pubOf(others, you, season),
    },
    matches,
  };
}

/** Who plays an event, the strongest first, or null for one the sample leaves out. */
export function fieldOf(
  plan: EventPlan,
  people: readonly Person[],
  you: PersonId,
  seed: string,
): readonly PersonId[] | null {
  const shape = FIELDS[plan.kind];
  if (shape === undefined || shape.size === 0) return null;
  const rng = createRng(`${seed}|field|${plan.id}`);
  const may = people.filter((p) => {
    if (plan.kind === "floor") return p.card !== null;
    if (plan.kind === "challenge") return p.card === null;
    if (plan.kind === "next") return p.age <= 24;
    return true;
  });
  const strongest = may.sort((a, b) => b.average - a.average).slice(0, shape.from);
  // Not the same ones every time.
  const picked = strongest
    .map((p) => ({ p, luck: p.average + rng.gaussian(0, 1.6) }))
    .sort((a, b) => b.luck - a.luck)
    .slice(0, shape.size)
    .map(({ p }) => p.id);
  const wanted =
    plan.season > 2 &&
    plan.kind === "continental" &&
    plan.id.endsWith("-01") &&
    !picked.includes(you);
  if (wanted) picked[picked.length - 1] = you;
  return picked.length === shape.size ? picked : null;
}

function titlesOf(results: readonly EventResult[]): readonly Title[] {
  return results.flatMap(({ id, kind, winner, finalist }) =>
    winner === null || finalist === null
      ? []
      : [{ season: planOf(id).season, id, kind, winner, finalist }],
  );
}

/** The player's matches in a draw. */
export function linesOf(plan: EventPlan, draw: EventDraw, you: PersonId): readonly MatchLine[] {
  return draw.rounds.flatMap(({ matches }, r) =>
    matches.flatMap(({ a, b, result }): MatchLine[] => {
      if (result === null || a === null || b === null || (a !== you && b !== you)) return [];
      const [mine, theirs] = a === you ? [0, 1] : [1, 0];
      const score = [result.score[mine] ?? 0, result.score[theirs] ?? 0] as const;
      const average = result.averages[mine] ?? 0;
      return [
        {
          season: plan.season,
          week: plan.week,
          event: plan.id,
          kind: plan.kind,
          round: plan.rounds[r]?.name ?? "",
          opponent: a === you ? b : a,
          won: score[0] > score[1],
          score,
          average,
          theirAverage: result.averages[theirs] ?? 0,
          s180: Math.max(0, Math.round((average - 84) / 4)),
          highestFinish: score[0] === 0 ? null : 40 + ((Math.round(average * 100) * 7) % 121),
          simulated: false,
        },
      ];
    }),
  );
}

const PUBS = [
  "The Crooked Billet",
  "The Slate and Pencil",
  "The Wet Whistle",
  "The Old Turnstile",
  "The Lamplighter",
  "The Three Nines",
  "The Ferry Inn",
  "The Brickmakers",
];

function pubOf(people: readonly Person[], you: PersonId, season: number): PubLeague {
  const weak = [...people].sort((a, b) => a.average - b.average).map((p) => p.id);
  return {
    season,
    champions: null,
    teams: PUBS.map((name, i) => {
      const won = [3, 4, 2, 3, 1, 2, 0, 1][i] ?? 0;
      const drawn = [1, 0, 1, 0, 2, 0, 1, 1][i] ?? 0;
      return {
        name,
        members: i === 0 ? [you, ...weak.slice(0, 3)] : weak.slice(i * 4, i * 4 + 4),
        played: 4,
        won,
        drawn,
        for: 8 + won * 2,
        against: 24 - won * 3,
      };
    }),
  };
}
