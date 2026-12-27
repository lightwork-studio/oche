import { describe, expect, it } from "vitest";
import { createRng } from "../../rng";
import { ranking } from "../ranking/ranking";
import { sessionsOf } from "../tour/calendar";
import { loserOf, winnerOf } from "../tour/draws";
import { enterEvent } from "../tour/entries";
import { playOn, playWeek, simulateDue, takeResult } from "../tour/play";
import type { EventDraw } from "../tour/types";
import { addPlayer, changePlayer, createWorld } from "./create";
import { busyWeek, comesBack, enterAll, isSame, PLAYER } from "./fixtures";
import { type JsonValue, packWorld, readWorld } from "./save";
import type { World } from "./types";

const START = addPlayer(createWorld("save"), PLAYER);

const through = (world: World): unknown => JSON.parse(JSON.stringify(packWorld(world)));

type Path = readonly (string | number)[];
const at = (value: unknown, path: Path): unknown =>
  path.reduce<unknown>((v, key) => (v as Record<string | number, unknown>)[key], value);

/** A packed world with the value at a path changed. */
function changedIn(packed: unknown, path: Path, change: (old: never) => unknown): unknown {
  const copy = structuredClone(packed);
  const parent = at(copy, path.slice(0, -1)) as Record<string | number, unknown>;
  const key = path.at(-1) as string | number;
  parent[key] = change(parent[key] as never);
  return copy;
}

describe("a saved world", () => {
  it("comes back equal at any point, also in the middle of an event", () => {
    let matches = 0;
    let between = 0;
    // One good enough for the tour, and one who plays opens while the tour is on.
    for (const average of [PLAYER.average, 70]) {
      let world = changePlayer(START, { average });
      for (let week = 0; week < 54; week++) {
        world = busyWeek(world, (w) => {
          matches++;
          if (w.running.length > 1) between++;
          // Every third match, to keep it short.
          if (matches % 3 === 0) expect(comesBack(w)).toBe(true);
          return w;
        });
        expect(comesBack(world)).toBe(true);
      }
    }
    expect(matches).toBeGreaterThan(80);
    expect(between).toBeGreaterThan(10);
  }, 60_000);

  it("is only the same if everything in it is", () => {
    expect(isSame({ a: [1, { b: null }] }, { a: [1, { b: null }] })).toBe(true);
    for (const [a, b] of [
      [0, -0],
      [1, "1"],
      [null, undefined],
      [[1], [1, 2]],
      [[], {}],
      [{ a: 1 }, { b: 1 }],
      [{ a: undefined }, { b: undefined }],
      [{ a: 1 }, null],
    ]) {
      expect(isSame(a, b)).toBe(false);
      expect(isSame({ a }, { a: b })).toBe(false);
    }
  });

  it("goes on exactly as it would have, also into a new year", () => {
    let plain = START;
    while (plain.week < 40) plain = playWeek(plain);
    let saved = plain;
    for (let week = 0; week < 20; week++) {
      plain = busyWeek(plain);
      saved = busyWeek(saved, (w) => readWorld(through(w)) as World);
    }
    expect(plain.season).toBe(2);
    expect(saved).toEqual(plain);
  }, 60_000);

  it("takes at most 300 KB after ten seasons", () => {
    let world = START;
    let most = 0;
    for (let week = 0; week < 520; week++) {
      world = busyWeek(world);
      if (week % 13 === 0 || week > 510) {
        most = Math.max(most, JSON.stringify(packWorld(world)).length);
      }
    }
    expect(most).toBeLessThan(300_000);
    // Lists only grow by who won what, so ten more seasons don't matter much.
    expect(most).toBeGreaterThan(100_000);
  }, 60_000);
});

describe("a damaged world", () => {
  // In the middle of the Chalkboard Series, with a match due.
  let due = START;
  while (due.due === null || due.week < 3) {
    due = due.due === null ? playOn(due.session === 0 ? enterAll(due) : due) : simulateDue(due);
  }
  const packed = through(due) as Record<string, JsonValue>;

  const changed = (path: Path, change: (old: never) => unknown): unknown =>
    changedIn(packed, path, change);

  it("is sound before it is damaged", () => {
    expect(readWorld(packed)).toEqual(due);
  });

  it("is null for what isn't a world at all", () => {
    for (const value of [undefined, null, 0, "", "world", [], {}, { version: 1 }, [packed]]) {
      expect(readWorld(value)).toBeNull();
    }
    expect(readWorld({ ...packed, version: 2 })).toBeNull();
    expect(readWorld({ ...packed, more: 1 })).toBeNull();
    const cyclic: Record<string, unknown> = { ...packed };
    cyclic.people = [cyclic];
    expect(readWorld(cyclic)).toBeNull();
  });

  it("is null without any one of its parts", () => {
    for (const key of Object.keys(packed)) {
      const { [key]: _, ...rest } = packed;
      expect(readWorld(rest), key).toBeNull();
      if (key !== "seed" && packed[key] !== null) {
        expect(readWorld({ ...packed, [key]: null }), key).toBeNull();
      }
    }
  });

  const people = packed.people as readonly (readonly JsonValue[])[];
  const CARD = 13;
  const holder = people.findIndex((p) => p[CARD] !== 0);
  const other = people.findIndex((p) => p[CARD] === 0 && p[0] !== packed.playerId);
  const playing = due.running.findIndex((d) => d.id === due.due?.event);
  const matchAt = ["running", playing, 3, due.due?.round ?? 0, 1];
  const played = due.running[playing]?.rounds[0]?.matches.findIndex((m) => m.result !== null) ?? 0;

  const damages: readonly (readonly [what: string, path: Path, change: (old: never) => unknown])[] =
    [
      ["somebody twice", ["people", 1, 0], () => people[0]?.[0]],
      ["the player twice", ["people"], (l: JsonValue[]) => [...l, l.at(-1) as JsonValue]],
      ["a player who isn't there", ["playerId"], () => 99_999],
      ["a country there isn't", ["people", 0, 4], () => "XXX"],
      ["an average nobody has", ["people", 0, 6], () => 500],
      ["a style there isn't", ["people", 0, 11], () => 6],
      ["a card too many", ["people", other, CARD], () => [1, 2]],
      ["a card too few", ["people", holder, CARD], () => 0],
      ["a card that has run out", ["people", holder, CARD], () => [-1, 0]],
      ["a card for somebody who stopped", ["people", holder, 14], () => 0],
      ["an ID that is taken", ["nextId"], () => 3],
      ["another opponent", ["due", "opponent"], (id: number) => id + 1],
      ["another match due", ["due", "match"], (n: number) => (n === 0 ? 1 : n - 1)],
      ["another round due", ["due", "round"], (n: number) => n + 1],
      ["another event due", ["due", "event"], () => "1:open-03"],
      ["the wrong side", ["due", "playerIsA"], (is: boolean) => !is],
      ["nothing due", ["due"], () => null],
      ["a session too far", ["session"], (n: number) => n + 1],
      ["a session back", ["session"], (n: number) => n - 1],
      ["a session past the week", ["session"], () => 999],
      ["another week", ["week"], (n: number) => n + 1],
      ["a week there isn't", ["week"], () => 53],
      ["another season", ["season"], () => 2],
      ["a season far away", ["season"], () => 1e9],
      ["a result missing", ["results"], (l: unknown[]) => l.slice(1)],
      ["a result twice", ["results"], (l: unknown[]) => [...l.slice(1), l.at(-1)]],
      ["results out of order", ["results"], (l: unknown[]) => [...l].reverse()],
      ["a result of an event there isn't", ["results", 0, 0], () => "1:nothing"],
      ["too much prize money", ["results", 5, 4, 0], () => 1e9],
      ["prize money for nobody", ["results", 5, 4, 1, 0], () => 99_999],
      ["an event that isn't running", ["running"], (l: unknown[]) => l.slice(1)],
      ["a stranger in a field", ["running", playing, 1, 0], () => 99_999],
      [
        "somebody twice in a field",
        ["running", playing, 1],
        (l: number[]) => [l[1], ...l.slice(1)],
      ],
      ["a match missing", matchAt, (l: unknown[]) => l.slice(1)],
      ["a match without its result", [...matchAt, played], (m: unknown[]) => m.slice(0, 2)],
      ["a match nobody won", [...matchAt, played], (m: number[]) => [m[0], m[1], 3, 3, 9000, 9000]],
      ["a first round of a wrong kind", ["running", playing, 3, 0, 0], () => 1],
      ["half a result", [...matchAt, played], (m: unknown[]) => m.slice(0, 4)],
      ["an old draw of nothing", ["draws", 0, 0], () => "1:world"],
      ["an entry for nothing", ["entries"], () => ["1:nothing"]],
      ["an entry for the past", ["entries"], () => ["1:school-first-1"]],
      ["an entry twice", ["entries"], () => ["1:floor-09", "1:floor-09"]],
      ["a lapsed entry for nothing", ["lapsed"], () => ["1:nothing"]],
      ["a lapsed entry twice", ["lapsed"], () => ["1:open-09", "1:open-09"]],
      ["a lapsed entry of long ago", ["lapsed"], () => ["-1:open-09"]],
      ["a title against oneself", ["titles", 0, 1], () => at(packed, ["titles", 0, 2]) as number],
      ["a title for nobody", ["titles", 0, 1], () => 99_999],
      ["a stranger in the School", ["school", 0, 0, 0], () => 99_999],
      ["a team too few", ["pub", "teams"], (l: unknown[]) => l.slice(1)],
      ["a team that doesn't add up", ["pub", "teams", 0, 2], (n: number) => n + 1],
    ];
  it.each(damages)("is null with %s", (_, path, change) => {
    expect(readWorld(changed(path, change)) === null).toBe(true);
  });

  it("never throws, and what it lets through can be played", () => {
    const rng = createRng("damage");
    /** A way to some value deep in the packed world. */
    const somewhere = (): Path => {
      const path: (string | number)[] = [];
      let value: unknown = packed;
      while (typeof value === "object" && value !== null && Object.keys(value).length > 0) {
        if (path.length > 0 && rng.next() < 0.1) break;
        const keys = Object.keys(value);
        const key = keys[rng.int(0, keys.length - 1)] as string;
        path.push(Array.isArray(value) ? Number(key) : key);
        value = (value as Record<string, unknown>)[key];
      }
      return path;
    };
    const wrong = [null, -1, 0, 1, 2.5, 1e12, "", "x", true, [], {}, [1, 2]];
    let refused = 0;
    for (let i = 0; i < 300; i++) {
      const world = readWorld(changed(somewhere(), () => wrong[rng.int(0, wrong.length - 1)]));
      if (world === null) refused++;
      else if (i % 4 === 0) expect(comesBack(busyWeek(world))).toBe(true);
    }
    expect(refused).toBeGreaterThan(200);
  }, 60_000);
});

describe("a world that couldn't be played on", () => {
  const toWeek = (world: World, week: number): World => {
    let now = world;
    while (now.week < week) now = playWeek(now);
    return now;
  };
  // Between two nights of the invitational, and in the middle of the World Championship.
  const spring = toWeek(START, 8);
  const winter = toWeek(spring, 51);
  const packed = { spring: through(spring), winter: through(winter) };
  const player = START.playerId;
  const some = (is: (p: World["people"][number]) => boolean): number =>
    spring.people.findIndex((p) => p.id !== player && p.retired === null && is(p));
  const amateur = some((p) => p.card === null);
  const title = spring.titles.findIndex((t) => t.season === 1);

  it("is sound before it is damaged", () => {
    expect(comesBack(spring)).toBe(true);
    expect(comesBack(winter)).toBe(true);
    expect(winter.running.map((d) => d.kind)).toEqual(["world"]);
    expect(Math.min(amateur, title)).toBeGreaterThan(-1);
  });

  const MAX = Number.MAX_SAFE_INTEGER;
  type Row = JsonValue[];
  const damages: readonly (readonly [what: string, path: Path, change: (old: never) => unknown])[] =
    [
      ["no IDs left", ["nextId"], () => MAX],
      ["somebody of 120", ["people", amateur, 5], () => 120],
      ["somebody less", ["people", amateur, 14], () => 0],
      ["more money than there is", ["people", amateur, 15], () => MAX],
      [
        "nine in the invitational",
        ["thursday"],
        (l: Row) => [...l, [spring.people[amateur]?.id ?? 0, 0, 0]],
      ],
      ["seven in the invitational", ["thursday"], (l: Row) => l.slice(1)],
      ["nobody in the invitational", ["thursday"], () => []],
      ["too many points in the invitational", ["thursday", 0, 1], () => MAX],
      ["too many legs in the invitational", ["thursday", 0, 2], () => -MAX],
      ["too few in the School's final stage", ["school", 1], (l: Row) => l.slice(1)],
      ["too many points in the School", ["school", 1, 0, 1], () => 29],
      ["a league of another season", ["pub", "season"], (n: number) => n + 1],
      [
        "a league that hasn't begun",
        ["pub", "teams"],
        (l: Row[]) => l.map((t) => [...t.slice(0, 2), 0, 0, 0, 0, 0]),
      ],
      ["a title nobody can win", ["titles", title, 0], () => "1:continental-01-qualifier"],
      ["a title of another season", ["titles", title, 0], () => "2:floor-01"],
      ["a title from before there was a world", ["titles", title, 0], () => "-5:floor-01"],
    ];
  it.each(damages)("is null with %s", (_, path, change) => {
    expect(readWorld(changedIn(packed.spring, path, change)) === null).toBe(true);
  });

  it("is null with a round that has begun too early, or doesn't follow from the last", () => {
    const [world] = winter.running as [EventDraw];
    const now = world.rounds.length - 1;
    const result = [3, 0, 9000, 8000, 9, 1];
    const early = changedIn(packed.winter, ["running", 0, 3, now, 1, 0], (m: Row) => [
      ...m,
      ...result,
    ]);
    expect(readWorld(early)).toBeNull();

    /** Puts `to` into a round in the place of `from`, and the other way round. */
    const swapped = (id: string, round: number, from: number, to: number): unknown => {
      const index = winter.draws.findIndex((d) => d.id === id);
      return changedIn(packed.winter, ["draws", index, 3, round, 1], (matches: number[][]) =>
        matches.map((m) => m.map((x, i) => (i > 1 ? x : x === from ? to : x === to ? from : x))),
      );
    };
    const roundOf = (id: string, round: number) =>
      winter.draws.find((d) => d.id === id)?.rounds[round]?.matches ?? [];
    // Two who lost in the same round have met each other's opponents: nobody after them changes.
    const [a, b] = roundOf("1:seaside", 1).map(loserOf) as [number, number];
    expect(readWorld(swapped("1:seaside", 1, a, b))).toBeNull();
    // Where the next round is drawn anew, somebody who was out plays on instead of a winner.
    const lost = new Set(roundOf("1:open-draw", 1).map(loserOf));
    const match = roundOf("1:open-draw", 0).find((m) => lost.has(winnerOf(m)));
    const [winner, loser] = [winnerOf(match as never), loserOf(match as never)];
    expect(readWorld(swapped("1:open-draw", 1, winner as number, loser as number))).toBeNull();
  });

  it("is null with a table before its event has begun", () => {
    const fourth = toWeek(START, 4);
    const eight = fourth.people.slice(0, 8).map((p) => [p.id, 0, 0]);
    expect(readWorld(through(fourth))).not.toBeNull();
    expect(readWorld(changedIn(through(fourth), ["thursday"], () => eight))).toBeNull();
    expect(readWorld(changedIn(through(START), ["school", 0], () => eight))).toBeNull();
    const all = fourth.people.slice(0, 128).map((p) => [p.id, 0, 0]);
    expect(readWorld(changedIn(through(START), ["school", 1], () => all))).toBeNull();
  });

  it("is null with more sessions than the week has, though all are over", () => {
    let world = enterEvent(toWeek(START, 3), "1:challenge-03");
    const all = sessionsOf(1, 3).length;
    while (world.session < all) {
      world =
        world.due === null
          ? playOn(world)
          : takeResult(world, { score: [5, 0], legs: [5, 0], averages: [100, 80] });
    }
    // The player has just won the last final of the week.
    expect(comesBack(world)).toBe(true);
    expect(readWorld({ ...(through(world) as object), session: all + 1 })).toBeNull();
  });

  it("is null where the player has left the invitational midway", () => {
    // The player has all that the best of the ranking has won, and so is invited in their place.
    const fifth = toWeek(START, 5);
    const best = ranking(fifth, "world")[0]?.person;
    const card = fifth.people.find((p) => p.id === best)?.card ?? null;
    const people = fifth.people.map((p) =>
      p.id === player ? { ...p, card } : p.id === best ? { ...p, card: null } : p,
    );
    const results = fifth.results.map((r) => ({
      ...r,
      payments: r.payments.map(
        ([id, sum]) => [id === best ? (player as number) : id, sum] as const,
      ),
    }));
    const world = playWeek(enterEvent({ ...fifth, people, results }, "1:thursday-01"));
    expect(world.thursday.map((s) => s.person)).toContain(player);
    expect(comesBack(world)).toBe(true);
    const entries = world.entries.filter((id) => id !== "1:thursday-07");
    expect(readWorld(through({ ...world, entries }))).toBeNull();
  });

  it("can be loaded for good with a player of any age", () => {
    const people = winter.people.map((p) => (p.id === player ? { ...p, age: 120 } : p));
    let world: World = { ...winter, people };
    expect(comesBack(world)).toBe(true);
    while (world.season === 1) world = playWeek(world);
    expect(comesBack(world)).toBe(true);
  });

  it.each<readonly [string, Path]>([
    ["people", ["people"]],
    ["entries", ["entries"]],
    ["lapsed entries", ["lapsed"]],
    ["running events", ["running"]],
    ["old draws", ["draws"]],
    ["players in a field", ["draws", 0, 1]],
    ["rounds", ["draws", 0, 3]],
    ["matches", ["draws", 0, 3, 0, 1]],
    ["results", ["results"]],
    ["payments", ["results", 0, 4]],
    ["titles", ["titles"]],
    ["players in a table", ["thursday"]],
    ["pub teams", ["pub", "teams"]],
  ])("is null with far too many %s, before any of them is read", (_, path) => {
    let read = 0;
    const long = new Array<number>(90_000).fill(0);
    Object.defineProperty(long, 0, { get: () => read++, enumerable: true });
    expect(readWorld(changedIn(packed.spring, path, () => long))).toBeNull();
    expect(read).toBe(0);
  });

  it("is refused at once, whatever seasons its events are of", () => {
    const long = (row: (i: number) => JsonValue) =>
      Array.from({ length: 100_000 }, (_, i) => row(i));
    const season = (i: number) => 1 + ((i * 7) % 990);
    const base = { ...(packed.spring as Record<string, JsonValue>), season: 999 };
    for (const slow of [
      { titles: long((i) => [`${season(i)}:floor-01`, 1, 2]) },
      { results: long((i) => [`${season(i)}:floor-01`, 1, 2, [], []]) },
      { entries: long((i) => `${season(i)}:floor-01`) },
      { draws: long((i) => [`${season(i)}:floor-01`, [], 0, []]) },
    ]) {
      const start = performance.now();
      expect(readWorld({ ...base, ...slow })).toBeNull();
      // It took minutes when every event's season was worked out for it.
      expect(performance.now() - start).toBeLessThan(2000);
    }
  });
});
