import { beforeAll, describe, expect, it } from "vitest";
import { currentLeg } from "../match/match";
import { createRng, createRngStream } from "../rng";
import { type CareerApi, CareerError } from "./api";
import type { Partner } from "./drills/partners";
import { CAREER, TOUR } from "./game";
import { playOn as playMatch } from "./match/fixtures";
import { matchStats, scoreAfter, startCareerMatch, stepCareerMatch } from "./match/match";
import { type MatchSnapshot, restoreMatch, snapshotMatch } from "./match/save";
import { fromTheDecider, simulateLegs } from "./match/simulate";
import { overallOf } from "./player/attributes";
import { decodeCareer, encodeCareer } from "./save/save";
import { atHome, inWeek, newPlayer, practised } from "./testing/careers";
import { drillOn } from "./testing/drilling";
import { careerManager, plainManager, quietly } from "./testing/manager";
import { monkey } from "./testing/monkey";
import { beforeOpen } from "./testing/opens";
import { calendar, planOf } from "./tour/calendar";
import {
  type Activity,
  type Career,
  type DrillInPlay,
  type Message,
  SLOTS,
  type WeekSlot,
} from "./types";
import { KEPT_EVENTS } from "./week/matches";
import { choicesOf } from "./week/messages";
import { doSlot } from "./week/week";
import { personOf } from "./world/find";
import type { Person } from "./world/types";

const api: CareerApi = CAREER;
const manager = careerManager(api);
const reloaded = (career: Career): Career => decodeCareer(encodeCareer(career));

const REST: Activity = { do: "rest" };
const plannedIn = (slot: WeekSlot): Activity => (slot.kind === "activity" ? slot.activity : REST);

/** The season and week a career is in, as one number. */
const at = ({ world }: Career): number => world.season * 52 + world.week;

/**
 * Goes on until `until`, a few thousand steps at most. `look` sees every step. With `plays`, the player
 * has thrown legs of their own by the start of every season, as well as somebody practised does.
 */
function runUntil(
  from: Career,
  until: (career: Career) => boolean,
  look: (now: Career, before: Career) => void = () => {},
  plays = false,
): Career {
  let career = plays ? practised(from) : from;
  for (let steps = 0; !until(career); steps++) {
    if (steps > 20_000) throw new Error("the career goes nowhere");
    const next = manager.step(career);
    look(next, career);
    career = plays && next.world.season !== career.world.season ? practised(next) : next;
  }
  return career;
}

let begun: Career;
beforeAll(() => {
  begun = api.create(newPlayer("a career"));
});

describe("a whole career", () => {
  it("goes from the pub to the card, and ten seasons on, by itself with a simple plan", () => {
    const seen = new Map<number, Message>();
    let cardAt: number | null = null;
    let season = 0;
    const end = runUntil(
      begun,
      (c) => cardAt !== null && c.world.season >= cardAt + 10,
      (now, before) => {
        expect(now.money.account).toBeGreaterThanOrEqual(0);
        expect(now.step).toBeGreaterThan(before.step);
        // What lapsed is paid back in the step that brought it: the world names each event only once.
        expect(now.world.lapsed).toEqual([]);
        for (const m of now.messages) {
          if (!seen.has(m.id)) {
            assertCaused(m, now, before);
            seen.set(m.id, m);
          }
        }
        if (cardAt === null && api.player(now).card !== null) cardAt = now.world.season;
        season = now.world.season;
      },
      true,
    );
    expect(cardAt).toBeGreaterThan(1);
    expect(cardAt).toBeLessThan(8);
    expect(season).toBe((cardAt ?? 0) + 10);
    expect(end.history.map((h) => h.season)).toEqual(
      Array.from({ length: season - 1 }, (_, i) => i + 1),
    );
    const overall = end.history.map((h) => h.overall);
    expect(overall).toEqual([...overall].sort((a, b) => a - b));
    // A card starts with a place, and the years on the tour have been paid for.
    expect(end.history.some((h) => h.place !== null && h.place <= 64)).toBe(true);
    expect(reloaded(end)).toEqual(end);
    expect(encodeCareer(end).length).toBeLessThan(400_000);
    const types = new Set([...seen.values()].map((m) => m.cause.type));
    for (const type of ["welcome", "draw", "card-won", "ranking-mark", "season-over"] as const) {
      expect(types).toContain(type);
    }
  }, 240_000);
});

const nameOf = ({ first, last }: Person): string => `${first} ${last}`;

/** What a message says has to be so, right as it arrives. */
function assertCaused(message: Message, now: Career, before: Career): void {
  const { cause } = message;
  const { title, text, from, choices } = api.viewMessage(now, message);
  for (const words of [title, text, from]) expect(words.trim()).not.toBe("");
  expect(text.length, text).toBeLessThan(200);
  expect(text).not.toMatch(/undefined|null|NaN/);
  // It has to fit everybody.
  const name = cause.type === "draw" ? nameOf(personOf(now.world, cause.opponent)) : "";
  expect(`${title} ${text.replace(name, "")}`).not.toMatch(
    /\b(he|she|him|his|hers?|himself|herself)\b/i,
  );
  expect(choices).toEqual(choicesOf(now, cause));
  const player = api.player(now);
  switch (cause.type) {
    case "draw":
      expect(now.world.due).toMatchObject({ event: cause.event, opponent: cause.opponent });
      break;
    case "invitation": {
      const alone = { ...now.world, entries: [] };
      expect(TOUR.checkEntry(alone, cause.event)).toMatchObject({ ok: true, route: "field" });
      break;
    }
    case "opens-ready":
      expect(api.openTip(now)).toMatchObject({ ready: true, event: { plan: { id: cause.event } } });
      break;
    case "school":
    case "school-ahead":
      expect(player.card).toBeNull();
      break;
    case "short-of-money":
      expect(now.money.account).toBeLessThanOrEqual(cause.account);
      expect(cause.cost).toBeGreaterThan(cause.account);
      break;
    case "in-debt":
      expect(now.money).toMatchObject({ account: 0, debt: cause.debt });
      break;
    case "card-won":
      expect(player.card?.until).toBe(cause.until);
      expect(api.player(before).card).toBeNull();
      break;
    case "card-kept":
      expect(player.card?.until).toBe(cause.until);
      expect(cause.until).toBeGreaterThan(api.player(before).card?.until ?? 0);
      break;
    case "card-lost":
      expect(player.card).toBeNull();
      expect(api.player(before).card).not.toBeNull();
      break;
    case "ranking-mark": {
      const line = TOUR.ranking(now.world, "world").find((l) => l.person === player.id);
      expect(line?.place).toBe(cause.place);
      expect(cause.place).toBeLessThanOrEqual(cause.mark);
      break;
    }
    case "title":
      expect(now.world.results.find((r) => r.id === cause.event)?.winner).toBe(player.id);
      break;
    case "sponsor-offer":
      expect(now.season.won).toBeGreaterThanOrEqual(3);
      break;
    case "sponsor-goal":
    case "sponsor-over":
      expect(before.contracts.map((c) => c.sponsor)).toContain(cause.sponsor);
      break;
    case "job":
      expect(now.belongings.job).toBe(true);
      if (cause.why === "card") expect(player.card).not.toBeNull();
      else expect(now.money.account).toBeGreaterThanOrEqual(6_000);
      break;
    case "gave-up":
      expect(now.belongings).not.toEqual(before.belongings);
      break;
    case "lapsed":
      for (const id of cause.events) {
        expect(before.world.entries).toContain(id);
        expect(now.world.entries).not.toContain(id);
      }
      break;
    case "first-180":
      expect(before.bests.most180s ?? 0).toBe(0);
      expect(now.bests.most180s).toBeGreaterThan(0);
      break;
    case "season-over":
      expect(now.history.at(-1)?.season).toBe(cause.season);
      break;
    case "welcome":
      break;
  }
}

it("never gets stuck for somebody who makes ordinary choices and has nothing left", () => {
  // No card, no job and more debts than a month's work pays: nothing worse can happen to anybody.
  const { belongings, money } = begun;
  let career: Career = {
    ...begun,
    belongings: { ...belongings, job: false },
    money: { ...money, account: 0, debt: 1500 },
    plan: { ...begun.plan, enter: ["pub", "open"] },
  };
  const plain = plainManager(api);
  let clear = 0;
  while (career.world.season <= 3) {
    career = plain.step(career);
    if (clear === 0 && career.money.debt === 0) {
      clear = at(career);
      expect(career.belongings.job).toBe(true);
    }
  }
  expect(clear).toBeGreaterThan(0);
  expect(clear).toBeLessThan(2 * 52);
  const [first, second, third] = career.history;
  // Better every year, and more to play: there is money for the opens and for the School.
  expect(second?.overall).toBeGreaterThan((first?.overall ?? 99) + 5);
  expect(third?.overall).toBeGreaterThan((second?.overall ?? 99) + 5);
  expect(third?.average).toBeGreaterThan((first?.average ?? 99) + 5);
  expect(career.matches.length).toBe(0);
  expect((third?.won ?? 0) + (third?.lost ?? 0)).toBeGreaterThan(40);
  expect(third?.account).toBeGreaterThan(1000);
}, 60_000);

describe("a new career", () => {
  it("begins only with what a save can hold", () => {
    const { look } = newPlayer("x");
    const bad = [
      { first: " " },
      { first: "x".repeat(81) },
      { nickname: "x".repeat(81) },
      { age: 15 },
      { age: 18.5 },
      { look: { ...look, face: "x".repeat(501) } },
    ];
    for (const more of bad) {
      expect(() => api.create(newPlayer("x", more)), JSON.stringify(more)).toThrow();
    }
    expect(() => api.create(newPlayer("x".repeat(201)))).toThrow();
    const most = newPlayer("x".repeat(200), {
      first: "x".repeat(80),
      nickname: "",
      look: { ...look, face: "x".repeat(500) },
    });
    const career = api.create(most);
    expect(reloaded(career)).toEqual(career);
  });
});

describe("what a save couldn't hold", () => {
  it("can't be done either", () => {
    const training = api.setSlot(begun, 0, { do: "train", drill: "clock" }, "week");
    const drilling = api.startDrill(training, 0);
    const at = drilling.drill as DrillInPlay;
    const { board } = at;
    const { play } = board;
    const [nan, inf] = [Number.NaN, Number.POSITIVE_INFINITY];
    const long = Array.from({ length: 2001 }, () => 1);
    const slots = begun.plan.standing;
    const refused: readonly (() => Career)[] = [
      () => api.keepDrill(drilling, { ...at, notes: [1, 1, nan] }),
      () => api.keepDrill(drilling, { ...at, notes: [1, 1, -inf] }),
      () => api.keepDrill(drilling, { ...at, notes: long }),
      () => api.keepDrill(drilling, { ...at, board: { ...board, play: { ...play, timeMs: nan } } }),
      () => api.keepDrill(drilling, { ...at, board: { ...board, more: 1 } as typeof board }),
      () => api.finishDrill(drilling, { score: 5, quality: nan }),
      () => api.finishDrill(drilling, { score: inf, quality: 1 }),
      () => api.setPlan(begun, { enter: Array.from({ length: 20 }, () => "open" as const) }),
      () => api.setPlan(begun, { enter: ["pub", "pub"] }),
      () => api.setPlan(begun, { enter: ["nothing" as "pub"] }),
      () => api.setPlan(begun, { standing: slots.slice(1) }),
      () => api.setPlan(begun, { thisWeek: [...slots, ...slots] }),
      () => api.setPlan(begun, { standing: slots.map(() => ({ do: "sleep" as "rest" })) }),
      () => api.setOptions(begun, { training: "never" as "slow" }),
      () => api.buy(begun, { type: "gear", gear: "weight-99" }),
    ];
    for (const act of refused) expect(act, String(act)).toThrow(CareerError);
    const most = api.keepDrill(drilling, { ...at, notes: long.slice(0, 42) });
    expect(reloaded(most)).toEqual(most);
    // A quality that is out of its range counts as the nearest there is.
    const over = api.finishDrill(drilling, { score: 5, quality: 7 });
    expect(over.week.done).toMatchObject([{ factor: 1.5 }]);
    expect(reloaded(over)).toEqual(over);
  });
});

describe("stopping and going on", () => {
  it("gives the same career when it is saved and loaded after every single step", () => {
    const until = (c: Career): boolean => at(c) >= 52 + 14;
    const whole = runUntil(begun, until);
    let stopped = reloaded(begun);
    while (!until(stopped)) stopped = reloaded(manager.step(stopped));
    expect(stopped).toEqual(whole);
    expect(whole.matches.length).toBeGreaterThan(3);
  }, 60_000);

  it("keeps the School that was entered in December over the new year", () => {
    const december = quietly(api, begun, (c) => c.world.week === 51 && c.week.stage === "plan");
    const rich = { ...december, money: { ...december.money, account: 2000 } };
    const entered = api.enter(rich, "2:school-first-1");
    expect(reloaded(entered)).toEqual(entered);
    let now = entered;
    while (at(now) < 2 * 52 + 2) now = reloaded(manager.step(now));
    expect(now.matches.some((m) => m.kind === "school-first")).toBe(true);
  }, 60_000);

  it("keeps whatever somebody without a plan does, and never lets the money fall below nothing", () => {
    // From the start, and over a new year.
    const autumn = quietly(api, begun, (c) => c.world.week === 45 && c.week.stage === "plan");
    for (const from of [begun, autumn]) {
      const rng = createRng(`monkey ${at(from)}`);
      let career = practised(from);
      for (let i = 0; i < 400; i++) {
        career = monkey(api, career, rng);
        const { account, debt } = career.money;
        expect(Math.min(account, debt)).toBe(0);
        expect(career.world.lapsed).toEqual([]);
        if (i % 20 === 0) expect(reloaded(career)).toEqual(career);
      }
      expect(at(career)).toBeGreaterThan(at(from) + 8);
    }
  }, 60_000);
});

describe("nothing twice", () => {
  /** A career in the plan of a week with training in its first slot. */
  const training = (): Career => api.setSlot(begun, 0, { do: "train", drill: "clock" }, "week");

  it("takes a slot with the first dart of its drill, also after a reload", () => {
    const at0 = reloaded(drillOn(api, api.startDrill(training(), 0), 300));
    expect(at0.drill).toMatchObject({ slot: 0, drill: "clock" });
    expect(at0.drill?.notes.length).toBeGreaterThan(0);
    expect(api.waiting(at0).kind).toBe("drill");
    expect(api.goOn(at0)).toBe(at0);
    expect(() => api.startDrill(at0, 0)).toThrow(CareerError);
    expect(() => api.startDrill(at0, 2)).toThrow(CareerError);

    const done = reloaded(api.finishDrill(at0, { score: 60, quality: 1 }));
    expect(done.week.done).toMatchObject([{ slot: 0, factor: 1.5 }]);
    expect(done.bests.drills).toMatchObject([{ drill: "clock", score: 60 }]);
    expect(() => api.finishDrill(done, { score: 60, quality: 1 })).toThrow(CareerError);
    expect(() => api.startDrill(done, 0)).toThrow(CareerError);
    // Neither does the week do it again.
    const week = api.goOn(done);
    expect((week.lastWeek?.done ?? week.week.done).filter((d) => d.slot === 0)).toHaveLength(1);
  });

  it("counts a drill that was left as the worst, which is what it brings by itself", () => {
    const left = api.finishDrill(api.startDrill(training(), 0), null);
    const bad = api.finishDrill(api.startDrill(training(), 0), { score: 200, quality: 0 });
    const byItself = api.previewSlot(training(), { do: "train", drill: "clock" }).gains;
    expect(left.attributes).toEqual(bad.attributes);
    expect(left.week.done[0]?.gains).toEqual(byItself);
    expect(left.bests.drills).toEqual([]);
  });

  it("takes only a better score as the best, which is fewer darts round the clock", () => {
    const next = (career: Career, score: number, slot: number): Career => {
      const planned = api.setSlot(career, slot, { do: "train", drill: "clock" }, "week");
      return api.finishDrill(api.startDrill(planned, slot), { score, quality: 0.5 });
    };
    const first = next(training(), 40, 0);
    const worse = next(first, 44, 1);
    expect(worse.bests.drills).toMatchObject([{ drill: "clock", score: 40 }]);
    expect(next(worse, 31, 2).bests.drills).toMatchObject([{ drill: "clock", score: 31 }]);
  });

  it("goes on with a drill from where it is, and never from before", () => {
    const start = api.startDrill(training(), 0);
    const later = drillOn(api, start, 300);
    const [first, now] = [start.drill, later.drill];
    if (first === null || now === null) throw new Error("no drill is at the board");
    expect(() => api.keepDrill(later, first)).toThrow(CareerError);
    // Nor with a better hand, or in the place of another drill.
    const { setup } = now.board;
    const better = { ...setup, attributes: { ...setup.attributes, steadiness: 99 } };
    const cheated = { ...now, board: { ...now.board, setup: better } };
    expect(() => api.keepDrill(later, cheated)).toThrow(CareerError);
    // Nor with what can't have been thrown: half a visit, or a board that is none of this drill's.
    const more = now.notes.concat(now.notes.slice(0, 1));
    expect(() => api.keepDrill(later, { ...now, notes: more })).toThrow(CareerError);
    const { rng } = now.board;
    const skipped = { ...now.board, legs: [now.board.legs[0] ?? []], rng } as typeof now.board;
    expect(() => api.keepDrill(later, { ...now, board: skipped })).toThrow(CareerError);
    const other = api.setSlot(training(), 1, { do: "train", drill: "clock" }, "week");
    const second = drillOn(api, api.startDrill(other, 1), 300).drill;
    expect(() => api.keepDrill(start, second as DrillInPlay)).toThrow(CareerError);
  });

  const clock: Activity = { do: "train", drill: "clock" };
  /** Somebody as fresh as this in the morning of a week with these five days. */
  const weekOf = (freshness: number, days: readonly Activity[]): Career => {
    const tired = { ...begun, freshness };
    const opened = { ...begun.week.opened, freshness };
    const career = { ...tired, week: { ...begun.week, opened } };
    return api.setPlan({ ...career, world: { ...begun.world, entries: [] } }, { thisWeek: days });
  };
  /** The attributes and the freshness once the week's own work is done. */
  const afterWeek = (career: Career) => {
    const { lastWeek } = api.goOn(career);
    if (lastWeek === null) throw new Error("the week isn't over");
    return { steadiness: lastWeek.gains.steadiness ?? 0, freshness: lastWeek.freshness[1] };
  };

  /** The week with its Round the Clock on the third day played as well as `quality`. */
  const clockPlayed = (career: Career, quality: number): Career =>
    api.finishDrill(api.startDrill(career, 2), { score: 30, quality });
  const WORK: Activity = { do: "work" };

  it("trains a drill as fresh as on its day, however early in the week it is played", () => {
    const days = [REST, REST, clock, clock, { do: "work" }] as const;
    for (const freshness of [0, 10, 20, 40, 95]) {
      const week = weekOf(freshness, days);
      const alone = afterWeek(week);
      for (const order of [[], [2], [3], [2, 3], [3, 2]]) {
        let career = week;
        for (const slot of order) {
          const { gains } = api.previewSlot(career, clock, slot);
          career = api.finishDrill(api.startDrill(career, slot), { score: 60, quality: 0 });
          expect(career.week.done.at(-1)?.gains).toEqual(gains);
        }
        expect(afterWeek(career)).toEqual(alone);
      }
      const well = api.finishDrill(api.startDrill(week, 2), { score: 20, quality: 1 });
      expect(afterWeek(well).steadiness).toBeGreaterThan(alone.steadiness * 1.1);
    }
  });

  it("counts the form of a practice match once, whether it was played or not", () => {
    const match: Activity = { do: "train", drill: "practice-match" };
    const week = weekOf(60, [match, REST, match, REST, REST]);
    const { lastWeek: alone } = api.goOn(week);
    for (const order of [[0], [2], [0, 2], [2, 0]]) {
      let career = week;
      for (const slot of order) {
        career = api.finishDrill(api.startDrill(career, slot), { score: 20, quality: 0 });
      }
      expect(career.form).toBeCloseTo(0.3 * order.length, 5);
      const { lastWeek } = api.goOn(career);
      expect(lastWeek?.form, String(order)).toEqual(alone?.form);
      expect(lastWeek?.gains).toEqual(alone?.gains);
    }
    expect(alone?.form[1]).toBeGreaterThan(0.3);
  });

  it("knows whether the days before a drill can still make it bring less", () => {
    const can = (freshness: number, days: readonly Activity[], slot: number): boolean =>
      api.canBringLess(weekOf(freshness, days), slot);
    const { steadiness: rested } = afterWeek(weekOf(10, [REST, REST, clock, REST, REST]));
    const { steadiness: worked } = afterWeek(weekOf(10, [WORK, WORK, clock, REST, REST]));
    expect(worked).toBeLessThan(rested);
    expect(can(10, [REST, REST, clock, REST, REST], 2)).toBe(true);
    // Nothing comes before the first day, and nobody this fresh gets tired enough to learn less.
    expect(can(10, [clock, REST, REST, REST, REST], 0)).toBe(false);
    expect(can(90, [REST, REST, clock, REST, REST], 2)).toBe(false);
    // Nor when the days before it are as tiring as can be, or done.
    expect(can(40, [clock, clock, clock, REST, REST], 2)).toBe(false);
    const played = clockPlayed(weekOf(10, [REST, REST, clock, REST, REST]), 1);
    expect(api.canBringLess(played, 2)).toBe(true);
    const all = api.finishDrill(api.startDrill(weekOf(30, [clock, clock, REST, REST, REST]), 0), {
      score: 30,
      quality: 1,
    });
    expect(api.canBringLess(all, 1)).toBe(false);
  });

  it("throws a drill with the hand of its day, too", () => {
    const week = weekOf(10, [REST, REST, clock, clock, clock]);
    const hands = [2, 3].map((slot) => api.startDrill(week, slot).drill?.board.setup.shape);
    expect(hands.map((s) => s?.freshness)).toEqual([50, 43]);
    expect(api.shape(week, 2).freshness).toBe(50);
    expect(api.shape(week).freshness).toBe(10);
  });

  it("brings the same whether the other days were changed before a drill or after it", () => {
    const plans = [
      [WORK, WORK, clock, REST, REST],
      [REST, REST, clock, REST, REST],
      [clock, REST, clock, clock, WORK],
    ];
    for (const then of plans) {
      const change = (career: Career): Career => api.setPlan(career, { thisWeek: then });
      const alone = afterWeek(weekOf(10, then)).steadiness;
      for (const quality of [0, 1]) {
        const before = afterWeek(clockPlayed(weekOf(10, then), quality));
        // Never less than by itself, and more once it went well.
        if (quality === 0) expect(before.steadiness).toBe(alone);
        else expect(before.steadiness).toBeGreaterThan(alone * 1.05);
        for (const first of plans.filter((p) => p !== then)) {
          const after = change(clockPlayed(weekOf(10, first), quality));
          expect(afterWeek(after)).toEqual(before);
          // Changed while it waits at the board, too.
          const waits = change(api.startDrill(weekOf(10, first), 2));
          const during = api.finishDrill(waits, { score: 30, quality });
          expect(afterWeek(reloaded(during))).toEqual(before);
        }
      }
    }
  });

  it("brings no more for a job given up while the drill is played, and taken back", () => {
    const week = weekOf(10, [WORK, WORK, clock, REST, REST]);
    const job = (career: Career, has: boolean): Career =>
      api.buy(career, { type: "job", job: has });
    for (const quality of [0, 1]) {
      const honest = afterWeek(clockPlayed(week, quality));
      expect(afterWeek(job(clockPlayed(job(week, false), quality), true))).toEqual(honest);
      // Without the job for good its days are rest, and the drill is as fresh as that.
      const without = afterWeek(clockPlayed(job(week, false), quality));
      expect(without.steadiness).toBeGreaterThan(honest.steadiness);
      expect(afterWeek(job(clockPlayed(week, quality), false))).toEqual(without);
    }
  });

  it("lets everything else be changed while a drill waits, but not its own day", () => {
    const waits = drillOn(api, api.startDrill(weekOf(80, Array(5).fill(clock)), 1), 200);
    const { drill } = waits;
    expect(() => api.setSlot(waits, 1, REST, "week")).toThrow(CareerError);
    const other = api.setSlot(waits, 3, { do: "work" }, "week");
    expect(plannedIn(api.weekSlots(other)[3] as WeekSlot)).toEqual({ do: "work" });
    // Every week can be anything: this one has begun, and stays as it is.
    const always = api.setPlan(other, { standing: Array(5).fill(REST) });
    expect(api.weekSlots(always)).toEqual(api.weekSlots(other));
    expect(() => api.setPlan(always, { thisWeek: null })).toThrow(CareerError);
    // Also where nothing had been changed for this week before the drill began.
    const usual = weekOf(80, Array(5).fill(clock));
    const plain = api.setPlan(usual, { thisWeek: null, standing: Array(5).fill(clock) });
    const drills = api.setPlan(api.startDrill(plain, 1), { standing: Array(5).fill(REST) });
    expect(api.weekSlots(drills)).toEqual(api.weekSlots(plain));
    // And when both happen to be the same for a moment.
    const same = api.setPlan(waits, { standing: Array(5).fill(clock) });
    const own = api.setPlan(same, { thisWeek: null });
    expect(api.weekSlots(api.setPlan(own, { standing: Array(5).fill(REST) }))).toEqual(
      api.weekSlots(waits),
    );
    // What is entered by itself, and the answer that enters all the tour has.
    const enter = api.setPlan(always, { enter: ["pub", "open", "challenge"] });
    expect(enter.plan.enter).toContain("challenge");
    const { season, week } = begun.world;
    const cause = { type: "card-won", until: season + 2 } as const;
    const told = { id: 900, season, week, cause, read: true, answer: null };
    const asked = { ...enter, messages: [told], nextMessage: 901 };
    const answered = api.answer(asked, 900, "tour");
    expect(answered.plan.enter).toContain("floor");
    for (const career of [other, always, enter, answered]) {
      expect(career.drill).toEqual(drill);
      expect(plannedIn(api.weekSlots(career)[1] as WeekSlot)).toEqual(clock);
      expect(reloaded(career)).toEqual(career);
    }
    // The next week begins with the new plan.
    const next = api.goOn(api.finishDrill(answered, null));
    const [first] = api.weekSlots(next);
    expect(next.world.week).toBe(week + 1);
    expect(plannedIn(first as WeekSlot)).toEqual(REST);
  });

  it("keeps the day of a drill that waits from the events of its week", () => {
    const [open] = calendar(1).filter((p) => p.kind === "open");
    if (open === undefined) throw new Error("no open");
    const here = beforeOpen(CAREER.create(newPlayer("a day kept")), open);
    const last = SLOTS - 1;
    const planned = CAREER.setSlot(here, last, { do: "train", drill: "clock" }, "week");
    expect(CAREER.weekSlots(CAREER.enter(planned, open.id))[last]?.kind).toBe("event");
    const waits = CAREER.startDrill(planned, last);
    const over = CAREER.finishDrill(waits, null);
    for (const career of [waits, over]) {
      expect(CAREER.previewEvent(career, open.id)).toMatchObject({ ok: false, why: "slots" });
      expect(() => CAREER.enter(career, open.id)).toThrow(CareerError);
      // Nor by itself, whatever the player lets the plan enter meanwhile.
      const asked = CAREER.setPlan(career, { enter: ["open"] });
      expect(asked.world.entries).not.toContain(open.id);
      expect(CAREER.weekSlots(asked)[last]).toMatchObject({
        kind: "activity",
        activity: { drill: "clock" },
      });
    }
  });

  it("only practises with who is there", () => {
    const match = api.setSlot(begun, 0, { do: "train", drill: "practice-match" }, "week");
    const partners = api.drillPartners(match);
    expect(partners.map((p) => p.kind)).toEqual(["weaker", "even", "stronger"]);
    const [weaker, even, stronger] = partners.map((p) => p.person.average);
    expect(weaker).toBeLessThan(even as number);
    expect(stronger).toBeGreaterThan(even as number);
    const { id, last } = (partners[2] as Partner).person;
    expect(api.startDrill(match, 0, id).drill?.board.setup.opponent?.name).toContain(last);
    expect(() => api.startDrill(match, 0, match.world.playerId as number)).toThrow(CareerError);
    expect(() => api.startDrill(training(), 0, id)).toThrow(CareerError);
  });

  const toMatch = (): Career => runUntil(begun, (c) => c.world.due !== null);

  it("takes the result of a match once", () => {
    const due = toMatch();
    const after = reloaded(api.takeOn(due, "simulate"));
    expect(after.matches).toHaveLength(1);
    expect(after.world.due).toBeNull();
    expect(() => api.takeOn(after, "simulate")).toThrow(CareerError);
    // From the same save it comes out the same: trying again changes nothing.
    expect(api.takeOn(reloaded(due), "simulate")).toEqual(api.takeOn(due, "simulate"));
  });

  it("takes who throws first from the board before the first dart, and never after it", () => {
    const playing = api.takeOn(toMatch(), "play");
    const from = playing.match?.snapshot;
    if (from === undefined) throw new Error("no match is at the board");
    const starting = (side: 0 | 1): MatchSnapshot => {
      const rng = createRngStream(from.rng.seed, from.rng.draws);
      return snapshotMatch(startCareerMatch({ ...from.setup, firstStarter: side }, rng), rng);
    };
    const settled = api.keepMatch(playing, starting(1));
    expect(settled.match?.snapshot.setup.firstStarter).toBe(1);
    const { match, rng } = restoreMatch(starting(1));
    const hands = { aim: null, breathe: false, throw: false };
    const begun = api.keepMatch(
      settled,
      snapshotMatch(stepCareerMatch(match, hands, 10, rng).match, rng),
    );
    expect(() => api.keepMatch(begun, starting(0))).toThrow(CareerError);
  });

  it("lets nobody change a leg that is over, turn chance back or settle the start twice", () => {
    const playing = api.takeOn(toMatch(), "play");
    if (playing.match === null) throw new Error("no match is at the board");
    const { match, rng } = restoreMatch(playing.match.snapshot);
    const profile = { average: 60, checkoutRate: 0.3 };
    const one = simulateLegs(match.setup, profile, rng, [], (_, legs) => legs.length === 1);
    const at = snapshotMatch(startCareerMatch(match.setup, rng, one), rng);
    const kept = api.keepMatch(playing, at);
    expect(api.keepMatch(kept, at).match?.snapshot).toEqual(at);
    const [leg] = at.legs;
    if (leg === undefined) throw new Error("there is no leg");
    const [own, theirs] = leg.tallies;
    const changed = { ...leg, tallies: [{ ...own, s140: own.s140 + 1 }, theirs] as const };
    expect(() => api.keepMatch(kept, { ...at, legs: [changed] })).toThrow(CareerError);
    const { seed, draws } = at.rng;
    const earlier = { ...at, rng: { seed, draws: draws - 1 } };
    expect(() => api.keepMatch(kept, earlier)).toThrow(CareerError);
  });

  it("knows a start that a throw at the bull has settled, before the match's first step", () => {
    const playing = api.takeOn(toMatch(), "play");
    if (playing.match === null) throw new Error("no match is at the board");
    const { match, rng } = restoreMatch(playing.match.snapshot);
    const starts = ([0, 1] as const).map((firstStarter) => {
      const own = createRngStream(rng.seed, rng.draws);
      return snapshotMatch(startCareerMatch({ ...match.setup, firstStarter }, own), own, true);
    });
    const [mine, theirs] = starts as [MatchSnapshot, MatchSnapshot];
    const settled = reloaded(api.keepMatch(playing, theirs));
    expect(settled.match?.snapshot).toMatchObject({ settled: true, play: { timeMs: 0 } });
    expect(() => api.keepMatch(settled, mine)).toThrow(CareerError);
    // Nor can a save forget that it was.
    const { settled: _, ...rest } = theirs;
    const forgetful: MatchSnapshot = { ...rest, version: 1 };
    expect(() => api.keepMatch(settled, forgetful)).toThrow("this isn't the match at the board");
  });

  it("gives a match up once: every leg still needed goes to them", () => {
    const playing = reloaded(api.takeOn(toMatch(), "play"));
    const after = api.giveUp(playing);
    expect(after.match).toBeNull();
    expect(after.matches).toHaveLength(1);
    expect(after.matches[0]).toMatchObject({ won: false, average: 0 });
    expect(after.matches[0]?.score[0]).toBe(0);
    expect(reloaded(after)).toEqual(after);
    expect(() => api.giveUp(after)).toThrow(CareerError);
  });

  it("moves nobody's form by a match given up before there is anything to go by", () => {
    const playing = api.takeOn(toMatch(), "play");
    const { snapshot, opponent, event } = playing.match ?? {};
    if (snapshot === undefined || opponent === undefined)
      throw new Error("no match is at the board");
    const { match, rng } = restoreMatch(snapshot);
    // Without a dart, and after a first visit of theirs.
    const visit = playMatch(match, rng, ({ play }) => play.match.legs[0]?.visits[0]?.player === 1);
    const begun = api.keepMatch(playing, snapshotMatch(visit.match, rng));
    for (const career of [playing, begun]) {
      const after = api.giveUp(career);
      // The loss, and nothing for an average of nothing.
      expect(after.form).toBeCloseTo(career.form * 0.96 - 0.2, 1);
      const over = runUntil(after, (c) => c.world.results.some((r) => r.id === event));
      const draw = over.world.draws.find((d) => d.id === event);
      const thrown = (draw?.rounds ?? []).flatMap(({ matches }) =>
        matches.flatMap(({ a, b, result }) =>
          (a === opponent && b !== over.world.playerId) ||
          (b === opponent && a !== over.world.playerId)
            ? [result?.averages[a === opponent ? 0 : 1] ?? 0]
            : [],
        ),
      );
      const { form, average } = personOf(career.world, opponent);
      const better = thrown.reduce((n, x) => n + x, 0) / Math.max(1, thrown.length) - average;
      const expected = thrown.length === 0 ? form : 0.7 * form + 0.3 * better;
      expect(personOf(over.world, opponent).form).toBeCloseTo(
        Math.min(5, Math.max(-5, expected)),
        0,
      );
    }
  });

  it("counts what was thrown of a leg that is given up, and no nerve for its end", () => {
    const due = toMatch();
    const playing = api.takeOn({ ...due, options: { ...due.options, size: "short" } }, "play");
    if (playing.match === null) throw new Error("no match is at the board");
    const { match, rng } = restoreMatch(playing.match.snapshot);
    const { setup } = match;
    const profile = { average: 60, checkoutRate: 0.3 };
    // Not every match gets as far as its deciding leg.
    let legs = simulateLegs(setup, profile, rng, [], fromTheDecider(setup));
    while (scoreAfter(setup, legs).winner !== null) {
      legs = simulateLegs(setup, profile, rng, [], fromTheDecider(setup));
    }
    const { match: left } = playMatch(
      startCareerMatch(setup, rng, legs),
      rng,
      ({ play }) => currentLeg(play.match).visits.length > 3,
    );
    const at = api.keepMatch(playing, snapshotMatch(left, rng));
    const after = api.giveUp(at);
    const darts = matchStats(left)[0].darts;
    expect(after.season.stats.darts - at.season.stats.darts).toBe(darts);
    expect(after.matches.at(-1)?.average).toBeCloseTo(matchStats(left)[0].average, 1);
    // The leg that was left is kept as one, and the others as what they were.
    expect(after.playedLegs).toHaveLength(at.playedLegs.length + 1);
    expect(after.playedLegs.at(-1)?.leftAt).toBe(currentLeg(left.play.match).scores[0]);
    const nerve = (career: Career): number => career.attributes.nerve - at.attributes.nerve;
    expect(nerve(after)).toBeLessThan(nerve(api.takeOn(at, "simulate")) / 3);
  });

  it("puts a match at the board once, and goes on from where it stopped", () => {
    const due = toMatch();
    const playing = reloaded(api.takeOn(due, "play"));
    expect(api.waiting(playing)).toEqual({ kind: "match", atBoard: true });
    expect(() => api.takeOn(playing, "play")).toThrow(CareerError);
    expect(() => api.takeOn(playing, "join")).toThrow(CareerError);
    expect(() => api.setOptions(playing, { difficulty: "amateur" })).toThrow(CareerError);
    const { snapshot } = playing.match ?? {};
    if (snapshot === undefined) throw new Error("no match is at the board");
    const other = { ...snapshot, rng: { ...snapshot.rng, seed: "another" } };
    expect(() => api.keepMatch(playing, other)).toThrow(CareerError);
    const easier = { ...snapshot, setup: { ...snapshot.setup, opponent: null } };
    expect(() => api.keepMatch(playing, easier)).toThrow(CareerError);
    expect(api.takeOn(playing, "simulate").matches).toHaveLength(1);
  });

  it("keeps no match that a save couldn't hold", () => {
    const playing = api.takeOn(toMatch(), "play");
    const { snapshot } = playing.match ?? {};
    if (snapshot === undefined) throw new Error("no match is at the board");
    const { rng: _, ...withoutRng } = snapshot;
    const refused: readonly unknown[] = [
      null,
      { ...snapshot, heart: null },
      { ...snapshot, heart: { ...snapshot.heart, level: 7 } },
      { ...snapshot, more: 1 },
      { ...snapshot, version: 9 },
      { ...snapshot, play: null },
      { ...snapshot, legs: null },
      withoutRng,
      // Everything is of its kind, and the parts don't fit: the other one starts this leg.
      { ...snapshot, play: { ...snapshot.play, firstStarter: 1 - snapshot.play.firstStarter } },
    ];
    for (const bad of refused) {
      const act = () => api.keepMatch(playing, bad as typeof snapshot);
      expect(act, JSON.stringify(bad)?.slice(-200)).toThrow(CareerError);
    }
    const kept = api.keepMatch(playing, snapshot);
    expect(kept.match).toEqual(playing.match);
    expect(reloaded(kept)).toEqual(kept);
  });

  it("answers a message once, and only with what it asks", () => {
    const offered = runUntil(begun, (c) => api.waiting(c).kind === "message");
    const waits = api.waiting(offered);
    if (waits.kind !== "message") throw new Error("no message waits");
    const { id } = waits.message;
    expect(api.goOn(offered)).toBe(offered);
    expect(() => api.answer(offered, id, "maybe")).toThrow(CareerError);
    const [first] = api.viewMessage(offered, waits.message).choices;
    const answered = reloaded(api.answer(offered, id, first?.id ?? ""));
    expect(() => api.answer(answered, id, first?.id ?? "")).toThrow(CareerError);
  });
});

describe("the week", () => {
  it("fills its five slots with the plan, and gives events theirs from the end", () => {
    const week = runUntil(
      begun,
      (c) => c.week.stage === "plan" && api.weekSlots(c).some((s) => s.kind === "event"),
    );
    const slots = api.weekSlots(week);
    expect(slots).toHaveLength(5);
    const events = slots.filter((s) => s.kind === "event");
    expect(slots.slice(-events.length)).toEqual(events);
    expect(slots[0]).toMatchObject({ kind: "activity" });
    const [before, after] = [week, runUntil(week, (c) => at(c) > at(week))];
    expect(after.lastWeek).toMatchObject({ season: 1, week: before.world.week });
    expect(after.lastWeek?.done).toHaveLength(5 - events.length);
  });

  it("brings what the preview says", () => {
    const work = api.setPlan(begun, {
      thisWeek: [{ do: "work" }, { do: "rest" }, { do: "rest" }, { do: "rest" }, { do: "rest" }],
    });
    expect(api.previewSlot(work, { do: "work" })).toMatchObject({ money: 110, ok: true });
    const after = api.goOn(work);
    // What was entered before the week has begun is in its lines, too.
    const lines = after.lastWeek?.money.filter((l) => l.kind !== "event") ?? [];
    expect(lines.map((l) => [l.kind, l.amount])).toEqual([
      ["work", 110],
      ["living", -90],
    ]);
    const plan = { do: "train", drill: "long-breath" } as const;
    const { gains } = api.previewSlot(begun, plan);
    const trained = api.finishDrill(api.startDrill(api.setSlot(begun, 0, plan, "week"), 0), {
      score: 1,
      quality: 0,
    });
    expect(trained.attributes.breath - begun.attributes.breath).toBeCloseTo(gains.breath ?? 0);
  });

  it("changes by a slot exactly what the preview says", () => {
    const activities: readonly Activity[] = [
      { do: "rest" },
      { do: "work" },
      { do: "train", drill: "practice-match" },
      { do: "train", drill: "pressure" },
    ];
    const jobless = { ...begun, belongings: { ...begun.belongings, job: false } };
    for (const from of [begun, jobless]) {
      for (const freshness of [0, 3, 50, 95, 100]) {
        for (const activity of activities) {
          const shape = { ...from, freshness, form: 2.95 };
          const before = api.setPlan(shape, { thisWeek: [activity, REST, REST, REST, REST] });
          const { gains, ok, ...changes } = api.previewSlot(before, activity);
          const after = doSlot(before, 0, api.weekSlots(before).map(plannedIn)[0] ?? REST);
          expect(ok).toBe(activity.do !== "work" || from.belongings.job);
          for (const key of ["freshness", "form"] as const) {
            expect(after[key] - before[key], key).toBeCloseTo(changes[key], 5);
          }
          expect(after.money.account - before.money.account).toBe(changes.money);
          expect(after.week.done[0]?.gains).toEqual(gains);
        }
      }
    }
    // Nobody gets fresher than fresh, and nobody is paid for a job they don't have.
    expect(api.previewSlot({ ...begun, freshness: 100 }, REST).freshness).toBe(0);
    expect(api.previewSlot(jobless, { do: "work" })).toMatchObject({ money: 0, ok: false });
    expect(api.previewSlot(begun, { do: "train", drill: "practice-match" }).form).toBe(0.3);
  });

  it("goes on to the next event without a stop at every week, and stops for a question", () => {
    const next = api.goToNextEvent(begun);
    expect(api.waiting(next).kind).not.toBe("week");
    expect(at(next) - at(begun)).toBeGreaterThanOrEqual(2);
    expect(overallOf(next.attributes)).toBeGreaterThan(overallOf(begun.attributes));
    // Nothing planned and nothing asked: a year at most.
    const quiet = api.goToNextEvent(api.setPlan(emptied(begun), { enter: [] }));
    expect(at(quiet) - at(begun)).toBeLessThanOrEqual(52);
  }, 30_000);

  it("stops once where the pub league's break begins with nothing entered", () => {
    const career = api.setPlan(emptied(inWeek(atHome(begun, 1000), 9)), { enter: [] });
    const there = api.goToNextEvent(career);
    expect(api.waiting(there).kind).toBe("week");
    expect(api.openTip(there)?.asks).toBe(true);
    expect(api.openTip(career)?.asks).toBe(false);
    expect(there.world.week).toBeGreaterThan(9);
    expect(there.world.week).toBeLessThanOrEqual(11);
    // Not in every week of it, whether the player has turned it down or only goes on.
    const back = calendar(1).find((p) => p.kind === "pub" && p.week > 11)?.week ?? 0;
    for (const on of [there, api.turnDownOpens(there)]) {
      const next = api.goToNextEvent(on);
      expect(next.world.season > 1 || next.world.week >= back).toBe(true);
    }
  }, 30_000);

  it("pays for an event when it is entered and gives the money back when it is left", () => {
    const free = emptied(begun);
    const rich = { ...free, money: { ...free.money, account: 1000 } };
    const { total, ok, cost } = api.previewEvent(rich, "1:open-05");
    expect(ok).toBe(true);
    expect(cost.entry + cost.travel + cost.hotel).toBe(total);
    const entered = api.enter(rich, "1:open-05");
    expect(entered.money.account).toBe(1000 - total);
    expect(() => api.enter(entered, "1:open-05")).toThrow(CareerError);
    expect(api.leave(entered, "1:open-05").money.account).toBe(1000);
    const poor = { ...free, money: { ...free.money, account: 5 } };
    expect(api.previewEvent(poor, "1:open-05")).toMatchObject({ ok: false, why: "money" });
    expect(() => api.enter(poor, "1:open-05")).toThrow(CareerError);
  });

  it("asks when the plan wants to go where the money doesn't reach", () => {
    const short = runUntil(begun, (c) => {
      const waits = api.waiting(c);
      return waits.kind === "message" && waits.message.cause.type === "short-of-money";
    });
    const waits = api.waiting(short);
    if (waits.kind !== "message") throw new Error("no message waits");
    const days = (c: Career): number => c.plan.standing.filter((a) => a.do === "work").length;
    const works = api.answer(short, waits.message.id, "work");
    expect(days(works)).toBe(days(short) + 1);
    expect(api.waiting(api.goToNextEvent(short))).toEqual(waits);
  });

  /** The career with nothing entered. */
  function emptied(career: Career): Career {
    return career.world.entries.reduce(
      (c, id) => (c.world.entries.includes(id) ? api.leave(c, id) : c),
      career,
    );
  }
});

describe("belongings", () => {
  const rich = (account: number): Career => ({ ...begun, money: { ...begun.money, account } });

  it("cost what the preview says, once", () => {
    const home = { type: "room", room: "home" } as const;
    expect(api.previewPurchase(rich(100), home)).toMatchObject({ ok: false, why: "money" });
    expect(() => api.buy(rich(100), home)).toThrow(CareerError);
    const bought = api.buy(rich(1000), home);
    expect(bought.money.account).toBe(600);
    expect(() => api.buy(bought, home)).toThrow(CareerError);
    const back = api.buy(bought, { type: "room", room: "pub" });
    expect(api.previewPurchase(back, home)).toMatchObject({ price: 0, ok: true });
  });

  it("are given up when they can't be paid any more, and say so", () => {
    const coach = { level: 1, attribute: "nerve" } as const;
    const hired = api.buy(rich(70), { type: "coach", coach });
    let career = api.setPlan(hired, { thisWeek: null, standing: resting });
    career = runUntilWeek(career, 3);
    expect(career.belongings.coach).toBeNull();
    expect(career.messages.map((m) => m.cause)).toContainEqual({ type: "gave-up", what: "coach" });
    expect(career.money.account).toBeGreaterThanOrEqual(0);
  });

  it("need a name where a good coach is asked", () => {
    const coach = { level: 3, attribute: "nerve" } as const;
    const { ok, why } = api.previewPurchase(rich(1e6), { type: "coach", coach });
    expect([ok, why]).toEqual([false, "name"]);
  });

  const resting = Array.from({ length: 5 }, () => ({ do: "rest" }) as const);
  const runUntilWeek = (from: Career, weeks: number): Career => {
    let career = from;
    while (at(career) < at(from) + weeks) {
      career = api.waiting(career).kind === "week" ? api.goOn(career) : manager.step(career);
    }
    return career;
  };
});

it("reports the event being played and the last few, with both players' numbers", () => {
  let rounds = 0;
  let over = 0;
  let playedOn = false;
  runUntil(
    begun,
    (c) => c.world.season === 3 && c.world.week > 10,
    (now, before) => {
      expect(now.events.length).toBeLessThanOrEqual(KEPT_EVENTS);
      const report = now.events.at(-1);
      const line = now.matches.at(-1);
      if (report === undefined) return;
      if (now.matches.length > before.matches.length) {
        const [own, theirs] = report.matches.at(-1)?.numbers ?? [];
        expect(report.matches.map(({ numbers: _, ...m }) => m)).toEqual(
          now.matches.filter((m) => m.event === report.event),
        );
        expect(own).toMatchObject({ average: line?.average, s180: line?.s180 });
        expect(theirs?.average).toBe(line?.theirAverage);
        expect(own?.doublesHit).toBeLessThanOrEqual(own?.doubles ?? 0);
        expect(line).not.toHaveProperty("numbers");
        rounds = Math.max(rounds, report.matches.length);
      }
      const ended = now.world.results.some((r) => r.id === report.event);
      expect(report.over).toBe(ended);
      if (report.over) over++;
      const card = api.player(now).card !== null;
      if (!report.over || !card) expect(report.place[1]).toBeNull();
      if (before.world.season !== now.world.season) playedOn = true;
    },
    true,
  );
  expect(rounds).toBeGreaterThan(3);
  expect(over).toBeGreaterThan(10);
  expect(playedOn).toBe(true);
}, 60_000);

it("sees to it that everybody named in a career can be looked up", () => {
  const late = runUntil(practised(begun), (c) => c.world.season === 3 && c.world.week > 10);
  for (const { person } of late.meetings) expect(personOf(late.world, person).id).toBe(person);
  for (const m of late.messages) expect(api.viewMessage(late, m).text).not.toBe("");
  for (const m of late.matches) expect(planOf(m.event).kind).toBe(m.kind);
}, 60_000);
