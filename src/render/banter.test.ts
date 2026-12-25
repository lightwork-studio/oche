import { describe, expect, it } from "vitest";
import type { Hit } from "../core/board/hit-test";
import { type BanterEvent, CAST_LIMITS, characterOf } from "../core/content/cast";
import { GAME_CONTENT } from "../core/content/game";
import { QUIRK_REMARKS } from "../core/content/quirk-lines";
import { type MatchConfig, type MatchState, reduce, replay } from "../core/match/match";
import { HUMAN_SEAT, type PlayEvent, type Seat } from "../core/play/play";
import {
  BANTER_MS,
  BANTER_START,
  type BanterMoment,
  type BanterState,
  banterMoment,
  banterView,
  goodVisitFor,
  lineFor,
  quiet,
  say,
  stepBanter,
  withQuirk,
} from "./banter";

const STEP = 1000 / 60;

const opponent = (id: string, average: number): Seat => ({
  kind: "ai",
  id,
  name: characterOf(id).name,
  profile: { average, checkoutRate: 0.2 },
});
/** The player against the landlady, who averages 52: a visit of 78 is a good one for her. */
const SEATS: readonly Seat[] = [HUMAN_SEAT, opponent("landlady", 52)];

/** A dart in the usual notation: T20, D16, S5, MISS. */
function hit(code: string): Hit {
  if (code === "MISS") return { ring: "miss", segment: null, score: 0 };
  const segment = Number(code.slice(1));
  const rings = { S: ["single", 1], D: ["double", 2], T: ["treble", 3] } as const;
  const bed = rings[code[0] as keyof typeof rings];
  return { ring: bed[0], segment, score: segment * bed[1] };
}

/** What is said about each of `darts` in turn, thrown after `history`. */
function moments(
  history: string,
  darts: string,
  seats: readonly Seat[] = SEATS,
  options: Partial<MatchConfig> = {},
): (BanterEvent | null)[] {
  let state: MatchState = replay(options, history.split(" ").filter(Boolean).map(hit)).state;
  return darts.split(" ").map((code) => {
    const step = reduce(state, { type: "throw", hit: hit(code) });
    state = step.state;
    const event: PlayEvent = {
      type: "timedOut",
      player: 0,
      misses: 0,
      match: step.events,
      rewards: [],
    };
    return banterMoment([event], seats)?.event ?? null;
  });
}

describe("what the opponent speaks about", () => {
  it("a visit of a hundred or more by the player, once it is over", () => {
    expect(moments("", "T20 S20 S20")).toEqual([null, null, "yourGoodVisit"]);
    expect(moments("", "T20 S20 S19")).toEqual([null, null, null]);
  });

  it("their own good visit, by their own standards", () => {
    expect(goodVisitFor(52)).toBe(78);
    expect(moments("", "T18 S20 S4", SEATS, { firstStarter: 1 })).toEqual([
      null,
      null,
      "goodVisit",
    ]);
    expect(moments("", "T18 S20 S3", SEATS, { firstStarter: 1 })).toEqual([null, null, null]);
    // The weakest are pleased with 60, and nobody waits for more than a ton.
    expect(goodVisitFor(30)).toBe(60);
    expect(goodVisitFor(86)).toBe(100);
  });

  it("a bust, theirs or the player's, on the dart that busts", () => {
    const short = { startScore: 101 };
    expect(moments("", "T20 T20", SEATS, short)).toEqual([null, "yourBust"]);
    expect(moments("", "T20 T20", SEATS, { ...short, firstStarter: 1 })).toEqual([null, "bust"]);
  });

  it("the end of the leg, won or lost, before anything else in the same step", () => {
    const short = { startScore: 101 };
    // The checkout ends a visit of 101 too.
    expect(moments("", "T17 S10 D20", SEATS, short)).toEqual([null, null, "lose"]);
    expect(moments("", "T17 S10 D20", SEATS, { ...short, firstStarter: 1 })).toEqual([
      null,
      null,
      "win",
    ]);
  });

  it("nothing when no dart landed, or against somebody who isn't in the cast", () => {
    expect(banterMoment([], SEATS)).toBeNull();
    expect(banterMoment([{ type: "cleared" }], SEATS)).toBeNull();
    const profile = { average: 52, checkoutRate: 0.2 };
    for (const stranger of [
      { kind: "ai", name: "Someone", profile },
      { kind: "ai", id: "someone", name: "Someone", profile },
    ] as const) {
      expect(moments("", "T20 T20 T20", [HUMAN_SEAT, stranger])).toEqual([null, null, null]);
    }
    expect(moments("", "T20 T20 T20", [HUMAN_SEAT])).toEqual([null, null, null]);
  });

  it("is said by the opponent at the oche", () => {
    const dart = replay({}, [hit("T20"), hit("T20"), hit("T20")]).events;
    const event: PlayEvent = { type: "timedOut", player: 0, misses: 0, match: dart, rewards: [] };
    expect(banterMoment([event], [HUMAN_SEAT, opponent("deckhand", 56)])).toEqual({
      speaker: "deckhand",
      event: "yourGoodVisit",
    });
  });
});

describe("which line comes up", () => {
  const moment: BanterMoment = { speaker: "landlady", event: "yourBust" };
  const lines = characterOf("landlady").banter.yourBust;
  const said = (seed: string, count: number): (string | null)[] =>
    Array.from({ length: count }, (_, i) => lineFor(seed, moment, i));

  it("is one of the speaker's own, and the same for the same seed", () => {
    for (const line of said("a", 9)) expect(lines).toContain(line);
    expect(said("a", 9)).toEqual(said("a", 9));
  });

  it("goes through all of them before any comes again, and never repeats one straight away", () => {
    const firsts = new Set<string | null>();
    for (let n = 0; n < 40; n++) {
      const all = said(`seed-${n}`, lines.length * 6);
      firsts.add(all[0] ?? null);
      for (let round = 0; round < 6; round++) {
        const part = all.slice(round * lines.length, (round + 1) * lines.length);
        expect([...part].sort()).toEqual([...lines].sort());
      }
      all.slice(1).forEach((line, i) => {
        expect(line).not.toBe(all[i]);
      });
    }
    // The seed decides which comes first, and every line gets its turn.
    expect(firsts.size).toBe(lines.length);
  });

  it("is nothing for somebody the cast doesn't have", () => {
    expect(lineFor("a", { speaker: "nobody", event: "win" }, 0)).toBeNull();
    expect(say(BANTER_START, { speaker: "nobody", event: "win" }, "a")).toBe(BANTER_START);
  });
});

describe("a line over time", () => {
  const wait = (state: BanterState, ms: number): BanterState => {
    let next = state;
    for (let i = 0; i < Math.round(ms / STEP); i++) next = stepBanter(next, STEP);
    return next;
  };
  const start = (event: BanterEvent) => say(BANTER_START, { speaker: "landlady", event }, "a");

  it("waits for the callout, comes in, stays a few seconds, and goes", () => {
    const said = start("yourBust");
    expect(banterView(said)).toBeNull();
    expect(banterView(wait(said, BANTER_MS.delay - 50))).toBeNull();
    const shown = banterView(wait(said, BANTER_MS.delay + BANTER_MS.enter + 50));
    expect(shown).toMatchObject({ speaker: "landlady", event: "yourBust", enter: 1, leave: 0 });
    expect(characterOf("landlady").banter.yourBust).toContain(shown?.text);
    const going = banterView(wait(said, BANTER_MS.total - 100));
    expect(going?.leave).toBeGreaterThan(0);
    expect(going?.leave).toBeLessThan(1);
    const gone = wait(said, BANTER_MS.total + 50);
    expect(gone.line).toBeNull();
    expect(banterView(gone)).toBeNull();
  });

  it("keeps the last word of a leg until the leg is cleared away", () => {
    for (const event of ["win", "lose"] as const) {
      const late = wait(start(event), 60_000);
      expect(banterView(late)).toMatchObject({ event, last: true, enter: 1, leave: 0 });
      expect(banterView(quiet(late))).toBeNull();
    }
  });

  it("gives way to the next line, which is another one, numbered anew", () => {
    const first = wait(start("yourBust"), 1000);
    const second = wait(say(first, { speaker: "landlady", event: "yourBust" }, "a"), 1000);
    const [a, b] = [banterView(first), banterView(second)];
    expect(b?.id).toBe((a?.id ?? 0) + 1);
    expect(b?.text).not.toBe(a?.text);
    // Nothing to say leaves the line on show alone.
    expect(say(second, null, "a")).toBe(second);
    // A line cut short still counts as said.
    const third = say(quiet(second), { speaker: "landlady", event: "yourBust" }, "a");
    expect(third.line?.text).toBe(lineFor("a", { speaker: "landlady", event: "yourBust" }, 2));
  });
});

describe("a quirk that begins to act", () => {
  const bram = { id: "deckhand", quirk: { id: "rattled" } };
  const acts = ["Rattled for a visit"];
  const good: BanterMoment = { speaker: "deckhand", event: "yourGoodVisit" };

  it("is spoken of when it begins, before a good visit and after a bust or the end of the leg", () => {
    const remark = QUIRK_REMARKS.find((r) => r.quirk === "rattled");
    const spoken = { speaker: "deckhand", event: "quirk", remark };
    expect(withQuirk(null, bram, [], acts)).toEqual(spoken);
    expect(withQuirk(good, bram, [], acts)).toEqual(spoken);
    // Not while it goes on, and not by somebody without one.
    expect(withQuirk(good, bram, acts, acts)).toBe(good);
    expect(withQuirk(good, { id: "deckhand", quirk: null }, [], acts)).toBe(good);
    expect(withQuirk(null, null, [], acts)).toBeNull();
    for (const event of ["bust", "yourBust", "win", "lose"] as const) {
      const bigger: BanterMoment = { speaker: "deckhand", event };
      expect(withQuirk(bigger, bram, [], acts)).toBe(bigger);
    }
  });

  it("gets each of its lines once, and then the usual ones", () => {
    const moment = withQuirk(good, bram, [], acts);
    let state = BANTER_START;
    const said = Array.from({ length: 4 }, () => {
      state = say(state, moment, "quirks", good);
      return state.line?.text ?? "";
    });
    const own = moment?.remark?.lines ?? [];
    expect(own.length).toBeGreaterThan(0);
    expect(said.slice(0, own.length)).toEqual(own);
    const usual = characterOf("deckhand").banter.yourGoodVisit;
    for (const line of said.slice(own.length)) expect(usual).toContain(line);
  });

  it("has lines that fit, each said once, about quirks the game has", () => {
    const lines = QUIRK_REMARKS.flatMap((r) => r.lines);
    expect(new Set(lines).size).toBe(lines.length);
    for (const line of lines) {
      expect(line.length, line).toBeLessThanOrEqual(CAST_LIMITS.line);
      expect(line, line).toMatch(/^[A-Z].*[.?!]$/);
    }
    for (const { quirk } of QUIRK_REMARKS) expect(GAME_CONTENT.has(quirk), quirk).toBe(true);
  });
});
