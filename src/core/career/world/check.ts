import { createRng } from "../../rng";
import { calendar, PUB_AUTUMN, planOf, sessionsOf, WEEKS, weekIndex } from "../tour/calendar";
import { drawNext, firstPlaces, isSettled, winnerOf } from "../tour/draws";
import { drawWeeks, isSaneResult, isTitle, NIGHT_POINTS, weeksKept } from "../tour/play";
import { SIDE, TEAMS } from "../tour/pub";
import type { DrawRound, EventDraw, EventId, EventKind, EventPlan } from "../tour/types";
import { livingById } from "./find";
import { CARDS, OLDEST, POPULATION } from "./people";
import type { EventResult, PersonId, Standing, World } from "./types";

/**
 * Whether a world that was read is one the game could have made, so that it can be played on. Its
 * single values are in their ranges already (`save.ts`). This is about how they fit together.
 *
 * Whatever passes must also pass after it was played on. So limits on what grows, such as money and
 * points, are what the game could have reached by now, and not just some high number.
 */

function must(ok: boolean, what: string): asserts ok {
  if (!ok) throw new RangeError(what);
}

const areUnique = (list: readonly unknown[]): boolean => new Set(list).size === list.length;

type EveryKnown = (ids: readonly (PersonId | null)[]) => boolean;

/** Throws a `RangeError` for a world that doesn't fit together. */
export function checkWorld(world: World): void {
  const known = new Set(world.people.map((p) => p.id));
  const everyKnown: EveryKnown = (ids) => ids.every((id) => id === null || known.has(id));
  checkPeople(world);
  const progress = progressOf(world);
  checkTables(world, progress, everyKnown);
  checkLeague(world, progress, everyKnown);
  checkTitles(world, everyKnown);
  checkResults(world, progress, everyKnown);
  checkEntries(world, progress);
  checkOldDraws(world, everyKnown);
  checkRunning(world, progress, everyKnown);
}

/** More than all events of a season pay together. */
const SEASON_MONEY = 25_000_000;
/** More people than there are before the career's first two seasons. */
const FIRST_IDS = 20_000;
/** Seasons a world has, with the two before the career. */
const seasonsOf = (world: Pick<World, "season">): number => world.season + 2;

function checkPeople({ people, season, week, playerId, nextId }: World): void {
  must(areUnique(people.map((p) => p.id)), "somebody is in it twice");
  must(nextId <= FIRST_IDS + POPULATION * seasonsOf({ season }), "too many people have come");
  must(
    people.every((p) => p.id < nextId),
    "the next ID is taken",
  );
  must(playerId === null || livingById(people).has(playerId), "the player isn't in it");
  const others = [...livingById(people).values()].filter((p) => p.id !== playerId);
  must(others.length === POPULATION, "another number of people");
  must(
    others.every((p) => p.age <= OLDEST),
    "somebody is too old",
  );
  for (const { card, retired, seasons, earned } of people) {
    must(earned <= SEASON_MONEY * seasonsOf({ season }), "more money than there was");
    must(retired === null || (retired < season && card === null), "a retired player plays");
    must(
      card === null || (card.since <= season && card.until >= season && card.until <= season + 1),
      "a card of another time",
    );
    must(
      seasons.every((s, i) => s.season < season && s.season > (seasons[i - 1]?.season ?? -2)),
      "seasons out of order",
    );
  }
  const cards = people.filter((p) => p.card !== null).length;
  // In the first two weeks the School still has some to give.
  must(week <= 2 ? cards <= CARDS : cards === CARDS, "a wrong number of cards");
}

/** The tables of the School and the invitational: who is in them, and what they can have by now. */
function checkTables(world: World, progress: Progress, everyKnown: EveryKnown): void {
  const { school, thursday, due, playerId, entries } = world;
  const plans = (kind: EventKind): EventPlan[] =>
    calendar(world.season).filter((p) => p.kind === kind);
  const hasBegun = ({ id }: EventPlan): boolean =>
    progress.finished.has(id) || progress.running.has(id) || due?.event === id;

  /** `least` to `most` people once it has begun. A match is worth up to `points` and `legs`. */
  const check = (
    kind: EventKind,
    table: readonly Standing[],
    [least, most]: readonly [number, number],
    points: number,
    legs: number,
  ): void => {
    const days = plans(kind);
    const ids = table.map((s) => s.person);
    must(areUnique(ids) && everyKnown(ids), "a table with wrong people");
    const isOn = days.some(hasBegun);
    must(isOn ? ids.length >= least && ids.length <= most : ids.length === 0, "a table's size");
    const over = days.filter((p) => progress.finished.has(p.id)).length;
    must(
      table.every((s) => s.points <= points * over && Math.abs(s.legs) <= legs * over),
      "more points than there were",
    );
  };
  const perDay = (kind: EventKind): readonly [matches: number, legs: number] => {
    const rounds = plans(kind)[0]?.rounds ?? [];
    return [rounds.length, rounds.reduce((sum, r) => sum + r.length.legs, 0)];
  };
  check("school-first", school.first, [1, 256], ...perDay("school-first"));
  check("school-final", school.final, [128, 128], ...perDay("school-final"));
  check("thursday", thursday, [8, 8], NIGHT_POINTS[0] ?? 0, perDay("thursday")[1]);

  // Who is in the invitational is entered for the rest of it.
  if (playerId === null || !thursday.some((s) => s.person === playerId)) return;
  const left = plans("thursday").filter((p) => !progress.finished.has(p.id));
  must(
    left.every((p) => entries.includes(p.id)),
    "the player has left the invitational",
  );
}

function checkLeague({ pub, season, week }: World, progress: Progress, everyKnown: EveryKnown) {
  must(pub.teams.length === TEAMS, "a league of another size");
  const members = pub.teams.flatMap((t) => t.members);
  must(areUnique(members) && everyKnown(members), "a league with wrong people");
  must(
    pub.teams.every((t) => t.for + t.against === SIDE * t.played && t.won + t.drawn <= t.played),
    "a league that doesn't add up",
  );
  const autumn = PUB_AUTUMN[0] ?? 0;
  const isNew = week >= autumn;
  must(pub.season === (isNew ? season : season - 1), "a league of another season");
  const nights = calendar(season).filter(
    (p) => p.kind === "pub" && p.week >= autumn === isNew && progress.finished.has(p.id),
  ).length;
  // The league of the first spring there is had no autumn.
  const before = isNew || season < 0 ? 0 : PUB_AUTUMN.length;
  must(
    pub.teams.every((t) => t.played === before + nights),
    "a league with another number of nights",
  );
}

function checkTitles({ titles, season }: World, everyKnown: EveryKnown): void {
  must(areUnique(titles.map((t) => t.id)), "a title twice");
  for (const t of titles) {
    must(everyKnown([t.winner, t.finalist]) && t.winner !== t.finalist, "a title of nobody");
    must(t.season <= season && isTitle(t.kind), "a title nobody can have");
  }
}

interface Progress {
  /** Rounds played, for events that have begun and aren't over. */
  readonly running: ReadonlyMap<EventId, number>;
  /** Events of this season that are over. */
  readonly finished: ReadonlySet<EventId>;
}

/** How far this season's events must be, by the week and its session. */
function progressOf({ season, week, session }: World): Progress {
  must(session <= sessionsOf(season, week).length, "a session the week doesn't have");
  const running = new Map<EventId, number>();
  const finished = new Set<EventId>();
  for (let w = 1; w <= week; w++) {
    const sessions = sessionsOf(season, w);
    for (const { plan, round } of w === week ? sessions.slice(0, session) : sessions) {
      if (round < plan.rounds.length - 1) {
        running.set(plan.id, round + 1);
        continue;
      }
      running.delete(plan.id);
      finished.add(plan.id);
    }
  }
  return { running, finished };
}

const lastWeek = (plan: EventPlan): number =>
  weekIndex(plan.season, plan.week + (plan.rounds.at(-1)?.week ?? 0));

/** Every result there must be is there, once, and nothing else. */
function checkResults(world: World, progress: Progress, everyKnown: EveryKnown): void {
  const lastEnd = weekIndex(world.season, world.week) - 1;
  const wanted = new Set<EventId>();
  for (let season = Math.max(-1, world.season - 2); season <= world.season; season++) {
    for (let week = 1; week <= WEEKS; week++) {
      for (const { plan } of sessionsOf(season, week)) {
        const isOver = season < world.season || progress.finished.has(plan.id);
        if (isOver && lastWeek(plan) > lastEnd - weeksKept(plan.kind)) wanted.add(plan.id);
      }
    }
  }
  must(world.results.length === wanted.size, "results are missing");
  must(areUnique(world.results.map((r) => r.id)), "a result twice");
  let last = Number.NEGATIVE_INFINITY;
  for (const r of world.results) {
    must(wanted.has(r.id), "a result that shouldn't be there");
    must(r.at >= last, "results out of order");
    last = r.at;
    checkResult(r, planOf(r.id), everyKnown);
  }
}

function checkResult(r: EventResult, plan: EventPlan, everyKnown: EveryKnown): void {
  const paid = r.payments.map(([id]) => id);
  must(
    everyKnown([r.winner, r.finalist, ...r.through, ...paid, ...(r.uncounted ?? [])]),
    "a result of nobody",
  );
  must(areUnique(paid) && areUnique(r.through), "somebody was paid twice");
  must(r.winner === null || r.winner !== r.finalist, "a final against oneself");
  must(r.through.length <= (plan.places ?? 0), "too many got through");
  const total = r.payments.reduce((sum, [, amount]) => sum + amount, 0);
  must(total <= plan.total, "more prize money than there was");
}

function checkEntries({ entries, lapsed, playerId, season }: World, progress: Progress): void {
  must(entries.length + lapsed.length === 0 || playerId !== null, "entries of nobody");
  must(areUnique(entries) && areUnique(lapsed), "an entry twice");
  for (const id of entries) {
    const plan = planOf(id);
    // Next season's events can be entered already, but none after them.
    must(plan.season === season || plan.season === season + 1, "an entry of another season");
    must(plan.feeds === undefined, "an entry for a qualifier itself");
    must(!progress.finished.has(id), "an entry for a finished event");
  }
}

function checkOldDraws({ draws, results, season, week, playerId }: World, everyKnown: EveryKnown) {
  const lastEnd = weekIndex(season, week) - 1;
  const ended = new Map(results.map((r) => [r.id, r.at]));
  must(areUnique(draws.map((d) => d.id)), "a draw twice");
  for (const draw of draws) {
    const at = ended.get(draw.id);
    must(at !== undefined, "the draw of an event that isn't over");
    must(at > lastEnd - drawWeeks(draw, playerId), "a draw that is too old");
    checkDraw(draw, planOf(draw.id).rounds.length, everyKnown);
  }
}

/** How many matches each round of an event has. */
function matchCounts(plan: EventPlan): number[] {
  const halving = (from: number, rounds: number): number[] =>
    Array.from({ length: rounds }, (_, i) => from / 2 ** i);
  switch (plan.kind) {
    case "pub":
      return [(TEAMS / 2) * SIDE];
    case "groups":
      return [16, 16, 16, ...halving(8, 4)];
    case "continental":
      return [16, ...halving(16, 5)];
    case "open-draw":
      return [32, 32, 32, ...halving(32, 6)];
    default:
      return halving(firstPlaces(plan) / 2, plan.rounds.length);
  }
}

/** Of what kind a round of an event is. */
function kindOfRound({ kind }: EventPlan, i: number): DrawRound["kind"] {
  if (kind === "pub") return "team";
  if (kind === "open-draw") return "drawn";
  return kind === "groups" && i < 3 ? "group" : "tree";
}

/** Checks a draw with `played` finished rounds. */
function checkDraw(draw: EventDraw, played: number, everyKnown: EveryKnown): void {
  const plan = planOf(draw.id);
  const field = new Set(draw.field);
  must(field.size === draw.field.length && everyKnown(draw.field), "a field with wrong people");
  must(draw.field.length <= plan.size && draw.seeds <= draw.field.length, "a field too big");
  const counts = matchCounts(plan);
  must(draw.rounds.length >= Math.min(played + 1, counts.length), "a round is missing");
  must(draw.rounds.length <= counts.length, "a round too many");
  for (const [i, { kind, matches }] of draw.rounds.entries()) {
    must(kind === kindOfRound(plan, i), "a round of a wrong kind");
    must(matches.length === counts[i], "a round of a wrong size");
    const players = matches.flatMap((m) => [m.a, m.b]).filter((id) => id !== null);
    must(areUnique(players), "somebody plays twice");
    must(
      players.every((id) => field.has(id)),
      "somebody plays who isn't in the field",
    );
    for (const { a, b, result } of matches) {
      if (result === null) continue;
      must(a !== null && b !== null, "a result against nobody");
      must(isSaneResult(result), "an impossible result");
    }
    if (i < played) must(matches.every(isSettled), "an open match in a finished round");
    if (i > played) must(!matches.some((m) => m.result !== null), "a match too early");
    if (i > 0 && i <= played) checkFollows(plan, draw, i);
  }
}

/** Whether the players of round `i` are those who won the one before, and meet as they should. */
function checkFollows(plan: EventPlan, draw: EventDraw, i: number): void {
  const before = draw.rounds[i - 1] as DrawRound;
  const round = draw.rounds[i] as DrawRound;
  if (round.kind === "drawn") {
    const here = new Set(round.matches.flatMap((m) => [m.a, m.b]));
    must(
      before.matches.every((m) => here.has(winnerOf(m))),
      "a winner isn't in the next round",
    );
    return;
  }
  // No lots are drawn after a round of the other kinds, so the round can be made again. Only the
  // Continental Tour's second round is there from the start, with its seeds.
  const isWaiting = plan.kind === "continental" && i === 1;
  const known = { ...draw, rounds: draw.rounds.slice(0, isWaiting ? i + 1 : i) };
  const again = drawNext(plan, known, i - 1, createRng("")).rounds[i] as DrawRound;
  must(
    again.matches.every((m, n) => {
      const other = round.matches[n];
      return m.a === other?.a && m.b === other.b;
    }),
    "a round that doesn't follow from the one before",
  );
}

function checkRunning(world: World, progress: Progress, everyKnown: EveryKnown): void {
  const { due, running, playerId } = world;
  const rounds = new Map(progress.running);
  if (due !== null) {
    const session = sessionsOf(world.season, world.week)[world.session];
    must(session?.plan.id === due.event && session.round === due.round, "a match at a wrong time");
    rounds.set(due.event, due.round);
  }
  must(running.length === rounds.size, "events are missing");
  must(areUnique(running.map((d) => d.id)), "an event twice");
  for (const draw of running) {
    const played = rounds.get(draw.id);
    must(played !== undefined, "an event that shouldn't be running");
    checkDraw(draw, played, everyKnown);
    const { matches } = draw.rounds[played] as DrawRound;
    if (due === null || due.event !== draw.id) {
      must(!matches.some((m) => m.result !== null), "a round played halfway");
      continue;
    }
    must(
      matches.every((m, n) => isSettled(m) === (n !== due.match)),
      "a wrong match is open",
    );
    const match = matches[due.match];
    const [a, b] = due.playerIsA ? [playerId, due.opponent] : [due.opponent, playerId];
    must(match?.a === a && match.b === b, "the match that is due isn't in the draw");
  }
}
