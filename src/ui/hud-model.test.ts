import { describe, expect, it } from "vitest";
import { characterOf } from "../core/content/cast";
import { GAME_CONTENT } from "../core/content/game";
import { TRAITS } from "../core/content/schema";
import { styleOf } from "../core/content/styles";
import { NEW_PROFILE } from "../core/meta/profile";
import { calmConditions } from "../core/play/conditions";
import type { PlaySummary } from "../core/play/play";
import type { RunStats } from "../core/run/run";
import { setProgress } from "../core/run/sets";
import type { ShopOfferView } from "../core/run/shop";
import { PLAIN_TERMS, type RunTerms, termsOf } from "../core/run/terms";
import { DAILY_NOT_SAVING, DAILY_NOTICES, type HudDailyInput } from "./daily-model";
import { dartLabel, type HudRunInput, type HudShopInput, hudModel, NOTICES } from "./hud-model";
import { stylesOf } from "./style-model";

type Dart = PlaySummary["darts"][number];

const dart = (
  score: number,
  outcome: Dart["outcome"] = "scored",
  extra: Partial<Dart> = {},
): Dart => ({
  x: 0,
  y: 0,
  turnDeg: 0,
  ring: "single",
  segment: score,
  score,
  stuck: outcome !== null,
  outcome,
  timedOut: false,
  ...extra,
});

/** The player against the AI, on the player's first visit, unless `changes` say otherwise. */
function play(changes: Partial<PlaySummary> = {}): PlaySummary {
  return {
    phase: "aiming",
    seats: [
      { kind: "human", name: "You" },
      { kind: "ai", name: "Regular" },
    ],
    scores: [501, 501],
    player: 0,
    turn: 0,
    board: null,
    dartsLeft: 3,
    visitTotal: 0,
    legsWon: [0, 0],
    checkout: null,
    conditions: calmConditions(15_000),
    boardShift: { x: 0, y: 0 },
    spinDeg: 0,
    hazards: [],
    timer: { leftMs: 15_000, totalMs: 15_000 },
    economy: null,
    result: null,
    aim: { x: 0, y: 0 },
    reticle: { x: 0, y: 0 },
    breath: { steadiness: 0, leftMs: 1800 },
    darts: [],
    ...changes,
  };
}

describe("the HUD", () => {
  it("labels each kind of dart", () => {
    expect(dartLabel({ ring: "treble", segment: 20, score: 60 })).toBe("T20");
    expect(dartLabel({ ring: "double", segment: 16, score: 32 })).toBe("D16");
    expect(dartLabel({ ring: "single", segment: 5, score: 5 })).toBe("5");
    expect(dartLabel({ ring: "bull", segment: null, score: 50 })).toBe("BULL");
    expect(dartLabel({ ring: "outer-bull", segment: null, score: 25 })).toBe("25");
    expect(dartLabel({ ring: "miss", segment: null, score: 0 })).toBe("MISS");
  });

  it("shows both players' scores and legs, and marks whose visit it is", () => {
    const hud = hudModel(play({ scores: [321, 440], legsWon: [2, 1], turn: 1, player: 1 }));
    expect(hud.players).toEqual([
      { name: "You", score: 321, legs: 2, active: false, you: true, first: false },
      { name: "Regular", score: 440, legs: 1, active: true, you: false, first: false },
    ]);
    expect(hud.turn).toEqual({ name: "Regular", you: false, board: null, first: null });
    expect(hudModel(play()).turn).toEqual({ name: "You", you: true, board: null, first: null });
  });

  it("shows the visit: a slot per dart, the total of the darts that stuck, and darts left", () => {
    // One dart stuck, one in the air: the match has counted only the first.
    const hud = hudModel(
      play({
        phase: "flight",
        scores: [441, 501],
        dartsLeft: 2,
        darts: [dart(60, "scored", { ring: "treble", segment: 20 }), dart(20, null)],
      }),
    );
    expect(hud.visit).toEqual({
      name: "You",
      you: true,
      slots: ["T20", "…", ""],
      total: 60,
      dartsLeft: 1,
      status: null,
    });
    expect(hudModel(play()).visit).toMatchObject({ slots: ["", "", ""], total: 0, dartsLeft: 3 });
  });

  it("shows the player's gold, run score, hot streak and crowd, with their multipliers", () => {
    const economy = {
      gold: 42,
      score: 1310,
      crowd: { level: 65, max: 100, multiplier: 1.65 },
      streak: { level: 2, cap: 4, multiplier: 1.5 },
    };
    expect(hudModel(play({ economy })).economy).toEqual({
      gold: 42,
      score: 1310,
      streak: { level: 2, cap: 4, multiplier: "×1.50" },
      crowd: { fraction: 0.65, multiplier: "×1.65" },
    });
    // Without a human seat there is no economy to show.
    expect(hudModel(play()).economy).toBeNull();
  });

  it("keeps the ended visit's darts on show, and says how it ended", () => {
    // After a visit the match already shows the next player's visit.
    const over = (darts: Dart[]) =>
      hudModel(play({ phase: "visit-over", player: 1, dartsLeft: 3, darts })).visit;
    expect(over([dart(20), dart(5), dart(1)])).toMatchObject({
      slots: ["20", "5", "1"],
      total: 26,
      dartsLeft: 0,
      status: null,
    });
    expect(over([dart(20), dart(19, "bust")])).toMatchObject({
      slots: ["20", "19"],
      total: 0,
      status: "bust",
    });
    expect(over([dart(32, "checkout", { ring: "double", segment: 16 })])).toMatchObject({
      slots: ["D16"],
      status: "checkout",
    });
    const miss = { ring: "miss", segment: null, timedOut: true } as const;
    expect(over([dart(20), dart(0, "scored", miss), dart(0, "scored", miss)])).toMatchObject({
      slots: ["20", "MISS", "MISS"],
      total: 20,
      status: "time",
    });
  });

  it("says so when the player who has just thrown throws again", () => {
    const over = (change: Partial<PlaySummary>) =>
      hudModel(play({ phase: "visit-over", player: 0, turn: 0, dartsLeft: 3, ...change })).visit;
    const darts = [dart(60), dart(60), dart(20)];
    // The next visit in the match is the same player's: they stay at the oche.
    expect(over({ darts })).toMatchObject({ name: "You", total: 140, status: "again" });
    // The other player's next, as after any other visit.
    expect(over({ darts, player: 1 })?.status).toBeNull();
    // A visit that ended another way says that instead, and one still being thrown says nothing.
    expect(over({ darts: [dart(60), dart(60, "checkout")] })?.status).toBe("checkout");
    expect(over({ darts, phase: "aiming" })?.status).toBeNull();
    // Alone at the oche the next visit is always theirs.
    expect(over({ darts, seats: [{ kind: "human", name: "You" }] })?.status).toBeNull();
  });

  it("shows the checkout route only while the player is throwing", () => {
    const route = [
      { label: "T20", aim: { x: 0, y: 103 } },
      { label: "D20", aim: { x: 0, y: 166 } },
    ];
    expect(hudModel(play({ checkout: route })).checkout).toEqual(["T20", "D20"]);
    expect(hudModel(play({ checkout: route, phase: "flight" })).checkout).toEqual(["T20", "D20"]);
    expect(hudModel(play({ checkout: null })).checkout).toBeNull();
    // The AI's route is its own business.
    expect(hudModel(play({ checkout: route, turn: 1, player: 1 })).checkout).toBeNull();
  });

  it("counts the visit timer down in whole seconds and warns in the last five", () => {
    const at = (leftMs: number) => hudModel(play({ timer: { leftMs, totalMs: 15_000 } })).timer;
    expect(at(15_000)).toEqual({ seconds: 15, fraction: 1, urgent: false });
    expect(at(14_001)).toMatchObject({ seconds: 15, urgent: false });
    expect(at(14_000)).toMatchObject({ seconds: 14 });
    expect(at(5001)).toMatchObject({ seconds: 6, urgent: false });
    expect(at(5000)).toMatchObject({ seconds: 5, urgent: true });
    expect(at(7500)?.fraction).toBe(0.5);
    expect(at(0)).toEqual({ seconds: 0, fraction: 0, urgent: true });
    // The AI has no timer.
    expect(hudModel(play({ timer: null, turn: 1, player: 1 })).timer).toBeNull();
  });

  it("lists the leg's hazards with their names and levels, and none without any", () => {
    expect(hudModel(play()).hazards).toEqual([]);
    const hazards = hudModel(
      play({
        hazards: [
          { id: "spinning-board", name: "Merry-Go-Round", level: 2, cap: 3 },
          { id: "last-call", name: "Last Call", level: 0, cap: 3 },
        ],
      }),
    ).hazards;
    const about = (id: string) => GAME_CONTENT.get(id).description;
    expect(hazards).toEqual([
      {
        id: "spinning-board",
        name: "Merry-Go-Round",
        level: 2,
        cap: 3,
        active: true,
        label: "Level 2 of 3",
        description: about("spinning-board"),
        introduced: false,
      },
      {
        id: "last-call",
        name: "Last Call",
        level: 0,
        cap: 3,
        active: false,
        label: "Building",
        description: about("last-call"),
        introduced: true,
      },
    ]);
  });

  it("says what a hazard does while it builds, and stops once it acts", () => {
    for (const { id, name, description } of GAME_CONTENT.ofKind("hazard")) {
      const at = (level: number) =>
        hudModel(play({ hazards: [{ id, name, level, cap: 3 }] })).hazards[0];
      expect(description.length, id).toBeGreaterThan(20);
      expect(at(0), id).toMatchObject({ description, introduced: true });
      expect(at(1), id).toMatchObject({ description, introduced: false });
    }
  });

  it("doesn't say what a hazard does beside a result, which needs the room", () => {
    const hazards = [{ id: "last-call", name: "Last Call", level: 0, cap: 3 }];
    const stats = { darts: 21, scored: 501, average: 71.57, checkout: 40 };
    const result = { winner: 0, stats: [stats, { ...stats, checkout: null }] };
    const over = play({ phase: "leg-over", player: null, timer: null, hazards, result });
    expect(hudModel(play({ hazards })).hazards[0]?.introduced).toBe(true);
    expect(hudModel(over).hazards[0]?.introduced).toBe(false);
  });

  it("shows a win with each player's darts and average, and hides the turn", () => {
    const hud = hudModel(
      play({
        phase: "leg-over",
        player: null,
        scores: [0, 120],
        legsWon: [1, 0],
        timer: null,
        result: {
          winner: 0,
          stats: [
            { darts: 21, scored: 501, average: 71.571428, checkout: 40 },
            { darts: 18, scored: 381, average: 63.5, checkout: null },
          ],
        },
      }),
    );
    expect(hud.result).toEqual({
      won: true,
      title: "Leg won",
      line: "You checked out 40 in 21 darts.",
      legs: "1 – 0",
      action: "Rematch",
      purse: null,
      spare: null,
      rows: [
        { name: "You", darts: 21, average: "71.57" },
        { name: "Regular", darts: 18, average: "63.50" },
      ],
    });
    expect(hud.run).toBeNull();
    expect(hud.screen).toBeNull();
    expect(hud.turn).toBeNull();
    expect(hud.timer).toBeNull();
    expect(hud.players.every((p) => !p.active)).toBe(true);
  });

  it("shows the opponent beside the leg, by their name, and not under a screen or the result", () => {
    const seats = [
      { kind: "human", name: "You" },
      { kind: "ai", id: "landlady", name: "Peg" },
    ] as const;
    const peg = { id: "landlady", name: "Peg", role: characterOf("landlady").role };
    expect(hudModel(play({ seats })).opponent).toEqual(peg);
    // On either player's visit.
    expect(hudModel(play({ seats, turn: 1, player: 1, timer: null })).opponent).toEqual(peg);
    // Somebody who isn't in the cast has no portrait to show.
    expect(hudModel(play()).opponent).toBeNull();
    // Once the leg is over, the plate makes way for the result card.
    const stats = { darts: 21, scored: 501, average: 71.57, checkout: 40 };
    const over = hudModel(
      play({ seats, phase: "leg-over", result: { winner: 0, stats: [stats, stats] } }),
    );
    expect(over.opponent).toBeNull();
  });

  it("shows a loss with the opponent's checkout", () => {
    const hud = hudModel(
      play({
        phase: "leg-over",
        player: null,
        turn: 1,
        scores: [87, 0],
        legsWon: [1, 1],
        timer: null,
        result: {
          winner: 1,
          stats: [
            { darts: 15, scored: 414, average: 82.8, checkout: null },
            { darts: 16, scored: 501, average: 93.9375, checkout: 32 },
          ],
        },
      }),
    );
    expect(hud.result).toMatchObject({
      won: false,
      title: "Leg lost",
      line: "Regular checked out 32 in 16 darts.",
      legs: "1 – 1",
    });
  });
});

describe("the HUD in a run", () => {
  const stats: RunStats = {
    status: "playing",
    legs: 13,
    legsPlayed: 3,
    legsWon: 3,
    legsLost: 0,
    spares: 0,
    venue: { id: "harbour-bar", name: "The Harbour Bar", index: 1 },
    venues: 4,
    darts: 45,
    average: 100.2,
    bestVisit: 140,
    checkouts: 3,
    bestCheckout: 81,
    gold: 214,
    score: 3120,
    total: 3120,
    terms: PLAIN_TERMS,
  };
  const run = (changes: Partial<HudRunInput> = {}): HudRunInput => ({
    stats,
    seed: "pub-42",
    leg: 3,
    venue: "The Harbour Bar",
    opponent: "Deckhand",
    style: "house-darts",
    styles: null,
    foe: {
      id: "deckhand",
      opponent: "Deckhand",
      average: 56,
      checkoutRate: 0.24,
      quirk: null,
      gold: 10,
    },
    starts: false,
    opening: false,
    quirkNow: [],
    screen: null,
    paused: false,
    pausable: true,
    canContinue: true,
    unsaved: null,
    notice: null,
    shop: null,
    twist: null,
    choice: null,
    purse: null,
    ...changes,
  });
  const over = play({
    phase: "leg-over",
    player: null,
    scores: [0, 120],
    legsWon: [1, 0],
    timer: null,
    result: {
      winner: 0,
      stats: [
        { darts: 15, scored: 501, average: 100.2, checkout: 81 },
        { darts: 15, scored: 381, average: 76.2, checkout: null },
      ],
    },
  });

  it("shows the leg and the venue at the oche", () => {
    expect(hudModel(play(), run()).run).toEqual({
      leg: "Leg 4 of 13",
      venue: "The Harbour Bar",
      night: "Thursday Night",
      rules: "",
    });
  });

  it("tells the player about a save it couldn't use, and nothing otherwise", () => {
    expect(hudModel(play()).notice).toBeNull();
    expect(hudModel(play(), run()).notice).toBeNull();
    expect(hudModel(play(), run({ notice: "newer" })).notice).toEqual({
      kind: "newer",
      text: "Your saved run is from a newer version of Oche. It is kept as it is, and runs played here won't be saved.",
    });
    expect(hudModel(play(), run({ notice: "unreadable" })).notice?.text).toBe(
      "Your saved run couldn't be read. The damaged save is kept.",
    );
    // It doesn't say so when there was no room for it.
    for (const notice of ["unreadable-lost", "progress-unreadable-lost"] as const) {
      const text = hudModel(play(), run({ notice })).notice?.text ?? "";
      expect(text).toMatch(/couldn't be read.*Oche couldn't keep a copy/);
      expect(text).not.toContain("is kept");
    }
    expect(hudModel(play(), run({ notice: "backup" })).notice?.text).toBe(
      "Your last save couldn't be read, so the run goes on from the save before it.",
    );
    for (const screen of ["title", "confirm", "style"] as const) {
      expect(hudModel(play(), run({ notice: "locked", screen })).notice?.text).toBe(
        "Your saved run can't be read right now. Another program, such as a virus scanner, may be using it. Oche keeps trying, and leaves the save as it is.",
      );
    }
    // In a run it only tries again on the title, and what matters is that this run isn't saved.
    for (const screen of [null, "summary"] as const) {
      expect(hudModel(play(), run({ notice: "locked", screen })).notice?.text).toBe(
        "This run isn't being saved. Your saved run couldn't be read, so Oche leaves it as it is, and tries again when you go back to the title.",
      );
    }
  });

  it("labels the result card's button by where the run goes next", () => {
    const action = (status: RunStats["status"]): string | undefined =>
      hudModel(over, run({ stats: { ...stats, status } })).result?.action;
    expect(action("playing")).toBe("Next leg");
    expect(action("lost")).toBe("Run over");
    expect(action("won")).toBe("Finish run");
  });

  it("says who starts, but counts no legs: against each opponent there is only the one", () => {
    for (const starts of [true, false]) {
      const hud = hudModel(play(), run({ starts }));
      expect(hud.players).toMatchObject([
        { name: "You", legs: null, first: starts },
        { name: "Regular", legs: null, first: !starts },
      ]);
    }
    expect(hudModel(over, run()).result?.legs).toBeNull();
    expect(hudModel(over).result?.legs).toBe("1 – 0");
  });

  it("names the gold a picked card paid on a won leg's result, and none otherwise", () => {
    expect(hudModel(over, run({ purse: 40 })).result?.purse).toBe("+40 gold for the win");
    // A leg without a card, a leg lost, and a single leg outside a run pay nothing.
    expect(hudModel(over, run()).result?.purse).toBeNull();
    const lost = play({
      phase: "leg-over",
      player: null,
      scores: [120, 0],
      legsWon: [0, 1],
      timer: null,
      result: { ...(over.result as NonNullable<typeof over.result>), winner: 1 },
    });
    expect(hudModel(lost, run({ purse: 40 })).result).toMatchObject({ won: false, purse: null });
    expect(hudModel(over).result?.purse).toBeNull();
  });

  it("offers on the title to continue a saved run, naming its leg, venue and opponent", () => {
    expect(hudModel(play(), run({ screen: "title" })).screen).toEqual({
      kind: "title",
      lesson: null,
      title: "Oche",
      line: "A darts run up the pub ladder, one leg of 501 at a time.",
      resume: "Leg 4 of 13 at The Harbour Bar, against Deckhand.",
      uncounted: null,
      note: null,
      daily: null,
    });
  });

  it("says at Continue that the saved run no longer counts, when it doesn't", () => {
    const title = (changes: Partial<HudRunInput>, counts = false) => {
      const progress = { profile: NEW_PROFILE, run: 1, counts, unsaved: null, toasts: [] };
      return hudModel(play(), run({ screen: "title", progress, ...changes })).screen;
    };
    expect(title({})).toMatchObject({
      resume: "Leg 4 of 13 at The Harbour Bar, against Deckhand.",
      uncounted: "This run no longer counts in your record book.",
    });
    expect(title({}, true)).toMatchObject({ uncounted: null });
    expect(title({ canContinue: false })).toMatchObject({ resume: null, uncounted: null });
    expect(title({ progress: null })).toMatchObject({ uncounted: null });
  });

  it("offers no Continue on the title without a run to continue, and says when runs aren't saved", () => {
    expect(hudModel(play(), run({ screen: "title", canContinue: false })).screen).toMatchObject({
      kind: "title",
      resume: null,
      note: null,
    });
    const readOnly = run({ screen: "title", canContinue: false, unsaved: "newer" });
    expect(hudModel(play(), readOnly).screen).toMatchObject({
      resume: null,
      note: "Your save is from a newer version of Oche, so it is kept as it is and runs played here aren't saved.",
    });
  });

  it("asks before a new run replaces the saved one, naming where the saved run stands", () => {
    expect(hudModel(play(), run({ screen: "confirm" })).screen).toEqual({
      kind: "confirm",
      title: "Start a new run?",
      line: "It replaces your saved run: leg 4 of 13 at The Harbour Bar, against Deckhand.",
    });
    // While the saved run can't be read, it can't be named, and nothing replaces it.
    expect(hudModel(play(), run({ screen: "confirm", unsaved: "locked" })).screen).toEqual({
      kind: "confirm",
      title: "Play without saving?",
      line: "Your saved run can't be read right now. It is kept as it is, and a new run won't be saved.",
    });
  });

  describe("with the daily run", () => {
    const TODAY = "2026-12-24";
    const score = { won: false, legs: 3, points: 4000, eased: false };
    const kept = { day: TODAY, content: "now", tries: 2, best: score };
    const daily = (changes: Partial<HudDailyInput> = {}): HudDailyInput => ({
      ...{ day: TODAY, content: "now", today: null, days: [], inPlay: null, unsaved: null },
      ...{ notice: null, on: true, asked: TODAY, run: { day: TODAY, score, kept, counts: "all" } },
      ...changes,
    });
    const progress = (unsaved: "storage" | null) => ({
      ...{ profile: NEW_PROFILE, run: 1, counts: true, unsaved, toasts: [] },
    });
    const model = (changes: Partial<HudRunInput>) => hudModel(play(), run(changes));

    it("offers another try at its end, or the new day's after midnight", () => {
      const again = (now: string) => {
        const { screen } = model({ screen: "summary", daily: daily({ day: now }) });
        return screen?.kind === "summary" ? screen.again : null;
      };
      expect(again(TODAY)).toEqual({ label: "Try again", day: TODAY });
      expect(again("2026-12-25")).toEqual({ label: "Play 25 December's", day: "2026-12-25" });
      expect(again("2027-01-01")).toEqual({ label: "Play 1 January's", day: "2027-01-01" });
    });

    it("says on the title and in the pause why it isn't saved, in its own words", () => {
      for (const unsaved of ["newer", "locked", "storage"] as const) {
        const says = DAILY_NOT_SAVING[unsaved];
        const off = daily({ on: false, run: null, unsaved });
        expect(model({ screen: "title", daily: off }).screen).toMatchObject({ note: says });
        expect(model({ paused: true, unsaved, daily: daily({ unsaved }) }).pause?.note).toBe(says);
        // The other run's file comes first, and in that run nothing is said of the daily one.
        expect(model({ screen: "title", unsaved: "newer", daily: off }).screen).toMatchObject({
          note: expect.stringContaining("Your save is from a newer version"),
        });
        expect(model({ paused: true, daily: off }).pause?.note).toBeNull();
      }
    });

    it("asks before one that can't be saved, and promises a score only while those are kept", () => {
      const ask = (unsaved: "storage" | null) => {
        const { screen } = model({
          ...{ screen: "confirm", unsaved: "locked", daily: daily({ unsaved: "locked" }) },
          progress: progress(unsaved),
        });
        return screen?.kind === "confirm" ? [screen.title, screen.line] : null;
      };
      const line =
        "Your daily run can't be read right now. It is kept as it is, and a new one can't be gone on with later.";
      expect(ask(null)).toEqual(["Play without saving?", `${line} Its score still counts.`]);
      expect(ask("storage")).toEqual(["Play without saving?", line]);
      const question = (unsaved: "storage" | null) =>
        model({ screen: "confirm", daily: daily(), progress: progress(unsaved) }).screen;
      expect(question(null)).toMatchObject({ line: expect.stringContaining("is kept either way") });
      expect(question("storage")).toMatchObject({
        line: expect.not.stringContaining("is kept either way"),
      });
    });

    /** What the question, the pause menu and the summary say of what the run counts for. */
    const uncounted = (counts: "all" | "day" | "nothing", unsaved: "storage" | null = null) => {
      const of = {
        daily: daily({ run: { day: TODAY, score, kept, counts } }),
        progress: { ...progress(unsaved), counts: counts === "all" },
      };
      const screens = (["confirm", "summary"] as const).map((screen) => {
        const { screen: shown } = model({ ...of, screen });
        return shown?.kind === "daily" || shown?.kind === "summary" ? shown.uncounted : undefined;
      });
      return [...screens, model({ ...of, paused: true }).pause?.uncounted];
    };

    it("says of a run from before a reset that it counts for nothing, and promises no score", () => {
      const says = "This run no longer counts, not even for the day's best.";
      expect(uncounted("nothing")).toEqual([says, says, says]);
      expect(uncounted("nothing", "storage")).toEqual([says, says, says]);
      const run = { day: TODAY, score, kept, counts: "nothing" } as const;
      expect(model({ screen: "confirm", daily: daily({ run }) }).screen).toMatchObject({
        line: expect.not.stringContaining("is kept either way"),
      });
    });

    it("says of a run that is only counted for its day that it is, while that is saved", () => {
      const says = "This run now only counts for the day's best.";
      expect(uncounted("day")).toEqual([says, says, says]);
      expect(uncounted("day", "storage")).toEqual([null, null, null]);
    });

    it("says nothing of what a run counts for that counts", () => {
      expect(uncounted("all")).toEqual([null, null, null]);
    });

    it("tells of its file on the title after the other run's, and then in that run", () => {
      const off = daily({ on: false, run: null, notice: "unreadable" });
      const says = (changes: Partial<HudRunInput>) => model(changes).notice;
      const title = (changes: Partial<HudRunInput>) =>
        says({ screen: "title", daily: off, ...changes });
      expect(title({ notice: "backup" })?.text).toBe(NOTICES.backup);
      expect(title({})).toEqual({
        kind: "unreadable",
        text: "Your daily run couldn't be read. The damaged save is kept. Your scores are kept too.",
      });
      // It comes before the record book's own, which says that the scores are gone.
      expect(title({ notice: "progress-unreadable" })?.text).toBe(
        "Your daily run couldn't be read. The damaged save is kept.",
      );
      expect(title({ progress: progress("storage") })?.text).not.toContain("scores");
      // In the other run nothing is said of it.
      expect(says({ daily: off })).toBeNull();
      expect(says({ notice: "locked", daily: off })?.text).toContain(
        "Your saved run couldn't be read",
      );
      // In the daily run, or in the question before it, the notice is its own.
      expect(says({ notice: "locked", daily: daily() })?.text).toContain(
        "Your score still counts.",
      );
      expect(says({ screen: "confirm", notice: "locked", daily: daily() })?.text).toBe(
        DAILY_NOTICES.locked,
      );
      expect(says({ notice: "progress-locked", daily: daily() })?.text).toBe(
        NOTICES["progress-locked"],
      );
    });
  });

  it("shows the pause menu over the leg with the run's seed, and only while paused", () => {
    expect(hudModel(play(), run()).pause).toBeNull();
    expect(hudModel(play(), run()).pausable).toBe(true);
    expect(hudModel(play()).pausable).toBe(false);
    const paused = hudModel(play(), run({ paused: true, pausable: false }));
    expect(paused.pause).toEqual({
      quit: "Quit to menu",
      title: "Paused",
      line: "Leg 4 of 13 at The Harbour Bar, against Deckhand.",
      seed: "pub-42",
      uncounted: null,
      note: null,
      held: null,
    });
    expect(paused.pausable).toBe(false);
    const held = (changes: Partial<HudRunInput>) =>
      hudModel(play(), run({ paused: true, ...changes })).pause?.held;
    expect(held({ lostPicture: "gone" })).toBe(
      "The picture is gone for a moment. You can go on once it is back.",
    );
    expect(held({ lostPicture: "still-gone" })).toBe(
      "The picture is still gone. Reload the page to get it back. Your run is saved.",
    );
    expect(held({ lostPicture: "still-gone", unsaved: "storage" })).toBe(
      "The picture is still gone. Reload the page to get it back.",
    );
    // The title says it too, and speaks of a saved run only where there is one.
    const title = (changes: Partial<HudRunInput>) => {
      const { screen } = hudModel(play(), run({ screen: "title", ...changes }));
      return screen?.kind === "title" ? screen.note : undefined;
    };
    const gone = "The picture is still gone. Reload the page to get it back.";
    expect(title({ lostPicture: "still-gone", canContinue: true })).toBe(
      `${gone} Your run is saved.`,
    );
    expect(title({ lostPicture: "still-gone", canContinue: false })).toBe(gone);
    expect(title({ lostPicture: "still-gone", canContinue: true, unsaved: "storage" })).toBe(gone);
    expect(title({})).toBeNull();
    expect(hudModel(play(), run({ paused: true, unsaved: "newer" })).pause?.note).toBe(
      "Your save is from a newer version of Oche, so it is kept as it is and runs played here aren't saved.",
    );
  });

  it("writes every large number the same way: sums, points and prices", () => {
    const rich = { ...stats, status: "won", darts: 1002, gold: 12345, score: 17397, total: 26096 };
    const summary = (changes: Partial<HudRunInput> = {}) => {
      const s = hudModel(play(), run({ stats: rich as RunStats, screen: "summary", ...changes }));
      if (s.screen?.kind !== "summary") throw new Error("no summary");
      const { rows } = s.screen;
      return ["Darts", "Gold", "Points", "Run score"].map(
        (label) => rows.find((r) => r.label === label)?.value,
      );
    };
    expect(summary()).toEqual(["1,002", "12,345", "17,397", "26,096"]);
    const day = "2026-12-24";
    const score = { won: true, legs: 13, points: 26096, eased: false };
    const daily = {
      ...{ day, content: "now", style: "house-darts", tier: "thursday", today: null, days: [] },
      ...{ inPlay: null, loaded: "loaded", unsaved: null, notice: null, on: true, asked: day },
      run: { day, score, kept: null, counts: "nothing" },
    } as const;
    expect(summary({ daily })).toEqual(["1,002", "12,345", "17,397", "26,096"]);
    // What the buttons are called, whose number is the panel's to draw.
    const dear = { ...shop.view.offers[0], price: 1200, blocked: "gold" } as ShopOfferView;
    const view = { ...shop.view, offers: [dear], reroll: { cost: 1005, blocked: null } };
    const { screen } = hudModel(over, run({ screen: "shop", shop: { ...shop, view } }));
    if (screen?.kind !== "shop") throw new Error("no shop");
    expect(screen.offers[0]?.action).toMatchObject({
      gold: 1200,
      label: expect.stringContaining("costs 1,200 gold"),
    });
    expect(screen.reroll.label).toBe("Reroll the counter for 1,005 gold");
    expect(hudModel(over, run({ purse: 1500 })).result?.purse).toBe("+1,500 gold for the win");
  });

  it("sums a lost run up: legs won, venue reached, darts, average, best visit, checkouts, gold and run score", () => {
    const lost: RunStats = { ...stats, status: "lost", legsPlayed: 4 };
    expect(hudModel(play(), run({ stats: lost, screen: "summary" })).screen).toEqual({
      kind: "summary",
      won: false,
      title: "Run over",
      line: "Knocked out on leg 4 of 13, at The Harbour Bar.",
      rows: [
        { label: "Style", value: "House Darts" },
        { label: "Night", value: "Thursday Night" },
        { label: "Legs won", value: "3 of 13" },
        { label: "Venue reached", value: "The Harbour Bar (2 of 4)" },
        { label: "Darts", value: "45" },
        { label: "Average", value: "100.20" },
        { label: "Best visit", value: "140" },
        { label: "Checkouts", value: "3 (best 81)" },
        { label: "Gold", value: "214" },
        { label: "Points", value: "3,120" },
        { label: "Run score", value: "3,120" },
      ],
      seed: "pub-42",
      again: { label: "New run", day: null },
      uncounted: null,
      earned: [],
    });
  });

  it("names the run's style in its summary", () => {
    const summary = hudModel(play(), run({ screen: "summary", style: "old-pair" })).screen;
    expect(summary).toMatchObject({
      rows: [{ label: "Style", value: "The Old Pair" }, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}],
    });
  });

  it("tells the night and the spare legs left beside the leg", () => {
    const plate = (terms: RunTerms, spares: number) => {
      const bar = hudModel(play(), run({ stats: { ...stats, terms, spares } })).run;
      return [bar?.night, bar?.rules];
    };
    expect(plate(PLAIN_TERMS, 0)).toEqual(["Thursday Night", ""]);
    expect(plate(termsOf("tuesday"), 2)).toEqual(["Tuesday Night", "2 spare legs"]);
    expect(plate(termsOf("tuesday"), 1)).toEqual(["Tuesday Night", "1 spare leg"]);
    expect(plate(termsOf("tuesday", false), 0)).toEqual([
      "Tuesday Night",
      "0 spare legs  ·  no hints",
    ]);
    expect(plate(termsOf("saturday", false), 0)).toEqual(["Saturday Night", "No hints"]);
  });

  it("has no checkout route in a run without hints", () => {
    const route = [
      { label: "T20", aim: { x: 0, y: 103 } },
      { label: "D20", aim: { x: 0, y: 166 } },
    ];
    const seen = (hints: boolean) =>
      hudModel(
        play({ checkout: route }),
        run({ stats: { ...stats, terms: termsOf("thursday", hints) } }),
      ).checkout;
    expect(seen(true)).toEqual(["T20", "D20"]);
    expect(seen(false)).toBeNull();
  });

  it("says that a spare leg covers a lost leg, and has the leg played again", () => {
    const over = play({
      phase: "leg-over",
      result: {
        winner: 1,
        stats: [
          { darts: 15, scored: 414, average: 82.8, checkout: null },
          { darts: 16, scored: 501, average: 93.9375, checkout: 32 },
        ],
      },
    });
    const card = (status: RunStats["status"], spares: number) =>
      hudModel(over, run({ stats: { ...stats, status, spares, terms: termsOf("tuesday") } }))
        .result;
    expect(card("playing", 1)).toMatchObject({
      title: "Leg lost",
      action: "Play it again",
      spare: "A spare leg covers it: you play this leg again. You have 1 left.",
      purse: null,
    });
    expect(card("playing", 0)?.spare).toContain("That was your last.");
    expect(card("lost", 0)).toMatchObject({ action: "Run over", spare: null });
  });

  it("sums the run score up with what the night and the missing hints make of it", () => {
    const rows = (terms: RunTerms, total: number) => {
      const summary = hudModel(
        play(),
        run({ screen: "summary", stats: { ...stats, status: "lost", terms, total } }),
      ).screen;
      return summary?.kind === "summary" ? summary.rows.slice(9) : null;
    };
    // Always by the same two names, as the HUD has the points in the leg.
    expect(rows(termsOf("tuesday"), 3120)).toEqual([
      { label: "Points", value: "3,120" },
      { label: "Run score", value: "3,120" },
    ]);
    expect(rows(termsOf("tuesday", false), 3900)).toEqual([
      { label: "Points", value: "3,120, no hints ×1.25" },
      { label: "Run score", value: "3,900" },
    ]);
    expect(rows(termsOf("thursday", false), 5850)).toEqual([
      { label: "Points", value: "3,120, Thursday ×1.5, no hints ×1.25" },
      { label: "Run score", value: "5,850" },
    ]);
  });

  it("offers the starting styles while the game asks for one", () => {
    const styles = {
      last: "handful",
      open: ["house-darts", "handful"],
      profile: null,
      tier: "tuesday",
      hints: true,
    };
    expect(hudModel(play(), run({ screen: "style", styles })).screen).toEqual(stylesOf(styles));
    expect(hudModel(play(), run({ screen: "style" })).screen).toBeNull();
  });

  it("shows the record book, what was just earned, and what the run earned in its summary", () => {
    const profile = {
      ...NEW_PROFILE,
      unlocks: [
        { id: "encore", run: 3 },
        { id: "sea-legs", run: 4 },
      ],
      achievements: [{ id: "first-leg", run: 4 }],
    };
    const toasts = [{ key: 1, kind: "unlock", id: "sea-legs" }] as const;
    const progress = { profile, run: 4, counts: true, unsaved: null, toasts };
    const at = (changes: Partial<HudRunInput>) => hudModel(play(), run({ progress, ...changes }));
    expect(at({ screen: "book" }).screen).toMatchObject({
      kind: "book",
      title: "Record book",
      unlocks: { count: "2 of 19" },
    });
    // Only at the oche: a screen that is up has its own say.
    expect(at({}).earned.map((e) => e.name)).toEqual(["Sea Legs"]);
    for (const screen of ["title", "book", "shop", "choice", "summary"] as const) {
      expect(at({ screen }).earned, screen).toEqual([]);
    }
    expect(at({ screen: "summary", stats: { ...stats, status: "lost" } }).screen).toMatchObject({
      earned: [
        { label: "Unlocked", value: "Sea Legs" },
        { label: "Achieved", value: "First Round's on Them" },
      ],
    });
    // Without a profile, as in some scenes, there is nothing to show.
    expect(hudModel(play(), run({ screen: "book" })).screen).toBeNull();
    expect(hudModel(play(), run()).earned).toEqual([]);
  });

  it("says when what the player earns isn't kept, unless the run itself isn't either", () => {
    const note = (changes: Partial<HudRunInput>): string | null | undefined => {
      const progress = {
        profile: NEW_PROFILE,
        run: 1,
        counts: true,
        unsaved: "storage",
        toasts: [],
      } as const;
      return hudModel(play(), run({ progress, paused: true, ...changes })).pause?.note;
    };
    expect(note({})).toBe("Oche can't write your record book here, so what you earn isn't kept.");
    expect(note({ unsaved: "storage" })).toBe(
      "Oche can't write its saves here, so the runs you play aren't kept.",
    );
    expect(note({ progress: null })).toBeNull();
    expect(hudModel(play(), run({ notice: "progress-unreadable" })).notice?.text).toBe(
      "Your record book couldn't be read, so your stats, unlocks and achievements start again. The damaged file is kept.",
    );
  });

  it("sums a won run up, and a run without a checkout", () => {
    const won: RunStats = { ...stats, status: "won", legsPlayed: 13, legsWon: 13 };
    expect(hudModel(play(), run({ stats: won, screen: "summary" })).screen).toMatchObject({
      won: true,
      title: "Run won",
      line: "You beat all 13 opponents.",
    });
    const none: RunStats = { ...stats, status: "lost", checkouts: 0, bestCheckout: null };
    const screen = hudModel(play(), run({ stats: none, screen: "summary" })).screen;
    expect(screen?.kind === "summary" && screen.rows.find((r) => r.label === "Checkouts")).toEqual({
      label: "Checkouts",
      value: "0",
    });
  });

  it("says whose board is on show once the player's differs from the house's", () => {
    expect(hudModel(play({ board: "own" })).turn?.board).toBe("Your board");
    expect(hudModel(play({ board: "house", turn: 1, player: 1 })).turn).toEqual({
      name: "Regular",
      you: false,
      first: null,
      board: "House board",
    });
  });

  const NERVES = { id: "nerves", name: "Cool Heads" } as const;
  const GOLD = { id: "gold", name: "The Kitty" } as const;

  /** A shop before the fifth leg: 35 gold, one slot of four free, and one offer sold. */
  const shop: HudShopInput = {
    leg: 4,
    venue: "The Harbour Bar",
    opponent: "Ferry Captain",
    view: {
      gold: 35,
      slots: { used: 3, total: 4 },
      offers: [
        {
          id: "chalked-fingers",
          name: "Chalked Fingers",
          description: "A pinch of chalk from the cue rack: the aim sways 15% less.",
          rarity: "common",
          level: 1,
          maxLevel: 3,
          traits: [NERVES],
          price: 20,
          blocked: null,
        },
        null,
        {
          id: "top-shelf-only",
          name: "Top Shelf Only",
          description:
            "No cheap stuff: your trebles score half again, and your singles score nothing.",
          rarity: "legendary",
          level: 1,
          maxLevel: 1,
          traits: [{ id: "treble", name: "Treble Club" }],
          price: 90,
          blocked: "gold",
        },
      ],
      staples: [
        {
          id: "fresh-flights",
          name: "Fresh Flights",
          description: "Less sway.",
          rarity: "common",
          level: 1,
          maxLevel: 1,
          traits: [],
          price: 15,
          blocked: null,
        },
      ],
      owned: [
        {
          id: "tip-jar",
          name: "Tip Jar",
          description: "A checkout pays 10% of the gold you hold, up to 30 more.",
          rarity: "rare",
          level: 1,
          maxLevel: 1,
          traits: [GOLD],
          refund: 27,
          raise: null,
        },
        {
          id: "pint-money",
          name: "Pint Money",
          description: "Every double and bull you hit pays 5 more gold.",
          rarity: "common",
          level: 2,
          maxLevel: 3,
          traits: [GOLD, { id: "double", name: "Double Act" }],
          refund: 25,
          raise: {
            level: 3,
            description: "Every double and bull you hit pays 8 more gold.",
            price: 35,
            blocked: null,
          },
        },
      ],
      sets: [
        {
          trait: "gold",
          name: "The Kitty",
          owned: 2,
          bonuses: [
            {
              count: 2,
              description: "Each dart that pays gold pays 1 more.",
              active: true,
              fits: true,
            },
            { count: 4, description: "Checkouts pay 50% more gold.", active: false, fits: true },
          ],
        },
      ],
      reroll: { cost: 40, blocked: "gold" },
    },
  };

  it("says when a set takes more slots than the player has", () => {
    const { gear } = styleOf("all-weathers");
    const sets = setProgress(["pint-money", "tip-jar"], GAME_CONTENT, gear.slots);
    const view = { ...shop.view, slots: { used: 2, total: gear.slots }, sets };
    const { screen } = hudModel(over, run({ screen: "shop", shop: { ...shop, view } }));
    if (screen?.kind !== "shop") throw new Error("the shop isn't on show");
    expect(screen.sets).toHaveLength(TRAITS.length);
    // It counts to what three slots can hold, also with more of a kind than that takes.
    expect(screen.setsHint).toBe("own 2 of a kind");
    expect(new Set(screen.sets.map((s) => s.full))).toEqual(new Set([2]));
    expect(screen.sets.find((s) => s.id === "gold")?.label).toBe("2 of 2");
    const three = setProgress(["pint-money", "tip-jar", "day-shift"], GAME_CONTENT, gear.slots);
    const fuller = { ...view, slots: { used: 3, total: gear.slots }, sets: three };
    const shown = hudModel(over, run({ screen: "shop", shop: { ...shop, view: fuller } })).screen;
    if (shown?.kind !== "shop") throw new Error("the shop isn't on show");
    expect(shown.sets.find((s) => s.id === "gold")).toMatchObject({ owned: 3, label: "2 of 2" });
    for (const { bonuses } of screen.sets) {
      expect(bonuses.map((b) => [b.count, b.fits])).toEqual([
        [2, true],
        [4, false],
      ]);
      expect(bonuses[1]?.text).toBe("Out of reach: you have 3 slots");
    }
  });

  it("shows the shop: the gold, the counter, the staples, the upgrades and the buttons", () => {
    const screen = hudModel(over, run({ screen: "shop", shop })).screen;
    expect(screen).toEqual({
      kind: "shop",
      tip: null,
      lesson: false,
      title: "Shop",
      line: "Before leg 5 of 13 at The Harbour Bar, against Ferry Captain.",
      gold: 35,
      slots: "3 of 4 slots",
      offers: [
        {
          key: "1",
          item: { offer: 0 },
          name: "Chalked Fingers",
          rarity: "common",
          rarityLabel: "Common",
          description: "A pinch of chalk from the cue rack: the aim sways 15% less.",
          level: "Level 1 of 3",
          traits: [NERVES],
          state: "buy",
          action: { text: "Yours for", gold: 20, label: "Buy Chalked Fingers for 20 gold" },
        },
        {
          key: "2",
          item: { offer: 1 },
          name: "",
          rarity: null,
          rarityLabel: "",
          description: "",
          level: null,
          traits: [],
          state: "sold",
          action: { text: "Sold", gold: null, label: "Sold" },
        },
        {
          key: "3",
          item: { offer: 2 },
          name: "Top Shelf Only",
          rarity: "legendary",
          rarityLabel: "Legendary",
          description:
            "No cheap stuff: your trebles score half again, and your singles score nothing.",
          level: null,
          traits: [{ id: "treble", name: "Treble Club" }],
          state: "gold",
          action: {
            text: "Too dear",
            gold: 90,
            label: "Top Shelf Only costs 90 gold, which is too dear",
          },
        },
      ],
      staples: [
        {
          key: "4",
          item: { staple: "fresh-flights" },
          name: "Fresh Flights",
          rarity: "common",
          rarityLabel: "Common",
          description: "Less sway.",
          level: null,
          traits: [],
          state: "buy",
          action: { text: "Yours for", gold: 15, label: "Buy Fresh Flights for 15 gold" },
        },
      ],
      owned: [
        {
          slot: 0,
          id: "tip-jar",
          name: "Tip Jar",
          rarity: "rare",
          description: "A checkout pays 10% of the gold you hold, up to 30 more.",
          level: null,
          traits: [GOLD],
          raise: null,
          sell: { text: "Pawn", gold: 27, label: "Pawn Tip Jar for 27 gold" },
          sellSure: {
            text: "Sure?",
            gold: 27,
            label: "Press again to pawn Tip Jar for 27 gold",
          },
        },
        {
          slot: 1,
          id: "pint-money",
          name: "Pint Money",
          rarity: "common",
          description: "Every double and bull you hit pays 5 more gold.",
          level: "Level 2 of 3",
          traits: [GOLD, { id: "double", name: "Double Act" }],
          raise: {
            text: "Raise",
            gold: 35,
            label: "Raise Pint Money to level 3 for 35 gold",
            enabled: true,
            next: {
              level: "Level 3 of 3",
              description: "Every double and bull you hit pays 8 more gold.",
            },
          },
          sell: { text: "Pawn", gold: 25, label: "Pawn Pint Money for 25 gold" },
          sellSure: {
            text: "Sure?",
            gold: 25,
            label: "Press again to pawn Pint Money for 25 gold",
          },
        },
      ],
      free: 1,
      setsHint: "own 2 or 4 of a kind",
      sets: [
        {
          id: "gold",
          name: "The Kitty",
          owned: 2,
          full: 4,
          label: "2 of 4",
          bonuses: [
            { count: 2, text: "Each dart that pays gold pays 1 more.", active: true, fits: true },
            { count: 4, text: "Checkouts pay 50% more gold.", active: false, fits: true },
          ],
        },
      ],
      reroll: {
        text: "Reroll",
        gold: 40,
        label: "Reroll the counter for 40 gold",
        enabled: false,
      },
    });
  });

  it("keeps the button of an upgrade that can't be raised, and says why", () => {
    const [, pint] = shop.view.owned;
    if (pint?.raise == null) throw new Error("there is nothing to raise");
    const raiseOf = (changed: Partial<typeof pint>) => {
      const view = { ...shop.view, owned: [{ ...pint, ...changed }] };
      const { screen } = hudModel(over, run({ screen: "shop", shop: { ...shop, view } }));
      return screen?.kind === "shop" ? screen.owned[0]?.raise : undefined;
    };
    // What the next level does is still there to read.
    expect(raiseOf({ raise: { ...pint.raise, blocked: "gold" } })).toEqual({
      text: "Too dear",
      gold: 35,
      label: "Raising Pint Money to level 3 costs 35 gold, which is too dear",
      enabled: false,
      next: { level: "Level 3 of 3", description: pint.raise.description },
    });
    expect(raiseOf({ level: 3, raise: null })).toEqual({
      text: "Top level",
      gold: null,
      label: "Pint Money is at its top level",
      enabled: false,
      next: null,
    });
  });

  it("offers the next level of an upgrade the player has as a raise, on a counter from before", () => {
    const raise: HudShopInput = {
      ...shop,
      view: {
        ...shop.view,
        offers: [{ ...(shop.view.offers[0] as ShopOfferView), level: 2, price: 30 }],
      },
    };
    const screen = hudModel(over, run({ screen: "shop", shop: raise })).screen;
    expect(screen?.kind === "shop" && screen.offers[0]).toMatchObject({
      level: "Level 2 of 3",
      state: "buy",
      action: {
        text: "Raise for",
        gold: 30,
        label: "Raise Chalked Fingers to level 2 for 30 gold",
      },
    });
  });

  it("says when the slots are full", () => {
    const full: HudShopInput = {
      ...shop,
      view: {
        ...shop.view,
        slots: { used: 4, total: 4 },
        offers: [{ ...(shop.view.offers[0] as ShopOfferView), blocked: "slots" }],
      },
    };
    const screen = hudModel(over, run({ screen: "shop", shop: full })).screen;
    expect(screen?.kind === "shop" && screen.offers[0]).toMatchObject({
      state: "slots",
      action: {
        text: "Slots full",
        gold: 20,
        label: "Chalked Fingers costs 20 gold, but your slots are full",
      },
    });
    expect(screen?.kind === "shop" && screen.free).toBe(0);
  });

  it("says when the visit can't reroll any more", () => {
    const most: HudShopInput = {
      ...shop,
      view: { ...shop.view, reroll: { cost: 500_005, blocked: "rerolls" } },
    };
    const screen = hudModel(over, run({ screen: "shop", shop: most })).screen;
    expect(screen?.kind === "shop" && screen.reroll).toEqual({
      text: "No more rerolls",
      gold: null,
      label: "No more rerolls",
      enabled: false,
    });
  });

  it("offers to continue a run saved in the shop, naming the leg it comes before", () => {
    expect(hudModel(play(), run({ screen: "title", shop })).screen).toMatchObject({
      kind: "title",
      resume: "In the shop, before leg 5 of 13 at The Harbour Bar.",
    });
    expect(hudModel(over, run({ screen: "shop", shop, paused: true })).pause?.line).toBe(
      "In the shop, before leg 5 of 13 at The Harbour Bar.",
    );
  });

  it("names the leg just played in the pause menu over its result, not the shop or the cards to come", () => {
    // The run has them as soon as the leg is won.
    const won = run({ shop, choice, paused: true });
    expect(hudModel(over, won).pause?.line).toBe(
      "You won leg 4 of 13 at The Harbour Bar, against Deckhand.",
    );
    const lost = play({
      phase: "leg-over",
      result: { ...(over.result as NonNullable<typeof over.result>), winner: 1 },
    });
    expect(hudModel(lost, run({ paused: true })).pause?.line).toBe(
      "You lost leg 4 of 13 at The Harbour Bar, against Deckhand.",
    );
  });
  const LONG_NIGHT = {
    id: "long-night",
    name: "Long Night",
    detail: "701 to start",
    description: "Nobody is going home.",
  };
  const choice = {
    leg: 3,
    venue: "The Harbour Bar",
    starts: false,
    riskier: {
      id: "net-mender",
      opponent: "Nell",
      average: 62,
      checkoutRate: 0.27,
      quirk: null,
      twist: LONG_NIGHT,
      gold: 40,
    },
    safer: {
      // An opponent who isn't in the cast still gets a card, without a portrait.
      id: "stranger",
      opponent: "Deckhand",
      average: 56,
      checkoutRate: 0.24,
      quirk: null,
      twist: {
        id: "bounty-segment",
        name: "Side Bet",
        detail: "Money on the 15: +4 gold a dart",
        description: "Money.",
      },
      gold: 10,
    },
  };

  it("shows the next leg's two cards: opponent and stats, twist and reward, riskier first", () => {
    // The leg at the oche is the one just won; the bar shows the leg the cards are for.
    const hud = hudModel(over, run({ leg: 2, venue: "The Back Room", screen: "choice", choice }));
    expect(hud.run).toEqual({
      leg: "Leg 4 of 13",
      venue: "The Harbour Bar",
      night: "Thursday Night",
      rules: "",
    });
    expect(hud.screen).toEqual({
      kind: "choice",
      title: "Who's up next?",
      line: "Leg 4 of 13 at The Harbour Bar. Take your pick.",
      first: "Your opponent has the first throw. It changes hands every leg.",
      cards: [
        {
          risk: "riskier",
          tag: "Riskier",
          key: "1",
          opponent: "Nell",
          character: {
            id: "net-mender",
            name: "Nell",
            role: characterOf("net-mender").role,
            about: characterOf("net-mender").about,
          },
          stats: [
            { label: "Average", value: "62" },
            { label: "Checkout", value: "27%" },
          ],
          habit: null,
          twist: LONG_NIGHT,
          reward: "+40 gold for the win",
        },
        {
          risk: "safer",
          tag: "Gentler",
          key: "2",
          opponent: "Deckhand",
          character: null,
          stats: [
            { label: "Average", value: "56" },
            { label: "Checkout", value: "24%" },
          ],
          habit: null,
          twist: {
            id: "bounty-segment",
            name: "Side Bet",
            detail: "Money on the 15: +4 gold a dart",
            description: "Money.",
          },
          reward: "+10 gold for the win",
        },
      ],
    });
    // No twist panel over the cards.
    expect(hud.twist).toBeNull();
  });

  const HABIT = {
    id: "unlucky-13",
    rule: false,
    strength: false,
    name: "Unlucky 13",
    description: "Can't stand the 13.",
    detail: "Put a dart in the 13",
  };
  const RULE = {
    id: "last-orders",
    rule: true,
    strength: false,
    name: "Last Orders",
    description: "Every treble takes time off your visits.",
    detail: "2 seconds a treble",
  };

  it("says who throws first, and why, until the first visit is over", () => {
    const first = (you: boolean, opening: boolean, turn: number) => {
      const hud = hudModel(play({ turn, player: turn }), run({ starts: you, opening }));
      return [hud.turn?.first, ...hud.players.map((p) => p.first)];
    };
    const why = "First throw. It changes hands every leg.";
    expect(first(true, true, 0)).toEqual([why, true, false]);
    expect(first(false, true, 1)).toEqual([why, false, true]);
    // The mark by the score stays, and the reason goes with the first visit.
    expect(first(true, false, 0)).toEqual([null, true, false]);
    expect(first(false, false, 1)).toEqual([null, false, true]);
    // Not outside a run, where nothing alternates by leg.
    const single = hudModel(play());
    expect([single.turn?.first, single.players.map((p) => p.first)]).toEqual([
      null,
      [false, false],
    ]);
    // The cards say it before the leg.
    const line = (starts: boolean) =>
      hudModel(over, run({ screen: "choice", choice: { ...choice, starts } })).screen;
    expect(line(true)).toMatchObject({
      first: "You have the first throw. It changes hands every leg.",
    });
    expect(line(false)).toMatchObject({
      first: "Your opponent has the first throw. It changes hands every leg.",
    });
  });

  it("shows an opponent's habit on their card, and beside the leg with what it is doing", () => {
    const cards = { ...choice, riskier: { ...choice.riskier, quirk: HABIT } };
    expect(hudModel(over, run({ screen: "choice", choice: cards })).screen).toMatchObject({
      cards: [{ habit: { ...HABIT, label: "Habit" } }, { habit: null }],
    });
    const facing = (changes: Partial<HudRunInput>) =>
      hudModel(play(), run({ foe: { ...run().foe, quirk: HABIT }, ...changes })).quirk;
    expect(facing({})).toEqual({ ...HABIT, label: "Habit", status: [] });
    expect(facing({ quirkNow: ["Rattled for a visit"] })?.status).toEqual(["Rattled for a visit"]);
    // A plain strength goes by another name.
    const strength = { ...HABIT, strength: true };
    expect(facing({ foe: { ...run().foe, quirk: strength } })?.label).toBe("Form");
    // Nobody's without one, and not over a screen.
    expect(hudModel(play(), run()).quirk).toBeNull();
    expect(facing({ screen: "title" })).toBeNull();
  });

  it("announces a boss with their rule, and names them in the result", () => {
    const foe = {
      id: "landlady",
      opponent: "Peg",
      average: 50,
      checkoutRate: 0.21,
      quirk: RULE,
      gold: 50,
    };
    const leg = { leg: 2, venue: "The Back Room", opponent: "Peg", foe, starts: true };
    expect(hudModel(play(), run({ ...leg, screen: "boss" })).screen).toEqual({
      kind: "boss",
      title: "Peg is waiting",
      line: "Leg 3 of 13, and the boss of The Back Room.",
      first: "You have the first throw. It changes hands every leg.",
      opponent: "Peg",
      character: {
        id: "landlady",
        name: "Peg",
        role: characterOf("landlady").role,
        about: characterOf("landlady").about,
      },
      stats: [
        { label: "Average", value: "50" },
        { label: "Checkout", value: "21%" },
      ],
      rule: { ...RULE, label: "House rule" },
      reward: "+50 gold for the win",
    });
    expect(hudModel(play(), run({ ...leg, leg: 12, screen: "boss" })).screen).toMatchObject({
      line: "The last leg, and the boss of The Back Room.",
    });
    expect(hudModel(play(), run({ ...leg })).quirk?.label).toBe("House rule");
    const won = play({
      phase: "leg-over",
      player: null,
      result: {
        winner: 0,
        stats: [
          { darts: 15, scored: 501, average: 100.2, checkout: 40 },
          { darts: 12, scored: 200, average: 50, checkout: null },
        ],
      },
    });
    expect(hudModel(won, run({ ...leg, purse: 50 })).result?.title).toBe("Peg beaten");
    expect(hudModel(won, run()).result?.title).not.toMatch(/beaten/);
  });

  it("offers to continue a run saved before its pick, with the opponent still to choose", () => {
    const hud = hudModel(over, run({ leg: 2, venue: "The Back Room", screen: "title", choice }));
    expect(hud.screen).toMatchObject({
      kind: "title",
      resume: "Leg 4 of 13 at The Harbour Bar, your opponent still to choose.",
    });
    // Paused over the cards, the menu says the same, and the cards' own screen stays under it.
    const paused = hudModel(over, run({ leg: 2, screen: "choice", choice, paused: true }));
    expect(paused.pause?.line).toBe(
      "Leg 4 of 13 at The Harbour Bar, your opponent still to choose.",
    );
    expect(paused.screen?.kind).toBe("choice");
  });

  it("says on the title and the pause menu when there is no storage to save in", () => {
    const note = "Oche can't write its saves here, so the runs you play aren't kept.";
    expect(hudModel(play(), run({ screen: "title", unsaved: "storage" })).screen).toMatchObject({
      note,
    });
    expect(hudModel(play(), run({ paused: true, unsaved: "storage" })).pause?.note).toBe(note);
  });

  it("shows the leg's twist while it is played, and a leg of 701 from 701", () => {
    const leg = play({
      scores: [701, 701],
      seats: [
        { kind: "human", name: "You" },
        { kind: "ai", name: "Net Mender" },
      ],
    });
    const hud = hudModel(leg, run({ opponent: "Net Mender", twist: LONG_NIGHT }));
    expect(hud.twist).toEqual({
      id: "long-night",
      name: "Long Night",
      detail: "701 to start",
    });
    // Where the twist stands in this visit takes the line's place while there is something to say.
    const twistNow = "The 20 counts nothing this visit";
    expect(hudModel(leg, run({ twist: LONG_NIGHT, twistNow })).twist?.detail).toBe(twistNow);
    expect(hudModel(leg, run({ twist: LONG_NIGHT, twistNow: null })).twist?.detail).toBe(
      "701 to start",
    );
    expect(hud.players.map((p) => [p.name, p.score])).toEqual([
      ["You", 701],
      ["Net Mender", 701],
    ]);
    // Above 170 there is no route out; from 170 down the route shows on the player's visit.
    expect(hud.checkout).toBeNull();
    const route = [
      { label: "T20", aim: { x: 0, y: 103 } },
      { label: "T20", aim: { x: 0, y: 103 } },
      { label: "BULL", aim: { x: 0, y: 0 } },
    ];
    expect(hudModel(play({ scores: [170, 400], checkout: route }), run()).checkout).toEqual([
      "T20",
      "T20",
      "BULL",
    ]);
    // A leg without a twist shows none.
    expect(hudModel(leg, run()).twist).toBeNull();
    expect(hudModel(leg).twist).toBeNull();
  });
});
