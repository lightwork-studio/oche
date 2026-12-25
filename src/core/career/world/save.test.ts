import { describe, expect, it } from "vitest";
import { createRng } from "../../rng";
import { playOn, simulateDue } from "../tour/play";
import { addPlayer, createWorld } from "./create";
import { busyWeek, enterAll, PLAYER } from "./fixtures";
import { type JsonValue, packWorld, readWorld } from "./save";
import type { World } from "./types";

const START = addPlayer(createWorld("save"), PLAYER);

const through = (world: World): unknown => JSON.parse(JSON.stringify(packWorld(world)));

describe("a saved world", () => {
  it("comes back equal at any point, also in the middle of an event", () => {
    let world = START;
    let matches = 0;
    let finals = 0;
    for (let week = 0; week < 104; week++) {
      world = busyWeek(world, (w) => {
        matches++;
        if (w.running.length > 1) finals++;
        // Every second match, to keep it short.
        if (matches % 2 === 0) expect(readWorld(through(w))).toEqual(w);
        return w;
      });
      expect(readWorld(through(world))).toEqual(world);
    }
    expect(matches).toBeGreaterThan(80);
    expect(finals).toBeGreaterThan(0);
  }, 120_000);

  it("goes on exactly as it would have", () => {
    let plain = START;
    let saved = START;
    for (let week = 0; week < 60; week++) {
      plain = busyWeek(plain);
      saved = busyWeek(saved, (w) => readWorld(through(w)) as World);
    }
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
  // In the middle of the Challenge Series, with a match due.
  let due = START;
  while (due.due === null || due.week < 3) {
    due = due.due === null ? playOn(due.session === 0 ? enterAll(due) : due) : simulateDue(due);
  }
  const packed = through(due) as Record<string, JsonValue>;

  type Path = readonly (string | number)[];
  const at = (value: unknown, path: Path): unknown =>
    path.reduce<unknown>((v, key) => (v as Record<string | number, unknown>)[key], value);

  /** The packed world with the value at a path changed. */
  function changed(path: Path, change: (old: never) => unknown): unknown {
    const copy = structuredClone(packed);
    const parent = at(copy, path.slice(0, -1)) as Record<string | number, unknown>;
    const key = path.at(-1) as string | number;
    parent[key] = change(parent[key] as never);
    return copy;
  }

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
      ["half a result", [...matchAt, played], (m: unknown[]) => m.slice(0, 4)],
      ["an old draw of nothing", ["draws", 0, 0], () => "1:world"],
      ["an entry for nothing", ["entries"], () => ["1:nothing"]],
      ["an entry for the past", ["entries"], () => ["1:school-first-1"]],
      ["an entry twice", ["entries"], () => ["1:floor-09", "1:floor-09"]],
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
    for (let i = 0; i < 400; i++) {
      const world = readWorld(changed(somewhere(), () => wrong[rng.int(0, wrong.length - 1)]));
      if (world === null) refused++;
      else if (i % 4 === 0) expect(() => busyWeek(world)).not.toThrow();
    }
    expect(refused).toBeGreaterThan(200);
  }, 60_000);
});
