import { describe, expect, it } from "vitest";
import { everybodyNamed, LONG_NAMES } from "../../../scenarios/career/names";
import { sampleCareer } from "../../../scenarios/career/sample";
import { createRng } from "../../rng";
import { encodeSaveFile, NewerSaveError, SaveError } from "../../save-file";
import { CAREER, TOUR } from "../game";
import { encodeCareer } from "../save/save";
import { newPlayer } from "../testing/careers";
import { careerManager, plainManager } from "../testing/manager";
import { calendar, planOf } from "../tour/calendar";
import type { Career } from "../types";
import { drawNameOf, firstNameKind } from "../world/names";
import type { Person } from "../world/types";
import { NAMED_EVENTS, namedEvent, nameKeyOf } from "./events";
import { decodeKept, decodeNames, encodeNames, readNamesFile, writeNamesFile } from "./file";
import {
  byStanding,
  carryOver,
  countOf,
  hasAll,
  inventedName,
  KEPT_CAREERS,
  KEPT_OTHERS,
  leftOver,
  type NamedPerson,
  type Names,
  NO_NAMES,
  nameEvent,
  namePerson,
  peopleIn,
  takeIn,
  toShare,
  waitingIn,
} from "./names";
import { asInvented, calledWith, INVENTED, namedApi, namedTour } from "./show";
import { briefly, LONGEST, nameFault, tidyName } from "./text";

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
    // However wide a space is, it is one.
    expect(tidyName("\u3000Some\u2003\u00a0Body\u2009")).toBe("Some Body");
    expect(nameFault(tidyName("\u2003\u3000"), 9)).toBe("empty");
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
      "a Hangul filler": "\u3164",
      "a Hangul filler of half the width": "\uffa0",
      "a Hangul filler in front": "\u115f",
      "a Hangul filler in the middle": "\u1160",
      "a joiner of marks": "\u034f",
      "a choice of a picture": "\ufe0f",
      "a braille sign without a dot": "\u2800",
    };
    for (const [what, letter] of Object.entries(unseen)) {
      expect(nameFault(`a${letter}b`, 9), what).toBe("unseen");
      expect(nameFault(letter, 9), what).toBe("unseen");
    }
    for (const letter of ["\u05d0", "\u0627", "\u0710", "\ufb1d", "\u{1e900}"]) {
      expect(nameFault(`a${letter}b`, 9), letter).toBe("leftward");
    }
    expect(nameFault("a\u0330\u0331\u0332\u0333", 9)).toBe("piled");
    // It would strike out what stands before the name.
    expect(nameFault("\u0338\u0338 Bob", 9)).toBe("mark-first");
    expect(nameFault("B\u0338ob", 9)).toBeNull();
  });

  it("of a stranger's is only quoted as far as it can be seen, and never at length", () => {
    expect(briefly("file.x is missing")).toBe("file.x is missing");
    expect(briefly("a\u202e\u0338\u05d0\n b\0")).toBe("a b");
    const long = briefly(`file.${"\u{1D538}".repeat(5e5)} isn't a known field`);
    expect([...long].length).toBeLessThan(130);
    expect(long).toMatch(/^file\..*…\p{L}+ isn't a known field$/u);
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
      const names = sent.filter((p) => p.country === country);
      const owners = here.filter((p) => p.country === country);
      const got = people.filter((p) => p.country === country);
      // The rest of a country's names go to nobody, and to nobody from elsewhere.
      expect(got.length, country).toBe(Math.min(names.length, owners.length));
      const order = new Map(got.map((p) => [p.id, p.last]));
      for (const kind of ["man", "woman"] as const) {
        const theirs = names.filter((p) => firstNameKind(p.was.split(" ")[0] ?? "") === kind);
        const them = owners.filter((p) => firstNameKind(p.first) === kind);
        const both = Math.min(theirs.length, them.length);
        expect(them.slice(0, both).map((p) => order.get(p.id))).toEqual(
          theirs.slice(0, both).map((p) => p.last),
        );
      }
    }
  });

  /** The names of some people there, by what the game calls them and what they are called. */
  const fileFor = (people: readonly Partial<NamedPerson>[]): Names => ({
    events: new Map(),
    careers: [
      {
        world: "00000000",
        people: people.map((p, i) => ({
          ...{ id: i + 1, was: "Nobody Known", country: "ENG" as const },
          ...{ first: "Example", last: `Number ${i}`, nickname: "", ...p },
        })),
      },
    ],
  });
  const english = byStanding(away.world).filter((p) => p.country === "ENG" && p.retired === null);
  const kindOf = ({ first }: Pick<Person, "first">) => firstNameKind(first);
  const women = english.filter((p) => kindOf(p) === "woman");
  const got = (names: Names) => peopleIn(names, away.world);
  const rng = createRng("kinds");
  const wasA = (kind: "man" | "woman") => {
    const { first, last } = drawNameOf(kind, "ENG", rng);
    return `${first} ${last}`;
  };

  it("go to a face of their kind, as long as there is one without a name", () => {
    expect(women.length).toBeGreaterThan(3);
    // The women's names come last, so the men's would have had the first pick of everybody.
    const file = [
      ...english.filter((p) => kindOf(p) === "man").map(() => wasA("man")),
      ...women.map(() => wasA("woman")),
    ];
    const all = got(takeIn(NO_NAMES, away.world, fileFor(file.map((was) => ({ was })))).names);
    expect(all.size).toBe(english.length);
    for (const person of english) {
      const at = Number(all.get(person.id)?.last.split(" ")[1]);
      expect(firstNameKind(file[at]?.split(" ")[0] ?? "")).toBe(kindOf(person));
    }
  });

  it("go to the other kind once there is nobody left of theirs", () => {
    const names = Array.from({ length: women.length + 2 }, () => ({ was: wasA("woman") }));
    const all = got(takeIn(NO_NAMES, away.world, fileFor(names)).names);
    expect(all.size).toBe(names.length);
    for (const { id } of women) expect(all.has(id)).toBe(true);
    const others = english.filter((p) => kindOf(p) === "man");
    expect([...all.keys()].filter((id) => others.some((p) => p.id === id))).toEqual(
      others.slice(0, 2).map((p) => p.id),
    );
  });

  it("go by the new first name where the old one says nothing, and else to who is left over", () => {
    const [woman] = women;
    const [man] = english.filter((p) => kindOf(p) === "man");
    if (woman === undefined || man === undefined) throw new Error("nobody is there");
    const known = drawNameOf("woman", "ENG", rng).first;
    const only = got(takeIn(NO_NAMES, away.world, fileFor([{ first: known }])).names);
    expect([...only.keys()]).toEqual([woman.id]);
    // The first is of no kind the game knows, but the ones after it have a claim.
    const claims = english.map((p) => ({ was: wasA(kindOf(p) ?? "man") }));
    const names = [{}, ...claims.slice(1)];
    const all = got(takeIn(NO_NAMES, away.world, fileFor(names)).names);
    const nobodys = [...all.values()].filter((p) => p.last === "Number 0");
    expect(nobodys).toHaveLength(1);
    const kinds = [...all.values()].filter((p) => {
      const at = Number(p.last.split(" ")[1]);
      return (
        at > 0 &&
        kindOf({ first: claims[at]?.was.split(" ")[0] ?? "" }) !==
          kindOf({ first: p.was.split(" ")[0] ?? "" })
      );
    });
    expect(kinds).toEqual([]);
  });

  it("that could be either's have the last place left before one of the other kind", () => {
    const men = english.length - women.length;
    const names = [
      ...Array.from({ length: men - 1 }, () => ({ was: wasA("man") })),
      ...Array.from({ length: women.length + 1 }, () => ({ was: wasA("woman") })),
      { last: "Either" },
    ];
    const taking = takeIn(NO_NAMES, away.world, fileFor(names));
    expect(taking).toMatchObject({ people: english.length, left: 1 });
    const owner = [...got(taking.names).values()].find((p) => p.last === "Either");
    expect(firstNameKind(owner?.was.split(" ")[0] ?? "")).toBe("man");
  });

  it("leave the player's own alone while anybody else is left in that country", () => {
    const [best, next] = women;
    if (best === undefined || next === undefined) throw new Error("nobody is there");
    const yours = namePerson(NO_NAMES, away.world, best.id, NAME);
    const one = takeIn(yours, away.world, fileFor([{ was: wasA("woman") }]));
    expect(one.replaced).toEqual({ events: 0, people: 0 });
    expect(got(one.names).get(best.id)).toMatchObject(NAME);
    expect(got(one.names).get(next.id)?.last).toBe("Number 0");
    // A man without a name comes before a woman who has one.
    const some = takeIn(yours, away.world, fileFor(women.map(() => ({ was: wasA("woman") }))));
    expect(some.replaced.people).toBe(0);
    expect(some.people).toBe(women.length);
    // With as many names as people somebody has to give way, and that is said.
    const all = takeIn(yours, away.world, fileFor(english.map(() => ({ was: wasA("man") }))));
    expect(all).toMatchObject({ people: english.length, left: 0, replaced: { people: 1 } });
    expect(got(all.names).get(best.id)?.last).not.toBe(NAME.last);
  });

  it("find their person once, though a file has the same one twice", () => {
    const once = takeIn(NO_NAMES, away.world, fileFor([{ was: wasA("man") }])).names;
    const [first] = got(once).values();
    if (first?.from === undefined) throw new Error("nobody has got it");
    const twice = fileFor([
      { id: 8, was: first.was, last: "The First", from: first.from },
      { id: 9, was: first.was, last: "The Second", from: first.from },
    ]);
    const taking = takeIn(once, away.world, twice);
    expect(taking.people).toBe(2);
    expect([...got(taking.names).values()].map((p) => p.last).sort()).toEqual([
      "The First",
      "The Second",
    ]);
    expect(got(taking.names).get(first.id)?.last).toBe("The First");
  });

  it("aren't offered again once the original one is back", () => {
    const names: Names = { ...NO_NAMES, careers: fileFor([{}, {}]).careers };
    const all = leftOver(names, away.world)?.names ?? NO_NAMES;
    expect(got(all).size).toBe(2);
    const [one] = got(all).keys();
    const less = namePerson(all, away.world, one ?? 0, null);
    expect(got(less).size).toBe(1);
    expect(leftOver(less, away.world)).toBeNull();
    // One the player has thought up themselves takes nothing along.
    const [other] = english.filter((p) => !got(all).has(p.id));
    const own = namePerson(names, away.world, other?.id ?? 0, NAME);
    expect(namePerson(own, away.world, other?.id ?? 0, null)).toEqual(names);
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

  it("fit into a file of the desktop game with all the careers there can be", () => {
    // The longest name, of letters that take the most room, and with where it is from.
    const long = (letters: number) => "\u{20000}".repeat(letters);
    const people = byStanding(world).map((p) => ({
      ...{ id: 100_000 + p.id, was: inventedName(p), country: p.country },
      ...{ first: long(LONGEST.first), last: long(LONGEST.last) },
      ...{ nickname: long(LONGEST.nickname), from: `0123abcd:${100_000 + p.id}` },
    }));
    const careers = Array.from({ length: KEPT_CAREERS }, (_, i) => ({
      ...{ world: `0000000${i}`, people },
    }));
    const events = new Map(NAMED_EVENTS.map(({ key }) => [key, long(LONGEST.event)]));
    const text = encodeNames({ events, careers });
    expect(decodeNames(text).careers).toHaveLength(KEPT_CAREERS);
    // `MAX_TEXT_BYTES` in `electron/file-store.ts`.
    expect(new TextEncoder().encode(text).length).toBeLessThan(1_000_000);
  });

  it("can be handed out and kept, whatever number and text the file had", () => {
    const wide = (id: number): Names => ({
      events: new Map(),
      careers: [
        {
          world: "ffffffff",
          people: [
            {
              ...{ id, was: '\u0001"\\'.repeat(66), country: first.country },
              ...{
                first: "\u{20000}".repeat(LONGEST.first),
                last: "\u{20000}".repeat(LONGEST.last),
              },
              nickname: `L${"\u{1D160}".normalize("NFC")}`,
            },
          ],
        },
      ],
    });
    const most = readNamesFile(writeNamesFile(wide(999_999_999)));
    const { names, people } = takeIn(NO_NAMES, world, most);
    expect(people).toBe(1);
    expect(decodeNames(encodeNames(names))).toEqual(names);
    // One more, and it couldn't be said whose name it was.
    for (const id of [1_000_000_000, Number.MAX_SAFE_INTEGER]) {
      expect(() => readNamesFile(writeNamesFile(wide(id)))).toThrow(/id must be at most/);
    }
  });

  it("wait for as many careers as are kept, and are offered one career after the other", () => {
    const [own] = file.careers;
    const [one] = own?.people ?? [];
    if (own === undefined || one === undefined) throw new Error("there are no names");
    const from = (at: number) => ({
      world: `0000000${at}`,
      people: [{ ...one, id: 5000 + at, was: "Somebody Else", last: `Career ${"abcdefgh"[at]}` }],
    });
    const before: Names = {
      events: new Map(),
      careers: Array.from({ length: KEPT_OTHERS }, (_, at) => from(at)),
    };
    expect(waitingIn(before, away.world)).toBe(KEPT_OTHERS);
    let names = namePerson(before, away.world, byStanding(away.world).at(-1)?.id ?? 0, NAME);
    expect(waitingIn(names, away.world)).toBe(KEPT_OTHERS);
    expect(decodeNames(encodeNames(names))).toEqual(names);
    for (const { people } of before.careers) {
      const next = leftOver(names, away.world);
      expect(next?.people).toBe(1);
      names = next?.names ?? NO_NAMES;
      const given = [...peopleIn(names, away.world).values()].map(({ last }) => last);
      expect(given).toContain(people[0]?.last);
    }
    expect(leftOver(names, away.world)).toBeNull();
    // They are the same names in the career after that, and not twice as many. The player's own is one more.
    expect(waitingIn(names, world)).toBe(KEPT_OTHERS + 1);
  });
});

describe("names that couldn't be kept", () => {
  const cup = (names: Names, name: string | null) => nameEvent(names, "seaside", name);
  const finals = (names: Names, name: string | null) => nameEvent(names, "world", name);
  const one = namePerson(cup(NO_NAMES, "Example Cup"), world, first.id, NAME);

  it("go over what somebody else has kept, which else stays as it is", () => {
    const mine = finals(namePerson(cup(one, null), world, first.id, null), "Mine");
    const theirs = nameEvent(namePerson(one, world, second.id, NAME), "floor", "Theirs");
    const both = carryOver(one, mine, theirs);
    expect(Object.fromEntries(both.events)).toEqual({ world: "Mine", floor: "Theirs" });
    expect([...peopleIn(both, world).keys()]).toEqual([second.id]);
    // The same name changed by both is this window's.
    expect(carryOver(one, cup(one, "Mine"), cup(one, "Theirs")).events.get("seaside")).toBe("Mine");
    const other = namePerson(one, world, first.id, { ...NAME, last: "Mine" });
    const third = namePerson(one, world, first.id, { ...NAME, last: "Theirs" });
    expect(peopleIn(carryOver(one, other, third), world).get(first.id)?.last).toBe("Mine");
  });

  it("aren't taken for put back in a file that was begun anew", () => {
    const theirs = namePerson(finals(NO_NAMES, "Theirs"), world, second.id, NAME);
    const both = carryOver(one, one, theirs, []);
    expect(Object.fromEntries(both.events)).toEqual({ seaside: "Example Cup", world: "Theirs" });
    expect(new Set(peopleIn(both, world).keys())).toEqual(new Set([first.id, second.id]));
    expect([hasAll(both, one), hasAll(both, theirs), hasAll(theirs, one)]).toEqual([
      ...[true, true, false],
    ]);
    const other = namePerson(one, world, first.id, { ...NAME, last: "Other" });
    expect(hasAll(other, one)).toBe(false);
    expect(carryOver(one, one, other, [])).toEqual(other);
    // One this window has had before is older than what it has.
    expect(carryOver(one, one, other, [NO_NAMES, other])).toEqual(one);
    const cups = cup(one, "Older");
    expect(carryOver(one, one, cups, [cups]).events.get("seaside")).toBe("Example Cup");
  });

  it("leave the names of the careers that came last", () => {
    const from = (...worlds: string[]): Names => {
      const [own] = one.careers;
      if (own === undefined) throw new Error("there are no names");
      return { events: new Map(), careers: worlds.map((world) => ({ ...own, world })) };
    };
    const before = from("c", "b", "a", "z");
    // Another window has begun the next career in the meantime.
    const theirs = from("d", "c", "b", "a");
    const both = carryOver(before, finals(before, "Mine"), theirs);
    expect(both.careers.map(({ world }) => world)).toEqual(["d", "c", "b", "a"]);
    expect(both.events.get("world")).toBe("Mine");
  });

  it("have a mark for that in their own file, and none in one to hand on", () => {
    expect(decodeKept(encodeNames(one))).toEqual({ names: one, anew: null });
    expect(decodeKept(encodeNames(one, "0123abcd"))).toEqual({ names: one, anew: "0123abcd" });
    for (const mark of ["", "0123ABCD", "0123abcd0", "x".repeat(1e5)]) {
      expect(() => decodeKept(encodeNames(one, mark)), mark.slice(0, 9)).toThrow(/anew/);
    }
    const file = JSON.parse(writeNamesFile(one));
    expect(() => readNamesFile(JSON.stringify({ ...file, anew: "0123abcd" }))).toThrow(/anew/);
  });

  it("are nothing where nothing has changed", () => {
    const theirs = finals(NO_NAMES, "Theirs");
    expect(carryOver(one, one, theirs)).toBe(theirs);
    expect(carryOver(one, one, NO_NAMES)).toBe(NO_NAMES);
    expect(carryOver(NO_NAMES, one, NO_NAMES)).toEqual(one);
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

  it("with a megabyte of text anywhere in it is refused in few words", () => {
    const FULL = 990_000;
    const wrap = (value: string, at: string, name = "x") => {
      const event = { event: "seaside", was: "", name: "Example Cup" };
      const person = { ...parsed().careers[0].people[0], from: "12345678:1" };
      const career = { world: "12345678", people: [person] };
      const file = { ...parsed(), events: [event], careers: [career] };
      const parts = { file, event, career, person };
      const [part, field = ""] = at.split(".");
      Object.assign(parts[part as keyof typeof parts], { [field || name]: value });
      return JSON.stringify(file);
    };
    const fields = {
      file: ["format", "version", "events", "careers"],
      event: ["event", "was", "name"],
      career: ["world", "people"],
      person: ["id", "was", "country", "first", "last", "nickname", "from"],
    };
    const huge = ["\u202e", "\u0338", "W", "\n"].map((c) => c.repeat(Math.floor(FULL / 8)));
    for (const [part, names] of Object.entries(fields)) {
      const files = [
        ...names.flatMap((field) =>
          [...huge, "x".repeat(FULL)].map((text) => wrap(text, `${part}.${field}`)),
        ),
        // The name of a field can be as long as anything else.
        ...[...huge, "x".repeat(FULL)].map((name) => wrap("", part, name)),
      ];
      for (const file of files) {
        expect(file.length).toBeLessThan(1_000_000);
        let why = "";
        try {
          readNamesFile(file);
        } catch (error) {
          why = String(error);
        }
        expect(why, part).not.toBe("");
        expect([...briefly(why)].length, part).toBeLessThan(130);
        expect(briefly(why), part).not.toMatch(/\u202e|\u0338|\n/);
      }
      // What the game reads itself says no more than it has to, either.
      for (const field of names) {
        const file = wrap("x".repeat(FULL), `${part}.${field}`);
        expect(() => readNamesFile(file), field).toThrow(/^.{1,200}$/s);
      }
    }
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

  it("goes on the same with and without names, to the last letter of its save", {
    timeout: 60_000,
  }, () => {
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
