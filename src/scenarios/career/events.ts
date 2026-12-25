import type {
  DrawRound,
  EventDraw,
  EventPlan,
  MatchLength,
  TourMatch,
} from "../../core/career/tour/types";
import type { Payment, Person, PersonId } from "../../core/career/world/types";
import type { Rng } from "../../core/rng";

/** Made-up draws of the real calendar's events, for the test scenarios of the career's screens. */
export interface DrawWish {
  /** The strongest first. */
  readonly field: readonly PersonId[];
  readonly seeds: number;
  /** How many rounds are played. All of them when left out. */
  readonly played?: number;
  /** Somebody who wins this many matches and then loses, whoever they meet. */
  readonly who?: PersonId;
  readonly wins?: number;
}

type Slot = PersonId | null;

/** Draws `plan` for `wish.field` and plays its rounds, from everybody's averages. */
export function drawn(
  rng: Rng,
  plan: EventPlan,
  person: (id: PersonId) => Person,
  wish: DrawWish,
): EventDraw {
  const { field, seeds, played = plan.rounds.length } = wish;
  const rounds: DrawRound[] = [];
  let won = 0;

  const play = (a: PersonId, b: PersonId, { legs, sets }: MatchLength): TourMatch => {
    const [x, y] = [person(a).average, person(b).average];
    let aWins = rng.next() < 1 / (1 + Math.exp((y - x) / 3.5));
    if (wish.wins !== undefined && (a === wish.who || b === wish.who)) {
      const theirs = won < wish.wins;
      if (theirs) won++;
      aWins = theirs === (a === wish.who);
    }
    const to = sets ?? legs;
    const less = Math.min(to - 1, Math.floor(rng.next() * to));
    const score = aWins ? ([to, less] as const) : ([less, to] as const);
    const day = (average: number, up: boolean): number =>
      Math.round((average + (rng.next() - 0.5) * 12 + (up ? 2 : -2)) * 100) / 100;
    return { a, b, result: { score, legs: score, averages: [day(x, aWins), day(y, !aWins)] } };
  };
  /** Round `r` between those in `coming`, two by two. Without a result once `played` are over. */
  const round = (r: number, kind: DrawRound["kind"], coming: readonly Slot[]): Slot[] => {
    const length = plan.rounds[r]?.length ?? { legs: 6 };
    const matches: TourMatch[] = [];
    for (let i = 0; i < coming.length; i += 2) {
      const [a, b] = [coming[i] ?? null, coming[i + 1] ?? null];
      const on = r < played && a !== null && b !== null;
      matches.push(on ? play(a, b, length) : { a, b, result: null });
    }
    rounds.push({ kind, matches });
    return matches.map(winnerOf);
  };
  /** The rounds that are played, and the one after them, which is drawn. */
  const wanted = Math.min(plan.rounds.length, played + 1);

  let coming: Slot[] = [];
  if (plan.kind === "open-draw") {
    // The better somebody is, the later they come in.
    const waiting = [...field];
    for (let r = 0; r < wanted; r++) {
      const enter = r === 0 ? 64 : r < 4 ? 32 : 0;
      const fresh = waiting.splice(waiting.length - enter, enter);
      coming = round(r, "drawn", shuffled(rng, [...coming, ...fresh]));
    }
    return { id: plan.id, kind: plan.kind, field, seeds, rounds };
  }
  let r = 0;
  if (plan.kind === "groups") {
    coming = groupStage(field, (ids) => round(r++, "group", ids));
  } else if (field.length === 48) {
    // The seeds wait in the second round.
    const through = round(r++, "tree", shuffled(rng, field.slice(16)));
    const order = seedOrder(16);
    coming = through.flatMap((id, i) => [field[(order[i] ?? 1) - 1] ?? null, id]);
  } else {
    const rest: Slot[] = shuffled(rng, field.slice(seeds));
    coming = seedOrder(field.length / 2).flatMap((seed) => [
      seed <= seeds ? (field[seed - 1] ?? null) : (rest.pop() ?? null),
      rest.pop() ?? null,
    ]);
  }
  while (r < wanted) coming = round(r++, "tree", coming);
  return { id: plan.id, kind: plan.kind, field, seeds, rounds };
}

/** Everybody meets everybody in groups of four. The two who win the most go on. */
function groupStage(
  field: readonly PersonId[],
  round: (coming: readonly Slot[]) => readonly Slot[],
): Slot[] {
  const wins = new Map<Slot, number>();
  const groups = Array.from({ length: field.length / 4 }, (_, g) => field.slice(g * 4, g * 4 + 4));
  for (const order of [
    [0, 3, 1, 2],
    [0, 2, 3, 1],
    [0, 1, 2, 3],
  ]) {
    const winners = round(groups.flatMap((four) => order.map((i) => four[i] ?? null)));
    for (const w of winners) wins.set(w, (wins.get(w) ?? 0) + 1);
  }
  return groups.flatMap((four) =>
    [...four].sort((a, b) => (wins.get(b) ?? 0) - (wins.get(a) ?? 0)).slice(0, 2),
  );
}

export function winnerOf({ a, b, result }: TourMatch): PersonId | null {
  return result === null ? null : result.score[0] > result.score[1] ? a : b;
}

/** Who took what from a finished draw. */
export function paymentsOf(plan: EventPlan, draw: EventDraw): readonly Payment[] {
  const pays: Payment[] = [];
  draw.rounds.forEach(({ matches }, r) => {
    const amount = plan.rounds[r]?.loser ?? 0;
    for (const match of matches) {
      const winner = winnerOf(match);
      const loser = winner === match.a ? match.b : match.a;
      if (winner === null || loser === null) continue;
      if (amount > 0) pays.push([loser, amount]);
      if (r === plan.rounds.length - 1 && plan.winner > 0) pays.push([winner, plan.winner]);
    }
  });
  return pays;
}

/** Where the seeds stand from the top, so the best meet last: 1, 8, 5, 4, ... */
function seedOrder(places: number): readonly number[] {
  let order = [1];
  while (order.length < places) {
    const next = order.length * 2 + 1;
    order = order.flatMap((seed, i) => (i % 2 === 0 ? [seed, next - seed] : [next - seed, seed]));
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
