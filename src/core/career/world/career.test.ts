import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";
import { createRng, type Rng } from "../../rng";
import { calendar, planOf } from "../tour/calendar";
import { checkEntry, enterEvent, leaveEvent } from "../tour/entries";
import { playOn, playWeek, simulateDue, takeResult } from "../tour/play";
import type { MatchResult } from "../tour/types";
import { addPlayer, changePlayer, createWorld } from "./create";
import { personOf } from "./find";
import { PLAYER } from "./fixtures";
import { packWorld, readWorld } from "./save";
import type { World } from "./types";

/** Whether a world would come back from a save as it is. */
const survives = (world: World): boolean =>
  isDeepStrictEqual(readWorld(JSON.parse(JSON.stringify(packWorld(world)))), world);

/** A match as the player may have thrown it: of any size, won about as often as `chance`. */
function anyResult(rng: Rng, chance: number): MatchResult {
  const most = rng.int(2, 18);
  const fewer = rng.int(0, most - 1);
  const score = rng.next() < chance ? ([most, fewer] as const) : ([fewer, most] as const);
  const legs = rng.next() < 0.3 ? ([3 * score[0] + 2, 3 * score[1] + 2] as const) : score;
  return { score, legs, averages: [180 * rng.next(), 20 + 90 * rng.next()] };
}

interface Step {
  readonly what: string;
  readonly world: World;
}

/** One thing a career could do now, whatever makes sense or not. */
function anyStep(world: World, rng: Rng, chance: number): Step {
  const dice = rng.next();
  // The School is the way to a card, and cards are half of the career: nobody good misses it.
  const school = `${world.season}:school-first-1`;
  if (chance > 0.5 && !world.entries.includes(school) && checkEntry(world, school).ok) {
    return { what: `enter ${school}`, world: enterEvent(world, school) };
  }
  if (dice < 0.4) {
    // This season's next weeks, or anything of this season and the next.
    const all = [...calendar(world.season), ...calendar(world.season + 1)];
    const near = all.filter((e) => e.season === world.season && e.week - world.week < 4);
    const from = rng.next() < 0.7 ? near.filter((e) => e.week >= world.week) : all;
    const plan = from[rng.int(0, Math.max(0, from.length - 1))];
    if (plan === undefined || !checkEntry(world, plan.id).ok) return { what: "nothing", world };
    return { what: `enter ${plan.id}`, world: enterEvent(world, plan.id) };
  }
  if (dice < 0.44 && world.entries.length > 0) {
    const id = world.entries[rng.int(0, world.entries.length - 1)] as string;
    const what = `leave ${id}`;
    try {
      return { what, world: leaveEvent(world, id) };
    } catch {
      // It has begun.
      return { what: "nothing", world };
    }
  }
  if (dice < 0.47) {
    const change = {
      average: 40 + 65 * rng.next(),
      finishing: 0.5 * rng.next(),
      nerve: 100 * rng.next(),
      form: 10 * rng.next() - 5,
    };
    return { what: "change", world: changePlayer(world, change) };
  }
  if (world.due !== null) {
    return rng.next() < 0.8
      ? { what: "result", world: takeResult(world, anyResult(rng, chance)) }
      : { what: "simulate", world: simulateDue(world) };
  }
  return dice < 0.95
    ? { what: "play on", world: playOn(world) }
    : { what: "play the week", world: playWeek(world) };
}

describe("a career of any kind", () => {
  // Somebody who loses nearly everything, one who comes and goes, and one who wins nearly all.
  it.each([
    ["loser", 0.15],
    ["professional", 0.85],
    ["champion", 0.95],
  ] as const)(
    "can be saved after every step, for a %s",
    (name, chance) => {
      const rng = createRng(`any career|${name}`);
      let world = addPlayer(createWorld(name), PLAYER);
      const done = new Map<string, number>();
      let hadCard = false;
      while (world.season < 5) {
        const step = anyStep(world, rng, chance);
        const kind = step.what.split(" ")[0] as string;
        done.set(kind, (done.get(kind) ?? 0) + 1);
        if (step.world !== world && !survives(step.world)) {
          expect.fail(`season ${world.season}, week ${world.week}: ${step.what} can't be loaded`);
        }
        world = step.world;
        hadCard ||= personOf(world, world.playerId as number).card !== null;
      }
      for (const kind of ["enter", "leave", "change", "result", "simulate", "play"]) {
        expect(done.get(kind), kind).toBeGreaterThan(10);
      }
      expect(hadCard).toBe(name !== "loser");
    },
    120_000,
  );
});

describe("entries for the next season", () => {
  const december = (() => {
    let world = addPlayer(createWorld("december"), PLAYER);
    while (world.week < 51) world = playWeek(world);
    return world;
  })();

  it("can be made in December, saved, and played in January", () => {
    let world = enterEvent(december, "2:school-first-1");
    expect(world.entries).toHaveLength(7);
    expect(survives(world)).toBe(true);
    while (world.season === 1) {
      world = playWeek(world);
      expect(survives(world)).toBe(true);
    }
    expect(world.entries).toHaveLength(7);
    expect(playOn(world).due?.event).toBe("2:school-first-1");
  });

  it("aren't possible for the season after that", () => {
    expect(checkEntry(december, "2:open-03").ok).toBe(true);
    expect(checkEntry(december, "3:open-03").ok).toBe(false);
    expect(() => enterEvent(december, "3:open-03")).toThrow();
    const far = { ...december, entries: ["3:open-03"] };
    expect(readWorld(packWorld(far))).toBeNull();
  });

  it("ask next January's School who has just lost a card, not this January's", () => {
    // Their card ran out a year ago, so they skipped the first stage then. Now they don't.
    const line = { season: 0, average: 90, place: 90, earned: 0, titles: 0 };
    const people = december.people.map((p) =>
      p.id === december.playerId ? { ...p, seasons: [line] } : p,
    );
    const world = { ...december, people };
    expect(checkEntry(world, "2:school-first-1")).toMatchObject({ ok: true, route: "field" });
    expect(checkEntry(world, "2:school-final-1")).toMatchObject({ ok: true, route: "qualifier" });
  });

  it("don't go by this season's table of the invitational", () => {
    const player = december.playerId as number;
    const seats = [player, ...december.thursday.slice(1).map((s) => s.person)];
    const thursday = seats.map((person) => ({ person, points: 9, legs: 0 }));
    const world = { ...december, thursday };
    expect(checkEntry(world, "2:thursday-01")).toEqual({ ok: false, why: "not-invited" });
    expect(planOf("2:thursday-01").season).toBe(2);
  });
});

describe("what the career hands in", () => {
  const world = addPlayer(createWorld("hands"), PLAYER);

  it("is refused where it would make a world that can't be loaded", () => {
    expect(() => changePlayer(world, { average: Number.NaN })).toThrow(RangeError);
    expect(() => changePlayer(world, { form: Number.POSITIVE_INFINITY })).toThrow(RangeError);
    expect(() => changePlayer(world, { country: "XXX" })).toThrow(RangeError);
    expect(() => changePlayer(world, { first: "A".repeat(81) })).toThrow(RangeError);
    const nobody = createWorld("hands");
    expect(() => addPlayer(nobody, { ...PLAYER, age: 18.5 })).toThrow(RangeError);
    expect(() => addPlayer(nobody, { ...PLAYER, nickname: "A".repeat(81) })).toThrow(RangeError);
    expect(() => createWorld("A".repeat(201))).toThrow(RangeError);
  });

  it("is brought into range where it is only too much", () => {
    const strong = changePlayer(world, { average: 500, finishing: 2, nerve: -4, form: 9 });
    expect(survives(strong)).toBe(true);
    expect(personOf(strong, strong.playerId as number)).toMatchObject({
      average: 120,
      finishing: 0.7,
      nerve: 0,
      form: 5,
    });
    expect(survives(changePlayer(world, { first: "A".repeat(80) }))).toBe(true);
  });
});
