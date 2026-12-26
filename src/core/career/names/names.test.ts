import { describe, expect, it } from "vitest";
import { everybodyNamed, LONG_NAMES } from "../../../scenarios/career/names";
import { sampleCareer } from "../../../scenarios/career/sample";
import { encodeSaveFile, NewerSaveError, SaveError } from "../../save-file";
import { CAREER, TOUR } from "../game";
import { encodeCareer } from "../save/save";
import { newPlayer } from "../testing/careers";
import { careerManager, plainManager } from "../testing/manager";
import { calendar, planOf } from "../tour/calendar";
import type { Career } from "../types";
import { NAMED_EVENTS, namedEvent, nameKeyOf } from "./events";
import { decodeNames, encodeNames, readNamesFile, writeNamesFile } from "./file";
import {
  byStanding,
  countOf,
  inventedName,
  leftOver,
  type Names,
  NO_NAMES,
  nameEvent,
  namePerson,
  peopleIn,
  putAllBack,
  takeIn,
  toShare,
} from "./names";
import { asInvented, calledWith, INVENTED, namedApi, namedTour } from "./show";
import { LONGEST, nameFault, tidyName } from "./text";

const tour = sampleCareer("tour");
const { world } = tour;
/** Another career, where every ID is somebody else. */
const away = CAREER.create(newPlayer("another"));
const [first, second] = byStanding(world);
if (first === undefined || second === undefined) throw new Error("nobody is in the world");
const NAME = { first: "Some", last: "Body", nickname: "The Example" } as const;

describe("a name", () => {
  it("is kept in one piece, with one space at a time", () => {
    expect(tidyName("  Some   Body ")).toBe("Some Body");
    // An "e" with its accent beside it is the one letter.
    expect(tidyName("Rene\u0301")).toBe("Ren\u00e9");
  });

  it("can be written with the letters and marks that names have", () => {
    for (const name of ["Zoë", "O'Example", "Łódź-Őr", "J.P.", "Example 2", "Пример", "例", "ﬁ"]) {
      expect(nameFault(tidyName(name), 20), name).toBeNull();
    }
  });

  it("can't be empty, too long, or without a letter", () => {
    expect(nameFault("", 5)).toBe("empty");
    expect(nameFault("abcde", 5)).toBeNull();
    expect(nameFault("abcdef", 5)).toBe("long");
    expect(nameFault("-- . --", 9)).toBe("no-letter");
    // Counted in letters, not in what they take.
    expect(nameFault("\u{1D538}".repeat(5), 5)).toBeNull();
  });

  it("can't have anything in it that nobody sees, or that turns the writing", () => {
    const unseen = {
      "a null": "\0",
      "a tab": "\t",
      "a new line": "\n",
      "an escape": "\u001b",
      "a delete": "\u007f",
      "a next line": "\u0085",
      "a soft hyphen": "\u00ad",
      "an Arabic letter mark": "\u061c",
      "a space without a width": "\u200b",
      "a joiner": "\u200d",
      "a left-to-right mark": "\u200e",
      "a right-to-left mark": "\u200f",
      "a line separator": "\u2028",
      "a paragraph separator": "\u2029",
      "an embedding": "\u202a",
      "an override": "\u202e",
      "an isolate": "\u2066",
      "the end of an isolate": "\u2069",
      "a byte order mark": "\ufeff",
      "half a letter": "\ud800",
      "a private letter": "\ue000",
      "a letter there isn't": "\u0378",
      "a tag": "\u{e0041}",
    };
    for (const [what, letter] of Object.entries(unseen)) {
      expect(nameFault(`a${letter}b`, 9), what).toBe("unseen");
    }
    for (const letter of ["\u05d0", "\u0627", "\u0710", "\ufb1d", "\u{1e900}"]) {
      expect(nameFault(`a${letter}b`, 9), letter).toBe("leftward");
    }
    expect(nameFault("a\u0330\u0331\u0332\u0333", 9)).toBe("piled");
  });

  it("is never taken for anything but text", () => {
    // It's a name like any other: the pages only ever write it as text.
    expect(nameFault("<b>&amp;</b>", 20)).toBeNull();
  });
});

describe("the events", () => {
  it("all have a place in the names, but for qualifiers, which follow their event", () => {
    const longest = Math.max(...NAMED_EVENTS.map(({ invented }) => invented.length));
    expect(longest).toBeLessThanOrEqual(LONGEST.event);
    for (const plan of calendar(1)) {
      const event = namedEvent(nameKeyOf(plan));
      expect(event, plan.id).not.toBeNull();
      expect(plan.name.startsWith(event?.invented ?? "?"), plan.name).toBe(true);
    }
    expect(new Set(NAMED_EVENTS.map(({ key }) => key)).size).toBe(NAMED_EVENTS.length);
  });

  it("are called what the calendar calls them while there are no names", () => {
    for (const plan of calendar(2)) expect(INVENTED.event(plan)).toBe(plan);
    expect(INVENTED.series("thursday-final")).toBe("The Thursday Eight");
    expect(INVENTED.series("world")).toBe("The World Championship");
    expect(INVENTED.school).toBe("The Card School");
  });

  it("take a name of their own, their series' with their number, and their qualifier theirs", () => {
    let names = nameEvent(NO_NAMES, "continental", "Example Tour");
    names = nameEvent(names, "continental-03", "A Stop on the Way");
    names = nameEvent(names, "thursday", "Example Nights");
    names = nameEvent(names, "seaside", "Example Cup 2");
    names = nameEvent(names, "world", "Example Finals");
    names = nameEvent(names, "school", "Example Lessons");
    const called = calledWith(names);
    const nameOf = (id: string): string => called.event(planOf(id)).name;
    expect(nameOf("1:continental-02")).toBe("Example Tour 2");
    expect(nameOf("1:continental-02-qualifier")).toBe("Example Tour 2: Qualifier");
    expect(nameOf("4:continental-03")).toBe("A Stop on the Way");
    expect(nameOf("4:continental-03-qualifier")).toBe("A Stop on the Way: Qualifier");
    expect(nameOf("1:thursday-05")).toBe("Example Nights: Night 5");
    expect(nameOf("1:thursday-final")).toBe("Example Nights: Last Night");
    expect(nameOf("1:seaside")).toBe("Example Cup 2");
    expect(nameOf("2:world-qualifier")).toBe("Example Finals: Qualifier");
    expect(nameOf("1:school-first-2")).toBe("Example Lessons: First Stage, Day 2");
    expect(nameOf("1:floor-02")).toBe("Floor Event 2");
    expect(called.series("continental")).toBe("Example Tour");
    expect(called.series("seaside")).toBe("Example Cup 2");
    expect(called.school).toBe("Example Lessons");
    const back = calledWith(nameEvent(names, "continental-03", null));
    expect(back.event(planOf("1:continental-03")).name).toBe("Example Tour 3");
  });
});

describe("the people", () => {
  const names = namePerson(NO_NAMES, world, first.id, NAME);

  it("are shown under their name wherever they are asked for, and are nobody else", () => {
    const shown = namedTour(TOUR, calledWith(names)).personOf(world, first.id);
    expect(shown).toEqual({ ...first, ...NAME });
    expect(asInvented(shown)).toBe(first);
    expect(namedTour(TOUR, calledWith(names)).personOf(world, second.id)).toBe(second);
  });

  it("get their own name back, one or all", () => {
    const two = nameEvent(namePerson(names, world, second.id, NAME), "world", "Example Finals");
    expect(countOf(two, world)).toEqual({ events: 1, people: 2 });
    const one = namePerson(two, world, first.id, null);
    expect([...peopleIn(one, world).keys()]).toEqual([second.id]);
    expect(putAllBack(two, world)).toEqual(NO_NAMES);
    // The name the game gave them isn't one of the player's.
    expect(namePerson(names, world, first.id, first)).toEqual(NO_NAMES);
  });

  it("are never the player, and nobody who isn't there", () => {
    expect(namePerson(NO_NAMES, world, world.playerId ?? 0, NAME)).toBe(NO_NAMES);
    expect(namePerson(NO_NAMES, world, 1e6, NAME)).toBe(NO_NAMES);
    const you = world.people.find(({ id }) => id === world.playerId);
    if (you === undefined) throw new Error("there is no player");
    const [career] = names.careers;
    if (career === undefined) throw new Error("there are no names");
    const own = { ...NAME, id: you.id, was: inventedName(you), country: you.country };
    const forged: Names = { ...names, careers: [{ ...career, people: [own] }] };
    expect(peopleIn(forged, world).size).toBe(0);
  });

  it("keep their names to themselves: another one with the same ID isn't called that", () => {
    const [career] = names.careers;
    if (career === undefined) throw new Error("there are no names");
    const people = career.people.map((p) => ({ ...p, was: "Somebody Else" }));
    expect(peopleIn({ ...names, careers: [{ ...career, people }] }, world).size).toBe(0);
    expect(peopleIn(names, away.world).size).toBe(0);
  });

  it("keep them as long as they are in the world, also once they have stopped", () => {
    const people = world.people.map((p) => (p.id === first.id ? { ...p, retired: 2 } : p));
    expect(peopleIn(names, { ...world, people }).size).toBe(1);
    const playing = people.filter((p) => p.retired === null && p.id !== world.playerId);
    const at = byStanding({ ...world, people }).findIndex((p) => p.id === first.id);
    expect(at).toBeGreaterThanOrEqual(playing.length);
  });
});

describe("names taken in", () => {
  const finals = nameEvent(NO_NAMES, "world", "Example Finals");
  const other = { first: "Quite", last: "Another", nickname: "" };

  it("win where both have one, and leave all the others alone", () => {
    const yours = nameEvent(
      nameEvent(namePerson(finals, world, first.id, NAME), "seaside", "My Cup"),
      "floor",
      "My Day",
    );
    const mine = namePerson(yours, world, second.id, NAME);
    let file = nameEvent(namePerson(NO_NAMES, world, first.id, other), "seaside", "Example Cup");
    file = nameEvent(file, "world", "Example Finals");
    const taking = takeIn(mine, world, file);
    // The one that is the same in both isn't lost.
    expect(taking).toMatchObject({
      ...{ events: 2, people: 1, foreign: false, left: 0 },
      replaced: { events: 1, people: 1 },
    });
    expect(Object.fromEntries(taking.names.events)).toEqual({
      ...{ world: "Example Finals", seaside: "Example Cup", floor: "My Day" },
    });
    expect(peopleIn(taking.names, world).get(first.id)).toMatchObject(other);
    expect(peopleIn(taking.names, world).get(second.id)).toMatchObject(NAME);
    expect(takeIn(taking.names, world, file).names).toEqual(taking.names);
  });

  it("can do without the people", () => {
    const file = namePerson(finals, world, first.id, NAME);
    const taking = takeIn(NO_NAMES, world, file, { withThem: false });
    expect(taking.names).toEqual(finals);
    expect(taking).toMatchObject({ events: 1, people: 0, left: 0 });
  });

  it("say how many are for people who aren't here", () => {
    const file = everybodyNamed(world, LONG_NAMES.words);
    const [career] = file.careers;
    if (career === undefined) throw new Error("there are no names");
    const people = career.people.map((p, i) => (i < 3 ? { ...p, was: "Somebody Else" } : p));
    const taking = takeIn(NO_NAMES, world, { ...file, careers: [{ ...career, people }] });
    expect(taking).toMatchObject({ people: people.length - 3, left: 3, foreign: false });
  });
});

describe("another career's names", () => {
  /** Everybody by a name that says who they are there. */
  const numbered = (of: typeof world): Names => {
    const all = everybodyNamed(of, LONG_NAMES.words);
    const careers = all.careers.map((c) => ({
      ...c,
      people: c.people.map((p) => ({ ...p, first: "Number", last: `N ${p.id}`, nickname: "" })),
    }));
    return toShare({ ...all, careers }, of);
  };
  const file = readNamesFile(writeNamesFile(numbered(world)));
  const who = (names: Names, of = away.world) =>
    [...peopleIn(names, of).values()].map((p) => `${p.id}: ${p.last}`).sort();

  it("are nobody's here until they are handed out", () => {
    expect(countOf(file, away.world).people).toBe(0);
    expect(countOf(file, world).people).toBe(world.people.length - 1);
  });

  it("go to people of the same country who play, the best to the best, and to nobody twice", () => {
    const { names, people: given, left, foreign } = takeIn(NO_NAMES, away.world, file);
    const people = [...peopleIn(names, away.world).values()];
    expect(foreign).toBe(true);
    expect(people).toHaveLength(given);
    expect(new Set(people.map((p) => p.last)).size).toBe(given);
    const sent = file.careers[0]?.people ?? [];
    expect(given + left).toBe(sent.length);
    const here = byStanding(away.world).filter((p) => p.retired === null);
    for (const country of new Set(sent.map((p) => p.country))) {
      const [names, owners] = [sent, here].map((l) => l.filter((p) => p.country === country));
      const got = people.filter((p) => p.country === country);
      // The rest of a country's names go to nobody, and to nobody from elsewhere.
      expect(got.length, country).toBe(Math.min(names?.length ?? 0, owners?.length ?? 0));
      const order = new Map(got.map((p) => [p.id, p.last]));
      expect(owners?.slice(0, got.length).map((p) => order.get(p.id))).toEqual(
        names?.slice(0, got.length).map((p) => p.last),
      );
    }
  });

  it("count those that a country has nobody for", () => {
    const [one] = file.careers;
    if (one === undefined) throw new Error("there are no names");
    const people = Array.from({ length: 500 }, (_, i) => ({
      ...{ id: i + 1, was: `Somebody ${i}`, country: first.country, ...NAME },
    }));
    const taking = takeIn(NO_NAMES, away.world, { ...file, careers: [{ ...one, people }] });
    const room = away.world.people.filter(
      (p) => p.country === first.country && p.retired === null && p.id !== away.world.playerId,
    ).length;
    expect(taking).toMatchObject({ people: room, left: 500 - room });
  });

  it("find the same people each time, also after the ranking has moved and some have stopped", () => {
    const once = takeIn(NO_NAMES, away.world, file).names;
    expect(who(takeIn(NO_NAMES, away.world, file).names)).toEqual(who(once));
    const people = away.world.people.map((p, i) => ({
      ...p,
      average: 180 - p.average,
      retired: i % 7 === 0 && p.id !== away.world.playerId ? 0 : p.retired,
    }));
    const later = { ...away.world, people: people.reverse() };
    expect(byStanding(later).map((p) => p.id)).not.toEqual(byStanding(away.world).map((p) => p.id));
    // Those who were left over may find somebody. Nobody who has a name gets another.
    const again = new Set(who(takeIn(once, later, file).names, later));
    for (const kept of who(once)) expect(again).toContain(kept);
  });

  it("go back to whom they were for when they come home by a file", () => {
    const there = takeIn(NO_NAMES, away.world, file).names;
    const back = readNamesFile(writeNamesFile(toShare(there, away.world)));
    const home = takeIn(NO_NAMES, world, back);
    expect(home).toMatchObject({ people: countOf(there, away.world).people, left: 0 });
    for (const { id, last } of peopleIn(home.names, world).values()) expect(last).toBe(`N ${id}`);
  });

  it("wait for the next career, where they go only to who has none", () => {
    const [best] = byStanding(away.world);
    if (best === undefined) throw new Error("nobody is here");
    const names = namePerson(file, away.world, best.id, NAME);
    const taking = leftOver(names, away.world);
    if (taking === null) throw new Error("nobody would get one");
    expect(taking.replaced).toEqual({ events: 0, people: 0 });
    expect(peopleIn(taking.names, away.world).get(best.id)).toMatchObject(NAME);
    expect(taking.people).toBe(countOf(taking.names, away.world).people - 1);
    // Once is enough, and the career before still has them.
    expect(leftOver(taking.names, away.world)).toBeNull();
    expect(peopleIn(taking.names, world).size).toBe(world.people.length - 1);
    expect(toShare(taking.names, away.world).careers).toHaveLength(1);
    expect(leftOver(NO_NAMES, away.world)).toBeNull();
  });
});

describe("a name over the seasons", () => {
  it("stays with its person when they stop and in the old results, and is never anybody else's", () => {
    let career = away;
    const names = everybodyNamed(career.world, LONG_NAMES.words);
    const called = calledWith(names);
    const invented = new Map(career.world.people.map((p) => [p.id, inventedName(p)]));
    const { step } = plainManager(CAREER);
    while (career.world.season < 4) career = step(career);
    const { people, playerId, titles } = career.world;
    const stopped = people.filter((p) => p.retired !== null && invented.has(p.id));
    const came = people.filter((p) => !invented.has(p.id));
    expect(stopped.length).toBeGreaterThan(30);
    expect(came.length).toBeGreaterThan(30);
    expect(new Set(people.map((p) => p.id)).size).toBe(people.length);
    for (const person of people) {
      const { last } = called.person(person, career.world);
      const has = invented.has(person.id) && person.id !== playerId;
      expect(last, inventedName(person)).toBe(has ? LONG_NAMES.words.last : person.last);
      // An ID is one person's for good.
      if (has) expect(inventedName(person)).toBe(invented.get(person.id));
    }
    const { personOf } = namedTour(TOUR, called);
    const old = titles.filter(({ winner }) => stopped.some((p) => p.id === winner));
    expect(old.length).toBeGreaterThan(0);
    for (const { winner } of old) {
      expect(personOf(career.world, winner).last).toBe(LONG_NAMES.words.last);
    }
  }, 60_000);
});

describe("a file of names", () => {
  const names = nameEvent(namePerson(NO_NAMES, world, first.id, NAME), "seaside", "Example Cup");
  const text = writeNamesFile(names);
  const parsed = () => JSON.parse(text);

  it("holds what was put in, in both wrappings", () => {
    expect(readNamesFile(text)).toEqual(names);
    expect(decodeNames(encodeNames(names))).toEqual(names);
    expect(readNamesFile(`\ufeff${text}`)).toEqual(names);
    // Whoever reads it sees who is meant.
    expect(text).toContain(inventedName(first));
    expect(text).toContain("The Seaside Classic");
  });

  it("has room for a whole tour", () => {
    const all = everybodyNamed(world, LONG_NAMES.wide);
    expect(readNamesFile(writeNamesFile(all))).toEqual(all);
    expect(writeNamesFile(all).length).toBeLessThan(200_000);
  });

  it("is refused as a whole, with why, when anything in it is wrong", () => {
    const event = { event: "seaside", name: "Example Cup" };
    const person = parsed().careers[0].people[0];
    const people = (change: object) => ({ people: [{ ...person, ...change }] });
    const career = (change: object) => ({
      careers: [{ world: "12345678", people: [person], ...change }],
    });
    const wrong: Readonly<Record<string, [object, RegExp]>> = {
      "another format": [{ format: "oche-run" }, /no names in it/],
      "no version": [{ version: "1" }, /version/],
      "version 0": [{ version: 0 }, /version/],
      "something else beside it": [{ more: 1 }, /more/],
      "no list of events": [{ events: {} }, /events/],
      "too many events": [{ events: new Array(1001).fill(event) }, /events/],
      "an event nobody knows": [{ events: [{ ...event, event: "nothing" }] }, /events\[0\]/],
      "an event twice": [{ events: [event, event] }, /twice/],
      "an event without a name": [{ events: [{ ...event, name: "" }] }, /events\[0\]\.name/],
      "a name that is no text": [{ events: [{ ...event, name: 7 }] }, /events\[0\]\.name/],
      "a name too long": [{ events: [{ ...event, name: "x".repeat(33) }] }, /too long/],
      "a name far too long": [{ events: [{ ...event, name: "x".repeat(1e5) }] }, /200/],
      "a name that turns the writing": [
        { events: [{ ...event, name: "a\u202eb" }] },
        /nobody can see/,
      ],
      "a name over two lines": [{ events: [{ ...event, name: "a\nb" }] }, /nobody can see/],
      "a world that is none": [career({ world: "__proto__" }), /world/],
      "a person twice": [career({ people: [person, person] }), /twice/],
      "too many people": [career({ people: new Array(2001).fill(person) }), /people/],
      "a person without a last name": [career(people({ last: " " })), /last/],
      "a person with no ID": [career(people({ id: 1.5 })), /id/],
      "a person from nowhere": [career(people({ country: "XXX" })), /XXX/],
      "a person with more to them": [career(people({ average: 180 })), /average/],
      "a person from another career that is none": [career(people({ from: "x:1" })), /from/],
      "a career twice": [
        { careers: [1, 2].map(() => ({ world: "12345678", people: [] })) },
        /twice/,
      ],
    };
    for (const [what, [change, why]] of Object.entries(wrong)) {
      const file = JSON.stringify({ ...parsed(), ...change });
      expect(() => readNamesFile(file), what).toThrow(why);
    }
    for (const file of ["", "null", "[]", "7", text.slice(0, -9), "<html></html>"]) {
      expect(() => readNamesFile(file), file.slice(0, 9)).toThrow();
    }
    expect(() => readNamesFile(" ".repeat(1_000_001))).toThrow(/long/);
    // An object by this name is a field like any other, and none the game knows.
    const proto = text.replace("{", '{ "__proto__": { "events": [] },');
    expect(() => readNamesFile(proto)).toThrow(/__proto__/);
    expect(() => readNamesFile(text.replace('"was"', '"__proto__"'))).toThrow(/__proto__/);
  });

  it("from a newer game is told from a damaged one, whatever else is in it", () => {
    const newer = JSON.stringify({ format: "oche-names", version: 2, sheets: [] });
    expect(() => readNamesFile(newer)).toThrow(NewerSaveError);
    const kept = encodeSaveFile({ format: "oche-names", version: 2 }, {});
    expect(() => decodeNames(kept)).toThrow(NewerSaveError);
    expect(() => decodeNames(encodeNames(names).replace("Example Cup", "Example Cap"))).toThrow(
      SaveError,
    );
  });
});

describe("a career", () => {
  const all = (career: Career) => calledWith(everybodyNamed(career.world, LONG_NAMES.words));

  it("goes on the same with and without names, to the last letter of its save", () => {
    const start = CAREER.create(newPlayer("names"));
    const named = namedApi(CAREER, all(start));
    for (const manager of [plainManager, careerManager]) {
      let [bare, dressed] = [start, start];
      const [one, other] = [manager(CAREER), manager(named)];
      for (let step = 0; step < 60; step++) {
        bare = one.step(bare);
        dressed = other.step(dressed);
      }
      expect(bare.world.week).toBeGreaterThan(3);
      const save = encodeCareer(dressed);
      expect(save).toBe(encodeCareer(bare));
      for (const name of Object.values(LONG_NAMES.words)) expect(save).not.toContain(name);
    }
  });

  it("puts nobody's new name into a match at the board", () => {
    const match = sampleCareer("match");
    const named = namedApi(CAREER, all(match));
    const [bare, dressed] = [CAREER.takeOn(match, "play"), named.takeOn(match, "play")];
    expect(named.due(match)?.opponent.last).toBe(LONG_NAMES.words.last);
    expect(encodeCareer(dressed)).toBe(encodeCareer(bare));
    expect(encodeCareer(named.giveUp(dressed))).toBe(encodeCareer(CAREER.giveUp(bare)));
  });

  it("writes its messages with the names, also those from long ago", () => {
    const { last } = LONG_NAMES.words;
    const messages = [
      { type: "draw", event: "3:seaside", round: "Last 32", opponent: first.id },
      { type: "invitation", event: "3:thursday-01" },
      { type: "title", event: "3:world" },
      { type: "lapsed", events: ["3:open-10", "3:floor-02"], refund: 0 },
    ] as const;
    const names = nameEvent(
      nameEvent(namePerson(NO_NAMES, world, first.id, { ...NAME, last }), "seaside", "Example Cup"),
      "world",
      "The Example Finals",
    );
    const called = calledWith(
      nameEvent(nameEvent(names, "floor", "Example Day"), "open-10", "Fair"),
    );
    const [draw, invitation, title, lapsed] = messages.map((cause) => {
      const message = { id: 1, season: 3, week: 1, cause, read: false, answer: null };
      return CAREER.viewMessage(tour, message, called);
    });
    expect(draw).toMatchObject({ title: "Example Cup", text: `Last 32: you play Some ${last}.` });
    expect(invitation?.title).toBe("The Thursday Eight: Night 1");
    expect(title?.title).toBe("You won the Example Finals");
    expect(lapsed?.text).toContain("Fair and Example Day 2");
  });
});
