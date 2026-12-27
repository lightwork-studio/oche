import { describe, expect, it } from "vitest";
import { CAREER } from "../../core/career/game";
import { NAMED_EVENTS } from "../../core/career/names/events";
import { writeNamesFile } from "../../core/career/names/file";
import {
  byStanding,
  inventedName,
  leftOver,
  type NamedPerson,
  type Names,
  NO_NAMES,
  nameEvent,
  namePerson,
  toShare,
  worldMark,
} from "../../core/career/names/names";
import { LONGEST } from "../../core/career/names/text";
import { newPlayer } from "../../core/career/testing/careers";
import type { World } from "../../core/career/world/types";
import { everybodyNamed, LONG_NAMES } from "../../scenarios/career/names";
import { sampleCareer } from "../../scenarios/career/sample";
import {
  borrowedLetters,
  countText,
  fileOf,
  isWithout,
  namedOf,
  namesake,
  namesOf,
  problemsIn,
  resetOf,
  staying,
} from "./names-model";

const { world } = sampleCareer("tour");
const away = CAREER.create(newPlayer("another")).world;
const [best, second] = byStanding(world);
if (best === undefined || second === undefined) throw new Error("nobody is in the world");
const NAME = { first: "Zoë", last: "Łexample", nickname: "The Sample" } as const;
const one = nameEvent(namePerson(NO_NAMES, world, best.id, NAME), "seaside", "Example Cup");
const found = (query: string, tab: "people" | "events" | "changed" = "people", names = one) =>
  namesOf(names, world, tab, query);

describe("the list of names", () => {
  it("has everybody but the player, the best first, and every event under its heading", () => {
    const people = found("").rows;
    expect(people).toHaveLength(world.people.length - 1);
    expect(people[0]).toMatchObject({ name: "Zoë Łexample", was: inventedName(best) });
    expect(people[1]).toMatchObject({ name: inventedName(second), was: "" });
    const events = found("", "events").rows;
    expect(events).toHaveLength(NAMED_EVENTS.length);
    const heads = events.flatMap(({ head }) => head ?? []);
    expect(new Set(heads).size).toBe(heads.length);
  });

  it("finds people by any part of either name, their country, and without the marks on letters", () => {
    for (const query of ["zoe lex", "SAMPLE", inventedName(best), best.last.slice(0, 4)]) {
      expect(
        found(query).rows.map(({ id }) => id),
        query,
      ).toContain(`p${best.id}`);
    }
    expect(found("nobody at all")).toMatchObject({
      rows: [],
      empty: expect.stringMatching(/here/),
    });
    expect(found("seaside", "events").rows).toMatchObject([
      { id: "e:seaside", name: "Example Cup" },
    ]);
  });

  it("has what is renamed by itself", () => {
    expect(found("", "changed").rows).toMatchObject([
      { id: "e:seaside", head: "Events" },
      { id: `p${best.id}`, head: "People" },
    ]);
    expect(found("", "changed", NO_NAMES).empty).toMatch(/the name the game gave them/);
    expect(countText(one, world)).toBe("1 event and 1 person renamed.");
  });
});

describe("a name that is written", () => {
  it("shows what the game calls them, and the whole series of an event", () => {
    expect(namedOf(one, world, `p${best.id}`)).toMatchObject({
      invented: expect.stringContaining(inventedName(best)),
      renamed: true,
    });
    expect(namedOf(one, world, "e:floor-03")).toMatchObject({ series: "e:floor", renamed: false });
    expect(namedOf(one, world, "e:floor")).toMatchObject({ series: null });
    expect(namedOf(one, world, `p${world.playerId ?? 0}`)).toBeNull();
    expect(namedOf(one, world, "e:nothing")).toBeNull();
  });

  it("is none while it is what they are called without one", () => {
    const of = (id: "e:floor-03" | "e:floor", names = one) => {
      const view = namedOf(names, world, id);
      if (view === null) throw new Error("nobody knows it");
      return view;
    };
    expect(isWithout(of("e:floor-03"), { event: " Floor  Event 3" })).toBe(true);
    const named = nameEvent(one, "floor", "Example Day");
    // Its own old name is a new one, once the series has another.
    expect(isWithout(of("e:floor-03", named), { event: "Floor Event 3" })).toBe(false);
    expect(isWithout(of("e:floor-03", named), { event: "Example Day 3" })).toBe(true);
    expect(isWithout(of("e:floor", named), { event: "Floor Event" })).toBe(true);
    const person = namedOf(one, world, `p${best.id}`);
    if (person === null) throw new Error("nobody knows them");
    const { first, last, nickname } = best;
    expect(isWithout(person, { first, last, nickname })).toBe(true);
    expect(isWithout(person, NAME)).toBe(false);
  });

  it("says in words what is wrong with it", () => {
    expect(problemsIn({ first: "Some", last: "Body", nickname: " " })).toEqual({});
    const wrong = problemsIn({
      first: " ",
      last: "x".repeat(LONGEST.last + 1),
      nickname: "a\u202eb",
    });
    expect(wrong).toEqual({
      first: expect.stringMatching(/shout/),
      last: "18 letters at the most.",
      nickname: expect.stringMatching(/nobody can see/),
    });
  });

  it("tells of letters the game's fonts don't have, and of somebody by the same name", () => {
    expect(borrowedLetters({ first: "Zoë", last: "O'Example" })).toBeNull();
    expect(borrowedLetters({ first: "Łe" })).toMatch(/has no “Ł”/);
    const { first, last } = second;
    expect(namesake(one, world, `p${best.id}`, { first, last })).toBe(true);
    expect(namesake(one, world, `p${second.id}`, { first, last })).toBe(false);
  });
});

describe("a file that is opened", () => {
  const read = (text: string) => ({ status: "read", text }) as const;
  const file = read(writeNamesFile(toShare(one, world)));

  it("says in numbers what it would do, before it does it", () => {
    expect(fileOf(file, NO_NAMES, world)).toMatchObject({
      ...{ ok: true, foreign: false, both: true, loses: false },
      text: "Names for 1 event and 1 person.",
    });
    const other = { ...NAME, last: "Another" };
    const yours = namePerson(namePerson(NO_NAMES, world, best.id, other), world, second.id, other);
    expect(fileOf(file, yours, world)).toMatchObject({
      loses: true,
      text: "Names for 1 event and 1 person. 1 of your 2 names will be replaced. All others stay.",
    });
    expect(fileOf(file, namePerson(NO_NAMES, world, second.id, other), world)).toMatchObject({
      loses: false,
      text: "Names for 1 event and 1 person. Your own names stay.",
    });
  });

  it("says who gets another career's names, and how many are left over", () => {
    const all = toShare(everybodyNamed(world, LONG_NAMES.words), world);
    const [career] = all.careers;
    if (career === undefined) throw new Error("there are no names");
    const more = career.people.map((p, i) => ({ ...p, id: 5000 + i, was: "Somebody" }));
    const text = writeNamesFile({ ...all, careers: [{ ...career, people: more.slice(0, 390) }] });
    const view = fileOf(read(text), NO_NAMES, away);
    expect(view).toMatchObject({ ok: true, foreign: true });
    expect(view.text).toMatch(
      /^Names for \d+ events and 390 people\. .*another career.* \d+ names go to somebody from the same country, the best to the best\./,
    );
    const [, given = 0] = /(\d+) names go/.exec(view.text) ?? [];
    const [, left = 0] = /(\d+) (?:is|are) left over/.exec(view.text) ?? [];
    expect(Number(given) + Number(left)).toBe(390);
  });

  it("changes nothing and says why when it can't be used", () => {
    const newer = JSON.stringify({ format: "oche-names", version: 9 });
    const cases = [
      [{ status: "too-long" }, /far too long/],
      [{ status: "unreadable" }, /isn't text/],
      [read("<html>"), /damaged/],
      [read(newer), /newer version/],
      [read(writeNamesFile(NO_NAMES)), /isn't a name in that file/],
    ] as const;
    for (const [opened, why] of cases) {
      const view = fileOf(opened, one, world);
      expect(view.ok).toBe(false);
      expect(view.text).toMatch(why);
      expect(view.text).toMatch(/Nothing has changed\.$/);
    }
    expect(fileOf({ status: "refused" }, one, world).text).toMatch(/mouse and the keyboard/);
  });

  it("never has more than a line of its own in what the page says", () => {
    const text = `{"format":"oche-names","version":1,"events":[],"careers":[],"${"\u202ex".repeat(3e5)}":1}`;
    const view = fileOf(read(text), one, world);
    expect(view.ok).toBe(false);
    expect(view.text.length).toBeLessThan(260);
    expect(view.text).not.toContain("\u202e");
    expect(view.text).toMatch(/isn't a known field\. Nothing has changed\.$/);
  });

  it("asks before all original names are back, and only of names there are", () => {
    expect(resetOf(NO_NAMES, world)).toBeNull();
    expect(resetOf(one, world)).toMatchObject({
      text: "1 event and 1 person renamed. Those names are gone then.",
      loses: true,
      answers: [{ id: "reset", name: "Yes, all of them", names: NO_NAMES }],
    });
  });

  it("loses no name with all original names back that the file leaves out, unless it has said so", {
    timeout: 60_000,
  }, () => {
    const third = CAREER.create(newPlayer("a third")).world;
    // Every country has room for its own.
    const playing = byStanding(world).filter((p) => p.retired === null);
    const wait = (from: string, count: number) => ({
      world: from,
      people: Array.from({ length: count }, (_, i) => ({
        ...{
          ...NAME,
          id: 5000 + i,
          was: "Somebody Else",
          country: playing[(from === "b" ? 100 : 50) + i]?.country ?? best.country,
        },
      })),
    });
    const events = one.events;
    const own = one.careers;
    const cases: readonly Names[] = [
      one,
      { events, careers: [wait("a", 40)] },
      { events, careers: [...own, wait("a", 1)] },
      { events: new Map(), careers: [...own, wait("a", 40)] },
      { events: new Map(), careers: [wait("a", 40)] },
      { events: new Map(), careers: [wait("a", 1)] },
      // Two careers later, there may be those of two.
      { events, careers: [wait("a", 40), wait("b", 7)] },
      { events: new Map(), careers: [wait("a", 40), wait("b", 7)] },
      // Handed out here, they still wait, too.
      leftOver(one, third)?.names ?? NO_NAMES,
    ];
    /** Whose names wait. One handed on from career to career is one name. */
    const waiting = ({ careers }: Names, here: World) =>
      new Set(
        careers
          .filter((c) => c.world !== worldMark(here))
          .flatMap((c) => c.people.map((p) => p.from ?? `${c.world}:${p.id}`)),
      );
    const entries = ({ events, careers }: Names) => [
      ...[...events].map(([key, name]) => `${key}: ${name}`),
      ...careers.flatMap((c) => c.people.map((p) => `${c.world}:${p.id}: ${p.first} ${p.last}`)),
    ];
    for (const [at, names] of cases.entries()) {
      const here = names === cases.at(-1) ? third : world;
      const view = resetOf(names, here);
      if (view === null) throw new Error(`${at}: there is no question`);
      const shared = new Set(entries(toShare(names, here)));
      expect(view.loses, `${at}`).toBe(shared.size > 0);
      const missing = entries(names).filter((name) => !shared.has(name));
      for (const answer of view.answers) {
        const stays = new Set(entries(answer.names));
        const lost = missing.filter((name) => !stays.has(name)).length;
        const says = `${answer.name}. ${answer.text ?? ""}`;
        if (answer.id === "reset") expect(lost, `${at}: ${says}`).toBe(0);
        else {
          expect(lost, `${at}`).toBe(missing.length);
          expect(says).toMatch(lost === 1 ? /delete the one\b/ : `delete the ${lost} `);
          expect(says).toMatch(/n't in the file .* gone for good/);
        }
        if (answer.id === "reset" && missing.length > 0) {
          // What stays is what is said, still there after the next change, and all of it is offered.
          const [, stay = 0] = /^(\d+) names? from .* stays?\.$/.exec(answer.text ?? "") ?? [];
          expect(answer.done).toContain(answer.text);
          const [somebody] = byStanding(here).slice(-1);
          let now = namePerson(answer.names, here, somebody?.id ?? 0, NAME);
          expect(waiting(now, here).size, `${at}`).toBe(Number(stay));
          let offered = 0;
          for (let next = leftOver(now, here); next !== null; next = leftOver(now, here)) {
            offered += next.people;
            now = next.names;
          }
          expect(offered, `${at}`).toBe(Number(stay));
        }
        // This career's are gone with either.
        expect(entries(answer.names).filter((name) => shared.has(name))).toEqual([]);
      }
      const ids = view.answers.map(({ id }) => id);
      expect(ids, `${at}`).toEqual([
        ...(shared.size > 0 ? ["reset"] : []),
        ...(missing.length > 0 ? ["reset-others"] : []),
      ]);
    }
  });

  it("isn't what a career ends with: the names stay", () => {
    expect(staying(NO_NAMES)).toBe("");
    const events = nameEvent(NO_NAMES, "seaside", "Example Cup");
    expect(staying(events)).toBe(" The names you have given stay.");
    // Nobody in the next one is who they are here, so theirs wait to be handed out, and it says where.
    expect(staying(one)).toMatch(/events stay.*people can be handed out.*Names on the tour/);
    expect(staying({ ...one, events: new Map() })).toMatch(/^ The names.*handed out/);
    // Nobody's are dropped without a word.
    const [career] = one.careers;
    if (career === undefined) throw new Error("there are no names");
    const many = (count: number): Names => ({
      ...one,
      careers: Array.from({ length: count }, (_, i) => ({ ...career, world: `0000000${i}` })),
    });
    // Those that were handed on live on in the careers that stay.
    const handedOn = many(4).careers.map(({ world, people }, i, { length }) => ({
      world,
      people:
        i === length - 1
          ? people
          : people.map((p) => ({ ...p, from: `0000000${length - 1}:${p.id}` })),
    }));
    expect(staying({ ...one, careers: handedOn })).toBe(staying(one));
    const [, , , oldest] = handedOn;
    const more = [...(oldest?.people ?? []), { ...career.people[0], id: 5000 } as NamedPerson];
    const some = [...handedOn.slice(0, 3), { world: "00000003", people: more }];
    expect(staying({ ...one, careers: some })).toMatch(/so 1 older one will be gone\.$/);
    expect(staying(many(3))).toBe(staying(one));
    expect(staying(many(4))).toMatch(/last 3 careers are kept, so 1 older one will be gone\.$/);
  });
});
